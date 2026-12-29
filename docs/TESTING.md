# Testing & Verification Guide

All Docker integration suites spin up isolated temporary networks, databases, and containers and tear them down automatically. Do not point them at production data.

## Static & Unit Checks

```powershell
npm exec --workspace=web -- tsc --noEmit
npm run lint --workspace=web
npm test
$env:DATABASE_URL = "postgresql://fixture:fixture@localhost:5432/fixture"
node node_modules/prisma/build/index.js validate --schema apps/web/prisma/schema.prisma
docker compose config --quiet
```

## Isolated Integration Suites

```powershell
# Phase 1–4 core lifecycle, auth, proxy security, Redis restart & migrations
.\scripts\Test-Phase4.ps1 -Suite Core

# Phase 5 GitHub App webhook fixtures, exact SHA, previews & Copilot action safety
.\scripts\Test-Phase4.ps1 -Suite Phase5

# Phase 7 browser QA across all 11 authenticated routes (+ optional axe & video)
.\scripts\Test-Phase4.ps1 -Suite Phase7Browser

# Phase 8 PostgreSQL 16 + pgvector migration, rollback, retrieval & backup/restore
node scripts/Test-Phase8Database.cjs

# Phase 8 real-model Copilot browser test (requires local Ollama with qwen3 + all-minilm)
.\scripts\Test-Phase4.ps1 -Suite Phase8 -CopilotBrowserOnly
```

## Public Frontend & Accessibility QA

```powershell
$env:CLOUDSCALE_QA_URL = "http://127.0.0.1:3000"
$env:CLOUDSCALE_LIVING_BROWSERS = "edge,firefox"
node scripts/test-living-public.cjs
```

Tests 11 viewports (`320×568` through `1920×1080`), pointer responsiveness, idle ambient motion, hover transitions, touch scrolling, offscreen suspension, WebGL context recovery, reduced-motion opt-in, save-data, no-WebGL, no-JS, and tagged WCAG 2.2 AA axe-core checks.

## Offline Terraform Validation

```powershell
Push-Location infra/terraform
terraform init -backend=false -plugin-dir="D:\CloudScale-workspace\terraform-cache"
terraform validate
terraform test
Pop-Location
```

## Latest Verified Results

See [PREMIUM_EXPERIENCE_FINAL_AUDIT.md](PREMIUM_EXPERIENCE_FINAL_AUDIT.md) for exact commands, outputs, Lighthouse lab scores (`100/100/100/100` desktop, `99/100/100/100` mobile), and scroll frame-interval measurements.
