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
| **3 — Lifecycle** | Start, stop, restart, delete, history, database-to-queue recovery, worker restart convergence | Verified locally |
| **4 — Auth & Multi-Tenancy** | NextAuth credentials, email verification, session revocation, ownership checks, AES-256-GCM env vars | Verified locally |
| **5 — GitHub CI/CD & Previews** | GitHub App discovery, signed webhooks, exact SHA deploys, PR previews, fork denial, disconnect | Verified with local GitHub fixture (live GitHub App pending external setup) |
| **6A — Terraform (AWS)** | VPC, single-node EC2, IAM, SSM, IMDSv2, encryption, offline-tested policies (`8/8` tests) | Offline verified |
| **6B — AWS Provisioning** | Production deployment runbook & bootstrap/release scripts | Prepared (no billable AWS resources created) |
| **7 — Observability** | Metrics, correlated traces, Loki/Tempo/Prometheus/Alertmanager/Grafana overlay, tenant monitoring UI | Browser + config verified (full alert-firing suite run in prior Phase 7 audit) |
| **8 — Local AI Copilot** | Ollama (`qwen3` + `all-minilm`), `pgvector`, evidence citations, single-use human-approved rollbacks | Verified locally with real models & pgvector `0.8.7` |

---

## Architecture Overview

```mermaid
flowchart LR
  User["Developer / Browser"] -->|HTTPS / UI & API| Web["apps/web (Next.js 16)"]
  GH["GitHub App Webhooks"] -->|HMAC-verified POST| Web
  Web -->|Auth, projects, deployments, logs| PG["PostgreSQL 16 (+ optional pgvector)"]
  Web -->|Enqueue jobs| Redis["Redis 7 (BullMQ + Pub/Sub)"]
  Redis -->|deployment-queue| Worker["apps/worker (Node.js + Dockerode)"]
  Worker -->|Clone exact SHA & build| Docker["Docker Engine (Hardened Workloads)"]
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
- **Backend & Worker:** Node.js 24, NextAuth v5 beta, Prisma ORM 6.19, PostgreSQL 16 (`pgvector` 0.8.7 optional), Redis 7, BullMQ 6, Dockerode 5, Zod 4, Pino, OpenTelemetry, `prom-client`.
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

Set strong values for `NEXTAUTH_SECRET`, `NEXTAUTH_URL` (`http://localhost:3000`), `ENV_ENCRYPTION_KEY` (32+ chars, shared between web and worker), `DATABASE_URL`, and `REDIS_HOST`/`REDIS_PORT` in `.env`. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for optional mail, proxy IP header, GitHub App, and Copilot settings.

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
Auth aliases supported: `/login` → `/auth/signin`, `/signup` & `/register` → `/auth/register`, `/auth/verify` → `/auth/verify-email`.

---

## Verification & Testing

```powershell
npm exec --workspace=web -- tsc --noEmit
npm run lint --workspace=web
npm test
node scripts/Test-Phase8Database.cjs
.\scripts\Test-Phase4.ps1 -Suite Core
.\scripts\Test-Phase4.ps1 -Suite Phase5
.\scripts\Test-Phase4.ps1 -Suite Phase7Browser
```

Latest verified **Field Station** lab benchmarks (3× Desktop + 3× Mobile Lighthouse on local `cloudscale_web` container):
- **Desktop:** `100` Perf · `100` A11y · `100` BP · `100` SEO · LCP `595–603 ms` · TBT `4–8 ms` · CLS `0.0055`
- **Mobile:** `99` Perf · `100` A11y · `100` BP · `100` SEO · LCP `2124–2141 ms` · TBT `49–59 ms` · CLS `0.0019`
- **Public QA (`test-living-public.cjs`):** Edge + Firefox, **0 failures**, **0 axe violations** across 11 viewports (`320×568`–`1920×1080`).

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
| [docs/PREMIUM_EXPERIENCE_FINAL_AUDIT.md](docs/PREMIUM_EXPERIENCE_FINAL_AUDIT.md) | Complete Field Station audit & requirement matrix |
| [docs/frontend-redesign.md](docs/frontend-redesign.md) | Four-generation frontend evolution history |

---

## Known Limitations

- **Live external integrations:** Live GitHub App webhook testing, hosted AWS EC2 provisioning (Phase 6B), and production alert receivers require external credentials and remain unprovisioned.
- **Browser/perf notes:** Real Safari / physical mobile devices were not tested locally (Edge + Firefox emulation only). Firefox headless rapid programmatic scroll P95 was `145.82 ms` (median `6.94 ms`).
- **Dependency advisories:** `npm audit --omit=dev` currently reports 4 transitive advisories (`es-toolkit`, `semver`, `cron-parser` via `bullmq`); tracked in [docs/SECURITY.md](docs/SECURITY.md).
- **Docker daemon access:** The worker mounts the Docker socket for building/running workloads — see [docs/SECURITY.md](docs/SECURITY.md) for production hardening notes.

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
