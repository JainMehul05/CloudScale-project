import { randomUUID } from "node:crypto";
import { z } from "zod";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { checkRateLimit } from "@/lib/ratelimit";
import { event, observeRoute, operation } from "@/lib/telemetry";
import { generateDiagnosis, ProviderError } from "@/lib/copilot/provider";
import { getEvidence } from "@/lib/copilot/retrieval";
import { getScopeRedactor } from "@/lib/copilot/redact";
import { assembleEvidence, diagnosisPrompt, validateAnswer } from "@/lib/copilot/diagnosis";
import { conversationScope, previousMessages, recentConversations, saveTurn, scopedDeployment } from "@/lib/copilot/history";
import { privateJson, readCopilotJson, sameOrigin } from "@/lib/copilot/http";
import { workloadSamples } from "@/lib/workload-samples";

export const runtime = "nodejs";
const id = z.string().uuid();
const ask = z.object({ deploymentId: id, conversationId: id.optional(), question: z.string().trim().min(3).max(900) }).strict();
const disabled = () => process.env.CLOUDSCALE_COPILOT_ENABLED !== "1";
const missing = () => privateJson({ error: "Scope unavailable." }, 404);

export const GET = observeRoute("/api/copilot", "GET", async (request: Request) => {
  const user = (await auth())?.user?.id;
  if (!user) return privateJson({ error: "Sign in to continue." }, 401);
  const params = new URL(request.url).searchParams;
  const dep = params.get("deploymentId");
  if (!id.safeParse(dep).success || !dep) return missing();
  const scope = await scopedDeployment(user, dep);
  if (!scope) return missing();
  if (disabled()) return privateJson({ enabled: false, scope });
  const conversationId = params.get("conversationId");
  if (conversationId) {
    if (!id.safeParse(conversationId).success) return missing();
    const thread = await previousMessages(user, dep, conversationId);
    return thread ? privateJson(thread) : missing();
  }
  const conversations = (await recentConversations(user, dep)).map(row => ({
    id: row.id, updatedAt: row.updatedAt, title: String(row.messages[0]?.content || "Conversation").slice(0, 90),
  }));
  return privateJson({ enabled: true, scope, conversations });
});

export const DELETE = observeRoute("/api/copilot", "DELETE", async (request: Request) => {
  const user = (await auth())?.user?.id;
  if (!user) return privateJson({ error: "Sign in to continue." }, 401);
  if (!sameOrigin(request)) return privateJson({ error: "Origin rejected." }, 403);
  const params = new URL(request.url).searchParams;
  const dep = params.get("deploymentId"), thread = params.get("conversationId");
  if (!dep || !thread || !id.safeParse(dep).success || !id.safeParse(thread).success) return missing();
  const removed = await prisma.copilotConversation.deleteMany({ where: { id: thread, ...conversationScope(user, dep) } });
  return removed.count ? privateJson({ deleted: true }) : missing();
});

export const POST = observeRoute("/api/copilot", "POST", async (request: Request) => {
  const user = (await auth())?.user?.id;
  if (!user) return privateJson({ error: "Sign in to continue." }, 401);
  if (!sameOrigin(request)) return privateJson({ error: "Origin rejected." }, 403);
  if (disabled()) return privateJson({ error: "The local Copilot is disabled." }, 503);
  const parsed = ask.safeParse(await readCopilotJson(request).catch(() => null));
  if (!parsed.success) return privateJson({ error: "Enter a question of 3 to 900 characters and select a deployment." }, 400);
  const { deploymentId: dep, conversationId: thread } = parsed.data;
  if (!await scopedDeployment(user, dep)) return missing();
  const history = thread ? await previousMessages(user, dep, thread) : { messages: [] };
  if (!history) return missing();
  if (history.messages.length >= 24) return privateJson({ error: "Start a new conversation to continue." }, 409);
  if (!(await checkRateLimit({ key: "copilot:" + user, limit: 10, windowMs: 60000 })).success) {
    return privateJson({ error: "Request limit reached. Try again in a minute." }, 429);
  }
  const lease = randomUUID();
  const key = "copilot:inference:active";
  if (!await redis.set(key, lease, "PX", 195000, "NX").catch(() => null)) {
    return privateJson({ error: "The local model is busy. Try again shortly." }, 429);
  }
  const cancel = new AbortController();
  const signal = AbortSignal.any([request.signal, cancel.signal, AbortSignal.timeout(180000)]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) => { if (!cancel.signal.aborted && !request.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(data) + "\n")); };
      try {
        send({ progress: "Retrieving deployment evidence" });
        const redact = await getScopeRedactor(user, dep);
        const question = redact(parsed.data.question);
        const previous = history.messages.filter(m => m.role === "user").map(m => redact(String(m.content)));
        const query = [question, previous.at(-1)?.slice(0, 180)].filter(Boolean).join(" ").slice(0, 900);
        const evidence = await operation("copilot.retrieve", () => getEvidence(user, dep, query, signal, redact));
        const [sample] = await workloadSamples(dep);
        if (sample) evidence.splice(1, 0, { id: "resource", kind: "metric", title: "Worker resource sample",
          text: `At ${new Date(sample.at).toISOString()}, CPU usage was ${sample.cpuPercent}% and Docker reported ${sample.memoryBytes} bytes used out of ${sample.limitBytes} bytes.` });
        const sources = assembleEvidence(evidence);
        signal.throwIfAborted();
        send({ progress: "Generating a local diagnosis" });
        const raw = await operation("copilot.investigate", () => generateDiagnosis(diagnosisPrompt(question, sources, previous), signal));
        send({ progress: "Checking the cited evidence" });
        const answer = await operation("copilot.validate", async () => validateAnswer(raw, sources, redact));
        signal.throwIfAborted();
        if ((await auth())?.user?.id !== user) throw new Error("Session was revoked.");
        signal.throwIfAborted();
        const conversationId = await saveTurn(user, dep, thread, question, answer);
        send({ complete: true, conversationId, question, answer });
        event("copilot.completed");
      } catch (err) {
        const error = signal.aborted ? "The investigation was cancelled or timed out." :
          err instanceof ProviderError ? "The local model could not finish. Check Ollama and the configured models, then retry." :
          "A verified diagnosis could not be produced. Review the deployment logs or retry.";
        event(signal.aborted ? "copilot.cancelled" : err instanceof ProviderError && err.code === "timeout" ? "copilot.timeout" : "copilot.failed", "warn");
        send({ error });
      } finally {
        await redis.eval("if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0", 1, key, lease).catch(() => {});
        if (!cancel.signal.aborted) controller.close();
      }
    },
    cancel() { cancel.abort(); },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "private, no-store", "X-Accel-Buffering": "no" } });
});
