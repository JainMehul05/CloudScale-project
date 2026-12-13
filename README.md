# CloudScale

A self-hosted deployment platform that builds Git repositories into Docker workloads.

## About

CloudScale is a cloud-native Platform-as-a-Service (PaaS) that allows developers to deploy applications directly from GitHub repositories using Docker containers.

## Features

- Manual deployments, health checks, and streaming build logs
- Start, stop, restart, and delete controls for owned deployments
- NextAuth accounts, email verification, session revocation, and project ownership
- GitHub App integration, branch-triggered deployments, and pull-request previews
- Saved worker logs, deployment pipeline inspection, and tenant-scoped monitoring
- Optional local Deployment Copilot with cited evidence and approval-gated recovery

## Living Infrastructure

Scroll through six WebGL2 chapters, from the selected Git revision to an approved recovery. The camera, components and technical labels move together. The signed-in workspace lets operators inspect actual pipeline events, saved and live logs, runtime signals and Copilot evidence. All six explanations and responsive illustrations remain available in reduced-motion and graphics-unavailable modes.

![Living Infrastructure desktop landing page](docs/media/living-infrastructure-desktop.jpg)

These workspace previews were captured from local fixtures. [Failed deployment](apps/web/public/living/deployment.webp) · [Monitoring](apps/web/public/living/monitoring.webp) · [Logs Explorer](apps/web/public/living/logs.webp) · [Copilot investigation](apps/web/public/living/copilot.webp)

See the [frontend architecture](docs/LIVING_INFRASTRUCTURE_ARCHITECTURE.md), [design history](docs/frontend-redesign.md), and [release audit](docs/LIVING_INFRASTRUCTURE_FINAL_AUDIT.md).

## Tech Stack

### Frontend
- Next.js
- React
- TypeScript
- Tailwind CSS

### Backend
- Node.js
- PostgreSQL
- Prisma ORM

### Infrastructure
- Docker
- Redis and BullMQ

## Architecture

`apps/web` serves the dashboard and API. PostgreSQL stores users, projects, deployment state, and logs. BullMQ delivers jobs to `apps/worker`, which fetches source, builds a Docker image, creates a workload, and verifies health. Redis pub/sub streams new log entries to the dashboard. The worker reconciles queued deployment records after queue interruptions.

## Local setup

Use Node.js 24 and npm workspaces. Docker Desktop must expose its Linux engine. The web build uses a locally hosted font and Webpack, so it can compile without fetching web fonts.

Run `npm ci` from the root. Configure the environment below before starting the stack. For local Compose development, bring up PostgreSQL and Redis with `docker compose up -d postgres redis`, load the local database URL in your shell, and apply migrations before starting the web app and worker. Set the Docker socket and health-check host to match the environment when running the worker outside Compose.

For a fresh disposable database, use the migration history under `apps/web/prisma`. Set `DATABASE_URL` for that database and run:

```powershell
node node_modules/prisma/build/index.js migrate deploy --schema apps/web/prisma/schema.prisma
```

Start the web and worker with `docker compose up -d --build web worker`. Visit port 3000 on the host and check `/api/health` for database connectivity. If running the services directly for development, use `npm run dev --workspace=web` and `npm run dev --workspace=worker` in separate shells.

For a database already on the worker migration lineage, first check its applied migration names. This patch carries the same forward migration in both directories so the existing lineage can be used without rewriting applied migrations. Use only the matching history. Older databases with deployments before the status-enum migration, projects before ownership was introduced, or changes previously applied with schema push require review on a copy before applying migrations. Do not reset an existing database to resolve drift.

Set `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, and `ENV_ENCRYPTION_KEY` at runtime. The web and worker must share the same encryption key. For verification mail, set `VERIFICATION_MAIL_ENDPOINT` to an HTTP mail sender that accepts `from`, `to`, `subject`, and `text` JSON, and configure `VERIFICATION_MAIL_FROM` and optionally `VERIFICATION_MAIL_API_KEY`. In tests, use a local capture endpoint that implements this contract. Previously issued verification links use the old token format and should be reissued.

Set `TRUSTED_CLIENT_IP_HEADER` only behind a trusted proxy that overwrites that header with a single client IP and prevents direct traffic to the web process. Without it, callers share a fallback IP bucket. Redis unavailability denies authentication requests governed by the limiter.

Password changes and session revocation invalidate all existing sessions for that user. Delete deployments before deleting their project. Delete projects before deleting the account.

Under **Projects** in the dashboard, create a project with an HTTPS GitHub URL and branch. The initial manual deployment uses the configured repository and writes progress to the deployment log. To configure automation for a project, open **Settings → GitHub** and follow the [GitHub App setup](docs/github-cicd.md).

## Verification

```powershell
npm test
npm run lint --workspace=web
npm exec --workspace=web -- tsc --noEmit
.\scripts\Test-Phase4.ps1 -Suite Core
.\scripts\Test-Phase4.ps1
.\scripts\Test-Phase4.ps1 -Suite Phase5
.\scripts\Test-Phase4.ps1 -Suite Phase5Browser
```

See [integration test scopes](scripts/PHASE4.md) and [GitHub CI/CD verification](docs/github-cicd.md). Docker integration tests create and tear down their own networks, workloads, and databases.

## Monitoring

The tenant dashboard includes deployment activity, recent failures, and a searchable Logs Explorer. Operators can enable local Prometheus, Alertmanager, and Grafana, with an optional diagnostic overlay for Loki and Tempo. See the [observability runbook](docs/phase7-observability.md) for setup, access controls, and isolated verification commands.

## Deployment Copilot

The optional Copilot uses a local Ollama model and authorized deployment evidence to explain failures, show citations, and retain conversations for the selected deployment. PostgreSQL with pgvector adds semantic retrieval. Eligible GitHub production builds can be rebuilt or rolled back after explicit approval. Follow the [local setup and verification guide](docs/phase8-copilot.md).

## AWS Phase 6A

The repository includes an offline-testable Terraform design for a trusted single-node EC2 deployment. The design includes encrypted storage, Session Manager access, controlled HTTPS ingress, and a release activation script. See [architecture and D: workspace guidance](docs/phase6a-aws.md), [Terraform validation](infra/terraform/README.md), and the [future AWS deployment runbook](docs/phase6b-aws-deployment.md).

### Verify local engine access

From the same PowerShell session that will run the integration suite:

```powershell
docker context show
docker --context desktop-linux version --format '{{.Server.Version}}'
docker compose config --quiet
```

The second command must print a server version. Compose configuration validation only checks the configuration. If the named pipe returns access denied, compare the same command in your normal Docker Desktop PowerShell session before changing contexts or restarting services. Use a disposable database and fixture accounts for integration checks. The root Compose file has fixed container names and host ports, so a project-name override alone does not isolate it from an existing stack.
