# Clerk Migration Report

## Executive summary

CloudScale has been migrated to **Clerk-managed authentication** (`@clerk/nextjs@7.15.3`) as its primary and default provider (`CLOUDSCALE_AUTH_PROVIDER="clerk"`). All credential-independent architecture, identity mapping, Svix webhook verification, `410 Gone` legacy retirement guards, custom frosted-glass UI integration, unit/security tests, and independent security-review remediations are complete and verified.

Live Clerk development keys (`CloudScale` app `app_3O9oNuGHUfQggNAaCNi6naRYrfh`, dev instance `ins_3O9oNtUBzE2YQ2WjTjBU4e9GYOX`) are configured locally in `.env`, the 3 additive Prisma migrations are applied cleanly to `cloudscale_postgres`, and live **Google OAuth**, **Email OTP (`email_code`)**, **JIT provisioning**, and **anti-takeover conflict protection** are verified end-to-end. Transferring the 20 existing legacy PostgreSQL users and removing legacy `next-auth` dependencies remain strictly **pending explicit approval**.

## Previous vs. new architecture

- **Previous (Auth.js v5):** Custom credentials, custom HMAC email OTP, custom password reset tokens, custom GitHub/Google OAuth callbacks, custom email delivery requirement (Resend), and JWT session cookie (`cloudscale.session-token`).
- **New (Clerk + CloudScale PostgreSQL):**
  - Clerk manages identity, passwords, email verification, email OTP, password recovery, Google/GitHub OAuth, sessions, and `/dashboard/account`.
  - CloudScale PostgreSQL remains the sole source of truth for internal `User.id` (UUID), `User.clerkUserId` unique mapping, `ClerkIdentityState` tombstones/out-of-order tracking, `ClerkWebhookDelivery` replay deduplication, roles, project/deployment ownership, GitHub App installations, AI Copilot, and notification preferences.

## Key implementation

- `apps/web/src/lib/auth-mode.ts` — explicit mode gate (defaults to `clerk`; legacy rollback requires both `CLOUDSCALE_AUTH_PROVIDER=legacy-authjs` and `CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK=1`, never implicit).
- `apps/web/src/lib/clerk-identity.ts` — verified primary email enforcement, tombstone checks, idempotent JIT provisioning with `P2002` race handling, anti-takeover block against email-only linking, monotonic webhook processing, non-destructive `user.deleted` preserving projects/deployments.
- `apps/web/src/lib/auth-session.ts` — centralized `auth()` adapter migrated across all authenticated API routes, `/deployments/[id]`, and tests.
- `apps/web/src/proxy.ts` — Next.js 16 `proxy.ts` combining `allowsRequestOrigin()` CSRF checks with `clerkMiddleware()` and fail-closed `503` / setup redirect when keys are absent.
- `apps/web/src/app/api/webhooks/clerk/route.ts` — Svix signature verification via `verifyWebhook()` from `@clerk/nextjs/webhooks`.
- `apps/web/src/app/layout.tsx` — `export const dynamic = "force-dynamic";` with conditional `<ClerkProvider>` and anti-flash workspace preference hydration.
- `apps/web/src/app/auth/clerk/{sign-in,sign-up}` & `apps/web/src/app/dashboard/account` — styled inside CloudScale's persistent glassmorphic `AuthVideoShell` with honest `ClerkSetupNotice` fallback when unconfigured.
- `scripts/clerk-migration.cjs` — aggregate dry-run inventory by default; write mode restricted to approved synthetic `cloudscale_clerk_fixture_*` databases with `sk_test_` keys.
- All 11 legacy `/api/auth/*` endpoints return **`410 Gone`** when Clerk mode is active; the 4 retired credential endpoints now use dynamic `await import("@/lib/auth")` only inside the explicit rollback branch.

## Database & data preservation

- Byte-identical `apps/web/prisma/schema.prisma` and `apps/worker/prisma/schema.prisma` validated with Prisma 6.19.3.
- Backup `D:\CloudScale-workspace\backups\clerk-migration\pre-clerk-20261229-190543.dump` (SHA256 `712BEA1CA0B44AC782182AE801A03F74E9925AD4AECDF21FFD562CC98FDB1AC6`) restored in a disposable PostgreSQL 16 container:
  - Before: `20` users, `10` projects, `1` deployment.
  - Applied additive `20261229150000_deployment_notifications` and `20261229180000_clerk_identity`.
  - After: `20` users, `10` projects, `1` deployment, `0` mapped, all 3 new tables present.
