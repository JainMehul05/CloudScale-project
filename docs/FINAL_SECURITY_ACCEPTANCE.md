# CloudScale Final Security Acceptance Report

## Definitive verification

See [release acceptance](FINAL_RELEASE_ACCEPTANCE_REPORT.md) for the current revision. Source and runtime were independently reviewed twice (`PASS WITH NOTES`; all confirmed local defects repaired and unit-verified at `278/278` tests). Follow-up security hardening added IPv6 / IPv4-mapped IPv6 blocking and stream cleanup in `isolated-builder.js`, gated the RFC 1918 health-check fallback out of `isolated` mode, latched `timedOut`, reset GitHub status retry fields in `reconcile-interrupted.js`, rejected credentialed `publicUrl` in `github-deployments.js`, enforced a 32-char minimum on `CLOUDSCALE_ACTION_SIGNING_SECRET`, excluded `**/*.key` and TLS dirs from `.dockerignore`, and extended `release-cloudscale.sh` preflight checks for the Redis secret file, action signing key, and `isolated` TLS mount dirs. Windows secret readability, authenticated Redis queues, invalid-password rejection, snapshot-safe migration, isolated Linux archive permissions, non-root identities, dropped capabilities and explicit runtime boundaries were checked. The worker passed a Docker ping. No socket or Docker host was available to web. The default Redis user has broad permissions (`+@all`) over plaintext internal TCP for BullMQ; restrict it to private platform services. Both full and production npm audits returned zero findings after updating minimatch. These checks cannot guarantee that the code or Git history contains no secrets.

Clerk remains authoritative. The browser harness uses test keys only and validates internal identity. Seven legacy mutation routes returned 410. External integration configuration was absent. Retain explicit rollback-only dependencies until independent recovery and cutover sign-off. No public execution or production isolation claim is made. Review [owner actions](FINAL_REMAINING_TASKS.md) for history rotation and installation decisions.

## Earlier acceptance record

- **Date:** 2026-12-30 (IST)
- **Baseline reviewed:** `eae90dc660e4570f894a7e0bc6a417127e6183fe` (plus verified repairs in this release pass)
- **Review mode:** Independent read-only security review + live runtime/header/Clerk-native E2E verification + `npm audit`
- **Secret handling:** Zero secret values, API keys, tokens, hashes, or personal emails/names are printed anywhere in this document.

## Verdict Summary

