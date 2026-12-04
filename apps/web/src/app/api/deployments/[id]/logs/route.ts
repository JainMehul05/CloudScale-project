import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createRedisSubscriber } from "@/lib/redis";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;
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
          if (!closed) controller.enqueue(encoder.encode(value));
        };
        const send = (message: string) => {
          let id: string | undefined;
          try {
            ({ id } = JSON.parse(message) as { id?: string });
          } catch {
            return;
          }
          if (id && seen.has(id)) return;
          if (id) seen.add(id);
          emit(`data: ${message}\n\n`);
        };
        const heartbeat = setInterval(() => emit(": heartbeat\n\n"), 15000);
        dispose = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          request.signal.removeEventListener("abort", abort);
          subscriber.disconnect();
        };
        const abort = () => {
          if (closed) return;
          dispose();
          controller.close();
        };
        request.signal.addEventListener("abort", abort, { once: true });
        subscriber.on("close", abort);
        subscriber.on("message", (name, message) => {
          if (closed || name !== channel) return;
          if (ready) send(message);
          else pending.push(message);
        });
        try {
          if (request.signal.aborted) return abort();
          await subscriber.connect();
          await subscriber.subscribe(channel);
          const history = await prisma.deploymentLog.findMany({
            where: { deploymentId },
            orderBy: [{ timestamp: "asc" }, { id: "asc" }],
            select: { id: true, stage: true, message: true, timestamp: true },
          });
          for (const line of history) seen.add(line.id);
          const logs = history.length ? history : (deployment.logs ?? "").split(/\r?\n/).filter(Boolean).map((message) => ({ message }));
          emit(`event: historical\ndata: ${JSON.stringify({ logs })}\n\n`);
          ready = true;
          for (const message of pending) send(message);
          pending.length = 0;
        } catch (error) {
          if (closed) return;
          dispose();
          controller.error(error);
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
  } catch (error: unknown) {
    console.error("Error streaming logs:", error);
    return NextResponse.json(
      { error: "Failed to stream logs" },
      { status: 500 }
    );
  }
}