- Live `cloudscale_postgres` migrated cleanly via `prisma migrate deploy` (all 15 migrations applied; `20` legacy users, `10` projects, `1` deployment preserved, plus `1` newly JIT-provisioned Clerk user = `21` total, `1` conflict tombstone recorded for an unverified legacy email collision).
- Added `apps/web/src/app/dashboard/layout.tsx` server-side identity guard + `apps/web/src/components/auth/DashboardAccessRecovery.tsx` and non-looping client `401` handling in `dashboard/page.tsx`, `dashboard/deployments/page.tsx`, and `dashboard/projects/page.tsx` to eliminate the sign-in ↔ dashboard redirect loop.

## Security review & remediation

Independent read-only review (`b5293700-21a7-46b8-a93d-2385970485d7`) found **0 Critical**, **2 High**, and **6 Medium** findings:

- Fixed **High #1**: disabled bridge ICC (`enable_icc: "false"`) on `cloudscale-workloads` in `docker-compose.yml`.
- Fixed **High #2**: added `@clerk_webhook` (`POST /api/webhooks/clerk`, `1MiB`) to `infra/compose/Caddyfile`.
- Fixed **Medium #3**: added `export const dynamic = "force-dynamic";` to `apps/web/src/app/layout.tsx`.
- Fixed **Medium #4**: conflict branch initializes `lastEventAt: BigInt(0)` and terminal `user.deleted` executes before the stale guard.
- Fixed **Medium #5 & Low #9**: `isolated-builder.js` rejects `.`/empty tar segments, verifies OCI `index.json` blob digest, checks post-load `Config.Volumes`, and broadens local-host denylist (`127.*`, `0.0.0.0`, `169.254.*`, `*.localhost`, trailing dots).
- Fixed **Medium #6**: `deployment-notifications.js` and `20261229190000_notification_disabled_guard` suppress notification emails for disabled/deleted users.
- Fixed **Medium #7**: added `nodev` / `noexec,nosuid` flags on workload `Tmpfs` mounts in `worker.js`.
- Fixed **Medium #8**: `docker-client.js` rejects insecure plaintext `tcp://` / `http://` remote `DOCKER_HOST`.
- Fixed **Low #10, #11, #15**: redacted Clerk/DB secrets (`sk_test_`/`sk_live_`/`whsec_`), forced `/(api|trpc)(.*)` and `/deployments/(.*)` through `proxy.ts` + `allowsRequestOrigin()`, converted 4 legacy routes to dynamic rollback imports.

## Verification summary

- `tsc --noEmit`: **0 errors**.
- `eslint`: **0 errors, 0 warnings** (all 14 pre-existing warnings cleaned).
- `web` Vitest: **33/33 files, 188/188 tests passed** (includes `auth-mode.test.ts`, `clerk-identity.test.ts`, `webhooks/clerk/route.test.ts`, and `410 Gone` assertions on `register`, `otp/request`, `reset-password`).
- `worker` Vitest: **9/9 files, 49/49 tests passed** (includes `isolated-builder.test.js`, `docker-client.test.js`, `lifecycle-worker.test.js`, `observability.test.js`).
- `npm audit --audit-level=low`: **0 vulnerabilities**.
- `infra/scripts/check-compose.sh`: **PASS**.
- Live HTTP probes (unconfigured Clerk mode): `/api/health => 200`, `/api/ready => 200`, `/api/auth/providers-config => 200`, `/api/projects => 503`, `POST /api/auth/{register,otp/request,reset-password,forgot-password} => 410`, `POST /api/webhooks/clerk => 503`, `/dashboard => 307 /auth/signin?error=ClerkUnconfigured`.
- Container isolation: `cloudscale_web` has `hasDockerSock=false`, `hasDockerHost=false`.
- Browser & axe: `0` WCAG 2.2 AA violations on `/auth/clerk/sign-in`, split video plays continuously (`readyState: 4`), transient retry added to `AuthVideoShell.tsx`, mobile env-var wrapping fixed in `ClerkSetupNotice.tsx`.

## Manual setup reduction & cost

Eliminated dev OAuth client setup, Resend requirement for auth emails, custom OTP secret management, and custom password reset infrastructure. Clerk free tier covers up to **50,000 MRU/month** (\$0). Resend remains optional strictly for deployment outcome emails.

## Remaining verdict

**Clerk architecture implemented, live-configured in development, migrated on PostgreSQL, and verified end-to-end for Google OAuth, Email OTP, JIT provisioning, and anti-takeover protection. Legacy `next-auth` dependency removal, existing 20-user cutover, and public HTTPS `CLERK_WEBHOOK_SIGNING_SECRET` setup remain optional/pending approval.**
