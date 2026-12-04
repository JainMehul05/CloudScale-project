export function enabled(): boolean;
export function setup(service: "web" | "worker"): unknown;
export function redactText(value: unknown, secrets?: string[]): string;
export function getTraceparent(): string | undefined;
export function observeHttp<T extends Response>(route: string, method: string, fn: () => Promise<T>): Promise<T>;
export function operation<T>(name: string, fn: () => Promise<T>, options?: { deploymentId?: string; parent?: string | null; kind?: string }): Promise<T>;
export function event(name: string, level?: "info" | "warn" | "error", details?: { deploymentId?: string; stage?: string }): void;
export function authorized(value: string | null): boolean;
export function metrics(): {
  registry: import("prom-client").Registry;
  deps: import("prom-client").Gauge<"dependency">;
  deployments: import("prom-client").Gauge<"stage">;
  disk: import("prom-client").Gauge;
} | undefined;
