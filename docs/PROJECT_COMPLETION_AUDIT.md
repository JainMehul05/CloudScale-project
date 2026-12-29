# CloudScale — Project Completion Audit

- **Audited baseline commit:** `8516900954424b480eaa131b0ad7cb337cf73653` (`main`)
- **Pre-audit checkpoint:** `D:/CloudScale-workspace/checkpoints/cloudscale-audit-baseline-8516900-20261229-150932.zip` (`3.91 MB`, SHA256 `5752A0549DD99EE07DAFABA3E36344E02FBD3A401BFB07C548FFFFC3237ED9ED`)
- **Unrelated local items preserved untouched:** `D null`, `M opencode.json`, `?? apps/web/AGENTS.md`, `?? apps/web/public/videos/cloudscale-auth.mp4.mp4`
- **Protected 3D files verified untouched:** `InfrastructureScene.tsx`, `infrastructure-renderer.ts`, `living-timeline.ts` (**zero diff vs `f3646f1`**)

## Completion Labels Used

- **Verified complete:** Implementation and relevant tests pass.
- **Locally verified:** Works in the local environment but has not been externally validated.
- **Partially complete:** Some functionality works, but requirements remain.
- **Externally blocked:** Requires credentials, a public endpoint, or external service.
- **Not complete:** Missing, broken, or unverified.

## Phase-by-Phase Status Summary

| Phase | Scope | Status | Key Evidence |
| --- | --- | --- | --- |
| Phase 1 — Foundation | Monorepo, Next.js 16, TS, Prisma, Redis, BullMQ, Compose | **Locally verified** | `tsc` 0 errors, ESLint 0 errors (14 warnings), `npm test` 140/140, `docker compose config --quiet` |
| Phase 2 — Deployment Engine | Git checkout, Docker build, resource limits, health check, failure handling | **Locally verified** | `Core` & `Phase5` isolated suites, controlled build failure, health-check failure preservation; worker build isolation remains a release blocker for untrusted builds |
| Phase 3 — Deployment Lifecycle | Queue, start, stop, restart, cancel, delete, recovery, worker interruption | **Locally verified** | BullMQ `lifecycle-queue` (web decoupled from Docker socket), `POST /api/deployments/[id]/cancel`, `Core` PASS incl. overlapping stops & worker SIGKILL redelivery |
| Phase 4 — Auth & Multi-Tenancy | Registration, login, logout, email verification, revocation, ownership, AES-256-GCM | **Locally verified** (forgot-password **Not complete**; live email **Externally blocked**) | `Core` PASS incl. cross-tenant denials, password hashing, expiry, session revocation, account deletion |
| Phase 5 — GitHub CI/CD & Previews | App discovery, HMAC webhooks, retries, exact SHA, PR previews, fork denial, disconnect | **Locally verified** (live GitHub App **Externally blocked**) | `Phase5` PASS against deterministic local fixture |
| Phase 6A — Terraform (AWS) | Single-node EC2 VPC/SG/IAM/IMDSv2/EBS Terraform + offline tests | **Verified complete** (offline only) | `terraform fmt`, `validate`, `8/8` mocked tests (`v1.13.5`) |
| Phase 6B — AWS Provisioning | Real cloud provisioning & live deployment | **Externally blocked** | Not executed; no billable AWS resources created |
| Phase 7 — Observability | Metrics, OTLP traces, Loki, Tempo, Prometheus, Alertmanager, 7 Grafana dashboards | **Locally verified** (production alert receivers **Externally blocked**) | Full `Phase7` PASS incl. worker-down alert firing & resolved webhooks; `Phase7Browser` PASS |
| Phase 8 — Local AI Copilot | Ollama (`qwen3` + `all-minilm`), `pgvector 0.8.7`, citations, single-use approvals | **Locally verified** | `Phase8DB` PASS, `Phase5` action safety PASS, `Phase8 -CopilotBrowserOnly` PASS (from `5f1107f`, Copilot source unchanged) |
| Security — Web Docker Socket | Remove `/var/run/docker.sock` & `dockerode` from `cloudscale_web` | **Verified complete** | `0` mounts on `cloudscale_web`, `check-compose.sh` guard, runtime `existsSync === false` check in `Core`/`Phase5` |
| Security — Worker Build Isolation | Untrusted Dockerfile builds executed via host Docker daemon | **Partially complete** | `docker-client.js` supports TLS remote `DOCKER_HOST`; isolated ephemeral builder / rootless BuildKit still required before public untrusted builds |
| Frontend & Protected 3D | Field Station UI, Settings persistence, WCAG 2.2 AA, 6-stage 3D | **Locally verified** (real Safari/physical mobile untested) | `Phase7Browser` 11 routes × 2 widths = 0 axe violations; `auth-3d` PASS; Edge + Firefox public QA 0 failures |

## Repository Inventory

