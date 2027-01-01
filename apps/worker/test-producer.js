const { Queue } = require('bullmq');
const { PrismaClient } = require('@prisma/client');
const { randomUUID } = require('node:crypto');
const { prismaConnectionOptions } = require('../../packages/database.cjs');
const { redisConnectionOptions, redisQueuePrefix } = require('../../packages/redis.cjs');

const fixtureRepository = 'https://github.com/JainMehul05/cloudscale-phase4-fixture';

function fixtureConfiguration(env = process.env) {
  const run = env.CLOUDSCALE_TEST_RUN;
  const prefix = redisQueuePrefix(env);
  if (!/^cs-test-[a-f0-9]{8,16}$/.test(run || '') || prefix !== run || env.CLOUDSCALE_PUBLIC_EXECUTION !== '0') {
    throw new Error('Use an explicit isolated cs-test run and matching queue prefix with public execution disabled.');
  }
  let target;
  try { target = new URL(env.DATABASE_URL); } catch { throw new Error('A fixture database URL is required.'); }
  if (!['postgres:', 'postgresql:'].includes(target.protocol)) {
    throw new Error('The fixture producer requires a PostgreSQL database URL.');
  }
  const schemas = target.searchParams.getAll('schema');
  if (schemas.length > 1) {
    throw new Error('Duplicate schema parameters are not allowed for the fixture database.');
  }
  const schema = schemas[0] || '';
  const isFixtureDb = target.pathname === '/cloudscale_fixture' && (!schema || schema === 'public' || schema === 'cloudscale_fixture');
  const isDisposableSchema = /^cs_probe_[a-f0-9]{8,16}$/.test(schema);
  if (!isFixtureDb && !isDisposableSchema) {
    throw new Error('The fixture producer requires a dedicated test database or schema.');
  }
  return { run, prefix };
}

async function sendTestJob(prisma, queue, run, enqueue = true) {
  const id = randomUUID();
  const user = await prisma.user.create({ data: { email: id + '@fixture.invalid', name: run } });
  try {
    const occupied = new Set((await prisma.project.findMany({ select: { port: true } })).map(p => p.port));
    const port = Array.from({ length: 900 }, (_, i) => 3001 + i).find(p => !occupied.has(p));
    if (!port) throw new Error('No fixture project ports are available.');
    const project = await prisma.project.create({
      data: { name: run + '-' + id.slice(0, 8), githubRepo: fixtureRepository, branch: 'main', port, userId: user.id,
        deployments: { create: { status: 'QUEUED' } } },
      include: { deployments: true },
    });
    const deployment = project.deployments[0];
    if (enqueue) {
      try {
        await queue.waitUntilReady();
        await queue.add('build-job', { deploymentId: deployment.id, projectId: project.id, projectName: project.name,
          repoUrl: project.githubRepo, branch: project.branch, assignedPort: project.port }, { jobId: deployment.id });
      } catch (error) {
        if (!await queue.getJob(deployment.id).catch(() => undefined)) {
          await prisma.deployment.updateMany({ where: { id: deployment.id, status: 'QUEUED' },
            data: { status: 'FAILED', failedAt: new Date(), logs: 'Deployment could not be submitted to the queue.' } });
          throw error;
        }
      }
    }
    return { user, project, deployment };
  } catch (error) {
    await prisma.user.deleteMany({ where: { id: user.id, projects: { none: {} } } });
    throw error;
  }
}

async function main() {
  const { run, prefix } = fixtureConfiguration();
  const prisma = new PrismaClient(prismaConnectionOptions());
  const queue = new Queue('deployment-queue', { prefix, connection: { ...redisConnectionOptions(),
    maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 3000, retryStrategy: () => null } });
  queue.on('error', () => {});
  try {
    const result = await sendTestJob(prisma, queue, run);
    console.log(JSON.stringify({ projectId: result.project.id, deploymentId: result.deployment.id }));
  } finally {
    await queue.close();
    await prisma.$disconnect();
  }
}

if (require.main === module) main().catch(() => { console.error('Fixture enqueue failed.'); process.exitCode = 1; });
module.exports = { fixtureConfiguration, sendTestJob, fixtureRepository };
