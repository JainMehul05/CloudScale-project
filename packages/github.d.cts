export const commitPattern: RegExp;
export const idPattern: RegExp;
export const repositoryPattern: RegExp;
export class GitHubError extends Error {
  status: number;
  retryable: boolean;
}
export function github<T>(path: string, token: string, body?: object): Promise<T>;
export function installationToken(installationId: string, repositoryId: string | undefined, permissions: Record<string, "read" | "write">): Promise<string>;
export function repositoryPath(repository: string): string;
export function grantedInstallations(userId: string): string[];
