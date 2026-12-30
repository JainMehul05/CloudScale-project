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

## Redis setup and migration

Use a different password for each environment. Place the file outside the repository in a private directory. On Windows restrict the directory to the operator, SYSTEM and administrators. For a **new** password file in an existing private directory, use PowerShell from the repository root.

```powershell
$env:CLOUDSCALE_REDIS_SECRET_FILE = 'D:/CloudScale-workspace/secrets/redis-auth/redis.secret'
node -e "require('node:fs').writeFileSync(process.env.CLOUDSCALE_REDIS_SECRET_FILE,require('node:crypto').randomBytes(32).toString('hex'),{flag:'wx',mode:0o600})"
```

Save only the absolute file path as `CLOUDSCALE_REDIS_SECRET_FILE` in the ignored root .env. Compose mounts the file at /run/secrets/cloudscale_redis. For native web and worker terminals export `REDIS_PASSWORD_FILE` pointing to the host file and `CLOUDSCALE_REDIS_AUTH_REQUIRED=1`. Do not set REDIS_PASSWORD alongside the file. Linux bind mounts must permit UID 1000 to read it. Keep credentials out of logs, arguments, tracked files and images.

For **existing snapshot-only Redis**, retain the running service. Stop new submissions, drain active jobs, stop web and worker, record the /data volume ID and inventory persistent queue keys. Run `docker exec cloudscale_redis redis-cli SAVE`, copy /data/dump.rdb to protected storage and verify with redis-check-rdb. Enable AOF **on that running instance** using `docker exec cloudscale_redis redis-cli CONFIG SET appendonly yes`. Check INFO persistence for aof_enabled=1, aof_rewrite_in_progress=0 and aof_last_bgrewrite_status=ok. Check the AOF manifest exists. See [Redis persistence guidance](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/). A snapshot-only volume is rejected at startup. If already stopped, bring the original volume back with the old configuration in isolation and perform the conversion first.

Use `docker compose up -d --wait redis` in place. Avoid down, renewal of anonymous volumes or pruning. Confirm the original /data volume and persistent keys, unauthenticated PING returning NOAUTH and `docker exec cloudscale_redis sh /usr/local/bin/cloudscale-redis-auth --ping` exiting zero. Then rebuild and start web and worker with --wait. Rotate during a drained maintenance window by updating the protected file, force-recreating Redis and both clients, then repeating the checks. Keep the prior file securely until verified. Restore it and recreate all three services if authentication fails. Clients cache mounted passwords until restart.

Set CLOUDSCALE_PUBLIC_URL to the exact browser origin and CLOUDSCALE_ACTION_SIGNING_SECRET to a unique random 32-byte hex value. During migration existing NEXTAUTH_URL and NEXTAUTH_SECRET remain fallbacks. Changing the signing secret invalidates outstanding approval tokens. Complete or reject pending proposals first. Clerk is authoritative unless both explicit rollback flags are set.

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
