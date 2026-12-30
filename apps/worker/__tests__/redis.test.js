import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { redisConnectionOptions } from '../../../packages/redis.cjs';
import { redactText } from '../../../packages/observability.cjs';

describe('authenticated Redis connection settings', () => {
  it('rejects ambiguous, missing and malformed configuration', () => {
    expect(() => redisConnectionOptions({ REDIS_PASSWORD_FILE: 'missing', REDIS_PASSWORD: 'direct' })).toThrow(/either/);
    expect(() => redisConnectionOptions({ REDIS_PASSWORD_FILE: 'missing' })).toThrow(/read/);
    expect(() => redisConnectionOptions({ CLOUDSCALE_REDIS_AUTH_REQUIRED: '1' })).toThrow(/password/);
    expect(() => redisConnectionOptions({ REDIS_PASSWORD: 'one\ntwo' })).toThrow(/single line/);
    expect(() => redisConnectionOptions({ REDIS_PORT: '65536' })).toThrow(/TCP port/);
  });

  it('keeps native development and direct credentials available', () => {
    expect(redisConnectionOptions({})).toEqual({ host: 'localhost', port: 6379 });
    expect(redisConnectionOptions({ REDIS_HOST: 'queue', REDIS_PORT: '6380', REDIS_PASSWORD: 'direct' }))
      .toEqual({ host: 'queue', port: 6380, password: 'direct' });
  });

  it('reads Windows line endings and masks mounted values from telemetry', () => {
    const folder = mkdtempSync(join(tmpdir(), 'redis-test-'));
    const file = join(folder, 'fixture');
    const password = 'example $/# value with spaces ';
    const previous = { ...process.env };
    try {
      delete process.env.REDIS_PASSWORD;
      process.env.REDIS_PASSWORD_FILE = file;
      writeFileSync(file, '');
      expect(() => redisConnectionOptions()).toThrow(/empty/);
      writeFileSync(file, password + '\r\n');
      expect(redisConnectionOptions().password).toBe(password);
      expect(redactText('value ' + password)).toBe('value [redacted]');
    } finally {
      for (const key of ['REDIS_PASSWORD', 'REDIS_PASSWORD_FILE']) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
      rmSync(folder, { recursive: true });
    }
  });
});