### Applications & Workspaces
- `apps/web` — Next.js 16.5 (App Router, Webpack), React 19.2, TypeScript 5.9, Tailwind CSS 4, NextAuth v5 beta, Prisma 6.19, Vitest (21 files / **106 tests**). **Zero `dockerode` dependency.**
- `apps/worker` — Node.js 24 background worker, BullMQ 6.9.6, Dockerode 5, Prisma 6.19, OpenTelemetry, `prom-client`, Vitest (8 files / **34 tests**). Runs both `deployment-queue` and `lifecycle-queue`.
- `packages/` — Shared CommonJS helpers: `github.cjs` (`.d.cts`) and `observability.cjs` (`.d.cts`).

### API Routes (34 routes) + Internal Route (1)
- Auth: `auth/[...nextauth]`, `auth/register`, `auth/session`, `auth/verify-email`, `auth/resend-verification`, `auth/update-profile`, `auth/change-password`, `auth/revoke-sessions`, `auth/delete-account`
- Projects: `projects`, `projects/stats`, `projects/[id]`, `projects/[id]/deploy`, `projects/[id]/env`, `projects/[id]/env/[envId]`, `projects/[id]/github`
- Deployments: `deployments`, `deployments/[id]/status`, `deployments/[id]/logs` (SSE), `deployments/[id]/start`, `deployments/[id]/stop`, `deployments/[id]/restart`, **`deployments/[id]/cancel`**, `deployments/[id]/delete`
- Observability & Health: `health`, `live`, `ready`, `monitoring`, `monitoring/logs`, `activity`, plus internal `/internal/metrics` (bearer-token protected)
- GitHub: `github/webhook` (HMAC-SHA256 verified)
- Copilot: `copilot`, `copilot/actions`, `copilot/actions/[id]`

## Issues Discovered & Resolved in Latest Audit

1. **Docker socket mounted on internet-facing `cloudscale_web` (Critical):** Removed `/var/run/docker.sock`, `DOCKER_HOST`, `dockerode`, and `@types/dockerode` from `web`; moved `stop` and `delete` container operations onto BullMQ `lifecycle-queue` handled by `apps/worker/lifecycle-worker.js` with ownership label checks; added CI guard in `infra/scripts/check-compose.sh` and runtime assertions in `phase4-api.cjs` / `phase5-api.cjs`. Added test-only `dockerprobe` in `Test-Phase4.ps1`.
2. **Worker `DOCKER_HOST` parser bug (Medium):** `worker.js` treated all `DOCKER_HOST` values as Unix socket paths; extracted `apps/worker/docker-client.js` supporting `unix://`, `tcp://`, and TLS-verified `https://` (`DOCKER_CERT_PATH` required).
3. **Missing user-initiated deployment cancellation & project-page `Stop` bug (High):** Added `POST /api/deployments/[id]/cancel` (reusing `retirementReason: 'cancelled'`), added `Cancel` button to deployment detail & project pages, restricted `Stop` in `projects/[id]/page.tsx` strictly to `RUNNING` (previously offered `Stop` on `BUILDING`/`STARTING`/`HEALTH_CHECK`, causing HTTP `400`), and surfaced API JSON error messages in `deployments/[id]/page.tsx`.
4. **Dependency vulnerabilities (High/Moderate):** `npm audit` and `npm audit --omit=dev` now report **0 vulnerabilities** (down from 4).
5. **Settings contract, persistence & WCAG 2.2 AA defects (Medium/High):** Made email `readOnly` with explanatory note, surfaced server error, persisted Notifications & Appearance preferences in `window.localStorage` (with honest server-email/theme disclosures), added accessible `aria-label` to toggle checkboxes, added `aria-pressed` to theme options, enlarged password visibility eye buttons from `16×16px` to **`36×36px`** (resolving WCAG 2.2 AA SC 2.5.8 `target-size` violation caught by `Phase7Browser`), and removed unused `interface UserData`.
6. **Project detail timestamp consistency (Low):** Unified release history timestamp on `projects/[id]/page.tsx` to 24h `h23` format matching Deployment details & Monitoring.
7. **Stale documentation inaccuracies (Low):** Fixed `/api/webhooks/github` → `/api/github/webhook` and `PENDING`/`DEPLOYED` → `QUEUED`/`RUNNING` in `docs/ARCHITECTURE.md`; updated `README.md` npm audit status and Docker socket model; updated `docs/DEVELOPMENT.md` with worker-lineage DB upgrade note.
8. **Live local dev PostgreSQL migration lag (Discovered, preserved untouched):** Existing local `cloudscale_postgres` volume (`19` users, `10` projects, `1` deployment) is on the worker Prisma lineage and **4 migrations behind** (`20261121090000_phase4_foundation`–`20261206090000_copilot`). Left untouched to protect existing data; documented safe backup + migrate command in `docs/KNOWN_LIMITATIONS.md`.
