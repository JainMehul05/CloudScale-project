import type { ConnectionOptions } from 'node:tls';

export interface RedisConnectionOptions {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db?: number;
  tls?: ConnectionOptions;
}

export function redisPassword(env?: NodeJS.ProcessEnv): string | undefined;
export function redisConnectionOptions(env?: NodeJS.ProcessEnv): RedisConnectionOptions;
export function redisQueuePrefix(env?: NodeJS.ProcessEnv): string;