- **Critical vulnerabilities in default Clerk mode:** **0**
- **High risk (deferred for hostile public multi-tenancy):** **1** (`SEC-01` — host Docker socket in `trusted-local` worker mode; explicitly blocked from public execution via `CLOUDSCALE_PUBLIC_EXECUTION`)
- **`npm audit --audit-level=low`:** **0 vulnerabilities** (after pruning unused `axios` and `groq-sdk` from `apps/worker/package.json`) — *note: 0 audit advisories does not guarantee complete security*
- **Web container Docker decoupling:** Verified live (`cloudscale_web` `hasDockerSock=false`, no `dockerode` dep, `compose.aws.yml` strips socket & `DOCKER_HOST` in `isolated` mode via `check-compose.sh`)
- **HTTP security headers:** Verified live on `cloudscale_web` (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Cache-Control: no-store` on `/api/health`)

## Findings Status Matrix

| ID | Severity | Domain | Original Finding | Current Status |
| --- | --- | --- | --- | --- |
| SEC-01 | High (Release Blocker for Public Hostile Multi-Tenancy) | Container Isolation | `cloudscale_worker` mounts `/var/run/docker.sock` in `trusted-local` mode; workloads share kernel and add `CHOWN`/`DAC_OVERRIDE`/`SETGID`/`SETUID`. | **DEFERRED / GATED** (`CLOUDSCALE_PUBLIC_EXECUTION=1` rejected; AWS Compose strips socket in `isolated` mode) |
| SEC-02 | Medium | Redis network authentication | ACL hash with a mounted credential shared by dedicated platform clients. | **CLOSED** by live migration, anonymous and wrong-password denial, PING, queue, pub/sub and restart probes. |
| SEC-03 | Medium | Platform containers | UID 1000, ALL capabilities dropped, no-new-privileges, bounded logs and processes. | **FIXED** (`read_only: true`, UID-1000 `tmpfs`, `mem_limit`, and digest-pinned `node:24-alpine` enabled) |
| SEC-04 | Medium | SSRF / Transport | `email.ts` `VERIFICATION_MAIL_ENDPOINT` lacked HTTPS/loopback check. | **FIXED** (mirrors `deployment-notifications.js` + blocks `169.254.*` & `metadata.google.internal`) |
| SEC-05 | Medium | Git Protocol | `git-repository.js` commit-fetch path inherits `GIT_ALLOW_PROTOCOL`. | **FIXED** (locked to `https` unless `CLOUDSCALE_ALLOW_FILE_GIT_FIXTURE=1` is set in disposable fixtures) |
| SEC-06 | Medium | Browser Headers / CSP | Missing HTTP security headers in `next.config.ts` and `Caddyfile`. | **PARTIALLY FIXED** (`nosniff`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, HSTS `includeSubDomains`, and baseline `Content-Security-Policy: object-src 'none'; base-uri 'self'; frame-ancestors 'none'` added; full nonce `script-src` CSP remains backlog) |
| SEC-07 | Medium | Input Validation | `PATCH /api/projects/[id]/env/[envId]` lacked JSON catch, type, and length caps. | **FIXED** + `11/11` regression tests |
| SEC-08 | Medium | Historical Git Exposure | `cloudscale_backup.sql` & `test_env.json` exist in past Git commits (`5187c83`, `bba0a5c`), removed from HEAD in `a3f1a13`. | **EXTERNAL ACTION** (rotate historically stored creds; coordinate `git filter-repo` if repo is shared/public; history NOT rewritten) |
| SEC-09 | Medium | Secret Hygiene | Static scrypt salt `'cloudscale-salt-v1'`, unvalidated key length, active `NEXTAUTH_SECRET` coupling in Copilot approval tokens. | **PARTIALLY FIXED** (`v2` per-record random scrypt salt + `v1` compat and min 32-char `CLOUDSCALE_ACTION_SIGNING_SECRET` implemented; `NEXTAUTH_SECRET` fallback remains until legacy Auth.js retirement) |
| SEC-10 | Medium | Documentation Honesty | `docs/SECURITY.md` & `SECURITY.md` held stale NextAuth/history/audit claims. | **FIXED** |
| SEC-11 | Low | Clerk Identity Sync | `user.updated` skipped verified primary email sync, wiped omitted `image_url`, used `Date.now()` fallback. | **FIXED** (`clerk-identity.test.ts` + atomic `createMany({ skipDuplicates: true })` + hourly 30-day processed TTL cleanup for `ClerkWebhookDelivery` and `GitHubDelivery` in `cleanup-records.js`, retaining unprocessed/dead-letter rows; `synthetic-fixture-v1` removed in `7939dbc`, accepting only `verified-v1`; **residual note:** previously signed GitHub webhook payloads could be replayed after 30-day dedup expiry) |
| SEC-12 | Low | Legacy Rollback Hygiene | Minor legacy Auth.js enumeration/disabled-user checks (unreachable in default Clerk mode). | **DEFERRED** (remove with legacy Auth.js after cutover approval) |
| SEC-13 | Low | Input Validation / Limits | `POST /api/projects` lacked `branch` validation; `GET /api/activity` lacked `action` enum check; missing per-user API/SSE rate limits. | **FIXED** (`branch` + `action` + `offset <= 10000` + **`24/27`** mutating API routes rate-limited via `limitUserMutation` and/or `checkRateLimit`, incl. `PATCH`/`DELETE /api/projects/[id]`; **3 intentionally excluded:** `github/webhook` [HMAC verification], `webhooks/clerk` [Svix verification], `auth/[...nextauth]` [`410` in Clerk mode]; SSE connection rate limits optional backlog) |
| SEC-14 | Low | Redaction Coverage | `observability.cjs` omitted JWT/`re_`/`xox*`; `GET /api/projects/[id]` returned raw `d.logs`; `redact.ts` omitted explicit Clerk env keys. | **FIXED** + expanded `redact.test.ts` |
| SEC-15 | Low | Dead External AI Code | Unused `getModelConfig`/`inferWithModel` + `groq-sdk` + `axios` in `apps/worker`. | **FIXED** (`-117` net lines in `package-lock.json`) |
| SEC-16 | Low | Proxy Caps / Headers | `/deployments/[id]` lacked body cap, timeout, `proxy-authorization`/`x-clerk-*` stripping, `observeRoute`. | **FIXED** (10 MiB cap, 30s timeout, extra header strip, `observeRoute`; 403/404 unification left as-is to preserve `logs/route.test.ts` contract) |
| SEC-17 | Low | Ops Hygiene | Unguarded `liveHref` scheme; missing Clerk vars in `cloudscale.env.example`; `clerkWebhookConfigured` boolean exposed publicly. | **FIXED** (`liveHref`, `cloudscale.env.example`, and removal of public `clerkWebhookConfigured` from `providers-config/route.ts`) |
| SEC-18 | Low | Build Context | Case-sensitive `.env` exclusion in `worker.js`. | **FIXED** |
| SEC-19–22 | Already Verified | Core Controls | Clerk fail-closed/tombstones/Svix; web decoupling + isolated builder mTLS; AI local-only + SQL-first pgvector; SHA-pinned CI + `enable_icc: "false"` assertion. | **VERIFIED** (`check-compose.sh` updated to assert `enable_icc: "false"`) |
| SEC-23–24 | External | Live Credentials | Clerk production instance settings & GitHub App key rotation/least-privilege. | **EXTERNAL** |

## Clerk-Native Live Verification (`clerk-e2e.cjs` v3)

- **Cross-tenant isolation:** **21/21 assertions PASS** across 2 distinct Clerk test identities (`projects`, `deploy`, `env`, `github`, `deployments/*`, `logs`, `monitoring`, `copilot`, `copilot/actions`, `activity` — zero cross-tenant data leakage).
- **Svix webhook verification:** **6/6 cases PASS** (bad signature `400`, `user.updated` processed, duplicate `svix-id` `200 duplicate`, stale `updated_at` `200 stale`, `banned: true` denies API `401` + renders recovery screen without redirect loop, `user.deleted` preserves projects).
- **Anti-takeover collision guard:** Verified live — unmapped legacy user with matching verified email blocks access (`account_claim_required`, API `401`, legacy row unlinked).
- **All legacy `/api/auth/*` endpoints:** Confirmed live returning **`410 Gone`** in Clerk mode (`GET /api/auth/verify-email` `410`, `POST` routes `410`, `/api/auth/signin` `410`, `/api/webhooks/clerk` `503` fail-closed when signing secret unset).

## Sanitized Historical Git Exposure Summary

Source: `D:\CloudScale-workspace\test-artifacts\final-local-completion\historical-file-classification.json`, `historical-file-structure.json`, and `git log --stat` metadata (zero raw contents read or printed).

- **HEAD tracking check (`git ls-files`):** Only `.env.example` matches sensitive filename patterns. Neither `cloudscale_backup.sql`, `test_env.json`, nor any `.env*` secret file is tracked in HEAD.
- **History timeline:** `5187c83` (2026-08-12) added `cloudscale_backup.sql` (17,090 B); `bba0a5c` (2026-08-23) added `test_env.json` (128 B); `a3f1a13` (2026-12-30) untracked both from HEAD.
- **Sanitized classification:**
  - `Email`: SQL `0`, JSON `0`
  - `PasswordHash`: SQL `0`, JSON `0`
  - `PrivateKey`: SQL `0`, JSON `0`
  - `CredentialField`: SQL `0`, JSON `1` (`test_env.json` keys `["key","value"]`, nonempty value)
  - `DataCopy`: SQL `4`, JSON `0` (`Deployment`: 1, `EnvironmentVariable`: 1, `Project`: 1, `_prisma_migrations`: 3)
- **Action required:** Rotate any credential historically contained in `test_env.json` or early DB backups; decide separately whether to rewrite Git history (`git filter-repo`).

## Route-by-Route Authorization Summary

All 40 API route files under `apps/web/src/app/api/**` plus `/deployments/[id]` and `/internal/metrics` were audited:
- Every protected data-plane route checks `auth()` (fail-closed Clerk identity resolution) AND enforces tenant ownership (`userId` filter or `project.userId === userId`).
- Mutating browser requests pass through `proxy.ts` `allowsRequestOrigin(req)` (plus explicit `sameOrigin` on Copilot endpoints).
- External webhooks (`/api/github/webhook`, `/api/webhooks/clerk`) verify HMAC/Svix signatures with 1 MiB body caps (Caddy).
- `/internal/metrics` requires timing-safe Bearer token (`>= 32` chars) and returns `404` when disabled or unauthorized.

## Latest security acceptance (2027-01-02 IST)

Controlled Preview passed hosted worker acceptance and published CI. Fresh checks confirmed database and Redis readiness, signed Clerk deletion and its database tombstone, branch-specific managed service secrets, and protected deployment access. An unexpectedly present empty fixture role and schema were removed only with explicit owner approval. The original Preview schema remained intact. Upstash DBSIZE returned zero and Docker test artifacts were absent.

The trusted-local worker still mounts the Docker socket. Independently verified hostile-workload isolation remains a production blocker. Both local runtimes share the same configured encryption key and retained backups may contain encrypted data. The currently active Clerk bypass matches the Jan 1 label; the Dec 31 bypass is system-designated and needs dependency review and approval before revocation. Two OIDC files contain expired tokens. Historical SQL and JSON files are ignored, match Git history, and require retention approval before deletion.

The additional local approval-signing guard rejects short and public-template secrets in either the dedicated key or legacy fallback. It passed 351 tests, TypeScript, ESLint and the 25/25-page Next.js build. Configure a dedicated strong secret privately before deploying this change or enabling real approvals. Nothing was deployed or rotated in this pass.
- Approved disposable private transfer key cleanup remains blocked: the shell policy rejected deletion of exactly D:/Codex-Creative-Studio/caches/temp/cloudscale-credential-439ca093/private.pem even after explicit owner consent. A read-only check confirmed the file remains present. The associated disposable database login has already been removed. No other credential files were changed.
