import Redis from 'ioredis';
import { redisConnectionOptions } from '../../../../packages/redis.cjs';

const redisClientSingleton = () => {
  const client = new Redis({
    ...redisConnectionOptions(),
    maxRetriesPerRequest: 3,
    retryStrategy: (times) => {
      if (times > 3) return null;
      return Math.min(times * 200, 2000);
    },
    lazyConnect: true,
  });
  client.on('error', () => console.warn('[Redis] Connection error.'));
  return client;
};

declare global {
  var redisGlobal: undefined | ReturnType<typeof redisClientSingleton>;
}

export const redis = globalThis.redisGlobal ?? redisClientSingleton();

if (process.env.NODE_ENV !== 'production') {
  globalThis.redisGlobal = redis;
}

export const createRedisSubscriber = () => {
  const client = new Redis({
    ...redisConnectionOptions(),
    maxRetriesPerRequest: 3,
    retryStrategy: (times) => {
      if (times > 3) return null;
      return Math.min(times * 200, 2000);
    },
    lazyConnect: true,
  });
  client.on('error', () => console.warn('[Redis] Subscription connection error.'));
  return client;
};
