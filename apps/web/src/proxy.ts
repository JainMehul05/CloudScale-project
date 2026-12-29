import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clerkUnconfiguredResponse, isClerkConfigured, isClerkMode } from "@/lib/auth-mode";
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

const clerkHandler = clerkMiddleware(async (authObj, req) => {
  if (!allowsRequestOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  if (isAuthRoute(req) || isAuthApi(req) || isPublicApi(req)) {
    return NextResponse.next();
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
  return NextResponse.next();
});

export default async function proxy(req: NextRequest, event: NextFetchEvent) {
  if (!allowsRequestOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  if (isClerkMode()) {
    if (isAuthRoute(req) || isAuthApi(req) || isPublicApi(req)) {
      return isClerkConfigured() ? clerkHandler(req, event) : NextResponse.next();
    }
    if (!isClerkConfigured()) {
      // Fail closed when Clerk is the active provider but keys are absent; never fall back to Auth.js.
      if (isDashboardRoute(req)) {
        return NextResponse.redirect(new URL("/auth/signin?error=ClerkUnconfigured", req.nextUrl));
      }
      if (isApiRoute(req)) {
        return clerkUnconfiguredResponse();
      }
      return NextResponse.next();
    }
    return clerkHandler(req, event);
  }

  // Explicit legacy-authjs rollback only (requires CLOUDSCALE_AUTH_PROVIDER=legacy-authjs + CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK=1).
  const { auth: legacyAuth } = await import("@/lib/auth");
  const isOnDashboard = req.nextUrl.pathname.startsWith("/dashboard");
  const isOnApi = req.nextUrl.pathname.startsWith("/api");
  if (isAuthRoute(req) || isAuthApi(req) || isPublicApi(req)) {
    return NextResponse.next();
  }
  const session = await legacyAuth();
  if (isOnDashboard && !session?.user?.id) {
    const signInUrl = new URL("/auth/signin", req.nextUrl);
    signInUrl.searchParams.set("callbackUrl", req.nextUrl.pathname);
    return NextResponse.redirect(signInUrl);
  }
  if (isOnApi && !session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|public/|videos/|fonts/|living/|.*\\.(?:mp4|webm|jpg|jpeg|png|webp|svg|woff2|ico)$).*)",
    "/(api|trpc)(.*)",
    "/deployments/(.*)",
  ],
};
