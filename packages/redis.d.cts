export function redisPassword(env?: NodeJS.ProcessEnv): string | undefined;
export function redisConnectionOptions(env?: NodeJS.ProcessEnv): { host: string; port: number; password?: string };
