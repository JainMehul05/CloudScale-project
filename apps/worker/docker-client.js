const fs = require('node:fs');
const path = require('node:path');
const Docker = require('dockerode');
const { isIPv4 } = require('node:net');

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
    connectionTimeout: 15_000,
    timeout: 120_000,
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

function isolatedRuntimeConfig(env) {
  let endpoint;
  try {
    endpoint = new URL(env.CLOUDSCALE_RUNTIME_DOCKER_HOST);
  } catch {
    throw new Error('An explicit isolated runtime Docker HTTPS endpoint is required.');
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.pathname !== '/' || endpoint.search || endpoint.hash) {
    throw new Error('Isolated runtime Docker must use an HTTPS endpoint without embedded credentials.');
  }
  if (!env.CLOUDSCALE_RUNTIME_DOCKER_CERT_PATH) {
    throw new Error('Isolated runtime Docker mutual TLS credentials are required.');
  }
  return {
    DOCKER_HOST: endpoint.href,
    DOCKER_TLS_VERIFY: '1',
    DOCKER_CERT_PATH: env.CLOUDSCALE_RUNTIME_DOCKER_CERT_PATH,
  };
}

function createRuntimeDockerClient(env = process.env) {
  if (env.CLOUDSCALE_EXECUTION_MODE === 'isolated') {
    if (env.DOCKER_HOST) throw new Error('Isolated execution must not inherit DOCKER_HOST.');
    return createDockerClient(isolatedRuntimeConfig(env));
  }
  return createDockerClient(env);
}

// A stopped telemetry collector can leave the worker's resolver busy. On a
// timed-out probe in trusted-local mode, use only the fresh Docker-assigned
// private address for this exact container on the configured workload network.
// Never probe RFC 1918 addresses from an isolated remote daemon.
function healthProbeHost(inspect, network, timedOut, allowPrivateFallback = true) {
  const address = inspect.NetworkSettings?.Networks?.[network]?.IPAddress;
  if (allowPrivateFallback && timedOut && isIPv4(address) && /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(address)) {
    return address;
  }
  return inspect.Name.slice(1);
}

module.exports = { createDockerClient, createRuntimeDockerClient, isolatedRuntimeConfig, healthProbeHost, DEFAULT_DOCKER_HOST };
