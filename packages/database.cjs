const { existsSync, readFileSync, mkdtempSync, writeFileSync } = require('node:fs');
const { X509Certificate, createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const certificates = new Map();

function databaseCa(env = process.env) {
  const inline = env.DATABASE_SSL_CA?.trim();
  const file = env.DATABASE_SSL_CA_FILE?.trim();
  if (inline && file) throw new Error('Configure either DATABASE_SSL_CA or DATABASE_SSL_CA_FILE, not both.');
  if (!inline && !file) return undefined;
  try {
    const pem = file ? readFileSync(file, 'utf8').trim() : inline.replace(/\\r\\n|\\n/g, '\n');
    const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
    if (!blocks || blocks.join('\n').replace(/\s/g, '') !== pem.replace(/\s/g, '')) throw new Error();
    for (const block of blocks) new X509Certificate(block);
    return blocks.join('\n');
  } catch {
    throw new Error('Invalid DATABASE_SSL_CA certificate configuration.');
  }
}

function isDatabaseTlsRequired(url, env = process.env) {
  const modes = url.searchParams.getAll('sslmode').map((value) => value.trim().toLowerCase());
  if (modes.length > 1) throw new Error('Duplicate sslmode parameter in DATABASE_URL is forbidden.');
  return env.DATABASE_SSL_REQUIRED === '1' ||
    (modes.length === 1 && ['require', 'verify-ca', 'verify-full'].includes(modes[0]));
}

function prismaConnectionOptions(env = process.env) {
  const raw = env.DATABASE_URL;
  const ca = databaseCa(env);
  if (!raw) {
    if (ca || env.DATABASE_SSL_REQUIRED === '1') throw new Error('DATABASE_URL is required for database TLS.');
    return {};
  }
  let url;
  try { url = new URL(raw); } catch { throw new Error('Invalid DATABASE_URL format.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Invalid DATABASE_URL protocol.');
  const tlsRequired = Boolean(ca) || isDatabaseTlsRequired(url, env);
  if (!tlsRequired) return {};
  if (!ca) throw new Error('DATABASE_SSL_CA or DATABASE_SSL_CA_FILE is required for database TLS.');
  // Prisma's native engine reads a CA from a file. Use an absolute, private
  // runtime path and cache it for the lifetime of this process.
  const digest = createHash('sha256').update(ca).digest('hex');
  let file = certificates.get(digest);
  if (!file || !existsSync(file)) {
    file = join(mkdtempSync(join(tmpdir(), 'cloudscale-db-ca-')), 'ca.pem');
    writeFileSync(file, ca, { mode: 0o600, flag: 'wx' });
    certificates.set(digest, file);
  }
  url.searchParams.set('sslmode', 'require');
  url.searchParams.set('sslaccept', 'strict');
  url.searchParams.set('sslcert', file);
  return { datasourceUrl: url.toString() };
}

module.exports = { databaseCa, isDatabaseTlsRequired, prismaConnectionOptions };
