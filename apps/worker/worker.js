require("dotenv").config();

const { Worker, Queue } = require('bullmq');
const axios = require('axios');
const { createDockerClient } = require('./docker-client');
const { startLifecycleWorker } = require('./lifecycle-worker');
const { PrismaClient } = require('@prisma/client');
const { cloneRepository } = require('./git-repository');
const fs = require('fs-extra');
const path = require('path');
const tar = require('tar-stream');
const cron = require('node-cron');
const Redis = require('ioredis');
const { createDecipheriv, scrypt } = require('node:crypto');
const deriveKey = require('node:util').promisify(scrypt);
const { removeExpiredContainer } = require('./cleanup-container');
const { createBuildExecutor } = require('./isolated-builder');
const { processDeliveries, reportStatuses } = require('./github-deployments');
const { grantedInstallations, installationToken, repositoryPath } = require('../../packages/github.cjs');
const telemetry = require('../../packages/observability.cjs');
const { startWorkerMetrics } = require('./worker-metrics');
const { startSamples } = require('./workload-samples');
const { startDeploymentNotifications } = require('./deployment-notifications');
telemetry.setup('worker');

const workloadNetwork = process.env.CLOUDSCALE_WORKLOAD_NETWORK;
const dynamicPorts = Boolean(workloadNetwork) || process.env.CLOUDSCALE_DYNAMIC_PORTS === 'true';
const testRun = process.env.CLOUDSCALE_TEST_RUN;

const prisma = new PrismaClient();

const docker = createDockerClient();
const builder = createBuildExecutor(docker);
console.log(`[Builder] Execution mode: ${builder.mode}`);
if (builder.mode === 'trusted-local') console.warn('[Builder] Trusted development builds share the runtime Docker daemon.');

const redisHost = process.env.REDIS_HOST || 'localhost';
const redisPort = parseInt(process.env.REDIS_PORT || '6379', 10);

const redisConnection = {
  host: redisHost,
  port: redisPort,
};

const redis = new Redis({ host: redisHost, port: redisPort, lazyConnect: true });
redis.on('ready', () => telemetry.event('redis.ready'));
redis.on('close', () => telemetry.event('redis.disconnected', 'warn'));
redis.on('error', () => telemetry.event('redis.connection_error', 'warn'));
redis.connect().catch(() => {});

const deploymentsDir = path.join(__dirname, 'deployments');
fs.ensureDirSync(deploymentsDir);

const CLEANUP_DAYS = 7;
const CLEANUP_SCHEDULE = '0 3 * * *';

const DEPLOYMENT_STAGES = {
  QUEUED: { progress: 0, message: 'Queued, waiting for worker...' },
  VALIDATING: { progress: 20, message: 'Validating repository URL...' },
  CLONING: { progress: 35, message: 'Cloning repository...' },
  DETECTING: { progress: 50, message: 'Detecting framework...' },
  BUILDING: { progress: 70, message: 'Building Docker image...' },
  STARTING: { progress: 85, message: 'Starting container...' },
  HEALTH_CHECK: { progress: 95, message: 'Running health checks...' },
  RUNNING: { progress: 100, message: 'Deployment running' },
  FAILED: { progress: -1, message: 'Deployment failed' },
  STOPPED: { progress: -1, message: 'Deployment stopped' },
};

function cleanLogs(logs) {
  return telemetry.redactText(logs, [
    process.env.DATABASE_URL, process.env.ENV_ENCRYPTION_KEY, process.env.GITHUB_APP_PRIVATE_KEY,
    process.env.CLOUDSCALE_METRICS_TOKEN,
  ]);
}

async function publishLog(deploymentId, stage, message, progress = null) {
  message = cleanLogs(message);
  try {
    const logEntry = {
      stage,
      message,
      progress,
      traceId: telemetry.getTraceparent()?.split('-')[1],
      timestamp: new Date().toISOString(),
    };

    
    const record = await prisma.deploymentLog.create({
      data: {
        deploymentId,
        stage,
        message,
        traceId: logEntry.traceId,
      },
    });
    await redis.publish(`logs:${deploymentId}`, JSON.stringify({ ...logEntry, id: record.id }));
  } catch (err) {
    console.error(`[PublishLog] Failed for ${deploymentId}:`, cleanLogs(err.message));
  }
}

async function updateDeploymentStatus(deploymentId, status, additionalData = {}) {
  const updateData = {
    status,
    updatedAt: new Date(),
    ...additionalData,
  };

  if (status === 'RUNNING' || status === 'STOPPED') {
    updateData.completedAt = new Date();
  }

  if (status === 'FAILED') {
    updateData.completedAt = new Date();
    updateData.failedAt = new Date();
  }

  const result = await telemetry.operation('deployment.transition', () => prisma.deployment.updateMany({
    where: { id: deploymentId, retirementReason: null },
    data: updateData,
  }), { deploymentId });
  if (result.count) telemetry.transition(status, deploymentId);
  if (!result.count) throw new Error('Deployment was cancelled or superseded.');
}

