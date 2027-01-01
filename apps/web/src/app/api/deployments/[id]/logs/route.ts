import { observeRoute, redactText } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { resolveLogStreamMaxMs } from "@/lib/deployment-log";
import { prisma } from "@/lib/prisma";
import { limitUserMutation } from "@/lib/ratelimit";
import { createRedisSubscriber } from "@/lib/redis";

export const runtime = "nodejs";

async function readHistory(deployment: { id: string; logs: string | null }) {
  const history = await prisma.deploymentLog.findMany({
    where: { deploymentId: deployment.id },
    orderBy: [{ timestamp: "desc" }, { id: "desc" }],
    take: 250,
    select: { id: true, stage: true, message: true, timestamp: true, traceId: true },
  });
  if (history.length) return history.reverse().map(line => ({ ...line, message: redactText(line.message) }));
  return (deployment.logs ?? "").slice(-65536).split(/\r?\n/).filter(Boolean).slice(-250)
    .map((message, index) => ({ id: `archive-${index}`, message: redactText(message) }));
}

async function handleGET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;
    const isHistory = request.nextUrl.searchParams.get("view") === "history";
    const limited = await limitUserMutation(
      userId,
      isHistory ? "logs-history" : "logs-stream",
      isHistory ? 60 : 30,
    );
    if (limited) return limited;

    const { id: deploymentId } = await params;

    const deployment = await prisma.deployment.findUnique({
      where: { id: deploymentId },
      select: { id: true, projectId: true, logs: true, project: { select: { userId: true } } },
    });

    if (!deployment) {
      return NextResponse.json({ error: "Deployment not found" }, { status: 404 });
    }

    if (deployment.project.userId !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (request.nextUrl.searchParams.get("view") === "history") {
      return NextResponse.json({ logs: await readHistory(deployment) }, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }

    const channel = `logs:${deploymentId}`;
    const subscriber = createRedisSubscriber();
    const encoder = new TextEncoder();
    let dispose: () => void = () => subscriber.disconnect();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const seen = new Set<string>();
        const pending: string[] = [];
        let ready = false;
        let closed = false;
        const emit = (value: string) => {
          if (closed) return;
          if ((controller.desiredSize ?? 0) < -32) return abort();
          controller.enqueue(encoder.encode(value));
        };
        const send = (message: string) => {
          let line: { id?: string; stage?: string; message?: unknown; timestamp?: string; traceId?: string; progress?: number };
          try {
            line = JSON.parse(message);
          } catch {
            return;
          }
          if (!line || typeof line.message !== "string") return;
          const { id } = line;
          if (id && seen.has(id)) return;
          if (id) seen.add(id);
          if (seen.size > 1024) seen.delete(seen.values().next().value!);
          emit(`data: ${JSON.stringify({ ...line, message: redactText(line.message) })}\n\n`);
        };
        const heartbeat = setInterval(() => emit(": heartbeat\n\n"), 15000);
        dispose = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          clearTimeout(expiry);
          request.signal.removeEventListener("abort", abort);
          subscriber.disconnect();
        };
        const abort = () => {
          if (closed) return;
          dispose();
          try { controller.close(); } catch { /* stream already closed */ }
        };
        const rotate = () => {
          if (closed) return;
          emit(`event: reconnect\ndata: {"reason":"max_duration"}\n\n`);
          abort();
        };
        const expiry = setTimeout(rotate, resolveLogStreamMaxMs());
        request.signal.addEventListener("abort", abort, { once: true });
        subscriber.on("close", abort);
        subscriber.on("message", (name, message) => {
          if (closed || name !== channel) return;
          if (ready) send(message);
          else if (pending.length >= 250) abort();
          else pending.push(message);
        });
        try {
          if (request.signal.aborted) return abort();
          await subscriber.connect();
          await subscriber.subscribe(channel);
          const logs = await readHistory(deployment);
          for (const line of logs) seen.add(line.id);
          emit(`event: historical\ndata: ${JSON.stringify({ logs })}\n\n`);
          ready = true;
          for (const message of pending) send(message);
          pending.length = 0;
        } catch {
          if (closed) return;
          dispose();
          controller.error(new Error("Deployment log stream unavailable."));
        }
      },
      cancel() {
        dispose();
      },
    });

    return new NextResponse(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch {
    console.error("Error streaming logs.");
    return NextResponse.json(
      { error: "Failed to stream logs" },
      { status: 500 }
    );
  }
}

export const GET = observeRoute("/api/deployments/:id/logs", "GET", handleGET);
