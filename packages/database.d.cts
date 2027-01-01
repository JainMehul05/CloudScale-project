export function databaseCa(env?: NodeJS.ProcessEnv): string | undefined;
export function isDatabaseTlsRequired(url: URL, env?: NodeJS.ProcessEnv): boolean;
export function prismaConnectionOptions(env?: NodeJS.ProcessEnv): { datasourceUrl?: string };
