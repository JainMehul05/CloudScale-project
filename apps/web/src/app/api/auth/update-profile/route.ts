import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";
import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { limitUserMutation } from "@/lib/ratelimit";

async function handlePATCH(request: Request) {
  if (isClerkMode()) return legacyEndpointGoneResponse();
  const { auth } = await import("@/lib/auth");
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = await limitUserMutation(id, "auth-mutate", 30);
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  if (typeof body?.name !== "string" || !body.name.trim() || body.name.trim().length > 100) {
    return NextResponse.json({ error: "Enter a name of 1 to 100 characters." }, { status: 400 });
  }
  if (body.email !== undefined && body.email !== session?.user?.email) {
    return NextResponse.json({ error: "Email changes require a separate verification flow." }, { status: 400 });
  }
  await prisma.user.update({ where: { id }, data: { name: body.name.trim() } });
  return NextResponse.json({ success: true });
}

export const PATCH = observeRoute("/api/auth/update-profile", "PATCH", handlePATCH);
