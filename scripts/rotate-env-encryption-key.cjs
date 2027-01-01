#!/usr/bin/env node
'use strict';

/**
 * Controlled ENV_ENCRYPTION_KEY rotation tool for CloudScale EnvironmentVariable rows.
 *
 * Defaults to a read-only dry-run (BEGIN ... ROLLBACK). Pass --apply to commit
 * re-encrypted v2 payloads in a single locked transaction, optionally saving a
 * rollback snapshot with --rollback-file <path>. Pass --rollback <path> to restore.
 * Note: On Windows, mode 0o600 does not restrict NTFS ACLs (store snapshots in a
 * user-restricted folder and remove after verification; a snapshot written before
 * a failed COMMIT remains on disk).
 *
 * Secrets are read ONLY from environment variables (never CLI flags or logs):
 *   DATABASE_URL            PostgreSQL connection URI (supports ?schema=<name>)
 *   OLD_ENV_ENCRYPTION_KEY  Current key (required for dry-run / --apply; verifies --rollback)
 *   NEW_ENV_ENCRYPTION_KEY  Replacement key (>= 32 chars, != OLD; required for dry-run / --apply)
 *   DATABASE_SSL_CA         Optional inline PEM CA certificate (enforces verify-full TLS)
 *   DATABASE_SSL_CA_FILE    Optional path to PEM CA certificate (enforces verify-full TLS)
 */

const fs = require('node:fs');
const { isIP } = require('node:net');
const { createCipheriv, randomBytes, scrypt } = require('node:crypto');
const { promisify } = require('node:util');
const { Client } = require('pg');
const { decryptEnvRecord } = require('../apps/worker/env-crypto');

const scryptAsync = promisify(scrypt);
const SCHEMA_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;
const MIN_KEY_LENGTH = 32;

function parseArgs(argv) {
  let mode = 'dry-run';
  let rollbackFile;
  let restorePath;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') {
      if (mode === 'rollback') throw new Error('Cannot combine --apply and --rollback.');
      mode = 'apply';
    } else if (arg === '--rollback-file') {
      if (rollbackFile) throw new Error('--rollback-file cannot be specified more than once.');
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error('--rollback-file requires a file path.');
      rollbackFile = value;
    } else if (arg === '--rollback') {
      if (mode === 'apply') throw new Error('Cannot combine --apply and --rollback.');
      if (restorePath) throw new Error('--rollback cannot be specified more than once.');
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error('--rollback requires a backup file path.');
      mode = 'rollback';
      restorePath = value;
    } else {
      throw new Error('Unsupported argument.');
    }
  }

  if (mode !== 'apply' && rollbackFile) {
    throw new Error('--rollback-file can only be used with --apply.');
  }

  return { mode, rollbackFile, restorePath };
}

function resolveSslCa(env) {
  if (env.DATABASE_SSL_CA && env.DATABASE_SSL_CA_FILE) {
    throw new Error('Configure either DATABASE_SSL_CA or DATABASE_SSL_CA_FILE, not both.');
  }
  if (env.DATABASE_SSL_CA) {
    const pem = env.DATABASE_SSL_CA.replace(/\\n/g, '\n').trim();
    if (!pem) throw new Error('DATABASE_SSL_CA is empty.');
    return pem;
  }
  if (env.DATABASE_SSL_CA_FILE) {
    try {
      const pem = fs.readFileSync(env.DATABASE_SSL_CA_FILE, 'utf8').trim();
      if (!pem) throw new Error('empty');
      return pem;
    } catch {
      throw new Error('DATABASE_SSL_CA_FILE could not be read.');
    }
  }
  return undefined;
}

function buildPgConfig(env) {
  const rawUrl = env.DATABASE_URL;
  if (!rawUrl) throw new Error('DATABASE_URL is required.');

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('DATABASE_URL is not a valid PostgreSQL URI.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must use postgres:// or postgresql://.');
  }

  const schema = parsed.searchParams.get('schema') || 'public';
  if (!SCHEMA_PATTERN.test(schema)) {
    throw new Error('DATABASE_URL schema parameter is invalid.');
  }

  const ca = resolveSslCa(env);
  if (!ca) {
    return { clientConfig: { connectionString: rawUrl }, schema };
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!host) throw new Error('DATABASE_URL must include a hostname.');
  const port = parsed.port ? Number(parsed.port) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DATABASE_URL port is invalid.');
  }
  let user;
  let password;
  let database;
  try {
    user = parsed.username ? decodeURIComponent(parsed.username) : undefined;
    password = parsed.password ? decodeURIComponent(parsed.password) : undefined;
    database = parsed.pathname.length > 1 ? decodeURIComponent(parsed.pathname.slice(1)) : undefined;
  } catch {
    throw new Error('DATABASE_URL credentials or database name are not validly URL-encoded.');
  }

  return {
    schema,
    clientConfig: {
      host,
      port,
      ...(user ? { user } : {}),
      ...(password ? { password } : {}),
      ...(database ? { database } : {}),
      ssl: {
        rejectUnauthorized: true,
        ca,
        ...(isIP(host) ? {} : { servername: host }),
      },
    },
  };
}

