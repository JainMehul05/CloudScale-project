# Deployment Guide

## 1. Local Docker Compose Deployment

1. Copy `.env.example` to `.env` and configure:
   - `CLOUDSCALE_AUTH_PROVIDER="clerk"`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, and `CLERK_SECRET_KEY` (see [CLERK_SETUP.md](CLERK_SETUP.md)).
   - Strong random values for `ENV_ENCRYPTION_KEY` (32+ chars, shared by web and worker), `NEXTAUTH_SECRET`, and (recommended for new installs) a separate `CLOUDSCALE_ACTION_SIGNING_SECRET` (32+ chars).
   - `CLOUDSCALE_PUBLIC_URL="http://localhost:3000"` (or your HTTPS origin in production).
   - A private Redis secret file path in `CLOUDSCALE_REDIS_SECRET_FILE` (outside the repo, readable by UID 1000). **Existing snapshot-only Redis volumes must be converted to AOF before recreation** — follow [Redis setup and migration](DEVELOPMENT.md#redis-setup-and-migration).
   - Optional `CLOUDSCALE_DOCKER_SOCKET_GID` on Linux hosts where `/var/run/docker.sock` is not GID `0` (Docker Desktop defaults to `0`).
2. Start PostgreSQL and authenticated Redis:
   ```powershell
   docker compose up -d --wait postgres redis
   ```
3. Apply database migrations (`15` directories under `apps/web/prisma/migrations/`):
   ```powershell
   $env:DATABASE_URL = "postgresql://cloudscale:cloudscale123@localhost:5432/cloudscale?schema=public"
   node node_modules/prisma/build/index.js migrate deploy --schema apps/web/prisma/schema.prisma
   ```
   *(For remote TLS databases such as Supabase Preview, set `DATABASE_SSL_CA` or `DATABASE_SSL_CA_FILE` — never both — and `DATABASE_SSL_REQUIRED=1` where TLS is mandatory. `packages/database.cjs` enforces strict CA + hostname verification for Prisma clients via `sslaccept=strict&sslcert=...` and `apps/web/src/lib/dependency-health.ts` enforces the same CA for the `pg` `/api/ready` probe. Never use a read-only Redis user for `REDIS_URL`; when connecting to managed TLS Redis like Upstash, provide the standard read-write `rediss://default:...` URI without legacy `REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD`/`REDIS_PASSWORD_FILE` variables set.)*
4. Optional queue isolation & key rotation:
   - Set `CLOUDSCALE_QUEUE_PREFIX` (1–32 chars `[a-zA-Z0-9_-]`, default `bull`) consistently on web and worker to isolate BullMQ queues sharing one Redis instance.
   - Use `node scripts/rotate-env-encryption-key.cjs` (dry-run default; `--apply --rollback-file <path>`; `--rollback <path>`) to rotate `ENV_ENCRYPTION_KEY` transactionally using env-only secrets (`DATABASE_URL`, `OLD_ENV_ENCRYPTION_KEY`, `NEW_ENV_ENCRYPTION_KEY`, optional `DATABASE_SSL_CA`/`DATABASE_SSL_CA_FILE`).
5. Build and start the non-root (`node`, UID 1000) web and worker containers:
   ```powershell
   docker compose up -d --build --wait web worker
   ```
6. Verify health (web `/api/health` & `/api/ready`, plus worker loopback `/ready` checking BullMQ/Redis/PostgreSQL):
   ```powershell
   Invoke-WebRequest http://localhost:3000/api/health -UseBasicParsing
   Invoke-WebRequest http://localhost:3000/api/ready -UseBasicParsing
   docker exec cloudscale_worker node -e "fetch('http://127.0.0.1:9464/ready').then(r=>process.exit(r.ok?0:1))"
   ```
   *(For isolated hosted Preview worker acceptance, use `scripts/Test-PreviewWorker.cjs` via a disposable `cs_probe_<8-hex>` schema/role with `CLOUDSCALE_CONFIRMED_PREVIEW_PROJECT=sltupmsjnrfiodpnmnlw`, `CLOUDSCALE_PUBLIC_EXECUTION=0`, and strict `DATABASE_SSL_CA_FILE`. Always drop the disposable role/schema, remove any `cs-test-*` Docker network, and verify zero leftover `cs-test-<hex>:*` keys remain in Redis without calling `FLUSHDB`/`FLUSHALL`.)*

## 2. Optional Overlays

- **Observability (Prometheus, Alertmanager, Grafana):** see [phase7-observability.md](phase7-observability.md) and `infra/observability/compose.yml`.
- **Diagnostics (OTel Collector, Loki, Tempo):** add `infra/observability/compose.diagnostics.yml`.
- **pgvector database for Copilot retrieval:** see [GENAI-COPILOT.md](GENAI-COPILOT.md) and `infra/copilot/compose.vector.yml`.

## 3. Production AWS Deployment (Phase 6A/6B)

CloudScale includes an offline-verified Terraform design for a trusted single-node EC2 host under `infra/terraform/`, `infra/compose/compose.aws.yml` (`isolated` mode enforcing separate runtime/builder mTLS daemons and zero Docker socket mount on `web`/`worker`), and activation scripts under `infra/scripts/release-cloudscale.sh`.

- **Status:** Phase 6A is offline-verified (`terraform validate` + `8/8` tests + `check-compose.sh` + local Compose rehearsal). Phase 6B (actual AWS provisioning) has **not** been executed and requires explicit operator authorization before creating billable resources.
- Full runbooks: [phase6a-aws.md](phase6a-aws.md), [phase6b-aws-deployment.md](phase6b-aws-deployment.md), and [INFRASTRUCTURE.md](INFRASTRUCTURE.md).

## Current release prerequisites

- For real Copilot action approvals, configure a dedicated random CLOUDSCALE_ACTION_SIGNING_SECRET of at least 32 characters, even when Clerk is active. A public example NEXTAUTH_SECRET is unsuitable. The current local guard rejects weak or template signing secrets; configure a strong secret privately before deploying it. The published Preview revision remains unchanged until authorized.
- Hosted Prisma CLI migrations require an explicit strict CA path in the connection URL (sslmode=require, sslaccept=strict, sslcert pointing to the verified provider CA). Runtime clients and readiness use the shared CA configuration. Never target the personal or production schema with fixture migrations.
- Record the exact deployment commit, health/readiness and successful application, monitoring and Vercel checks. Verify zero disposable roles/schemas/sessions, Redis keys and Docker test resources. On the latest approved cleanup all were verified zero and the original Preview schema retained 21 tables and 15 applied migrations.
