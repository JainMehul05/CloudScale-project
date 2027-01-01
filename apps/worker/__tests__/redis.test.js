import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Redis from 'ioredis';
import { redisConnectionOptions, redisPassword, redisQueuePrefix } from '../../../packages/redis.cjs';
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
    expect(redisConnectionOptions({ REDIS_URL: '' })).toEqual({ host: 'localhost', port: 6379 });
    expect(redisConnectionOptions({ REDIS_HOST: 'queue', REDIS_PORT: '6380', REDIS_PASSWORD: 'direct' }))
      .toEqual({ host: 'queue', port: 6380, password: 'direct' });
  });

  it('parses rediss:// URLs with strict TLS and SNI for DNS hostnames', () => {
    const url = 'rediss://default:fixture-token-value@example-redis.upstash.io:6380';
    const options = redisConnectionOptions({ REDIS_URL: url, CLOUDSCALE_REDIS_AUTH_REQUIRED: '1' });
    expect(options).toEqual({
      host: 'example-redis.upstash.io',
      port: 6380,
      username: 'default',
      password: 'fixture-token-value',
      tls: {
        rejectUnauthorized: true,
        servername: 'example-redis.upstash.io',
      },
    });
    expect(redisPassword({ REDIS_URL: url })).toBe('fixture-token-value');

    const client = new Redis({ ...options, lazyConnect: true });
    expect(client.options.host).toBe('example-redis.upstash.io');
    expect(client.options.port).toBe(6380);
    expect(client.options.username).toBe('default');
    expect(client.options.password).toBe('fixture-token-value');
    expect(client.options.tls).toEqual({ rejectUnauthorized: true, servername: 'example-redis.upstash.io' });
    client.disconnect();
  });

  it('omits SNI servername for IP literals while preserving TLS verification', () => {
    expect(redisConnectionOptions({ REDIS_URL: 'rediss://default:fixture-token@127.0.0.1:6380' })).toEqual({
      host: '127.0.0.1',
      port: 6380,
      username: 'default',
      password: 'fixture-token',
      tls: { rejectUnauthorized: true },
    });
    expect(redisConnectionOptions({ REDIS_URL: 'rediss://default:fixture-token@[::1]' })).toEqual({
      host: '::1',
      port: 6379,
      username: 'default',
      password: 'fixture-token',
      tls: { rejectUnauthorized: true },
    });
  });

  it('parses redis:// URLs without TLS and handles optional DB index', () => {
    expect(redisConnectionOptions({ REDIS_URL: 'redis://cache.internal:6381/0' })).toEqual({
      host: 'cache.internal',
      port: 6381,
    });
    expect(redisConnectionOptions({ REDIS_URL: 'redis://:fixture-pass@cache.internal/2' })).toEqual({
      host: 'cache.internal',
      port: 6379,
      password: 'fixture-pass',
      db: 2,
    });
  });

  it('decodes URL-encoded usernames and passwords and rejects control characters', () => {
    const options = redisConnectionOptions({
      REDIS_URL: 'rediss://svc%2Buser:p%40ss%3Aword%2F%23%25%20x+y@example.upstash.io:6379',
    });
    expect(options.username).toBe('svc+user');
    expect(options.password).toBe('p@ss:word/#% x+y');
    expect(() => redisConnectionOptions({
      REDIS_URL: 'rediss://default:bad%0Aline@example.upstash.io:6379',
    })).toThrow(/single line/);
    expect(() => redisConnectionOptions({
      REDIS_URL: 'rediss://default:bad%0Dline@example.upstash.io:6379',
    })).toThrow(/single line/);
    expect(() => redisConnectionOptions({
      REDIS_URL: 'rediss://default:bad%00byte@example.upstash.io:6379',
    })).toThrow(/single line/);
    expect(() => redisConnectionOptions({
      REDIS_URL: 'rediss://default:%ZZ@example.upstash.io:6379',
    })).toThrow(/URL-encoded/);
  });

  it('rejects malformed URLs, unsupported protocols, query strings, missing auth and legacy conflicts without leaking values', () => {
    const secret = 'super-secret-fixture-value';
    const cases = [
      [{ REDIS_URL: `   ` }, /valid redis/],
      [{ REDIS_URL: `not-a-url-${secret}` }, /valid redis/],
      [{ REDIS_URL: `rediss://default:${secret}\\@example.upstash.io:6379` }, /valid redis/],
      [{ REDIS_URL: `https://default:${secret}@example.upstash.io:6379` }, /protocol/],
      [{ REDIS_URL: `http://default:${secret}@example.upstash.io:6379` }, /protocol/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:6379?tls=false` }, /query/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:6379?` }, /query/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:6379#frag` }, /query/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:0` }, /TCP port/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:6379/abc` }, /database index/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:6379/1/2` }, /database index/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:6379/99999999999999999` }, /database index/],
      [{ REDIS_URL: `rediss://: ${secret}@example.upstash.io:6379` }, /valid redis/],
      [{ REDIS_URL: 'rediss://example.upstash.io:6379', CLOUDSCALE_REDIS_AUTH_REQUIRED: '1' }, /password/],
      [{ REDIS_URL: 'rediss://default:@example.upstash.io:6379', CLOUDSCALE_REDIS_AUTH_REQUIRED: '1' }, /password/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:6379`, REDIS_HOST: 'localhost' }, /either/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:6379`, REDIS_PORT: '6379' }, /either/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:6379`, REDIS_PASSWORD: 'other' }, /either/],
      [{ REDIS_URL: `rediss://default:${secret}@example.upstash.io:6379`, REDIS_PASSWORD_FILE: 'secret.txt' }, /either/],
    ];
    for (const [env, pattern] of cases) {
      let message = '';
      try {
        redisConnectionOptions(env);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(pattern);
      expect(message).not.toContain(secret);
      expect(message).not.toContain('example.upstash.io');
      expect(message).not.toContain('secret.txt');
    }
  });

  it('redacts REDIS_URL and its decoded password from telemetry', () => {
    const previous = process.env.REDIS_URL;
    const previousPassword = process.env.REDIS_PASSWORD;
    const previousFile = process.env.REDIS_PASSWORD_FILE;
    const decoded = 'fixture-secret#pass';
    const url = 'rediss://default:fixture-secret%23pass@example.upstash.io:6379';
    try {
      delete process.env.REDIS_PASSWORD;
      delete process.env.REDIS_PASSWORD_FILE;
      process.env.REDIS_URL = url;
      expect(redactText(`connect ${url}`)).not.toContain('fixture-secret');
      expect(redactText(`error ${decoded}`)).toBe('error [redacted]');
      expect(redactText('REDIS_URL=rediss://other:another-secret@host.invalid:6379')).not.toContain('another-secret');
    } finally {
      if (previous === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = previous;
      if (previousPassword === undefined) delete process.env.REDIS_PASSWORD;
      else process.env.REDIS_PASSWORD = previousPassword;
      if (previousFile === undefined) delete process.env.REDIS_PASSWORD_FILE;
      else process.env.REDIS_PASSWORD_FILE = previousFile;
    }
  });

  it('reads Windows line endings and masks mounted values from telemetry', () => {
    const folder = mkdtempSync(join(tmpdir(), 'redis-test-'));
    const file = join(folder, 'fixture');
    const password = 'example $/# value with spaces ';
    const previous = { ...process.env };
    try {
      delete process.env.REDIS_URL;
      delete process.env.REDIS_PASSWORD;
      process.env.REDIS_PASSWORD_FILE = file;
      writeFileSync(file, '');
      expect(() => redisConnectionOptions()).toThrow(/empty/);
      writeFileSync(file, password + '\r\n');
      expect(redisConnectionOptions().password).toBe(password);
      expect(redactText('value ' + password)).toBe('value [redacted]');
    } finally {
      for (const key of ['REDIS_URL', 'REDIS_PASSWORD', 'REDIS_PASSWORD_FILE']) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
      rmSync(folder, { recursive: true });
    }
  });

  it('validates configurable BullMQ queue prefixes and preserves bull default', () => {
    expect(redisQueuePrefix({})).toBe('bull');
    expect(redisQueuePrefix({ CLOUDSCALE_QUEUE_PREFIX: '' })).toBe('bull');
    expect(redisQueuePrefix({ CLOUDSCALE_QUEUE_PREFIX: 'cs_preview-1' })).toBe('cs_preview-1');
    for (const invalid of ['bad:prefix', 'bad prefix', 'bad*', '../escape', 'a'.repeat(33)]) {
      let message = '';
      try {
        redisQueuePrefix({ CLOUDSCALE_QUEUE_PREFIX: invalid });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/CLOUDSCALE_QUEUE_PREFIX/);
      expect(message).not.toContain(invalid);
    }
  });
});
