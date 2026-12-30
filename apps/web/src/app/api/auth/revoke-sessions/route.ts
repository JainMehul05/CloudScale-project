import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";
import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { AuditAction, createAuditLog } from "@/lib/audit";
import { limitUserMutation } from "@/lib/ratelimit";

async function handlePOST() {
  if (isClerkMode()) return legacyEndpointGoneResponse();
  const { auth } = await import("@/lib/auth");
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = await limitUserMutation(id, "auth-mutate", 15);
  if (limited) return limited;

  await prisma.user.update({ where: { id }, data: { sessionVersion: { increment: 1 } } });
  await createAuditLog({ userId: id, action: AuditAction.SESSIONS_REVOKED });
  return NextResponse.json({ success: true });
}

export const POST = observeRoute("/api/auth/revoke-sessions", "POST", handlePOST);
