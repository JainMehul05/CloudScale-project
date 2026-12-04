BEGIN;
CREATE TYPE "Environment" AS ENUM ('DEVELOPMENT', 'PREVIEW', 'PRODUCTION');

ALTER TABLE "Deployment" ADD COLUMN "environment" "Environment" NOT NULL DEFAULT 'PRODUCTION';

ALTER TABLE "EnvironmentVariable"
  ADD COLUMN "environment" "Environment" NOT NULL DEFAULT 'PRODUCTION';
CREATE UNIQUE INDEX "EnvironmentVariable_projectId_key_environment_key"
  ON "EnvironmentVariable"("projectId", "key", "environment");
DROP INDEX "EnvironmentVariable_projectId_key_key";

ALTER TABLE "User"
  ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lockedUntil" TIMESTAMP(3);

CREATE TABLE "AuditLog" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "action" TEXT NOT NULL,
  "metadata" JSONB,
  "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "ActivityLog" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "action" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "Project_userId_idx" ON "Project"("userId");
CREATE INDEX "Deployment_projectId_status_idx" ON "Deployment"("projectId", "status");
CREATE INDEX "Deployment_status_createdAt_idx" ON "Deployment"("status", "createdAt");
CREATE INDEX "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt");
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");
CREATE INDEX "ActivityLog_userId_createdAt_idx" ON "ActivityLog"("userId", "createdAt");
COMMIT;
