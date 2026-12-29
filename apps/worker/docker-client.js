const fs = require('node:fs');
const path = require('node:path');
const Docker = require('dockerode');

const DEFAULT_DOCKER_HOST = 'unix:///var/run/docker.sock';

function createDockerClient(env = process.env) {
  const rawHost = (env.DOCKER_HOST || DEFAULT_DOCKER_HOST).trim();
  if (rawHost.startsWith('unix://')) {
    return new Docker({ socketPath: rawHost.slice('unix://'.length) });
  }
  if (!rawHost.includes('://')) {
    return new Docker({ socketPath: rawHost });
  }

  let parsed;
  try {
    parsed = new URL(rawHost);
  } catch {
    throw new Error('DOCKER_HOST is not a valid URI.');
  }

  if (parsed.protocol !== 'tcp:' && parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Unsupported DOCKER_HOST protocol: ${parsed.protocol}`);
  }

  const tlsRequested = parsed.protocol === 'https:' || env.DOCKER_TLS_VERIFY === '1';
  if (!tlsRequested) {
    throw new Error('Insecure remote DOCKER_HOST (tcp:// or http:// without TLS) is forbidden. Use unix:// locally or https:// with DOCKER_CERT_PATH.');
  }
  const options = {
    protocol: 'https',
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 2376,
  };

  if (tlsRequested) {
    const certPath = env.DOCKER_CERT_PATH;
    if (!certPath) {
      throw new Error('DOCKER_CERT_PATH is required when DOCKER_HOST uses TLS (https:// or DOCKER_TLS_VERIFY=1).');
    }
    options.ca = fs.readFileSync(path.join(certPath, 'ca.pem'));
    options.cert = fs.readFileSync(path.join(certPath, 'cert.pem'));
    options.key = fs.readFileSync(path.join(certPath, 'key.pem'));
  }

  return new Docker(options);
}

module.exports = { createDockerClient, DEFAULT_DOCKER_HOST };
