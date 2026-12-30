# CloudScale

**Self-hosted PaaS that builds GitHub repositories into hardened Docker workloads, with real-time logs, tenant-scoped observability, and an optional local AI Deployment Copilot.**

[![CI — Application](https://github.com/JainMehul05/CloudScale-project/actions/workflows/application.yml/badge.svg)](https://github.com/JainMehul05/CloudScale-project/actions/workflows/application.yml)
[![CI — Phase 6A Infrastructure](https://github.com/JainMehul05/CloudScale-project/actions/workflows/infrastructure.yml/badge.svg)](https://github.com/JainMehul05/CloudScale-project/actions/workflows/infrastructure.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16.5-171717?style=flat&logo=nextdotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19.2-171717?style=flat&logo=react&logoColor=e5cfaa)
![TypeScript 5](https://img.shields.io/badge/TypeScript-5.9-171717?style=flat&logo=typescript&logoColor=e5cfaa)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16%20%2B%20pgvector-171717?style=flat&logo=postgresql&logoColor=e5cfaa)
![License: MIT](https://img.shields.io/badge/License-MIT-e5cfaa?style=flat)

![CloudScale Field Station Hero](docs/screenshots/hero-desktop.jpg)

---

## Why CloudScale?

Modern deployment platforms make shipping fast, but hide the build pipeline, logs, infrastructure, and failure analysis behind opaque hosted services. CloudScale puts the complete release lifecycle on infrastructure you control:

- **Predictable builds:** Exact Git SHA checkout via GitHub App or manual repository URL into isolated Docker builds.
- **Hardened runtime:** Non-privileged workload containers with read-only rootfs, resource limits, health checks, and credential-stripping proxy routing.
- **Full operational visibility:** Recorded pipeline stages, SSE live + historical logs, tenant-scoped monitoring, and Prometheus / Grafana / Loki / Tempo observability overlays.
- **Evidence-grounded local AI:** Optional Ollama (`qwen3` + `all-minilm` + `pgvector`) Deployment Copilot that cites exact worker logs, separates confirmed facts from unknowns, and requires explicit single-use human approval before rebuilding or rolling back a verified revision.

---

## Product Tour

All screenshots below were captured from the live local production build running against isolated fixtures.

### Living Infrastructure (Scroll-Driven WebGL2 Experience)

Six synchronized WebGL2 chapters (`Connect` → `Build` → `Deploy` → `Observe` → `Understand` → `Recover`) with exploded procedural geometry, projected scientific leader lines, a clickable `01`–`06` stage-jump rail, a pointer-reactive Canvas 2D dot field, and full reduced-motion / no-WebGL fallbacks.

| Exploded Build Layers (`02 — Build`) | Evidence Module (`05 — Understand`) | Approval Circuit (`06 — Recover`) |
| :---: | :---: | :---: |
| ![Exploded Docker image layers](docs/screenshots/living-build-exploded.jpg) | ![Copilot evidence module](docs/screenshots/living-understand.jpg) | ![Human approval circuit](docs/screenshots/living-recover.jpg) |

### Interactive Showcase & Authentication

| Interactive Synthetic Copilot Showcase | Real Workspace Capture Mode |
| :---: | :---: |
| ![Interactive Copilot recovery preview](docs/screenshots/showcase-copilot.jpg) | ![Captured real enabled Copilot workspace](docs/screenshots/showcase-capture.jpg) |

| Sign In | Create Account (Live Password Checklist) |
| :---: | :---: |
| ![Sign in page](docs/screenshots/auth-signin.jpg) | ![Registration with live password validation](docs/screenshots/auth-register.jpg) |

### Authenticated Operator Workspace

| Dashboard Overview | Project Directory |
| :---: | :---: |
| ![Dashboard overview](docs/screenshots/dashboard.jpg) | ![Project directory](docs/screenshots/projects.jpg) |

| Failed Deployment Timeline | Real Local-Model Copilot Diagnosis |
| :---: | :---: |
| ![Failed deployment pipeline and logs](docs/screenshots/deployment-failed.jpg) | ![Real Qwen3 Copilot diagnosis with cited evidence](docs/screenshots/copilot.jpg) |

| Monitoring & Deployment Outcomes | Logs Explorer |
| :---: | :---: |
| ![Monitoring console](docs/screenshots/monitoring.jpg) | ![Logs Explorer terminal](docs/screenshots/logs.jpg) |

### Responsive Mobile

| Compact Hero (`320×568`) | Mobile Interactive Showcase (`390×844`) |
| :---: | :---: |
| <img src="docs/screenshots/mobile-hero.jpg" width="260" alt="Compact mobile hero" /> | <img src="docs/screenshots/mobile-showcase.jpg" width="260" alt="Mobile showcase tabs" /> |

> **Note on Windows reduced-motion:** If Windows **Animation effects** (`MinAnimate`) are turned off, CloudScale respects `prefers-reduced-motion: reduce` and displays a prominent **`Enable scroll animation`** button in the hero so visitors can opt into the live 3D scroll sequence for the session.

---

## Features by Phase

| Phase | Scope | Current Status |
| --- | --- | --- |
| **1 — Foundation** | Next.js 16 + React 19 + TS monorepo, PostgreSQL 16, Prisma migrations, Redis, BullMQ, Docker Compose | Verified locally |
| **2 — Deployment Engine** | Exact Git SHA checkout, Dockerfile detection, build isolation, SSE logs, health checks, failure persistence | Verified locally |
| **3 — Lifecycle** | Start, stop, restart, cancel, delete, history, database-to-queue recovery, worker restart convergence (via `lifecycle-queue` without web Docker socket) | Verified locally |
| **4 — Auth & Multi-Tenancy** | Clerk-managed auth (`@clerk/nextjs` 7.15: GitHub, Google, Email+Password, Email OTP, recovery), Svix webhook sync, internal UUID mapping, anti-takeover tombstones, explicit legacy Auth.js rollback-only, AES-256-GCM env vars | Verified live (Google OAuth, Email OTP, JIT provisioning, anti-takeover) + isolated Core suite |
| **5 — GitHub CI/CD & Previews** | GitHub App discovery, signed webhooks, exact SHA deploys, PR previews, fork denial, disconnect | Verified locally (`Test-Phase4.ps1 -Suite Phase5` PASS; live GitHub App requires external HTTPS endpoint & credentials) |
| **6A — Terraform (AWS)** | VPC, single-node EC2, IAM, SSM, IMDSv2, encryption, offline-tested policies (`8/8` tests) | Offline verified (`fmt`, `init -backend=false`, `validate`, `8/8` tests PASS) |
| **6B — AWS Provisioning** | Production deployment runbook & bootstrap/release scripts | Prepared / deferred (no billable AWS resources created) |
| **7 — Observability** | Metrics, correlated traces, Loki/Tempo/Prometheus/Alertmanager/Grafana overlay, tenant monitoring UI, alert firing & resolved webhooks | Verified locally (`Test-Phase4.ps1 -Suite Phase7` PASS + all config validators PASS) |
| **8 — Local AI Copilot** | Ollama (`qwen3` + `all-minilm`), `pgvector`, evidence citations, single-use human-approved rollbacks | Verified locally (`Test-Phase8Database.cjs --real`, `vitest.evaluation.mts` `24/24`, Clerk-native browser workflow + rollback PASS) |

---

## Architecture Overview

```mermaid
flowchart LR
  User["Developer / Browser"] -->|HTTPS / UI & API| Web["apps/web (Next.js 16)"]
  GH["GitHub App Webhooks"] -->|HMAC-verified POST| Web
  Web -->|Auth, projects, deployments, logs| PG["PostgreSQL 16 (+ optional pgvector)"]
  Web -->|Enqueue jobs| Redis["Redis 7 (BullMQ + Pub/Sub)"]
  Redis -->|deployment-queue & lifecycle-queue| Worker["apps/worker (Node.js + Dockerode)"]
  Worker -->|Clone exact SHA, build & lifecycle| Docker["Docker Engine (Hardened Workloads)"]
  Worker -->|Stream logs & status| Redis
  Redis -->|SSE logs:deploymentId| Web
  Web -->|Optional local inference| Ollama["Ollama (qwen3 + all-minilm)"]
  Web -.->|Optional OTLP / scrape| Obs["Prometheus / Grafana / Loki / Tempo"]
  Worker -.->|Optional OTLP / scrape| Obs
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for detailed Mermaid diagrams covering the deployment lifecycle, GitHub webhooks, Copilot retrieval/approval flow, AWS EC2 architecture, and observability stack.

---

## Tech Stack

- **Frontend:** Next.js 16.5 (App Router, Webpack), React 19.2, TypeScript 5.9, Tailwind CSS 4, Base UI, Framer Motion, Recharts, Lucide, native WebGL2 + Canvas 2D, local licensed `Instrument Sans` / `IBM Plex Mono` / `Space Grotesk` (`OFL`).
- **Backend & Worker:** Node.js 24, Clerk Auth (`@clerk/nextjs` 7.15.3 default; legacy NextAuth v5 beta rollback-only), Prisma ORM 6.19, PostgreSQL 16 (`pgvector` 0.8.7 optional), Redis 7, BullMQ 6, Dockerode 5 (worker only), Zod 4, Pino, OpenTelemetry, `prom-client`.
- **AI / Infrastructure:** Ollama (`qwen3:4b-instruct-2507-q4_K_M`, `all-minilm:22m`), Terraform 1.13.5, Docker Compose, GitHub Actions, Prometheus, Alertmanager, Grafana, Loki, Tempo.

---

## Repository Structure

```text
CloudScale-project/
├── apps/
│   ├── web/                 # Next.js 16 frontend, API routes, Prisma schema, tests
│   └── worker/              # BullMQ worker, Docker build/run engine, metrics, tests
├── packages/                # Shared GitHub & observability helpers
├── infra/
│   ├── compose/             # Local/production Compose overrides & env example
│   ├── copilot/             # pgvector compose & SQL bootstrap
│   ├── observability/       # Prometheus, Alertmanager, Loki, Tempo, Grafana JSON
│   ├── scripts/             # Server bootstrap, release activation & policy checks
│   └── terraform/           # Offline-verified AWS Phase 6A Terraform + tests
├── scripts/                 # Isolated Phase 4–8 test runners & QA scripts
├── docs/
│   ├── screenshots/         # Optimized real application screenshots
│   ├── ARCHITECTURE.md      # Detailed Mermaid system diagrams
│   ├── DEVELOPMENT.md       # Local workflow & conventions
│   ├── DEPLOYMENT.md        # Compose & AWS release guidance
│   ├── TESTING.md           # Full verification & benchmark guide
│   ├── SECURITY.md          # Security architecture & audit summary
│   ├── GENAI-COPILOT.md     # Local Ollama + pgvector Copilot guide
│   ├── INFRASTRUCTURE.md    # Terraform Phase 6A/6B overview
│   └── PREMIUM_EXPERIENCE_*.md  # Field Station design, progress & final audit
└── .github/                 # CI workflows, issue/PR templates, Dependabot
```

---

## Quick Start (Local Docker Stack)

### Prerequisites
- **Node.js 24** with npm workspaces
- **Docker Desktop** running its Linux engine (`docker --context desktop-linux version --format '{{.Server.Version}}'`)
- **Git**

### 1. Install dependencies & configure `.env`

```powershell
git clone https://github.com/JainMehul05/CloudScale-project.git
cd CloudScale-project
npm ci
Copy-Item .env.example .env
```

Set `CLOUDSCALE_AUTH_PROVIDER="clerk"`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` (and optional `CLERK_WEBHOOK_SIGNING_SECRET` when exposing HTTPS webhooks), plus `ENV_ENCRYPTION_KEY` (32+ chars, shared between web and worker), `DATABASE_URL`, and `REDIS_HOST`/`REDIS_PORT` in `.env`. See [docs/CLERK_SETUP.md](docs/CLERK_SETUP.md) and [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for optional mail, proxy IP header, GitHub App, and Copilot settings.

Create the private Redis password file and set `CLOUDSCALE_REDIS_SECRET_FILE` before starting Compose. **Existing installations must convert snapshot-only Redis volumes before recreation.** Follow [Redis setup and migration](docs/DEVELOPMENT.md#redis-setup-and-migration). Use `CLOUDSCALE_PUBLIC_URL` for the browser origin and a separate random `CLOUDSCALE_ACTION_SIGNING_SECRET` for new installations.

### 2. Start infrastructure & apply migrations

```powershell
docker compose up -d postgres redis
$env:DATABASE_URL = "postgresql://cloudscale:cloudscale123@localhost:5432/cloudscale?schema=public"
node node_modules/prisma/build/index.js migrate deploy --schema apps/web/prisma/schema.prisma
```

### 3. Build & start web + worker

```powershell
docker compose up -d --build web worker
```

Open **`http://localhost:3000`** (health check: `http://localhost:3000/api/health`).
Clerk routes: `/auth/clerk/sign-in`, `/auth/clerk/sign-up`, `/dashboard/account`. Auth aliases (`/login`, `/signup`, `/register`, `/auth/signin`, `/auth/register`) redirect seamlessly in Clerk mode.

---

## Verification & Testing

```powershell
npm exec --workspace=web -- tsc --noEmit
npm run lint --workspace=web
npm test
node scripts/Test-Phase8Database.cjs
.\scripts\Test-Phase4.ps1 -Suite Core
.\scripts\Test-Phase4.ps1 -Suite Phase5
.\scripts\Test-Phase4.ps1 -Suite Phase7
```

Latest verified test results (`2026-12-30`, see [docs/FINAL_RELEASE_ACCEPTANCE_REPORT.md](docs/FINAL_RELEASE_ACCEPTANCE_REPORT.md)):
- **Unit & policy suites:** `apps/web` `tsc --noEmit` **0 errors** · `eslint` **0/0** · `35/35` files / **`205/205`** Vitest · `apps/worker` `12/12` files / **`79/79`** Vitest (**`284/284` total**) · `npm audit` (full & `--omit=dev`) **0 vulnerabilities** · `check-compose.sh` **PASS** (incl. `enable_icc: "false"`).
- **Runtime hardening:** `cloudscale_web` and `cloudscale_worker` healthy as non-root `node` (UID 1000) with `read_only: true`, UID-1000 `tmpfs`, `mem_limit: 1024m`, `cap_drop: [ALL]`, `no-new-privileges:true`, `pids_limit: 256`, pinned `node:24-alpine` digest, `v2` per-record env encryption, hourly TTL cleanup, mutation rate limiting, baseline CSP, strict `GIT_ALLOW_PROTOCOL=https`, `lifecycleWorker` `/ready`, and tightened Redis ACL (`NOAUTH`/`WRONGPASS`/`NOPERM` on destructive admin cmds).
- **Isolated Docker E2E suites (fresh closure run):** `Core` (`closure/Core.log`), `Phase5Browser` (`closure/Phase5Browser.log`), `Phase7` (`closure/Phase7.log`, incl. collector-off probe), and `Phase6A` local cloud Compose rehearsal (`closure/CloudCompose.log`) **all PASS**.
- **Phase 6A Terraform 1.13.5:** `fmt`, `init -backend=false`, `validate`, **`8/8` tests PASS** (CI green).
- **Real Local AI Copilot (Ollama v`0.40.21` on RTX 4050):** `Test-Phase8Database.cjs --real` (`pgvector` `0.8.7` + `all-minilm:22m`) **PASS** · Clerk-native `phase8-browser.cjs` (real inference, cancellation, citations, outage/retry, approved rollback, tenant isolation, contrast) **PASS** · `vitest.evaluation.mts` (`qwen3:4b-instruct-2507-q4_K_M`) **`24/24` PASS** (min `2.27 s`, med `3.04 s`, max `9.64 s`).
- **Live Clerk auth & Clerk-native E2E:** Google OAuth, Email OTP (`email_code`), JIT provisioning, anti-takeover, **`21/21` cross-tenant assertions**, **`6/6` Svix webhook cases** (`3ed10f7`), and all 7 legacy `/api/auth/*` mutation routes returning `410 Gone`.
- **UI/UX, Themes & A11y:** **`0` Dark + `0` Light** `axe-core` WCAG 2.2 AA violations across all **12/12** authenticated routes (`3ed10f7`), **`0`** on `/` and `/auth/clerk/sign-in` (live CSP `errors: 0`, `lcpMs: 1920`), **`0`** across 4 Copilot widths + rollback completion, **`55/55`** responsive checks, `playbackToggles: 0`, `videoAdvancing: true`, 3D stage `0 → 4 → 0`.
- **Load testing (`grafana/k6:1.6.0`):** Fresh closure `baseline`: **`342` reqs / `11.30/s` / med `19.30 ms` / p95 `50.41 ms` / `0%` errors** *(earlier `3ed10f7` multi-profile run: `1,778` reqs, `0%` errors)*.

See [docs/TESTING.md](docs/TESTING.md) and [docs/PREMIUM_EXPERIENCE_FINAL_AUDIT.md](docs/PREMIUM_EXPERIENCE_FINAL_AUDIT.md) for full commands, results, and lab vs. field caveats.

---

## Documentation

| Guide | Purpose |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System, lifecycle, webhook, Copilot, AWS & observability diagrams |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Local dev setup, dual Prisma lineages & D: workspace tips |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Compose & future AWS release workflow |
| [docs/TESTING.md](docs/TESTING.md) | Unit, integration, browser, Terraform & benchmark suites |
| [docs/SECURITY.md](docs/SECURITY.md) | Security boundaries, redaction, threat mitigations & advisories |
| [docs/GENAI-COPILOT.md](docs/GENAI-COPILOT.md) | Ollama, Qwen3, pgvector & human-approval setup |
| [docs/INFRASTRUCTURE.md](docs/INFRASTRUCTURE.md) | Terraform Phase 6A/6B design & validation |
| [docs/FINAL_RELEASE_ACCEPTANCE_REPORT.md](docs/FINAL_RELEASE_ACCEPTANCE_REPORT.md) | Definitive pre-deployment acceptance report (real AI, Clerk E2E, `k6`, Dark/Light/Compact QA, security) |
| [docs/FINAL_SECURITY_ACCEPTANCE.md](docs/FINAL_SECURITY_ACCEPTANCE.md) | Threat model matrix, 42-route authorization audit & sanitized Git history summary |
| [docs/FINAL_AI_COPILOT_EVALUATION.md](docs/FINAL_AI_COPILOT_EVALUATION.md) | Live Ollama `qwen3` + `all-minilm` + `pgvector` benchmark & evaluation results |
| [docs/FINAL_FRONTEND_QA_REPORT.md](docs/FINAL_FRONTEND_QA_REPORT.md) | Public, auth & 12-route Dark/Light/Compact + 11-viewport accessibility QA |
| [docs/FINAL_BUG_FIX_REPORT.md](docs/FINAL_BUG_FIX_REPORT.md) | Complete bug & repair log for this release pass |
| [docs/FINAL_REMAINING_TASKS.md](docs/FINAL_REMAINING_TASKS.md) | Remaining user actions, external integrations & AWS deployment prerequisites |
| [docs/CLOUDSCALE_COMPLETE_PROJECT_REPORT.md](docs/CLOUDSCALE_COMPLETE_PROJECT_REPORT.md) | Earlier master project report (superseded by `FINAL_RELEASE_ACCEPTANCE_REPORT.md`) |
| [docs/FINAL_COMPLETE_TEST_REPORT.md](docs/FINAL_COMPLETE_TEST_REPORT.md) | Complete Phase 1–8 test matrix, bugs fixed & UI/UX report |
| [docs/CLERK_SETUP.md](docs/CLERK_SETUP.md) | Clerk auth configuration, webhooks & cutover checklist |
| [docs/PREMIUM_EXPERIENCE_FINAL_AUDIT.md](docs/PREMIUM_EXPERIENCE_FINAL_AUDIT.md) | Complete Field Station audit & requirement matrix |
| [docs/frontend-redesign.md](docs/frontend-redesign.md) | Four-generation frontend evolution history |

---

## Known Limitations

- **Live external integrations:** Live GitHub App webhook testing, hosted AWS EC2 provisioning (Phase 6B), and production alert receivers require external credentials and remain unprovisioned.
- **Browser/perf notes:** Real Safari / physical mobile devices were not tested locally (Edge + Firefox emulation only). Edge scrolls smoothly (`13.9 ms` wheel P95 / `7.1 ms` rapid P95); Firefox headless software WebGL2 stalls periodically (`236.1 ms` wheel / `152.78 ms` rapid P95, `6.94 ms` median).
- **Dependency audit:** `npm audit` and `npm audit --omit=dev` both report **0 vulnerabilities** (`--audit-level=low`, including unused `axios`/`groq-sdk` removal and dev-only `minimatch` patch).
- **Docker daemon isolation:** `cloudscale_web` has **no Docker socket mount** and **no `dockerode` dependency** — `stop`/`delete` delegate via BullMQ `lifecycle-queue`. However, `cloudscale_worker` still mounts `/var/run/docker.sock` to build and run workloads; do **not** expose CloudScale publicly for untrusted multi-tenant builds until builds run on an isolated builder host/rootless BuildKit/sandbox. See [docs/SECURITY.md](docs/SECURITY.md).

---

## Roadmap

- Live GitHub App verification on an authorized repository.
- Authorized AWS single-node deployment (Phase 6B) with TLS & external alert routing.
- Automated deployment cleanup / disk-retention policies.
- Rootless Docker / isolated build daemon (`BuildKit` / DinD) for untrusted builds.

## Contributing & Security

- Contributions: see [CONTRIBUTING.md](CONTRIBUTING.md).
- Security vulnerabilities: see [SECURITY.md](SECURITY.md).

## License

Project-owned source code is licensed under the [MIT License](LICENSE). Locally bundled font families under `apps/web/public/fonts/` retain their respective SIL Open Font License (`OFL`) files.
