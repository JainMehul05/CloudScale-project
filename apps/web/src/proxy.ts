import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  clerkUnconfiguredResponse,
  getClerkPublishableKey,
  isClerkConfigured,
  isClerkMode,
} from "@/lib/auth-mode";
import {
  API_CONTENT_SECURITY_POLICY,
  buildContentSecurityPolicy,
  generateCspNonce,
} from "@/lib/csp";
import { allowsRequestOrigin } from "@/lib/request-origin";

const isPublicApi = createRouteMatcher([
  "/api/health",
  "/api/live",
  "/api/ready",
  "/api/github/webhook",
  "/api/webhooks/clerk",
  "/api/auth/providers-config",
]);

const isAuthRoute = createRouteMatcher([
  "/auth(.*)",
  "/login",
  "/register",
  "/signup",
]);

const isAuthApi = createRouteMatcher(["/api/auth(.*)"]);
const isDashboardRoute = createRouteMatcher(["/dashboard(.*)"]);
const isApiRoute = createRouteMatcher(["/api(.*)"]);
const isWorkloadProxyRoute = createRouteMatcher(["/deployments/(.*)"]);

function createForwardedNext(req: NextRequest, cspContext?: { nonce: string; csp: string }) {
  if (!cspContext) return NextResponse.next();
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", cspContext.nonce);
  requestHeaders.set("Content-Security-Policy", cspContext.csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", cspContext.csp);
  return response;
}

function attachCspHeader(res: NextResponse, csp?: string) {
  if (csp && !res.headers.has("Content-Security-Policy")) {
    res.headers.set("Content-Security-Policy", csp);
  }
  return res;
}

function resolveCspContext(req: NextRequest): { page?: { nonce: string; csp: string }; responseCsp?: string } {
  // User-deployed workloads under /deployments/* supply their own sandbox CSP.
  if (isWorkloadProxyRoute(req)) return {};
  if (isApiRoute(req)) return { responseCsp: API_CONTENT_SECURITY_POLICY };
  const nonce = generateCspNonce();
  const csp = buildContentSecurityPolicy({
    nonce,
    publishableKey: isClerkMode() ? getClerkPublishableKey() : null,
    isDev: process.env.NODE_ENV === "development",
  });
  return { page: { nonce, csp }, responseCsp: csp };
}

function createClerkHandler(cspContext?: { nonce: string; csp: string }) {
  return clerkMiddleware(async (authObj, req) => {
    if (!allowsRequestOrigin(req)) {
      return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
    }
    if (isAuthRoute(req) || isAuthApi(req) || isPublicApi(req)) {
      return createForwardedNext(req, cspContext);
    }
    const { userId } = await authObj();
    if (isDashboardRoute(req) && !userId) {
      const signInUrl = new URL("/auth/clerk/sign-in", req.nextUrl);
      signInUrl.searchParams.set("redirect_url", req.nextUrl.pathname + req.nextUrl.search);
      return NextResponse.redirect(signInUrl);
    }
    if (isApiRoute(req) && !userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return createForwardedNext(req, cspContext);
  });
}

export default async function proxy(req: NextRequest, event: NextFetchEvent) {
  const { page, responseCsp } = resolveCspContext(req);
  if (!allowsRequestOrigin(req)) {
    return attachCspHeader(NextResponse.json({ error: "Invalid request origin" }, { status: 403 }), responseCsp);
  }

  if (isClerkMode()) {
    if (isAuthRoute(req) || isAuthApi(req) || isPublicApi(req)) {
      const result = isClerkConfigured()
        ? await createClerkHandler(page)(req, event)
        : createForwardedNext(req, page);
      return result instanceof NextResponse ? attachCspHeader(result, responseCsp) : result;
    }
    if (!isClerkConfigured()) {
      // Fail closed when Clerk is the active provider but keys are absent; never fall back to Auth.js.
      if (isDashboardRoute(req)) {
        return attachCspHeader(NextResponse.redirect(new URL("/auth/signin?error=ClerkUnconfigured", req.nextUrl)), responseCsp);
      }
      if (isApiRoute(req)) {
        return attachCspHeader(clerkUnconfiguredResponse(), responseCsp);
      }
      return createForwardedNext(req, page);
    }
    const result = await createClerkHandler(page)(req, event);
    return result instanceof NextResponse ? attachCspHeader(result, responseCsp) : result;
  }

  // Explicit legacy-authjs rollback only (requires CLOUDSCALE_AUTH_PROVIDER=legacy-authjs + CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK=1).
  const { auth: legacyAuth } = await import("@/lib/auth");
  const isOnDashboard = req.nextUrl.pathname.startsWith("/dashboard");
  const isOnApi = req.nextUrl.pathname.startsWith("/api");
  if (isAuthRoute(req) || isAuthApi(req) || isPublicApi(req)) {
    return createForwardedNext(req, page);
  }
  const session = await legacyAuth();
  if (isOnDashboard && !session?.user?.id) {
    const signInUrl = new URL("/auth/signin", req.nextUrl);
    signInUrl.searchParams.set("callbackUrl", req.nextUrl.pathname);
    return attachCspHeader(NextResponse.redirect(signInUrl), responseCsp);
  }
  if (isOnApi && !session?.user?.id) {
    return attachCspHeader(NextResponse.json({ error: "Unauthorized" }, { status: 401 }), responseCsp);
  }
  return createForwardedNext(req, page);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|public/|videos/|fonts/|living/|.*\\.(?:mp4|webm|jpg|jpeg|png|webp|svg|woff2|ico)$).*)",
    "/(api|trpc)(.*)",
    "/deployments/(.*)",
  ],
};
