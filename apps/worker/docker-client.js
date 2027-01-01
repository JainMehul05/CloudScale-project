const fs = require('node:fs');
const path = require('node:path');
const Docker = require('dockerode');
const { isIPv4, isIPv6 } = require('node:net');
const dns = require('node:dns');
const https = require('node:https');

const DEFAULT_DOCKER_HOST = 'unix:///var/run/docker.sock';

function createDockerClient(env = process.env, isolated = false) {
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
    if (isolated) {
      options.rejectUnauthorized = true;
      options.agent = new https.Agent({ lookup: guardedLookup, rejectUnauthorized: true });
    }
  }

  return new Docker(options);
}

function isLoopbackOrLinkLocalHost(rawHost) {
  const host = String(rawHost || '').toLowerCase().replace(/\.+$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host === 'host.docker.internal') return true;
  if (isIPv4(host)) return /^0\./.test(host) || /^127\./.test(host) || /^169\.254\./.test(host);
  const unwrapped = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (!isIPv6(unwrapped)) return unwrapped.includes(':');
  const parts = unwrapped.split('::');
  if (parts.length > 2) return true;
  const expand = (segment) => (segment ? segment.split(':') : []);
  const left = expand(parts[0]);
  const right = parts.length === 2 ? expand(parts[1]) : [];
  if (right.length && right[right.length - 1].includes('.')) {
    const rawOctets = right.pop().split('.');
    if (rawOctets.length !== 4 || rawOctets.some(part => !/^\d+$/.test(part))) return true;
    const octets = rawOctets.map(Number);
    if (octets.some(o => !Number.isInteger(o) || o < 0 || o > 255)) return true;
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
  // Deprecated IPv4-compatible, IPv4-translated (RFC 2765), and NAT64 translation
  // prefixes can hide a local IPv4 destination. Dedicated Docker endpoints must use direct addresses.
  if (allZeroPrefix6 ||
      (groups.slice(0, 4).every(g => g === 0) && groups[4] === 0xffff && groups[5] === 0) ||
      (groups[0] === 0x64 && groups[1] === 0xff9b)) return true;
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  if (groups.slice(0, 5).every(g => g === 0) && groups[5] === 0xffff) {
    const a = groups[6] >> 8;
    const b = groups[6] & 0xff;
    return a === 0 || a === 127 || (a === 169 && b === 254);
  }
  return false;
}

function guardedLookup(host, options, callback, lookup = dns.lookup) {
  // Validate the exact addresses returned to the socket, avoiding a separate
  // preflight resolution that could race a later DNS lookup.
  const opts = typeof options === 'number' ? { family: options } : (options || {});
  lookup(host, { ...opts, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!Array.isArray(addresses) || !addresses.length || addresses.some(entry => isLoopbackOrLinkLocalHost(entry.address))) {
      return callback(new Error('Isolated Docker DNS resolved to a forbidden address.'));
    }
    if (opts.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

function isolatedRuntimeConfig(env) {
  let endpoint;
  try {
    endpoint = new URL(env.CLOUDSCALE_RUNTIME_DOCKER_HOST);
  } catch {
    throw new Error('An explicit isolated runtime Docker HTTPS endpoint is required.');
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.pathname !== '/' || endpoint.search || endpoint.hash ||
      isLoopbackOrLinkLocalHost(endpoint.hostname)) {
    throw new Error('Isolated runtime Docker must use a dedicated non-local HTTPS endpoint without embedded credentials.');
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
    return createDockerClient(isolatedRuntimeConfig(env), true);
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

module.exports = { createDockerClient, createRuntimeDockerClient, isolatedRuntimeConfig, isLoopbackOrLinkLocalHost, guardedLookup, healthProbeHost, DEFAULT_DOCKER_HOST };
