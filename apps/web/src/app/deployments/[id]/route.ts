import { observeRoute } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { Deployment } from "@prisma/client";

const MAX_PROXY_BODY_BYTES = 10 * 1024 * 1024;

async function checkDeploymentOwnership(deploymentId: string, userId: string) {
  const deployment = await prisma.deployment.findUnique({
    where: { id: deploymentId },
    include: { project: { select: { userId: true } } },
  });
  return deployment?.project.userId === userId ? deployment : null;
}

async function proxyRequest(deployment: Deployment, request: NextRequest) {
  if (!deployment.liveUrl) {
    return NextResponse.json({ error: "Deployment has no live URL" }, { status: 404 });
  }

  const localUrl = new URL(deployment.liveUrl);
  if (localUrl.hostname === `${deployment.id}.localhost` || localUrl.hostname === "localhost") {
    localUrl.hostname = process.env.CLOUDSCALE_WORKLOAD_PROXY_HOST || "127.0.0.1";
  }
  const targetUrl = process.env.CLOUDSCALE_WORKLOAD_NETWORK && deployment.containerName
    ? `http://${deployment.containerName}:${deployment.containerPort || 3000}`
    : localUrl.origin;
  const path = request.nextUrl.pathname.replace(`/deployments/${deployment.id}`, "") || "/";
  const search = request.nextUrl.search;

  const url = `${targetUrl}${path}${search}`;

  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("connection");
  headers.delete("cookie");
  headers.delete("authorization");
  headers.delete("proxy-authorization");
  for (const key of [...headers.keys()]) {
    if (key.toLowerCase().startsWith("x-clerk-")) headers.delete(key);
  }
  headers.set("x-forwarded-host", request.headers.get("host") || "");
  headers.set("x-forwarded-proto", "http");

  try {
    let body: ArrayBuffer | undefined;
    if (request.method !== "GET" && request.method !== "HEAD") {
      const contentLength = Number(request.headers.get("content-length") || "0");
      if (Number.isFinite(contentLength) && contentLength > MAX_PROXY_BODY_BYTES) {
        return NextResponse.json({ error: "Request body too large" }, { status: 413 });
      }
      body = await request.arrayBuffer();
      if (body.byteLength > MAX_PROXY_BODY_BYTES) {
        return NextResponse.json({ error: "Request body too large" }, { status: 413 });
      }
    }
    const response = await fetch(url, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });

    const responseHeaders = new Headers(response.headers);
    responseHeaders.delete("connection");
    responseHeaders.delete("transfer-encoding");
    responseHeaders.delete("set-cookie");
    // Fetch decodes the workload body before we stream it to the browser.
    responseHeaders.delete("content-encoding");
    responseHeaders.delete("content-length");
    responseHeaders.append("content-security-policy", "sandbox allow-scripts");

    return new NextResponse(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error("Proxy error:", error);
    return NextResponse.json(
      { error: "Failed to proxy request to deployment" },
      { status: 502 }
    );
  }
}

async function handleProxy(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: deploymentId } = await params;

    const deployment = await checkDeploymentOwnership(deploymentId, session.user.id);
    if (!deployment) {
      return NextResponse.json({ error: "Deployment not found or access denied" }, { status: 404 });
    }

    if (deployment.status !== "RUNNING" || deployment.retirementReason) {
      return NextResponse.json(
        { error: "Deployment is not running", status: deployment.status },
        { status: 400 }
      );
    }

    return proxyRequest(deployment, request);
  } catch (error: unknown) {
    console.error("Error proxying deployment request:", error);
    return NextResponse.json(
      { error: "Failed to access deployment" },
      { status: 500 }
    );
  }
}

export const GET = observeRoute("/deployments/:id", "GET", handleProxy);
export const POST = observeRoute("/deployments/:id", "POST", handleProxy);
export const PUT = observeRoute("/deployments/:id", "PUT", handleProxy);
export const PATCH = observeRoute("/deployments/:id", "PATCH", handleProxy);
export const DELETE = observeRoute("/deployments/:id", "DELETE", handleProxy);
