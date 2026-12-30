import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { isEmailDeliveryConfigured } from "@/lib/email";
import { observeRoute } from "@/lib/telemetry";
import { limitUserMutation } from "@/lib/ratelimit";

async function getPreferences() {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { deploymentNotifications: true } });
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const deliveries = await prisma.notificationDelivery.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { id: true, projectName: true, outcome: true, state: true, createdAt: true, sentAt: true },
  });
  return NextResponse.json({
    deploymentNotifications: user.deploymentNotifications,
    emailConfigured: isEmailDeliveryConfigured(),
    deliveries,
  });
}

async function updatePreferences(request: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = await limitUserMutation(userId, "auth-mutate", 30);
  if (limited) return limited;
  const body = await request.json().catch(() => null);
  if (typeof body?.deploymentNotifications !== "boolean") {
    return NextResponse.json({ error: "Choose whether to receive deployment outcome emails." }, { status: 400 });
  }
  const enabled = body.deploymentNotifications;
  await prisma.$transaction(async tx => {
    await tx.user.update({ where: { id: userId }, data: { deploymentNotifications: enabled } });
    if (!enabled) await tx.notificationDelivery.updateMany({
      where: { userId, state: "PENDING" },
      data: { state: "SKIPPED" },
    });
  });
  return NextResponse.json({ deploymentNotifications: enabled });
}

export const GET = observeRoute("/api/auth/notification-preferences", "GET", getPreferences);
export const PATCH = observeRoute("/api/auth/notification-preferences", "PATCH", updatePreferences);