async function cleanupOldDeployments() {
  console.log('[Cleanup] Starting deployment cleanup...');

  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - CLEANUP_DAYS);

  try {
    const oldDeployments = await prisma.deployment.findMany({
      where: {
        status: { in: ['FAILED', 'STOPPED'] },
        retirementReason: null,
        createdAt: { lt: cutoffDate },
      },
      select: {
        id: true,
        containerId: true,
        containerName: true,
        projectId: true,
        imageName: true,
      },
    });

    console.log(`[Cleanup] Found ${oldDeployments.length} old deployments to clean up`);

    for (const deployment of oldDeployments) {
      try {
        if (deployment.containerId) {
          await removeExpiredContainer(docker.getContainer(deployment.containerId), deployment, testRun);
        }
        if (deployment.imageName === `cloudscale/${deployment.projectId}:${deployment.id}`) {
          try {
            await docker.getImage(deployment.imageName).remove();
          } catch (error) {
            if (error.statusCode !== 404) throw error;
          }
        }

        const deploymentDir = path.join(deploymentsDir, deployment.id);
        await fs.remove(deploymentDir);

        await prisma.deployment.delete({
          where: { id: deployment.id },
        });

        console.log(`[Cleanup] Cleaned up deployment: ${deployment.id}`);
      } catch (deploymentError) {
        console.error(`[Cleanup] Failed to clean up deployment ${deployment.id}:`, cleanLogs(deploymentError.message));
      }
    }

    console.log('[Cleanup] Deployment cleanup completed');
  } catch (error) {
    console.error('[Cleanup] Error during cleanup:', cleanLogs(error.message));
  }
}

cron.schedule(CLEANUP_SCHEDULE, () => {
  cleanupOldDeployments();
}, {
  timezone: 'UTC',
});

console.log(`[Cleanup] Scheduled cleanup job to run daily at 3 AM UTC (keeping last ${CLEANUP_DAYS} days)`);

cleanupOldDeployments();

function validateRepoUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
      throw new Error('Repository URL must use HTTPS');
    }
    if (parsed.hostname !== 'github.com' || Boolean(parsed.port || parsed.username || parsed.password)) {
      throw new Error('Only GitHub repositories are allowed (github.com)');
    }
    const blocked = [
      'localhost',
      '127.0.0.1',
      '0.0.0.0',
      '10.',
      '172.16.',
      '172.17.',
      '172.18.',
      '172.19.',
      '172.20.',
      '172.21.',
      '172.22.',
      '172.23.',
      '172.24.',
      '172.25.',
      '172.26.',
      '172.27.',
      '172.28.',
      '172.29.',
      '172.30.',
      '172.31.',
      '192.168.',
    ];
    if (blocked.some((b) => parsed.hostname.startsWith(b))) {
      throw new Error('Private/internal IP addresses are not allowed');
    }
    return true;
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error('Invalid URL format');
    }
    throw err;
  }
}

function sanitizeEnvVars(envVars) {
  const sanitized = {};
  const dangerousKeys = [
    'PATH', 'HOME', 'USER', 'SHELL', 'LD_PRELOAD', 'LD_LIBRARY_PATH',
    'DOCKER_', 'KUBERNETES_', 'AWS_', 'GOOGLE_', 'AZURE_',
    'DATABASE_URL', 'REDIS_URL', 'SECRET', 'PASSWORD', 'TOKEN', 'KEY'
  ];
  
  for (const [key, value] of Object.entries(envVars)) {
    if (typeof key !== 'string' || typeof value !== 'string') continue;
    
    const upperKey = key.toUpperCase();
    const isDangerous = dangerousKeys.some(dk => upperKey.includes(dk));
    
    if (isDangerous) {
        console.warn('[Security] Blocked a potentially dangerous environment variable.');
      continue;
    }
    
    if (key.length > 100 || value.length > 5000) {
      console.warn('[Security] Skipped an environment variable that exceeded the size limit.');
      continue;
    }
    
    sanitized[key] = value;
  }
  
  return sanitized;
}

function checkDockerfileExists(dir) {
  const dockerfilePath = path.join(dir, 'Dockerfile');
  if (!fs.existsSync(dockerfilePath)) {
    throw new Error('Dockerfile not found at repository root. A Dockerfile is required for deployment.');
  }
  return true;
}

function getModelConfig(modelName) {
  const models = {
    glm52: {
      name: 'GLM 5.2',
      apiBase: 'https://open.bigmodel.cn/api/paas/v4',
      apiKeyEnv: 'GLM_API_KEY',
      defaultParams: {
        model: 'glm-5.2',
        temperature: 0.7,
        maxTokens: 4096,
      },
    },
    nemotron3: {
      name: 'Nemotron 3 Ultra 550B',
      apiBase: 'https://api.nvidia.com/v1',
      apiKeyEnv: 'NEMOTRON_API_KEY',
      defaultParams: {
        model: 'nemotron-3-ultras',
        temperature: 0.7,
        maxTokens: 8192,
      },
    },
  };

  return models[modelName] || null;
}

async function inferWithModel(modelName, messages, customParams = {}) {
  const config = getModelConfig(modelName);
  if (!config) {
    throw new Error(`Unknown model: ${modelName}`);
  }

  const apiKey = process.env[config.apiKeyEnv];
  if (!apiKey) {
    throw new Error(`Missing API key: ${config.apiKeyEnv}. Set it in .env file.`);
  }

  const params = {
    ...config.defaultParams,
    ...customParams,
  };

  const response = await axios.post(
    `${config.apiBase}/chat/completions`,
    {
      model: params.model,
      messages,
      temperature: params.temperature,
      max_tokens: params.maxTokens,
    },
    {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      timeout: 120000,
    }
  );

  return response.data.choices[0].message.content;
}

