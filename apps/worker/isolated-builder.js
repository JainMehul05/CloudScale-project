const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { createHash, randomUUID } = require('node:crypto');
const { isIPv4, isIPv6 } = require('node:net');
const tar = require('tar-stream');
const { createDockerClient, isolatedRuntimeConfig } = require('./docker-client');
const { followBuild } = require('./docker-build');

const MAX_ARTIFACT = 512 * 1024 * 1024;
const BUILD_TIMEOUT = 15 * 60 * 1000;

function isLoopbackOrLinkLocalHost(rawHost) {
  const host = rawHost.toLowerCase().replace(/\.+$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host === 'host.docker.internal') return true;
  if (isIPv4(host)) return host === '0.0.0.0' || /^127\./.test(host) || /^169\.254\./.test(host);
  const unwrapped = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (!isIPv6(unwrapped)) return false;
  const parts = unwrapped.split('::');
  if (parts.length > 2) return true;
  const expand = (segment) => (segment ? segment.split(':') : []);
  const left = expand(parts[0]);
  const right = parts.length === 2 ? expand(parts[1]) : [];
  if (right.length && right[right.length - 1].includes('.')) {
    const octets = right.pop().split('.').map(Number);
    if (octets.length !== 4) return true;
    right.push(((octets[0] << 8) | octets[1]).toString(16), ((octets[2] << 8) | octets[3]).toString(16));
  }
  const missing = 8 - (left.length + right.length);
  if (parts.length === 1 && missing !== 0) return true;
  const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right].map(g => parseInt(g || '0', 16));
  if (groups.length !== 8 || groups.some(Number.isNaN)) return true;
  const allZeroPrefix6 = groups.slice(0, 6).every(g => g === 0);
  const allZeroPrefix7 = allZeroPrefix6 && groups[6] === 0;
  // Reject ::, ::1, fe80::/10, and IPv4-mapped ::ffff:0:0/96 targeting 0/127/169.254.
  if (allZeroPrefix7 && (groups[7] === 0 || groups[7] === 1)) return true;
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  if (groups.slice(0, 5).every(g => g === 0) && groups[5] === 0xffff) {
    const a = groups[6] >> 8;
    const b = groups[6] & 0xff;
    return a === 0 || a === 127 || (a === 169 && b === 254);
  }
  return false;
}

function validateExecutionConfig(env) {
  const mode = env.CLOUDSCALE_EXECUTION_MODE;
  if (env.CLOUDSCALE_PUBLIC_EXECUTION !== undefined &&
      !['', '0', '1'].includes(env.CLOUDSCALE_PUBLIC_EXECUTION)) {
    throw new Error('CLOUDSCALE_PUBLIC_EXECUTION must be 0 or 1.');
  }
  if (mode === 'trusted-local') {
    if (env.CLOUDSCALE_PUBLIC_EXECUTION === '1') throw new Error('Trusted-local execution cannot serve public workloads.');
    return { mode };
  }
  if (mode !== 'isolated') throw new Error('Set CLOUDSCALE_EXECUTION_MODE explicitly to trusted-local or isolated.');
  const endpoint = env.CLOUDSCALE_BUILDER_HOST;
  let address;
  try { address = new URL(endpoint); } catch { throw new Error('An isolated builder HTTPS endpoint is required.'); }
  const host = address.hostname.toLowerCase().replace(/\.+$/, '');
  const isLocalBuilder = isLoopbackOrLinkLocalHost(host);
  if (address.protocol !== 'https:' || address.username || address.password || address.pathname !== '/' || address.search || address.hash || isLocalBuilder) {
    throw new Error('An isolated builder must use a dedicated non-local HTTPS endpoint.');
  }
  if (!env.CLOUDSCALE_BUILDER_CERT_PATH) throw new Error('Isolated builder mutual TLS credentials are required.');
  if (!env.CLOUDSCALE_WORKLOAD_NETWORK) throw new Error('Isolated execution requires a dedicated workload network.');
  if (env.CLOUDSCALE_PUBLIC_EXECUTION === '1') {
    throw new Error('Public execution is gated pending independent hostile-workload isolation verification.');
  }
  if (env.DOCKER_HOST) throw new Error('Isolated execution must not inherit DOCKER_HOST.');
  const runtimeAddress = new URL(isolatedRuntimeConfig(env).DOCKER_HOST);
  if (runtimeAddress.hostname.toLowerCase().replace(/\.+$/, '') === host) {
    throw new Error('Builder and runtime endpoints must be separate.');
  }
  return { mode, address: address.href, certPath: env.CLOUDSCALE_BUILDER_CERT_PATH };
}

