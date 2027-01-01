const { readFileSync } = require('node:fs');
const { isIP } = require('node:net');

const LEGACY_KEYS = ['REDIS_HOST', 'REDIS_PORT', 'REDIS_PASSWORD', 'REDIS_PASSWORD_FILE'];
const QUEUE_PREFIX_PATTERN = /^[a-zA-Z0-9_-]{1,32}$/;

let cachedPasswordFile;
let cachedPassword;

function hasRedisUrl(env) {
  return env.REDIS_URL !== undefined && env.REDIS_URL !== '';
}

function assertNoRedisUrlConflict(env) {
  if (LEGACY_KEYS.some((key) => Boolean(env[key]))) {
    throw new Error('Configure either REDIS_URL or REDIS_HOST/REDIS_PORT/REDIS_PASSWORD/REDIS_PASSWORD_FILE, not both.');
  }
}

function decodeCredential(value) {
  if (!value) return undefined;
  let decoded;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    throw new Error('REDIS_URL credentials are not validly URL-encoded.');
  }
  if (/[\r\n\0]/.test(decoded)) {
    throw new Error('REDIS_URL credentials must be a single line.');
  }
  return decoded || undefined;
}

function parseRedisUrl(env) {
  assertNoRedisUrlConflict(env);
  const rawUrl = env.REDIS_URL;
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || /[\s\\\0]/.test(rawUrl)) {
    throw new Error('REDIS_URL must be a valid redis:// or rediss:// URL.');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('REDIS_URL must be a valid redis:// or rediss:// URL.');
  }
  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
    throw new Error('REDIS_URL must use the redis:// or rediss:// protocol.');
  }
  if (parsed.search || parsed.hash || rawUrl.includes('?') || rawUrl.includes('#')) {
    throw new Error('REDIS_URL must not include query parameters or fragments.');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!host) {
    throw new Error('REDIS_URL must include a hostname.');
  }
  const port = parsed.port ? Number(parsed.port) : 6379;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('REDIS_URL port must be a valid TCP port.');
  }
  let db;
  if (parsed.pathname && parsed.pathname !== '/') {
    if (!/^\/(0|[1-9]\d*)$/.test(parsed.pathname)) {
      throw new Error('REDIS_URL database index must be a non-negative integer.');
    }
    const index = Number(parsed.pathname.slice(1));
    if (!Number.isSafeInteger(index)) {
      throw new Error('REDIS_URL database index must be a non-negative integer.');
    }
    if (index > 0) db = index;
  }
  const username = decodeCredential(parsed.username);
  const password = decodeCredential(parsed.password);
  const useTls = parsed.protocol === 'rediss:';
  return {
    host,
    port,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
    ...(db !== undefined ? { db } : {}),
    ...(useTls ? { tls: { rejectUnauthorized: true, ...(isIP(host) ? {} : { servername: host }) } } : {}),
  };
}

// Mounted secrets are intentionally loaded once per process. Rotate by restarting
// the application clients and the Redis service together.
function redisPassword(env = process.env) {
  if (hasRedisUrl(env)) return parseRedisUrl(env).password;
  const file = env.REDIS_PASSWORD_FILE;
  const direct = env.REDIS_PASSWORD;
  if (file && direct) throw new Error('Configure either REDIS_PASSWORD_FILE or REDIS_PASSWORD, not both.');
  let password = direct || undefined;
  if (file) {
    if (env === process.env && cachedPasswordFile === file) return cachedPassword;
    try {
      password = readFileSync(file, 'utf8').replace(/\n+$/, '').replace(/\r$/, '');
    } catch {
      throw new Error('Configured Redis password file could not be read.');
    }
    if (!password) throw new Error('Configured Redis password file is empty.');
  }
  if (password && /[\r\n\0]/.test(password)) throw new Error('Redis password must be a single line.');
  if (env === process.env && file) {
    cachedPasswordFile = file;
    cachedPassword = password;
  }
  return password;
}

function redisConnectionOptions(env = process.env) {
  if (hasRedisUrl(env)) {
    const options = parseRedisUrl(env);
    if (env.CLOUDSCALE_REDIS_AUTH_REQUIRED === '1' && !options.password) {
      throw new Error('Configure a Redis password for this runtime.');
    }
    return options;
  }
  const port = Number(env.REDIS_PORT || 6379);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('REDIS_PORT must be a valid TCP port.');
  const password = redisPassword(env);
  if (env.CLOUDSCALE_REDIS_AUTH_REQUIRED === '1' && !password) throw new Error('Configure a Redis password for this runtime.');
  return {
    host: env.REDIS_HOST || 'localhost',
    port,
    ...(password ? { password } : {}),
  };
}

function redisQueuePrefix(env = process.env) {
  const raw = env.CLOUDSCALE_QUEUE_PREFIX;
  if (raw === undefined || raw === '') return 'bull';
  if (typeof raw !== 'string' || !QUEUE_PREFIX_PATTERN.test(raw)) {
    throw new Error('CLOUDSCALE_QUEUE_PREFIX must be 1-32 alphanumeric, hyphen, or underscore characters.');
  }
  return raw;
}

module.exports = { redisPassword, redisConnectionOptions, redisQueuePrefix };
