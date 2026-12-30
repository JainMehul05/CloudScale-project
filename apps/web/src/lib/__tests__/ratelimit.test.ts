import { describe, it, expect, vi, beforeEach } from 'vitest';
import { checkRateLimit, getClientIp, createRateLimitHeaders, limitUserMutation, RateLimitResult } from '../ratelimit';

vi.mock('ioredis', () => {
  const mockEval = vi.fn().mockImplementation(() => Promise.resolve([1, Date.now(), 1]));
  const mockConnect = vi.fn().mockResolvedValue(undefined);

  return {
    Redis: vi.fn(function () {
      return { status: 'ready', eval: mockEval, connect: mockConnect, on: vi.fn() };
    }),
  };
});

import { Redis } from 'ioredis';

type MockRedisInstance = InstanceType<typeof Redis>;

describe('Rate Limiting', () => {
  let mockRedis: MockRedisInstance;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    mockRedis = new Redis() as MockRedisInstance;
  });

  describe('getClientIp', () => {
    it('ignores forwarded addresses without a trusted proxy header', () => {
      const request = new Request("http://localhost", { headers: [['x-forwarded-for', '192.168.1.1, 10.0.0.1']] });
      
      const ip = getClientIp(request);
      expect(ip).toBe('unknown');
    });

    it('accepts a single valid IP from the configured proxy header', () => {
      vi.stubEnv('TRUSTED_CLIENT_IP_HEADER', 'x-real-ip');
      const request = new Request("http://localhost", { headers: [['x-real-ip', '192.168.1.2']] });
      
      const ip = getClientIp(request);
      expect(ip).toBe('192.168.1.2');
    });

    it('should return unknown when no IP headers', () => {
      const request = new Request("http://localhost", { headers: {} });
      
      const ip = getClientIp(request);
      expect(ip).toBe('unknown');
    });
  });

  describe('checkRateLimit', () => {
    it('should allow request under limit', async () => {
      const mockZCard = vi.mocked(mockRedis.eval);
      mockZCard.mockResolvedValueOnce([1, Date.now(), 1]);

      const result = await checkRateLimit({
        key: 'test:key',
        limit: 5,
        windowMs: 60000,
      });

      expect(result.success).toBe(true);
      expect(result.limit).toBe(5);
      expect(result.remaining).toBe(4);
    });

    it('should reject request over limit', async () => {
      const mockZCard = vi.mocked(mockRedis.eval);
      mockZCard.mockResolvedValueOnce([5, Date.now(), 0]);

      const result = await checkRateLimit({
        key: 'test:key',
        limit: 5,
        windowMs: 60000,
      });

      expect(result.success).toBe(false);
      expect(result.remaining).toBe(0);
      expect(result.retryAfterMs).toBeDefined();
    });

    it('should clean up expired entries', async () => {
      const mockZRemRangeByScore = vi.mocked(mockRedis.eval);
      
      await checkRateLimit({
        key: 'test:key',
        limit: 5,
        windowMs: 60000,
      });

      expect(mockZRemRangeByScore).toHaveBeenCalled();
    });

    it('should reject on Redis error', async () => {
      const mockZCard = vi.mocked(mockRedis.eval);
      mockZCard.mockRejectedValueOnce(new Error('Redis connection failed'));

      const result = await checkRateLimit({
        key: 'test:key',
        limit: 5,
        windowMs: 60000,
      });

      expect(result.success).toBe(false);
      expect(result.remaining).toBe(0);
    });
  });

  describe('createRateLimitHeaders', () => {
    it('should create standard rate limit headers', () => {
      const result: RateLimitResult = {
        success: true,
        limit: 10,
        remaining: 5,
        resetMs: 60000,
      };

      const headers = createRateLimitHeaders(result);

      expect(headers['X-RateLimit-Limit']).toBe('10');
      expect(headers['X-RateLimit-Remaining']).toBe('5');
      expect(headers['X-RateLimit-Reset']).toBeDefined();
      expect(headers['Retry-After']).toBeUndefined();
    });

    it('should include Retry-After when rate limited', () => {
      const result: RateLimitResult = {
        success: false,
        limit: 10,
        remaining: 0,
        resetMs: 60000,
        retryAfterMs: 30000,
      };

      const headers = createRateLimitHeaders(result);

      expect(headers['Retry-After']).toBe('30');
    });
  });

  describe('limitUserMutation', () => {
    it('returns null when allowed and scopes the Redis bucket to bucket:userId with default 60s window', async () => {
      const mockEval = vi.mocked(mockRedis.eval);
      mockEval.mockResolvedValueOnce([1, Date.now(), 1]);

      const response = await limitUserMutation('user-123', 'projects-mutate', 30);

      expect(response).toBeNull();
      expect(mockEval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        'ratelimit:projects-mutate:user-123',
        expect.any(Number),
        60_000,
        30,
        expect.any(String),
      );
    });

    it('returns 429 with rate-limit headers when the user exceeds the limit', async () => {
      const mockEval = vi.mocked(mockRedis.eval);
      mockEval.mockResolvedValueOnce([30, Date.now(), 0]);

      const response = await limitUserMutation('user-123', 'projects-mutate', 30, 30_000);

      expect(response).not.toBeNull();
      expect(response!.status).toBe(429);
      expect(response!.headers.get('X-RateLimit-Limit')).toBe('30');
      expect(response!.headers.get('X-RateLimit-Remaining')).toBe('0');
      expect(response!.headers.get('X-RateLimit-Reset')).toBeTruthy();
      expect(response!.headers.get('Retry-After')).toBeTruthy();
      expect(await response!.json()).toEqual({ error: 'Too many requests. Please wait a moment and try again.' });
    });

    it('fails closed with 429 when Redis errors during limitUserMutation', async () => {
      const mockEval = vi.mocked(mockRedis.eval);
      mockEval.mockRejectedValueOnce(new Error('Redis unavailable'));

      const response = await limitUserMutation('user-123', 'projects-mutate', 30);

      expect(response).not.toBeNull();
      expect(response!.status).toBe(429);
      expect(response!.headers.get('X-RateLimit-Limit')).toBe('30');
      expect(response!.headers.get('X-RateLimit-Remaining')).toBe('0');
      expect(response!.headers.get('X-RateLimit-Reset')).toBeTruthy();
      expect(response!.headers.get('Retry-After')).toBeNull();
    });
  });
});
