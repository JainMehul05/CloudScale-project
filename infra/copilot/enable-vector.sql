-- Operator setup, after the regular Prisma migrations. Safe to repeat.
BEGIN;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;

-- Vectors are rebuildable. Readable tenant content stays in its original table.
CREATE TABLE IF NOT EXISTS public."CopilotEmbedding" (
  "sourceKey" text PRIMARY KEY,
  "deploymentId" text REFERENCES public."Deployment"(id) ON DELETE CASCADE,
  "logId" text REFERENCES public."DeploymentLog"(id) ON DELETE CASCADE,
  "contentHash" text NOT NULL,
  model text NOT NULL,
  dimensions integer NOT NULL CHECK (dimensions BETWEEN 1 AND 4096),
  embedding public.vector NOT NULL,
  "indexedAt" timestamptz NOT NULL DEFAULT now(),
  CHECK (public.vector_dims(embedding) = dimensions),
  CHECK (("deploymentId" IS NULL AND "logId" IS NULL AND "sourceKey" LIKE 'guide:%') OR
         ("deploymentId" IS NOT NULL AND "sourceKey" NOT LIKE 'guide:%'))
);
CREATE INDEX IF NOT EXISTS "CopilotEmbedding_deployment_idx" ON public."CopilotEmbedding" ("deploymentId");
CREATE INDEX IF NOT EXISTS "CopilotEmbedding_log_idx" ON public."CopilotEmbedding" ("logId");
CREATE INDEX IF NOT EXISTS "CopilotEmbedding_age_idx" ON public."CopilotEmbedding" ("indexedAt");
COMMIT;