async function validateArchive(file, tag, expectedId) {
  const extractor = tar.extract();
  let manifest, repositories, index, validationError;
  const hashes = new Map();
  extractor.on('entry', (header, stream, next) => {
    const name = header.name;
    function skip(message) {
      validationError ||= new Error(message);
      stream.on('end', next);
      stream.resume();
    }
    const checkName = header.type === 'directory' && name.endsWith('/') ? name.slice(0, -1) : name;
    if (!checkName || checkName.includes('\\') || checkName.startsWith('/') ||
        checkName.split('/').some(segment => !segment || segment === '.' || segment === '..') || hashes.has(name)) {
      return skip('Unsafe or duplicate image archive entry.');
    }
    if (header.type === 'directory') {
      stream.on('end', next);
      stream.resume();
      return;
    }
    if (header.type !== 'file') return skip('Unsafe or duplicate image archive entry.');
    const hash = createHash('sha256');
    const json = ['manifest.json', 'repositories', 'index.json'].includes(name);
    const chunks = [];
    if (json && header.size > 1024 * 1024) {
      return skip('Image metadata exceeds limit.');
    }
    stream.on('data', chunk => {
      hash.update(chunk);
      if (json) chunks.push(chunk);
    });
    stream.on('end', () => {
      hashes.set(name, hash.digest('hex'));
      try {
        if (name === 'manifest.json') manifest = JSON.parse(Buffer.concat(chunks));
        if (name === 'repositories') repositories = JSON.parse(Buffer.concat(chunks));
        if (name === 'index.json') index = JSON.parse(Buffer.concat(chunks));
      } catch (error) { validationError ||= error; }
      next();
    });
    stream.on('error', error => extractor.destroy(error));
  });
  await pipeline(fs.createReadStream(file), extractor);
  if (validationError) throw validationError;
  if (!Array.isArray(manifest) || manifest.length !== 1 ||
      JSON.stringify(manifest[0]?.RepoTags) !== JSON.stringify([tag]) ||
      'sha256:' + hashes.get(manifest[0]?.Config) !== expectedId ||
      !Array.isArray(manifest[0]?.Layers) || !manifest[0].Layers.every(layer => hashes.has(layer))) {
    throw new Error('Builder image archive failed identity or tag verification.');
  }
  if (repositories) {
    const split = tag.lastIndexOf(':');
    const [repository, version] = [tag.slice(0, split), tag.slice(split + 1)];
    if (Object.keys(repositories).length !== 1 || !repositories[repository] ||
        Object.keys(repositories[repository]).length !== 1 || !repositories[repository][version]) {
      throw new Error('Builder archive contains an unexpected repository tag.');
    }
  }
  if (index) {
    // Docker's OCI-compatible archives may also carry an index. Accept only the
    // single transfer reference so loading cannot introduce a second named image.
    const allowed = [tag, `docker.io/library/${tag}`, tag.slice(tag.lastIndexOf(':') + 1)];
    const descriptor = index.manifests?.[0];
    const annotations = descriptor?.annotations || {};
    if (!Array.isArray(index.manifests) || index.manifests.length !== 1 ||
        !descriptor?.digest?.startsWith('sha256:') ||
        ['org.opencontainers.image.ref.name', 'io.containerd.image.name'].some(key =>
          annotations[key] && !allowed.includes(annotations[key]))) {
      throw new Error('Builder archive contains an unexpected OCI image reference.');
    }
    const manifestBlob = `blobs/sha256/${descriptor.digest.slice('sha256:'.length)}`;
    if (!hashes.has(manifestBlob) || hashes.get(manifestBlob) !== descriptor.digest.slice('sha256:'.length)) {
      throw new Error('Builder archive OCI index digest verification failed.');
    }
  }
}

