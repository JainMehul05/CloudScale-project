import { auth } from "@/lib/auth-session";
import { checkRateLimit } from "@/lib/ratelimit";
import { event } from "@/lib/telemetry";
import { ActionError } from "./actions-policy";
import { readCopilotJson, sameOrigin } from "./http";

export async function actionRequest(
  request: Request, operation: "read" | "propose" | "decide", perform: (userId: string) => Promise<unknown>, success = 200,
) {
  const reply = (data: unknown, status: number) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
  try {
    const session = await auth();
    if (!session?.user?.id) throw new ActionError(401, "Sign in to review deployment actions.");
    if (process.env.CLOUDSCALE_COPILOT_ENABLED !== "1") throw new ActionError(503, "Copilot is disabled.");
    if (operation !== "read" && !sameOrigin(request)) throw new ActionError(403, "Origin does not match this application.");
    const quota = await checkRateLimit({
      key: `copilot:actions:${operation}:${session.user.id}`, limit: operation === "read" ? 120 : 24, windowMs: 60_000,
    });
    if (!quota.success) throw new ActionError(429, "Too many action requests. Try again in a minute.");
    return reply(await perform(session.user.id), success);
  } catch (error) {
    if (operation === "decide") event("copilot.action_failed", "warn");
    if (error instanceof ActionError) return reply({ error: error.message }, error.status);
    return reply({ error: "The action service is temporarily unavailable." }, 503);
  }
}

export async function actionBody(request: Request, fields: string[]) {
  const value = await readCopilotJson(request, 1024).catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== fields.length || !fields.every(key => Object.hasOwn(value, key))) {
    throw new ActionError(400, "Invalid action request.");
  }
  return value as Record<string, unknown>;
}
