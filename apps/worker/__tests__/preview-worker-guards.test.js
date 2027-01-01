import { describe, expect, it } from 'vitest';
import { rootCertificates } from 'node:tls';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  APPROVED_PREVIEW_PROJECT_REF,
  validateHostedTarget,
  buildDisposableAlterRoleSql,
} = require('../../../scripts/Test-PreviewWorker.cjs');

const validEnv = {
  DATABASE_URL: `postgresql://cs_probe_439ca093.${APPROVED_PREVIEW_PROJECT_REF}:fixture@aws-2-us-east-1.pooler.supabase.com:5432/postgres?schema=cs_probe_439ca093`,
  DATABASE_SSL_CA: rootCertificates[0].trim(),
  REDIS_URL: 'rediss://default:fixture@example.upstash.io:6379',
  CLOUDSCALE_CONFIRMED_PREVIEW_PROJECT: APPROVED_PREVIEW_PROJECT_REF,
};

describe('hosted Preview worker target guards', () => {
  it('accepts only the confirmed isolated disposable Preview schema and strict TLS', () => {
    const result = validateHostedTarget(validEnv);
    expect(result.schema).toBe('cs_probe_439ca093');
    expect(result.redis.tls).toEqual({ rejectUnauthorized: true, servername: 'example.upstash.io' });
  });

  it('rejects Production targets, unconfirmed projects, forbidden roles, duplicate schemas, wrong ports, and weak Redis/TLS', () => {
    const cases = [
      [{ ...validEnv, CLOUDSCALE_CONFIRMED_PREVIEW_PROJECT: '' }, /CLOUDSCALE_CONFIRMED_PREVIEW_PROJECT/],
      [{ ...validEnv, CLOUDSCALE_CONFIRMED_PREVIEW_PROJECT: 'blzwrffdblrodazempwy' }, /CLOUDSCALE_CONFIRMED_PREVIEW_PROJECT/],
      [{ ...validEnv, CLOUDSCALE_ALLOW_PRODUCTION_DB: '1' }, /Production/],
      [{ ...validEnv, DATABASE_URL: `postgresql://cs_probe_439ca093.${APPROVED_PREVIEW_PROJECT_REF}:fixture@prod.pooler.supabase.com:5432/postgres?schema=cs_probe_439ca093` }, /Production/],
      [{ ...validEnv, DATABASE_URL: `postgresql://cs_preview.${APPROVED_PREVIEW_PROJECT_REF}:fixture@aws-2-us-east-1.pooler.supabase.com:5432/postgres?schema=cs_preview` }, /cs_probe_/],
      [{ ...validEnv, DATABASE_URL: `postgresql://postgres.${APPROVED_PREVIEW_PROJECT_REF}:fixture@aws-2-us-east-1.pooler.supabase.com:5432/postgres?schema=public` }, /cs_probe_/],
      [{ ...validEnv, DATABASE_URL: `postgresql://cs_probe_439ca093.${APPROVED_PREVIEW_PROJECT_REF}:fixture@aws-2-us-east-1.pooler.supabase.com:5432/postgres?schema=cs_probe_439ca093&schema=cs_preview` }, /cs_probe_/],
      [{ ...validEnv, DATABASE_URL: `postgresql://cs_probe_439ca093.${APPROVED_PREVIEW_PROJECT_REF}:fixture@aws-2-us-east-1.pooler.supabase.com:6543/postgres?schema=cs_probe_439ca093` }, /port 5432/],
      [{ ...validEnv, DATABASE_URL: `postgresql://cs_probe_439ca093.otherref:fixture@aws-2-us-east-1.pooler.supabase.com:5432/postgres?schema=cs_probe_439ca093` }, /designated Preview/],
      [{ ...validEnv, DATABASE_SSL_CA: '' }, /Strict Preview TLS/],
      [{ ...validEnv, REDIS_URL: 'rediss://default_ro:fixture@example.upstash.io:6379' }, /Strict Preview TLS/],
      [{ ...validEnv, REDIS_URL: 'redis://default:fixture@example.upstash.io:6379' }, /Strict Preview TLS/],
      [{ ...validEnv, REDIS_URL: 'rediss://default:fixture@other.redis.invalid:6379' }, /Strict Preview TLS/],
    ];
    for (const [env, pattern] of cases) {
      expect(() => validateHostedTarget(env)).toThrow(pattern);
    }
  });

  it('generates constant UTC VALID UNTIL SQL and rejects shared or non-disposable roles', () => {
    const pw = 'a'.repeat(48);
    const fixed = new Date('2027-01-01T18:30:00.456Z');
    const sql = buildDisposableAlterRoleSql('cs_probe_439ca093', fixed, pw);
    expect(sql).toBe(`ALTER ROLE cs_probe_439ca093 WITH LOGIN PASSWORD '${pw}' VALID UNTIL '2027-01-01T18:30:00Z';`);
    expect(sql).not.toMatch(/now\(\)|interval/i);
    for (const badRole of ['postgres', 'cs_preview', 'public', 'supabase_admin', 'service_role', 'cs_probe_INVALID']) {
      expect(() => buildDisposableAlterRoleSql(badRole, fixed, pw)).toThrow(/non-disposable/);
    }
    expect(() => buildDisposableAlterRoleSql('cs_probe_439ca093', fixed, 'short')).toThrow(/48-character/);
  });
});
