const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
const externalPosts = new Set([
  "/api/github/webhook",
  "/api/webhooks/clerk",
  "/api/auth/callback/github",
  "/api/auth/callback/google",
]);

/**
 * Browser requests that mutate application state must originate from the
 * application. Script/API clients without browser origin metadata still
 * authenticate normally. External providers authenticate their own callbacks.
 */
export function allowsRequestOrigin(request: Request): boolean {
  const url = new URL(request.url);
  const protectedPath = url.pathname.startsWith("/api/") || url.pathname.startsWith("/deployments/");
  if (!protectedPath || safeMethods.has(request.method)) return true;
  const pathname = url.pathname.replace(/\/$/, "");
  if (request.method === "POST" && externalPosts.has(pathname)) return true;

  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return false;
  const origin = request.headers.get("origin");
  if (origin === null) return true;

  const configured = process.env.CLOUDSCALE_PUBLIC_URL || process.env.AUTH_URL || process.env.NEXTAUTH_URL;
  return origin === url.origin || Boolean(configured && URL.canParse(configured) && origin === new URL(configured).origin);
}
