-- Additive identity mapping. Existing CloudScale IDs and legacy credentials remain intact.
ALTER TABLE "User" ADD COLUMN "clerkUserId" TEXT,
ADD COLUMN "identityDisabledAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_clerkUserId_key" ON "User"("clerkUserId");

CREATE TABLE "ClerkIdentityState" (
    "clerkUserId" TEXT NOT NULL,
    "lastEventAt" BIGINT NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "providerDisabledAt" TIMESTAMP(3),
    "profileConflictAt" TIMESTAMP(3),
    CONSTRAINT "ClerkIdentityState_pkey" PRIMARY KEY ("clerkUserId")
);

CREATE TABLE "ClerkWebhookDelivery" (
    "id" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClerkWebhookDelivery_pkey" PRIMARY KEY ("id")
);
