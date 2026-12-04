import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AuditAction, createAuditLog } from "@/lib/audit";

async function handlePOST() {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await prisma.user.update({ where: { id }, data: { sessionVersion: { increment: 1 } } });
  await createAuditLog({ userId: id, action: AuditAction.SESSIONS_REVOKED });
  return NextResponse.json({ success: true });
}

export const POST = observeRoute("/api/auth/revoke-sessions", "POST", handlePOST);
