const { readFileSync } = require('node:fs');

let cachedPasswordFile;
let cachedPassword;

// Mounted secrets are intentionally loaded once per process. Rotate by restarting
// the application clients and the Redis service together.
function redisPassword(env = process.env) {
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

module.exports = { redisPassword, redisConnectionOptions };
