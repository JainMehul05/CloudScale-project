-- Only newly observed outcomes for verified users who explicitly opted in are queued.
ALTER TABLE "User" ADD COLUMN "deploymentNotifications" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "NotificationDelivery" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deploymentId" TEXT NOT NULL,
    "projectName" TEXT NOT NULL,
    "outcome" TEXT NOT NULL CHECK ("outcome" IN ('RUNNING', 'FAILED')),
    "state" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("state" IN ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED')),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "NotificationDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "NotificationDelivery_deploymentId_outcome_key" ON "NotificationDelivery"("deploymentId", "outcome");
CREATE INDEX "NotificationDelivery_state_nextAttemptAt_idx" ON "NotificationDelivery"("state", "nextAttemptAt");
CREATE INDEX "NotificationDelivery_userId_createdAt_idx" ON "NotificationDelivery"("userId", "createdAt");

CREATE FUNCTION cloudscale_enqueue_deployment_notice() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status IN ('RUNNING', 'FAILED') AND OLD.status <> NEW.status THEN
        INSERT INTO "NotificationDelivery" ("id", "userId", "deploymentId", "projectName", "outcome")
        SELECT NEW.id || ':' || NEW.status::text, p."userId", NEW.id, p.name, NEW.status::text
        FROM "Project" p JOIN "User" u ON u.id = p."userId"
        WHERE p.id = NEW."projectId"
          AND u."deploymentNotifications" = true AND u."emailVerified" IS NOT NULL
        ON CONFLICT ("deploymentId", "outcome") DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER cloudscale_deployment_notice AFTER UPDATE OF status ON "Deployment"
FOR EACH ROW EXECUTE FUNCTION cloudscale_enqueue_deployment_notice();