function detectFramework(dir) {
  const framework = {
    name: 'unknown',
    version: null,
    packageManager: null,
    hasDockerfile: fs.existsSync(path.join(dir, 'Dockerfile')),
    suggestedDockerfile: null,
  };

  try {
    const packageJsonPath = path.join(dir, 'package.json');
    if (fs.existsSync(packageJsonPath)) {
      const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
      const deps = { ...packageJson.dependencies, ...packageJson.devDependencies };

      if (deps.next) {
        framework.name = 'nextjs';
        framework.version = deps.next;
        framework.packageManager = packageJson.packageManager || (fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm' :
                              fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn' : 'npm');
        framework.suggestedDockerfile = 'nextjs';
      }
      else if (deps.react && deps.vite) {
        framework.name = 'react-vite';
        framework.version = deps.react;
        framework.packageManager = packageJson.packageManager || (fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm' :
                              fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn' : 'npm');
        framework.suggestedDockerfile = 'react-vite';
      }
      else if (deps.react) {
        framework.name = 'react';
        framework.version = deps.react;
        framework.packageManager = packageJson.packageManager || (fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm' :
                              fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn' : 'npm');
        framework.suggestedDockerfile = 'react';
      }
      else if (deps.vue) {
        framework.name = 'vue';
        framework.version = deps.vue;
        framework.packageManager = packageJson.packageManager || (fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm' :
                              fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn' : 'npm');
        framework.suggestedDockerfile = 'vue';
      }
      else if (deps.express || deps.fastify || deps.koa || deps.hapi) {
        framework.name = 'nodejs';
        framework.version = process.version;
        framework.packageManager = packageJson.packageManager || (fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm' :
                              fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn' : 'npm');
        framework.suggestedDockerfile = 'nodejs';
      }
      else {
        framework.name = 'nodejs';
        framework.version = process.version;
        framework.packageManager = packageJson.packageManager || (fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm' :
                              fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn' : 'npm');
        framework.suggestedDockerfile = 'nodejs';
      }
    }
    else if (fs.existsSync(path.join(dir, 'requirements.txt')) ||
             fs.existsSync(path.join(dir, 'pyproject.toml')) ||
             fs.existsSync(path.join(dir, 'setup.py'))) {
      framework.name = 'python';
      framework.packageManager = fs.existsSync(path.join(dir, 'poetry.lock')) ? 'poetry' : 'pip';
      framework.suggestedDockerfile = 'python';
    }
    else if (fs.existsSync(path.join(dir, 'go.mod'))) {
      framework.name = 'go';
      const goMod = fs.readFileSync(path.join(dir, 'go.mod'), 'utf8');
      const goVersionMatch = goMod.match(/go\s+(\d+\.\d+)/);
      framework.version = goVersionMatch ? goVersionMatch[1] : 'unknown';
      framework.packageManager = 'go modules';
      framework.suggestedDockerfile = 'go';
    }
    else if (fs.existsSync(path.join(dir, 'Cargo.toml'))) {
      framework.name = 'rust';
      framework.packageManager = 'cargo';
      framework.suggestedDockerfile = 'rust';
    }
    else if (fs.existsSync(path.join(dir, 'build.gradle')) || fs.existsSync(path.join(dir, 'pom.xml'))) {
      framework.name = 'java';
      framework.packageManager = fs.existsSync(path.join(dir, 'build.gradle')) ? 'gradle' : 'maven';
      framework.suggestedDockerfile = 'java';
    }
    else if (fs.existsSync(path.join(dir, 'index.html')) &&
             !fs.existsSync(path.join(dir, 'package.json'))) {
      framework.name = 'static';
      framework.suggestedDockerfile = 'static';
    }

    console.log(`[Framework Detection] Detected: ${framework.name}${framework.version ? ` v${framework.version}` : ''}${framework.packageManager ? ` (${framework.packageManager})` : ''}${framework.hasDockerfile ? ' [Dockerfile found]' : framework.suggestedDockerfile ? ` [Suggested: ${framework.suggestedDockerfile}]` : ' [No Dockerfile]'}`);
  } catch (err) {
    console.warn('[Framework Detection] Failed to detect framework:', err.message);
  }

  return framework;
}

function createTarStream(dir) {
  return new Promise((resolve, reject) => {
    const pack = tar.pack();
    const entries = [];

    let bytes = 0;
    function addFiles(currentDir, relativePath = '') {
      const items = fs.readdirSync(currentDir);
      for (const item of items) {
        const fullPath = path.join(currentDir, item);
        const relPath = path.join(relativePath, item);

        if (item === '.git' || item === 'node_modules' || item === '.env' || item.startsWith('.env.')) {
          continue;
        }

        const stat = fs.lstatSync(fullPath);
        if (stat.isDirectory()) {
          addFiles(fullPath, relPath);
        } else if (stat.isFile()) {
          bytes += stat.size;
          if (bytes > 128 * 1024 * 1024 || entries.length >= 50_000) {
            throw new Error('Docker build context exceeds the size or file-count limit.');
          }
          entries.push({ path: relPath.split(path.sep).join('/'), fullPath, mode: stat.mode & 0o777 });
        }
      }
    }

    addFiles(dir);

    for (const entry of entries) {
      const content = fs.readFileSync(entry.fullPath);
      pack.entry({ name: entry.path, mode: entry.mode }, content);
    }

    pack.finalize();
    resolve(pack);
  });
}

async function stopAndRemoveContainer(containerId, containerName) {
  if (!containerId) return;
  try {
    const container = docker.getContainer(containerId);
    await container.stop({ t: 10 }).catch(() => {});
    await container.remove({ force: true }).catch(() => {});
    console.log(`[Container] Stopped and removed: ${containerName || containerId}`);
  } catch (err) {
    console.error(`[Container] Failed to stop/remove ${containerId}:`, err.message);
  }
}

async function removeDockerImage(imageName) {
  if (!imageName) return;
  try {
    const image = docker.getImage(imageName);
    await image.remove({ force: true }).catch(() => {});
    console.log(`[Image] Removed: ${imageName}`);
  } catch (err) {
    console.error(`[Image] Failed to remove ${imageName}:`, err.message);
  }
}

async function performHealthCheck(containerId, port, frameworkName = 'unknown', settings, maxRetries = 10, intervalMs = 3000) {
  const isStaticSite = frameworkName === 'static';
  const healthPath = settings?.healthPath || (isStaticSite ? '/' : '/health');
  const expectJson = settings ? false : !isStaticSite;
  
  // Use host.docker.internal to reach host from within container
  const healthCheckHost = process.env.HEALTH_CHECK_HOST || 'host.docker.internal';

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const container = docker.getContainer(containerId);
      const inspect = await container.inspect();
      
      if (!inspect.State.Running) {
        throw new Error('Container is not running');
      }

      const target = workloadNetwork ? inspect.Name.slice(1) + ':' + (settings?.port || 3000) : healthCheckHost + ':' + port;
      const response = await fetch(`http://${target}${healthPath}`, {
        method: 'GET',
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      });

      if (response.ok) {
        if (expectJson) {
          const healthData = await response.json();
          if (healthData.status === 'healthy' || healthData.status === 'ok') {
            console.log(`[HealthCheck] Passed on attempt ${attempt}/${maxRetries}`);
            return true;
          }
        } else {
          await response.body?.cancel();
          console.log(`[HealthCheck] Passed on attempt ${attempt}/${maxRetries}`);
          return true;
        }
      } else {
        await response.body?.cancel();
      }
      
      console.log(`[HealthCheck] Attempt ${attempt}/${maxRetries} failed with status ${response.status}, retrying in ${intervalMs}ms...`);
    } catch (err) {
      console.log(`[HealthCheck] Attempt ${attempt}/${maxRetries} error: ${err.message}`);
    }
    
    if (attempt < maxRetries) {
      await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
  }
  
  throw new Error(`Health check failed after ${maxRetries} attempts`);
}

async function cleanupDeploymentResources(deployment, container, imageName, deploymentDir) {
  if (container) await removeExpiredContainer(container, deployment, testRun);
  if (imageName) {
    try {
      await docker.getImage(imageName).remove();
    } catch (err) {
      if (err.statusCode !== 404) throw err;
    }
  }
  await fs.remove(deploymentDir);
}

async function localBuildPath(root, relative) {
  const target = path.resolve(root, relative);
  const physical = await fs.realpath(target);
  const fromRoot = path.relative(root, physical);
  if (path.isAbsolute(fromRoot) || fromRoot === '..' || fromRoot.startsWith(`..${path.sep}`) ||
      path.relative(target, physical) || fromRoot.split(path.sep).some(part =>
        part === '.git' || part === 'node_modules' || part === '.env' || part.startsWith('.env.'))) {
    throw new Error('Docker build paths must stay within the checkout and cannot use symbolic links or excluded paths.');
  }
  return target;
}

console.log('🚀 CloudScale Worker Engine Initialized...');
console.log('📡 Listening for deployment jobs on queue: "deployment-queue"...');

const worker = new Worker(
  'deployment-queue',
  (job) => telemetry.operation('job.process', async () => {
    const {
      deploymentId,
      projectId,
      projectName,
      repoUrl,
      branch,
      assignedPort,
    } = job.data;

    telemetry.event('job.picked_up', 'info', { deploymentId });
    if (job.timestamp) telemetry.metrics()?.wait.observe(Math.max(0, Date.now() - job.timestamp) / 1000);
    if (job.stalledCounter > 0 || job.attemptsMade > 0) telemetry.metrics()?.jobs.inc({ event: 'retried' });

    const deploymentDir = path.join(deploymentsDir, deploymentId);
    let container;
    let imageTag;
    let containerName;
    let buildLogs = '';
    let frameworkInfo;
    let ownsJob = false;
    let source;

    try {
      const claimed = await telemetry.operation('database.claim', () => prisma.deployment.updateMany({
        where: {
          id: deploymentId,
          projectId,
          retirementReason: null,
          status: { in: job.stalledCounter > 0
            ? ['QUEUED', 'VALIDATING', 'CLONING', 'DETECTING', 'BUILDING', 'STARTING', 'HEALTH_CHECK']
            : ['QUEUED'] },
        },
        data: { status: 'VALIDATING', startedAt: new Date() },
      }), { deploymentId });
      if (!claimed.count) return;
      ownsJob = true;
      const deployment = await prisma.deployment.findUniqueOrThrow({
        where: { id: deploymentId },
        include: { project: { select: { userId: true, githubConnection: true } } },
      });
      source = deployment.githubSource;
      const settings = source?.settings;
      const appPort = settings?.port || 3000;
      const portKey = `${appPort}/tcp`;
      const sourceUrl = source ? `https://github.com${repositoryPath(source.repository).slice(6)}.git` : repoUrl;
      if (source && (deployment.project.githubConnection?.id !== source.connectionId ||
          !grantedInstallations(deployment.project.userId).includes(source.installationId))) {
        throw new Error('GitHub repository access is no longer authorized.');
      }
      await publishLog(deploymentId, 'VALIDATING', 'Validating repository URL...', DEPLOYMENT_STAGES.VALIDATING.progress);
      await job.updateProgress(DEPLOYMENT_STAGES.VALIDATING.progress);

      try {
        validateRepoUrl(sourceUrl);
        await publishLog(deploymentId, 'VALIDATING', 'Repository URL validated.', DEPLOYMENT_STAGES.VALIDATING.progress);
      } catch (err) {
        throw new Error(`VALIDATING failed: ${err.message}`);
      }

      await updateDeploymentStatus(deploymentId, 'CLONING');
      await publishLog(deploymentId, 'CLONING', 'Cloning GitHub repository...', DEPLOYMENT_STAGES.CLONING.progress);
      await job.updateProgress(DEPLOYMENT_STAGES.CLONING.progress);

      try {
        await fs.remove(deploymentDir);
        const token = source
          ? await installationToken(source.installationId, source.repositoryId, { contents: 'read' })
          : undefined;
        await telemetry.operation('git.checkout', () =>
          cloneRepository({ url: sourceUrl, directory: deploymentDir, branch, commit: deployment.commitSha, token }),
        { deploymentId });
        await publishLog(deploymentId, 'CLONING', 'Repository cloned successfully.', DEPLOYMENT_STAGES.CLONING.progress);
      } catch (err) {
        throw new Error(`CLONING failed: ${err.message}`);
      }

      let buildContext = deploymentDir;
      let dockerfile = 'Dockerfile';
      try {
        await publishLog(deploymentId, 'CLONING', 'Checking for Dockerfile...', DEPLOYMENT_STAGES.CLONING.progress);
        if (settings) {
          buildContext = await localBuildPath(deploymentDir, settings.context);
          const dockerfilePath = await localBuildPath(deploymentDir, settings.dockerfile);
          dockerfile = path.relative(buildContext, dockerfilePath).split(path.sep).join('/');
          if (dockerfile === '..' || dockerfile.startsWith('../') ||
              !(await fs.stat(buildContext)).isDirectory() || !(await fs.stat(dockerfilePath)).isFile()) {
            throw new Error('Dockerfile must be a regular file inside the build context.');
          }
        } else {
          checkDockerfileExists(deploymentDir);
        }
        await publishLog(deploymentId, 'CLONING', 'Dockerfile found.', DEPLOYMENT_STAGES.CLONING.progress);
      } catch (err) {
        throw new Error(`CLONING failed (Dockerfile check): ${err.message}`);
      }

      await updateDeploymentStatus(deploymentId, 'DETECTING');
      await publishLog(deploymentId, 'DETECTING', 'Detecting framework...', DEPLOYMENT_STAGES.DETECTING.progress);
      await job.updateProgress(DEPLOYMENT_STAGES.DETECTING.progress);

      try {
        frameworkInfo = detectFramework(buildContext);
        await publishLog(deploymentId, 'DETECTING', `Framework detected: ${frameworkInfo.name}${frameworkInfo.version ? ` v${frameworkInfo.version}` : ''}${frameworkInfo.packageManager ? ` (${frameworkInfo.packageManager})` : ''}`, DEPLOYMENT_STAGES.DETECTING.progress);
      } catch (err) {
        throw new Error(`DETECTING failed (framework detection): ${err.message}`);
      }

      try {
        await publishLog(deploymentId, 'DETECTING', 'Removing .git directory...', DEPLOYMENT_STAGES.DETECTING.progress);
        await fs.remove(path.join(deploymentDir, '.git'));
        await publishLog(deploymentId, 'DETECTING', '.git directory removed.', DEPLOYMENT_STAGES.DETECTING.progress);
      } catch (err) {
        throw new Error(`DETECTING failed (.git removal): ${err.message}`);
      }

      await updateDeploymentStatus(deploymentId, 'BUILDING');
      await publishLog(deploymentId, 'BUILDING', 'Building Docker image...', DEPLOYMENT_STAGES.BUILDING.progress);
      await job.updateProgress(DEPLOYMENT_STAGES.BUILDING.progress);

      buildLogs = '';
      imageTag = `cloudscale/${projectId}:${deploymentId}`;

      try {
        await telemetry.operation('docker.build', async () => {
          const tarStream = await createTarStream(buildContext);

          await builder.build(tarStream, {
            t: imageTag,
            dockerfile,
            ...(testRun && { labels: JSON.stringify({
              'cloudscale.testRun': testRun,
              'cloudscale.deploymentId': deploymentId,
              'cloudscale.projectId': projectId,
            }) }),
          }, (event) => {
            const message = event.stream?.trim() || event.status || event.error;
            if (!message) return;
            buildLogs = (buildLogs + cleanLogs(message) + '\n').slice(-100000);
            void publishLog(deploymentId, 'BUILDING', message, DEPLOYMENT_STAGES.BUILDING.progress);
          });
        }, { deploymentId });

        await fs.remove(deploymentDir);
        await publishLog(deploymentId, 'BUILDING', 'Docker image built successfully.', DEPLOYMENT_STAGES.BUILDING.progress);
      } catch (buildError) {
        const errorMsg = `BUILDING failed: ${buildError.message}\nBuild logs:\n${cleanLogs(buildLogs)}`;
        throw new Error(errorMsg);
      }

      containerName = `app-${projectName}-${deploymentId.slice(0, 8)}`;
      await updateDeploymentStatus(deploymentId, 'STARTING', { containerName, imageName: imageTag });
      await publishLog(deploymentId, 'STARTING', 'Creating and starting container...', DEPLOYMENT_STAGES.STARTING.progress);
      await job.updateProgress(DEPLOYMENT_STAGES.STARTING.progress);

      container = undefined;
      const variables = await prisma.environmentVariable.findMany({
        where: { projectId, environment: deployment.environment },
        select: { key: true, valueEncrypted: true },
      });
      const environmentVariables = Object.create(null);
      if (variables.length) {
        const password = process.env.ENV_ENCRYPTION_KEY;
        if (!password) throw new Error('Worker encryption key is required');
        const key = await deriveKey(password, 'cloudscale-salt-v1', 32);
        for (const variable of variables) {
          const { iv, tag, data } = JSON.parse(variable.valueEncrypted);
          const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
          decipher.setAuthTag(Buffer.from(tag, 'base64'));
          environmentVariables[variable.key] = Buffer.concat([
            decipher.update(Buffer.from(data, 'base64')),
            decipher.final(),
          ]).toString('utf8');
        }
      }
      const sanitizedEnvVars = sanitizeEnvVars(environmentVariables);

      try {
        const existingContainer = docker.getContainer(containerName);
        const existing = await existingContainer.inspect().catch(error => {
          if (error.statusCode === 404) return null;
          throw error;
        });
        if (existing) {
          const labels = existing.Config.Labels || {};
          if (labels['cloudscale.deploymentId'] !== deploymentId ||
              labels['cloudscale.projectId'] !== projectId ||
              (testRun && labels['cloudscale.testRun'] !== testRun)) {
            throw new Error('Container name is already in use by an unrelated workload');
          }
          await existingContainer.remove({ force: true });
        }

        container = await docker.createContainer({
          Image: imageTag,
          HostConfig: {
            Privileged: false,
            LogConfig: { Type: 'json-file', Config: { 'max-size': '10m', 'max-file': '3' } },
            NetworkMode: workloadNetwork || 'bridge',
            PortBindings: {
              [portKey]: [{ HostPort: (dynamicPorts || source) ? '' : String(assignedPort), HostIp: '127.0.0.1' }],
            },

            Memory: (settings?.memoryMb || 512) * 1024 * 1024,
            MemorySwap: (settings?.memoryMb || 512) * 1024 * 1024,
            CpuPeriod: 100000,
            CpuQuota: (settings?.cpuPercent || 50) * 1000,
            PidsLimit: 100,

            Ulimits: [
              { Name: 'nofile', Soft: 1024, Hard: 1024 },
            ],

            SecurityOpt: [
              'no-new-privileges:true',
            ],

            ReadonlyRootfs: true,

            Tmpfs: {
              "/tmp": "rw,noexec,nosuid,nodev,size=64m",
              "/var/cache/nginx": "rw,noexec,nosuid,nodev,size=64m",
              "/var/run": "rw,noexec,nosuid,nodev,size=16m",
              "/var/lib/nginx": "rw,noexec,nosuid,nodev,size=32m",
              "/var/cache/nginx/client_temp": "rw,noexec,nosuid,nodev,size=16m",
              "/var/cache/nginx/proxy_temp": "rw,noexec,nosuid,nodev,size=16m",
              "/var/cache/nginx/fastcgi_temp": "rw,noexec,nosuid,nodev,size=16m",
              "/var/cache/nginx/uwsgi_temp": "rw,noexec,nosuid,nodev,size=16m",
              "/var/cache/nginx/scgi_temp": "rw,noexec,nosuid,nodev,size=16m"
            },

            CapDrop: ['ALL'],
            CapAdd: ['CHOWN', 'DAC_OVERRIDE', 'SETGID', 'SETUID'],
            AutoRemove: false,
          },
          ExposedPorts: {
            [portKey]: {},
          },
          Env: [...Object.entries(sanitizedEnvVars).filter(([key]) => key !== 'PORT').map(([k, v]) => `${k}=${v}`), `PORT=${appPort}`],
          Labels: {
            ...(testRun && { 'cloudscale.testRun': testRun }),
            'cloudscale.projectId': projectId,
            'cloudscale.deploymentId': deploymentId,
          },
          name: containerName,
        });

        await publishLog(deploymentId, 'STARTING', `Container created: ${containerName} (hardened, readonly rootfs)`, DEPLOYMENT_STAGES.STARTING.progress);

        await telemetry.operation('docker.start', () => container.start(), { deploymentId });
        await publishLog(deploymentId, 'STARTING', 'Container started', DEPLOYMENT_STAGES.STARTING.progress);

        await new Promise((resolve) => setTimeout(resolve, 2000));
        const inspect = await container.inspect();

        if (!inspect.State.Running) {
          throw new Error("Container exited before startup completed");
        }

        await publishLog(deploymentId, 'STARTING', 'Container verified running', DEPLOYMENT_STAGES.STARTING.progress);
      } catch (containerError) {
        throw new Error(`STARTING failed: ${containerError.message}`);
      }

      await updateDeploymentStatus(deploymentId, 'HEALTH_CHECK');
      await publishLog(deploymentId, 'HEALTH_CHECK', 'Running application health checks...', DEPLOYMENT_STAGES.HEALTH_CHECK.progress);
      await job.updateProgress(DEPLOYMENT_STAGES.HEALTH_CHECK.progress);

      const publishedPort = Number((await container.inspect()).NetworkSettings.Ports[portKey]?.[0]?.HostPort);
      if (!publishedPort) throw new Error('Docker did not publish a workload port');
      try {
        await telemetry.operation('workload.health', () =>
          performHealthCheck(container.id, publishedPort, frameworkInfo?.name, settings), { deploymentId });
        await publishLog(deploymentId, 'HEALTH_CHECK', 'Health check passed!', DEPLOYMENT_STAGES.HEALTH_CHECK.progress);
      } catch (healthError) {
        throw new Error(`HEALTH_CHECK failed: ${healthError.message}`);
      }

      const deploymentUrl = `/deployments/${deploymentId}`;
      
      const metadata = {
        containerId: container.id,
        containerName: containerName,
        containerPort: appPort,
        imageName: imageTag,
        liveUrl: `http://${deploymentId}.localhost:${publishedPort}`,
        deploymentUrl,
        logs: cleanLogs(`Deployment completed successfully.\nPort mapping: ${publishedPort} -> ${appPort}\nBuild logs:\n${buildLogs}`),
      };
      if (source) {
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR UPDATE`;
          const result = await tx.deployment.updateMany({
            where: { id: deploymentId, status: 'HEALTH_CHECK', retirementReason: null },
            data: { ...metadata, status: 'RUNNING', completedAt: new Date(), githubStatusAttempts: 0, githubStatusRetryAt: new Date() },
          });
          if (!result.count) throw new Error('Deployment was cancelled or superseded.');
          await tx.deployment.updateMany({
            where: {
              projectId, id: { not: deploymentId }, retirementReason: null, status: 'RUNNING',
              trigger: deployment.trigger, pullRequest: deployment.pullRequest,
              createdAt: { lte: deployment.createdAt },
            },
            data: { retirementReason: 'superseded', githubStatusAttempts: 0, githubStatusRetryAt: new Date() },
          });
        });
        telemetry.transition('RUNNING', deploymentId);
      } else {
        await updateDeploymentStatus(deploymentId, 'RUNNING', metadata);
      }
      await job.updateProgress(DEPLOYMENT_STAGES.RUNNING.progress).catch(() => {});

      await publishLog(deploymentId, 'RUNNING', 'Deployment completed successfully!', DEPLOYMENT_STAGES.RUNNING.progress);

      return {
        status: 'RUNNING',
        imageTag: imageTag,
        containerId: container.id,
        containerName: containerName,
        containerPort: appPort,
        hostPort: publishedPort,
        liveUrl: `http://${deploymentId}.localhost:${publishedPort}`,
        deploymentUrl: `/deployments/${deploymentId}`,
        framework: frameworkInfo,
      };
    } catch (error) {
      if (!ownsJob) throw error;
      const errorMessage = cleanLogs(error instanceof Error ? error.message : String(error));
      
      console.error('❌ Deployment failed:', {
        deploymentId,
        projectId,
        error: errorMessage,
      });

      await publishLog(deploymentId, 'FAILED', `Deployment failed: ${errorMessage}`, DEPLOYMENT_STAGES.FAILED.progress);

      let pendingCleanup = {};
      try {
        await telemetry.operation('deployments.cleanup', () =>
          cleanupDeploymentResources({ id: deploymentId, projectId }, container, imageTag, deploymentDir), { deploymentId });
      } catch (cleanupError) {
        pendingCleanup = { containerId: container?.id, imageName: imageTag };
        console.error('🗑️⚠️ Failed to cleanup deployment resources:', {
          deploymentId,
          error: cleanLogs(cleanupError.message),
        });
      }

      const persisted = await prisma.deployment.updateMany({
        where: { id: deploymentId, retirementReason: null },
        data: {
          status: 'FAILED', failedAt: new Date(), completedAt: new Date(), logs: cleanLogs(errorMessage),
          githubStatusAttempts: 0, githubStatusRetryAt: new Date(),
          ...pendingCleanup,
        },
      });
      if (persisted.count) telemetry.transition('FAILED', deploymentId);

      throw error;
    }
  }, { deploymentId: job.data?.deploymentId, parent: job.data?.traceparent ?? null, kind: 'CONSUMER' }),
  {
    connection: redisConnection,
    maxStalledCount: 2,
    stalledInterval: 30000,
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 50 },
  }
);

const recoveryQueue = new Queue('deployment-queue', {
  connection: {
    ...redisConnection,
    connectTimeout: 3000,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    commandTimeout: 3000,
  },
});
recoveryQueue.on('error', () => telemetry.event('queue.connection_error', 'warn'));
const metricsServer = startWorkerMetrics(recoveryQueue, worker, redis);

let stopping = false;
let recoveryTimer;
let recoveryTask;
let nextCopilotMaintenance = 0;
async function maintainCopilot() {
  if (process.env.CLOUDSCALE_COPILOT_ENABLED !== '1' || Date.now() < nextCopilotMaintenance) return;
  nextCopilotMaintenance = Date.now() + 3600000;
  try {
    const configured = Number(process.env.CLOUDSCALE_COPILOT_RETENTION_DAYS || 14);
    const days = Number.isFinite(configured) ? Math.min(90, Math.max(1, configured)) : 14;
    const cutoff = new Date(Date.now() - days * 86400000);
    await prisma.$executeRaw`DELETE FROM "CopilotConversation" WHERE id IN (
      SELECT id FROM "CopilotConversation" WHERE "updatedAt" < ${cutoff} ORDER BY "updatedAt" LIMIT 250
    )`;
    await prisma.$executeRaw`DELETE FROM "CopilotActionProposal" WHERE id IN (
      SELECT id FROM "CopilotActionProposal" WHERE "expiresAt" < ${cutoff} LIMIT 250
    )`;
    const [vector] = await prisma.$queryRaw`SELECT to_regclass('public."CopilotEmbedding"') IS NOT NULL AS ready`;
    if (vector.ready) await prisma.$executeRaw`DELETE FROM "CopilotEmbedding" WHERE "sourceKey" IN (
      SELECT "sourceKey" FROM "CopilotEmbedding" WHERE "indexedAt" < now() - interval '30 days'
      ORDER BY "indexedAt" LIMIT 250
    )`;
  } catch { telemetry.event('copilot.maintenance_unavailable', 'warn'); }
}
let githubTimer;
let githubTask;
async function recoverQueuedDeployments() {
  const deployments = await prisma.deployment.findMany({
    where: { status: 'QUEUED', retirementReason: null, createdAt: { lt: new Date(Date.now() - 15000) } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 100,
    include: { project: { select: { name: true, githubRepo: true, branch: true, port: true } } },
  });
  for (const deployment of deployments) {
    if (stopping) return;
    const { id, projectId, project } = deployment;
    await recoveryQueue.add('build-job', {
      deploymentId: id,
      projectId,
      projectName: project.name,
      repoUrl: project.githubRepo,
      branch: project.branch,
      assignedPort: project.port,
    }, { jobId: id });
  }
}

async function cleanRetiredDeployments() {
  const retired = await prisma.deployment.findMany({
    where: { retirementReason: { not: null }, resourcesRemovedAt: null },
    orderBy: { updatedAt: 'asc' },
    take: 30,
  });
  for (const deployment of retired) {
    if (stopping) return;
    try {
      const job = await recoveryQueue.getJob(deployment.id);
      if (job && await job.isActive()) continue;
      const identity = deployment.containerId || deployment.containerName;
      const container = identity ? docker.getContainer(identity) : undefined;
      await cleanupDeploymentResources(deployment, container,
        `cloudscale/${deployment.projectId}:${deployment.id}`, path.join(deploymentsDir, deployment.id));
      await prisma.deployment.updateMany({
        where: { id: deployment.id, retirementReason: { not: null }, resourcesRemovedAt: null },
        data: {
          status: 'STOPPED', resourcesRemovedAt: new Date(), containerId: null, containerName: null,
          containerPort: null, liveUrl: null, deploymentUrl: null, imageName: null,
        },
      });
    } catch {
      console.error('Deployment resource retirement will retry:', deployment.id);
      await prisma.deployment.updateMany({
        where: { id: deployment.id, resourcesRemovedAt: null },
        data: { updatedAt: new Date() },
      });
    }
  }
}

function scheduleGitHubWork() {
  if (stopping) return;
  githubTimer = setTimeout(() => {
    githubTask = (async () => {
      await cleanRetiredDeployments();
      await telemetry.operation('github.reconcile', () => processDeliveries(prisma));
      await reportStatuses(prisma);
    })().catch(() => console.error('GitHub deployment reconciliation will retry.')).finally(scheduleGitHubWork);
  }, 3000);
}
scheduleGitHubWork();

function scheduleRecovery() {
  if (stopping) return;
  recoveryTimer = setTimeout(() => {
    recoveryTask = recoverQueuedDeployments().then(maintainCopilot)
      .catch(error => console.error('Deployment queue recovery:', cleanLogs(error.message)))
      .finally(scheduleRecovery);
  }, 5000);
}
scheduleRecovery();
const stopSamples = startSamples({ prisma, docker, redis, testRun, telemetry });
const stopNotifications = startDeploymentNotifications(prisma);
const lifecycleWorker = startLifecycleWorker({
  prisma,
  docker,
  redisConnection,
  deploymentsDir,
  testRun,
  telemetry,
});

worker.on('completed', (job, returnvalue) => {
  telemetry.metrics()?.jobs.inc({ event: 'completed' });
  
  if (returnvalue && job.data?.deploymentId) {
    publishLog(job.data.deploymentId, 'RUNNING', 'Job completed successfully', DEPLOYMENT_STAGES.RUNNING.progress);
  }
});

worker.on('failed', (job, err) => {
  const errorMessage = cleanLogs(err instanceof Error ? err.message : String(err));
  telemetry.metrics()?.jobs.inc({ event: 'failed' });
  telemetry.event('job.failed', 'error', { deploymentId: job?.data?.deploymentId });
  
  if (job?.data?.deploymentId) {
    publishLog(job.data.deploymentId, 'FAILED', `Job failed: ${errorMessage}`, DEPLOYMENT_STAGES.FAILED.progress);
  }
});

worker.on('stalled', () => {
  telemetry.metrics()?.jobs.inc({ event: 'stalled' });
  telemetry.event('job.stalled', 'warn');
});

worker.on('error', () => {
  telemetry.metrics()?.jobs.inc({ event: 'worker_error' });
  telemetry.event('worker.error', 'error');
});

const gracefulShutdown = async (signal) => {
  console.log(`\n🛑 Received ${signal}. Shutting down gracefully...`);
  stopping = true;
  stopSamples();
  await stopNotifications();
  metricsServer?.close();
  clearTimeout(recoveryTimer);
  clearTimeout(githubTimer);
  await recoveryTask;
  await githubTask;
  await recoveryQueue.close();
  await lifecycleWorker.close();
  await worker.close();
  await redis.quit();
  await prisma.$disconnect();
  const telemetryState = telemetry.metrics();
  await Promise.allSettled([telemetryState?.provider?.shutdown(), telemetryState?.logs?.shutdown()]);
  process.exit(0);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
