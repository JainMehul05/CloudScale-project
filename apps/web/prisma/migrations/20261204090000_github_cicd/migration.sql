BEGIN;
CREATE TYPE "DeploymentTrigger" AS ENUM ('MANUAL', 'GITHUB_PUSH', 'GITHUB_PULL_REQUEST');
ALTER TABLE "Deployment"
  ADD COLUMN "trigger" "DeploymentTrigger" NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "commitSha" TEXT,
  ADD COLUMN "gitRef" TEXT,
  ADD COLUMN "pullRequest" INTEGER,
  ADD COLUMN "githubDeliveryId" TEXT,
  ADD COLUMN "githubSource" JSONB,
  ADD COLUMN "retirementReason" TEXT,
  ADD COLUMN "resourcesRemovedAt" TIMESTAMP(3),
  ADD COLUMN "githubReportedState" TEXT,
  ADD COLUMN "githubStatusAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "githubStatusRetryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX "Deployment_projectId_githubDeliveryId_key" ON "Deployment"("projectId", "githubDeliveryId");
CREATE INDEX "Deployment_projectId_trigger_pullRequest_createdAt_idx" ON "Deployment"("projectId", "trigger", "pullRequest", "createdAt");
CREATE INDEX "Deployment_retirementReason_resourcesRemovedAt_idx" ON "Deployment"("retirementReason", "resourcesRemovedAt");

CREATE TABLE "GitHubConnection" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "installationId" TEXT NOT NULL,
  "repositoryId" TEXT NOT NULL,
  "repository" TEXT NOT NULL,
  "productionBranch" TEXT NOT NULL,
  "autoDeploy" BOOLEAN NOT NULL DEFAULT false,
  "previews" BOOLEAN NOT NULL DEFAULT false,
  "settings" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GitHubConnection_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GitHubConnection_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GitHubConnection_projectId_key" ON "GitHubConnection"("projectId");
CREATE INDEX "GitHubConnection_installationId_repositoryId_idx" ON "GitHubConnection"("installationId", "repositoryId");

CREATE TABLE "GitHubDelivery" (
  "id" TEXT NOT NULL,
  "installationId" TEXT NOT NULL,
  "event" JSONB NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  CONSTRAINT "GitHubDelivery_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GitHubDelivery_processedAt_nextAttemptAt_idx" ON "GitHubDelivery"("processedAt", "nextAttemptAt");
COMMIT;
