const { createDecipheriv, scrypt } = require('node:crypto');
const deriveKey = require('node:util').promisify(scrypt);

async function decryptEnvRecord(serialized, password, cache = {}) {
  const parsed = JSON.parse(serialized);
  let key;
  if (parsed.v === 2 && typeof parsed.salt === 'string' && parsed.salt.length > 0) {
    key = await deriveKey(password, Buffer.from(parsed.salt, 'base64'), 32);
  } else {
    cache.v1Key ||= await deriveKey(password, 'cloudscale-salt-v1', 32);
    key = cache.v1Key;
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(parsed.data, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

module.exports = { decryptEnvRecord };
