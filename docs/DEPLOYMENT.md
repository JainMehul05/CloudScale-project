# Deployment Guide

## 1. Local Docker Compose Deployment

1. Copy `.env.example` to `.env` and set strong random values for `NEXTAUTH_SECRET` and `ENV_ENCRYPTION_KEY` (32+ characters, shared by web and worker).
2. Start PostgreSQL and Redis:
   ```powershell
   docker compose up -d postgres redis
   ```
3. Apply database migrations:
   ```powershell
   $env:DATABASE_URL = "postgresql://cloudscale:cloudscale123@localhost:5432/cloudscale?schema=public"
   node node_modules/prisma/build/index.js migrate deploy --schema apps/web/prisma/schema.prisma
   ```
4. Build and start the web and worker containers:
   ```powershell
   docker compose up -d --build web worker
   ```
5. Verify health:
   ```powershell
   Invoke-WebRequest http://localhost:3000/api/health -UseBasicParsing
   ```

## 2. Optional Overlays

- **Observability (Prometheus, Alertmanager, Grafana):** see [phase7-observability.md](phase7-observability.md) and `infra/observability/compose.yml`.
- **Diagnostics (OTel Collector, Loki, Tempo):** add `infra/observability/compose.diagnostics.yml`.
- **pgvector database for Copilot retrieval:** see [GENAI-COPILOT.md](GENAI-COPILOT.md) and `infra/copilot/compose.vector.yml`.

## 3. Production AWS Deployment (Phase 6A/6B)

CloudScale includes an offline-verified Terraform design for a trusted single-node EC2 host under `infra/terraform/` and activation scripts under `infra/scripts/`.

- **Status:** Phase 6A is offline-verified (`terraform validate` + `8/8` tests). Phase 6B (actual AWS provisioning) has **not** been executed and requires explicit operator authorization before creating billable resources.
- Full runbooks: [phase6a-aws.md](phase6a-aws.md), [phase6b-aws-deployment.md](phase6b-aws-deployment.md), and [INFRASTRUCTURE.md](INFRASTRUCTURE.md).
