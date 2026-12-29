# Clerk Authentication Architecture & Setup

CloudScale uses **Clerk** (`@clerk/nextjs@7.15.3`) as its primary identity provider and **PostgreSQL / Prisma** as the sole source of truth for internal user IDs, roles, projects, deployments, and tenant authorization.

## Responsibility split

- **Clerk manages**: sign-up, sign-in, email/password, email OTP, email verification, password recovery, Google OAuth, GitHub OAuth, sessions, and active-device management (`/dashboard/account`).
- **CloudScale manages**: internal `User.id` (UUID), `User.clerkUserId` unique mapping, `ClerkIdentityState` tombstones/out-of-order tracking, `ClerkWebhookDelivery` replay deduplication, project ownership, deployment ownership, GitHub App installations, AI Copilot authorization, and notification preferences.

## Key implementation files

- `apps/web/src/lib/auth-mode.ts` — single mode switch (`clerk` default; legacy Auth.js rollback requires **both** `CLOUDSCALE_AUTH_PROVIDER=legacy-authjs` and `CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK=1`, never implicit).
- `apps/web/src/lib/clerk-identity.ts` — `resolveCloudScaleUser()` (verified primary email, tombstone checks, idempotent JIT provisioning, `P2002` race safety, blocks silent email-only takeover) and `processClerkWebhookEvent()` (replay + monotonic timestamp checks, non-destructive `user.deleted`).
- `apps/web/src/lib/auth-session.ts` — centralized `auth()` adapter used across API routes and server handlers.
- `apps/web/src/proxy.ts` — Next.js 16 `proxy.ts` combining `allowsRequestOrigin()` CSRF checks with `clerkMiddleware()` (fails closed with `503` / setup redirect when keys are absent).
- `apps/web/src/app/api/webhooks/clerk/route.ts` — Svix signature verification via `verifyWebhook()` from `@clerk/nextjs/webhooks`.
- `apps/web/src/app/auth/clerk/sign-in/[[...signIn]]/page.tsx` & `sign-up/[[...signUp]]/page.tsx` — styled Clerk flows inside the persistent glassmorphic `AuthVideoShell`.
- `apps/web/src/app/dashboard/account/[[...profile]]/page.tsx` — Clerk `<UserProfile />` portal.
- `scripts/clerk-migration.cjs` — dry-run inventory by default; write mode strictly gated to approved synthetic `cloudscale_clerk_fixture_*` databases with `sk_test_` keys.

## Legacy Auth.js retirement

When Clerk mode is active (default), all legacy Auth.js endpoints (`/api/auth/[...nextauth]`, `register`, `otp/request`, `forgot-password`, `reset-password`, `change-password`, `resend-verification`, `verify-email`, `revoke-sessions`, `update-profile`, `delete-account`) return **`410 Gone`**. Legacy rollback code remains isolated behind the two explicit flags strictly pending approved final cutover and dependency removal (`next-auth`, `@auth/prisma-adapter`).

## Pricing & free-tier summary (verified via Clerk docs)

- Free tier includes up to **50,000 Monthly Retained Users (MRU)** per application with unlimited applications, customizable flows, standard brute-force protection, and no credit card required.
- Development OAuth credentials are managed by Clerk; production requires registering your own Google/GitHub OAuth apps and production domain.
- No paid Clerk plan or add-on is enabled or required by CloudScale.

## External-service availability trade-off

If Clerk is unreachable or misconfigured, CloudScale **fails closed** (denies new sessions and returns `503` on protected API requests rather than falling back to Auth.js). Already-queued worker deployment jobs continue operating independently without calling Clerk.

## Redirect URLs

- Sign-in: `/auth/clerk/sign-in`
- Sign-up: `/auth/clerk/sign-up`
- Fallback after auth: `/dashboard`
- Account identity portal: `/dashboard/account`

See [CLERK_MANUAL_SETUP_CHECKLIST.md](./CLERK_MANUAL_SETUP_CHECKLIST.md) for the exact step-by-step setup.
