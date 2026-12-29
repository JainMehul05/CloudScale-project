# Development Guide

## Prerequisites

- Node.js 24 & npm workspaces
- Docker Desktop (Linux engine)
- PowerShell 5.1+ (Windows) or Bash (macOS/Linux)

## Keeping Caches on D: (Windows)

If your `C:` drive is tight, redirect caches and test artifacts to `D:`:

```powershell
npm config set cache "D:\CloudScale-workspace\npm-cache" --location=user
$env:PLAYWRIGHT_BROWSERS_PATH = "D:\Codex-Creative-Studio\runtimes\playwright-browsers"
```

## Everyday Commands

```powershell
# Install dependencies (from monorepo root)
npm ci

# Start local PostgreSQL & Redis
docker compose up -d postgres redis

# Validate & apply migrations (web lineage for fresh DBs)
$env:DATABASE_URL = "postgresql://cloudscale:cloudscale123@localhost:5432/cloudscale?schema=public"
node node_modules/prisma/build/index.js migrate deploy --schema apps/web/prisma/schema.prisma

# Dev servers (separate terminals)
npm run dev --workspace=web
npm run dev --workspace=worker

# Static checks & unit tests
npm exec --workspace=web -- tsc --noEmit
npm run lint --workspace=web
npm test

# Rebuild & restart web container
docker compose up -d --build web
```

## Dual Prisma Migration Lineages

Both `apps/web/prisma/` and `apps/worker/prisma/` carry matching forward migrations so older databases on either lineage can migrate forward without rewriting history. Use `apps/web/prisma/schema.prisma` for fresh databases. If an existing local dev database was originally initialized on the worker lineage (containing `20260815153338_add_health_check_state` / `20260815174001_add_deployment_url`), back it up with `pg_dump` and apply pending migrations using `--schema apps/worker/prisma/schema.prisma`. Never run `prisma migrate reset` on a database containing data you want to keep.

## Workspace & Frontend Conventions

- Path alias: `@/*` → `apps/web/src/*`.
- Fonts: local licensed `.woff2` + `OFL` files under `apps/web/public/fonts/` (no external font fetches during Docker builds).
- Protected 3D files: `apps/web/src/components/third/InfrastructureScene.tsx`, `infrastructure-renderer.ts`, `living-timeline.ts`.
- Auth convenience redirects: `/login` → `/auth/signin`, `/signup` & `/register` → `/auth/register`, `/auth/verify` → `/auth/verify-email`.
- Password policy: `12+` characters with uppercase, lowercase, number, and symbol (`apps/web/src/lib/password.ts`).
