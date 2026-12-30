import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";
import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { validatePassword } from "@/lib/password";
import { AuditAction, createAuditLog } from "@/lib/audit";
import { limitUserMutation } from "@/lib/ratelimit";

async function handlePOST(request: Request) {
  if (isClerkMode()) return legacyEndpointGoneResponse();
  const { auth } = await import("@/lib/auth");
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = await limitUserMutation(id, "auth-mutate", 15);
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const current = body?.currentPassword;
  const next = body?.newPassword;
  if (typeof current !== "string" || typeof next !== "string" || Buffer.byteLength(next) > 72 ||
      !validatePassword(next).valid) {
    return NextResponse.json({ error: "Enter your current password and a valid new password." }, { status: 400 });
  }
  const user = await prisma.user.findUnique({ where: { id }, select: { password: true } });
  if (!user?.password || !await bcrypt.compare(current, user.password)) {
    return NextResponse.json({ error: "Current password is incorrect." }, { status: 403 });
  }
  const password = await bcrypt.hash(next, 12);
  const changed = await prisma.user.updateMany({
    where: { id, password: user.password },
    data: { password, sessionVersion: { increment: 1 } },
  });
  if (!changed.count) return NextResponse.json({ error: "Password changed concurrently. Sign in again." }, { status: 409 });
  await createAuditLog({ userId: id, action: AuditAction.PASSWORD_CHANGED });
  return NextResponse.json({ success: true });
}

export const POST = observeRoute("/api/auth/change-password", "POST", handlePOST);