function validateRotationKeys(env, mode) {
  const oldKey = env.OLD_ENV_ENCRYPTION_KEY;
  const newKey = env.NEW_ENV_ENCRYPTION_KEY;
  if (mode === 'rollback') {
    return { oldKey: oldKey || undefined, newKey: undefined };
  }
  if (!oldKey) throw new Error('OLD_ENV_ENCRYPTION_KEY is required.');
  if (!newKey) throw new Error('NEW_ENV_ENCRYPTION_KEY is required.');
  if (!newKey.trim() || newKey.length < MIN_KEY_LENGTH) {
    throw new Error(`NEW_ENV_ENCRYPTION_KEY must be at least ${MIN_KEY_LENGTH} characters.`);
  }
  if (oldKey === newKey) {
    throw new Error('NEW_ENV_ENCRYPTION_KEY must differ from OLD_ENV_ENCRYPTION_KEY.');
  }
  return { oldKey, newKey };
}

async function encryptV2(plaintext, password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 2,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: data.toString('base64'),
  });
}

function isV2Payload(serialized) {
  const parsed = JSON.parse(serialized);
  return parsed && parsed.v === 2 && typeof parsed.salt === 'string' && parsed.salt.length > 0;
}

function writeRollbackSnapshot(filePath, rows) {
  const snapshot = {
    version: 1,
    createdAt: new Date().toISOString(),
    rows: rows.map((row) => ({ id: row.id, valueEncrypted: row.valueEncrypted })),
  };
  fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
}

function loadRollbackSnapshot(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.size > 64 * 1024 * 1024) {
    throw new Error('Rollback snapshot exceeds the 64 MiB limit.');
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.rows)) {
    throw new Error('Rollback snapshot format is invalid.');
  }
  const seen = new Set();
  for (const row of parsed.rows) {
    if (!row || typeof row.id !== 'string' || !row.id || typeof row.valueEncrypted !== 'string' || !row.valueEncrypted) {
      throw new Error('Rollback snapshot contains a malformed row entry.');
    }
    let envelope;
    try {
      envelope = JSON.parse(row.valueEncrypted);
    } catch {
      throw new Error('Rollback snapshot contains invalid encrypted payload JSON.');
    }
    if (!envelope || typeof envelope !== 'object' ||
        typeof envelope.iv !== 'string' || typeof envelope.tag !== 'string' || typeof envelope.data !== 'string') {
      throw new Error('Rollback snapshot contains an invalid encrypted envelope.');
    }
    if (seen.has(row.id)) {
      throw new Error('Rollback snapshot contains duplicate row IDs.');
    }
    seen.add(row.id);
  }
  return parsed.rows;
}

