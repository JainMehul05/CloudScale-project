import { createCipheriv, randomBytes, scryptSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptEnvRecord } from '../env-crypto.js';
import { purgeExpiredRecords } from '../cleanup-records.js';
import { startWorkerMetrics } from '../worker-metrics.js';
import telemetry from '../../../packages/observability.cjs';

afterEach(() => vi.unstubAllEnvs());

describe('worker env crypto v2 + legacy v1 compatibility', () => {
  const secretKey = 'test-master-encryption-key-32-chars-minimum';
  it('decrypts v2 per-record salt payloads and legacy v1 payloads', async () => {
    const salt = randomBytes(16);
    const v2Key = scryptSync(secretKey, salt, 32);
    const iv2 = randomBytes(12);
    const c2 = createCipheriv('aes-256-gcm', v2Key, iv2);
    const d2 = Buffer.concat([c2.update('value-v2', 'utf8'), c2.final()]);
    const v2Payload = JSON.stringify({
      v: 2, salt: salt.toString('base64'), iv: iv2.toString('base64'), tag: c2.getAuthTag().toString('base64'), data: d2.toString('base64'),
    });
    expect(await decryptEnvRecord(v2Payload, secretKey, {})).toBe('value-v2');

    const v1Key = scryptSync(secretKey, 'cloudscale-salt-v1', 32);
    const iv1 = randomBytes(12);
    const c1 = createCipheriv('aes-256-gcm', v1Key, iv1);
    const d1 = Buffer.concat([c1.update('value-v1', 'utf8'), c1.final()]);
    const v1Payload = JSON.stringify({
      iv: iv1.toString('base64'), tag: c1.getAuthTag().toString('base64'), data: d1.toString('base64'),
    });
    expect(await decryptEnvRecord(v1Payload, secretKey, {})).toBe('value-v1');
  });
});

describe('expired record TTL cleanup', () => {
  it('purges verification tokens, old OTP challenges, and old processed webhook deliveries while isolating errors', async () => {
    const now = new Date('2026-12-30T12:00:00Z');
    const db = {
      verificationToken: { deleteMany: vi.fn(async () => ({ count: 3 })) },
      emailOtpChallenge: { deleteMany: vi.fn(async () => { throw new Error('temporary error'); }) },
      clerkWebhookDelivery: { deleteMany: vi.fn(async () => ({ count: 5 })) },
      gitHubDelivery: { deleteMany: vi.fn(async () => ({ count: 7 })) },
    };
    const result = await purgeExpiredRecords(db, now);
    expect(result).toEqual({
      verificationTokens: 3,
      emailOtpChallenges: 0,
      clerkWebhookDeliveries: 5,
      gitHubDeliveries: 7,
      errors: 1,
    });
    expect(db.verificationToken.deleteMany).toHaveBeenCalledWith({ where: { expires: { lt: now } } });
    expect(db.emailOtpChallenge.deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lt: new Date('2026-12-29T12:00:00Z') } } });
    expect(db.clerkWebhookDelivery.deleteMany).toHaveBeenCalledWith({ where: { processedAt: { lt: new Date('2026-11-30T12:00:00Z') } } });
    expect(db.gitHubDelivery.deleteMany).toHaveBeenCalledWith({ where: { processedAt: { lt: new Date('2026-11-30T12:00:00Z') } } });
  });
});

describe('worker readiness includes lifecycleWorker', () => {
  it('returns 503 when lifecycleWorker is not running and 200 when both workers are running', async () => {
    vi.stubEnv('CLOUDSCALE_WORKER_READINESS', '1');
    vi.stubEnv('CLOUDSCALE_WORKER_METRICS_PORT', '19464');
    let lifecycleRunning = false;
    const queue = { getWaitingCount: async () => 0 };
    const worker = { isRunning: () => true };
    const redis = { status: 'ready' };
    const prisma = { $queryRaw: async () => [{ '?column?': 1 }] };
    const server = startWorkerMetrics(queue, worker, redis, prisma, () => ({ isRunning: () => lifecycleRunning }));
    try {
      await new Promise(resolve => server.once('listening', resolve));
      const down = await fetch('http://127.0.0.1:19464/ready');
      expect(down.status).toBe(503);
      lifecycleRunning = true;
      const up = await fetch('http://127.0.0.1:19464/ready');
      expect(up.status).toBe(200);
    } finally {
      server?.close();
    }
  });
});

describe('mounted metrics token file redaction', () => {
  it('redacts the secret loaded from CLOUDSCALE_METRICS_TOKEN_FILE', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cloudscale-tok-'));
    try {
      const file = join(dir, 'metrics.token');
      const token = 'mounted-metrics-fixture-token-987654';
      writeFileSync(file, token + '\n', { mode: 0o600 });
      vi.stubEnv('CLOUDSCALE_METRICS_TOKEN_FILE', file);
      expect(telemetry.redactText(`header Bearer ${token} raw=${token}`)).not.toContain(token);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
