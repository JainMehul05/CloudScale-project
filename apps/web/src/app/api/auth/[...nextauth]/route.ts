import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";

async function dispatch(method: "GET" | "POST", req: Request) {
  if (isClerkMode()) {
    return legacyEndpointGoneResponse();
  }
  const { handlers } = await import("@/lib/auth");
  return handlers[method](req as Parameters<(typeof handlers)[typeof method]>[0]);
}

export async function GET(req: Request) {
  return dispatch("GET", req);
}

export async function POST(req: Request) {
  return dispatch("POST", req);
}
