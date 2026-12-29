import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";
import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/ratelimit";

async function handleDELETE(request: Request) {
  if (isClerkMode()) return legacyEndpointGoneResponse();
  const { auth } = await import("@/lib/auth");
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limit = await checkRateLimit({ key: `account:delete:${id}`, limit: 5, windowMs: 900000 });
  if (!limit.success) return NextResponse.json({ error: "Too many attempts." }, { status: 429 });
  const body = await request.json().catch(() => null);
  const user = await prisma.user.findUnique({ where: { id }, select: { password: true } });
  if (typeof body?.password !== "string" || !user?.password || !await bcrypt.compare(body.password, user.password)) {
    return NextResponse.json({ error: "Current password is incorrect." }, { status: 403 });
  }

  try {
    const removed = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "User" WHERE "id" = ${id} AND "password" = ${user.password} FOR UPDATE
      `;
      if (!locked.length) return false;
      if (await tx.project.count({ where: { userId: id } })) return false;
      await tx.user.delete({ where: { id } });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    if (!removed) return NextResponse.json({ error: "Delete your projects before deleting the account." }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Account deletion is unavailable." }, { status: 503 });
  }
}

export const DELETE = observeRoute("/api/auth/delete-account", "DELETE", handleDELETE);