async function runRotation(env = process.env, argv = process.argv.slice(2)) {
  const { mode, rollbackFile, restorePath } = parseArgs(argv);
  const { oldKey, newKey } = validateRotationKeys(env, mode);
  const { clientConfig, schema } = buildPgConfig(env);
  const backupRows = mode === 'rollback' ? loadRollbackSnapshot(restorePath) : null;

  const client = new Client({
    ...clientConfig,
    connectionTimeoutMillis: 10_000,
    query_timeout: 30_000,
  });
  client.on('error', () => undefined);

  await client.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;
    await client.query(`SET LOCAL search_path = "${schema}"`);
    await client.query('LOCK TABLE "EnvironmentVariable" IN SHARE ROW EXCLUSIVE MODE');

    if (mode === 'rollback') {
      const current = await client.query('SELECT id FROM "EnvironmentVariable" ORDER BY id');
      const currentIds = new Set(current.rows.map((row) => row.id));
      if (currentIds.size !== backupRows.length || backupRows.some((row) => !currentIds.has(row.id))) {
        throw new Error('Rollback snapshot row IDs do not match current EnvironmentVariable rows.');
      }
      const keyCache = {};
      for (const row of backupRows) {
        if (oldKey) {
          try {
            await decryptEnvRecord(row.valueEncrypted, oldKey, keyCache);
          } catch {
            throw new Error(`Rollback verification failed with OLD_ENV_ENCRYPTION_KEY for row ${row.id}.`);
          }
        }
        const result = await client.query(
          'UPDATE "EnvironmentVariable" SET "valueEncrypted" = $1, "updatedAt" = NOW() WHERE id = $2',
          [row.valueEncrypted, row.id]
        );
        if (result.rowCount !== 1) {
          throw new Error(`Failed to restore row ${row.id}.`);
        }
      }
      await client.query('COMMIT');
      inTransaction = false;
      return { mode: 'rollback', restored: backupRows.length, verifiedWithOldKey: Boolean(oldKey), committed: true };
    }

    const { rows } = await client.query('SELECT id, "valueEncrypted" FROM "EnvironmentVariable" ORDER BY id');
    const oldCache = {};
    const rotated = [];
    let v1Count = 0;
    let v2Count = 0;

    for (const row of rows) {
      let plaintext;
      let isV2;
      try {
        isV2 = isV2Payload(row.valueEncrypted);
        plaintext = await decryptEnvRecord(row.valueEncrypted, oldKey, oldCache);
      } catch {
        throw new Error(`Failed to decrypt row ${row.id} with OLD_ENV_ENCRYPTION_KEY.`);
      }
      if (isV2) v2Count += 1;
      else v1Count += 1;

      const nextEncrypted = await encryptV2(plaintext, newKey);
      const checkPlaintext = await decryptEnvRecord(nextEncrypted, newKey, {});
      if (checkPlaintext !== plaintext) {
        throw new Error(`Round-trip verification failed for row ${row.id}.`);
      }
      rotated.push({ id: row.id, valueEncrypted: nextEncrypted, expected: plaintext });
    }

    if (mode === 'dry-run') {
      await client.query('ROLLBACK');
      inTransaction = false;
      return { mode: 'dry-run', total: rows.length, v1Count, v2Count, verified: true, committed: false };
    }

    if (rollbackFile) {
      writeRollbackSnapshot(rollbackFile, rows);
    }

    for (const item of rotated) {
      const result = await client.query(
        'UPDATE "EnvironmentVariable" SET "valueEncrypted" = $1, "updatedAt" = NOW() WHERE id = $2',
        [item.valueEncrypted, item.id]
      );
      if (result.rowCount !== 1) {
        throw new Error(`Failed to update row ${item.id}.`);
      }
    }

    const verifyRows = await client.query('SELECT id, "valueEncrypted" FROM "EnvironmentVariable" ORDER BY id');
    if (verifyRows.rows.length !== rotated.length) {
      throw new Error('Post-update row count mismatch.');
    }
    const expectedMap = new Map(rotated.map((item) => [item.id, item.expected]));
    for (const row of verifyRows.rows) {
      const expected = expectedMap.get(row.id);
      if (expected === undefined) throw new Error(`Unexpected row ${row.id} after update.`);
      const actual = await decryptEnvRecord(row.valueEncrypted, newKey, {});
      if (actual !== expected) {
        throw new Error(`Post-update verification failed for row ${row.id}.`);
      }
    }

    await client.query('COMMIT');
    inTransaction = false;
    return {
      mode: 'apply',
      total: rows.length,
      v1Count,
      v2Count,
      verified: true,
      rollbackFileWritten: Boolean(rollbackFile),
      committed: true,
    };
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    throw error;
  } finally {
    await client.end().catch(() => undefined);
  }
}

if (require.main === module) {
  runRotation()
    .then((summary) => {
      console.log(JSON.stringify(summary));
    })
    .catch((error) => {
      const message = error instanceof Error ? error.message : 'Rotation failed.';
      // Never print raw driver error payloads that could contain URIs or row values.
      const safe = /^(Cannot combine|--rollback|Unsupported argument|Configure either|DATABASE_URL|OLD_ENV_ENCRYPTION_KEY|NEW_ENV_ENCRYPTION_KEY|Rollback |Failed to |Round-trip |Post-update |Unexpected row)/.test(message)
        ? message
        : 'Rotation failed (database or I/O error).';
      console.error(JSON.stringify({ ok: false, error: safe }));
      process.exit(1);
    });
}

module.exports = { runRotation, parseArgs, buildPgConfig, encryptV2 };
