import { observeHttp, setup } from "../../../../packages/observability.cjs";

export {
  authorized, enabled, event, getTraceparent, metrics, operation, redactText,
} from "../../../../packages/observability.cjs";

export function startWebTelemetry() {
  setup("web");
}

export function observeRoute<T extends unknown[], R extends Response>(
  route: string, method: string, handler: (...args: T) => Promise<R>,
) {
  return (...args: T) => observeHttp(route, method, () => handler(...args));
}
