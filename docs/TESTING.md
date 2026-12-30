# Testing & Verification Guide

All Docker integration suites spin up isolated temporary networks, databases, and containers and tear them down automatically. Do not point them at production data.

## Static & Unit Checks

```powershell
npm exec --workspace=web -- tsc --noEmit
npm run lint --workspace=web
npm test
npm audit --audit-level=low
npm audit --omit=dev --audit-level=low
$env:DATABASE_URL = "postgresql://fixture:fixture@localhost:5432/fixture"
node node_modules/prisma/build/index.js validate --schema apps/web/prisma/schema.prisma
node node_modules/prisma/build/index.js validate --schema apps/worker/prisma/schema.prisma
$env:CLOUDSCALE_REDIS_SECRET_FILE = "D:/CloudScale-workspace/secrets/redis-auth/redis.secret"
docker compose config --quiet
```

For native local `web`/`worker` terminals outside Compose, also export `REDIS_PASSWORD_FILE` (pointing to your private secret file) and `CLOUDSCALE_REDIS_AUTH_REQUIRED=1`. See [DEVELOPMENT.md](DEVELOPMENT.md#redis-setup-and-migration).

## Isolated Integration Suites

```powershell
# Phase 1–4 core lifecycle, auth, proxy security, Redis restart & migrations
.\scripts\Test-Phase4.ps1 -Suite Core

# Phase 5 GitHub App webhook fixtures, exact SHA, previews, mail sink & Copilot action safety
.\scripts\Test-Phase4.ps1 -Suite Phase5Browser

# Phase 7 observability stack, alert fire/resolve & collector-off deployment probe
.\scripts\Test-Phase4.ps1 -Suite Phase7

# Phase 6A cloud Compose local rehearsal (HTTPS, ingress, webhook auth, restart & teardown)
.\infra\scripts\Test-CloudCompose.ps1

# Phase 8 PostgreSQL 16 + pgvector migration, rollback, retrieval & backup/restore
node scripts/Test-Phase8Database.cjs --real

# Phase 8 Clerk-native real-model Copilot browser test (requires local Ollama + test keys)
$env:CLOUDSCALE_PHASE8_CLERK_PK = "<pk_test_...>"
$env:CLOUDSCALE_PHASE8_CLERK_SK = "<sk_test_...>"
.\scripts\Test-Phase4.ps1 -Suite Phase8 -CopilotBrowserOnly
```

Synthetic Clerk test identities created during `Phase8` are automatically removed in `finally` and logged in `clerk-synthetic-cleanup.json`.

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

See [FINAL_RELEASE_ACCEPTANCE_REPORT.md](FINAL_RELEASE_ACCEPTANCE_REPORT.md) for the authoritative `2026-12-30` verification matrix (**`278/278` unit tests** across `46` files, Redis ACL auth, non-root UID 1000 containers, `Core`/`Phase5Browser`/`Phase7`/`Phase6A`, Clerk-native real-model `Phase8`, `k6` baseline snapshot, and `0` vulnerabilities). Earlier frontend lab metrics remain archived in [PREMIUM_EXPERIENCE_FINAL_AUDIT.md](PREMIUM_EXPERIENCE_FINAL_AUDIT.md).