function createBuildExecutor(runtime, env = process.env, dependencies = {}) {
  const config = validateExecutionConfig(env);
  const remote = config.mode === 'isolated'
    ? (dependencies.createDockerClient || createDockerClient)({
      DOCKER_HOST: config.address,
      DOCKER_TLS_VERIFY: '1',
      DOCKER_CERT_PATH: config.certPath,
    })
    : runtime;

  return {
    mode: config.mode,
    async build(context, options, onProgress) {
      const signal = AbortSignal.timeout(BUILD_TIMEOUT);
      const remoteTag = config.mode === 'isolated' ? `cloudscale-builder:${randomUUID()}` : options.t;
      let directory;
      let introducedRuntimeTag = false;
      try {
        if (config.mode === 'isolated') {
          const [buildHost, runtimeHost] = await Promise.all([remote.info(), runtime.info()]);
          if (!buildHost.ID || !runtimeHost.ID || buildHost.ID === runtimeHost.ID) {
            throw new Error('Builder and runtime must report separate Docker daemon identities.');
          }
        }
        const stream = await remote.buildImage(context, {
          ...options, t: remoteTag, rm: true, forcerm: true, abortSignal: signal,
          ...(config.mode === 'isolated' && { nocache: true, memory: 1024 * 1024 * 1024, memswap: 1024 * 1024 * 1024, cpuquota: 100000, cpuperiod: 100000 }),
        });
        await followBuild(remote.modem, stream, onProgress, signal);
        if (config.mode === 'trusted-local') return;
        const image = remote.getImage(remoteTag);
        const info = await image.inspect();
        if (!/^sha256:[a-f0-9]{64}$/.test(info.Id)) throw new Error('Builder returned an invalid image identity.');
        if (info.Config?.Volumes && Object.keys(info.Config.Volumes).length) {
          throw new Error('Images declaring implicit writable volumes are forbidden in isolated execution.');
        }
        directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cloudscale-artifact-'));
        const file = path.join(directory, 'image.tar');
        let length = 0;
        const bounded = new Transform({
          transform(chunk, encoding, callback) {
            length += chunk.length;
            callback(length > MAX_ARTIFACT ? new Error('Builder image exceeds transfer limit.') : null, chunk);
          },
        });
        const archive = await image.get();
        await pipeline(archive, bounded, fs.createWriteStream(file, { flags: 'wx', mode: 0o600 }), { signal });
        await validateArchive(file, remoteTag, info.Id);
        // Loading an image can create the transfer tag before the final stream
        // reports success. Always remove this unique tag, including failures.
        introducedRuntimeTag = true;
        const loadStream = fs.createReadStream(file);
        try {
          const load = await runtime.loadImage(loadStream, { abortSignal: signal });
          await followBuild(runtime.modem, load, () => {}, signal);
        } finally {
          loadStream.destroy();
        }
        const imported = runtime.getImage(remoteTag);
        const importedInfo = await imported.inspect();
        if (importedInfo.Id !== info.Id) throw new Error('Imported image identity mismatch.');
        if (importedInfo.Config?.Volumes && Object.keys(importedInfo.Config.Volumes).length) {
          throw new Error('Imported image declares forbidden implicit writable volumes.');
        }
        const split = options.t.lastIndexOf(':');
        await imported.tag({ repo: options.t.slice(0, split), tag: options.t.slice(split + 1), abortSignal: signal });
      } finally {
        if (introducedRuntimeTag) await runtime.getImage(remoteTag).remove({ abortSignal: AbortSignal.timeout(15_000) }).catch(() => {});
        if (config.mode === 'isolated') await remote.getImage(remoteTag).remove({ abortSignal: AbortSignal.timeout(15_000) }).catch(() => {});
        if (directory) await fs.promises.rm(directory, { recursive: true, force: true });
      }
    },
  };
}

module.exports = { createBuildExecutor, validateExecutionConfig, validateArchive };
