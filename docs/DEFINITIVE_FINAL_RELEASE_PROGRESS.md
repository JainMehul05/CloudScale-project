# Definitive final release progress

Starting revision `3ed10f750975ca344b5049e565b89057a7b0ad7b` on main. The prior release acceptance documents and evidence under `D:/CloudScale-workspace/test-artifacts/final-release` are the starting record. New evidence goes to `D:/CloudScale-workspace/test-artifacts/definitive-final-release`.

Source checkpoint `D:/CloudScale-workspace/checkpoints/cloudscale-definitive-3ed10f7-20261230-014551.zip` contains 768 entries with SHA256 `A1AEC9FF493222787E84D74FDDC82AE57FDDD860CF137A3296062417348ECEB1`. Restore by extracting in a separate directory. Unrelated changes at intake are the deleted `null`, modified `opencode.json`, untracked `apps/web/AGENTS.md` and original authentication video. They remain intact.

Database backup `D:/CloudScale-workspace/backups/cloudscale-definitive-20261230-014620.dump` (56,659 bytes, SHA256 `0FFC4611D5B06D5314159A43E70F0E08FF2DCE7493682DEF49CCCF4240C14A78`) restored successfully into a disposable PostgreSQL 16 container. Both original and restored counts were 21 users, 11 projects, 2 deployments. Live migration history contains 16 records. No destructive migration was performed.

Protected InfrastructureScene, renderer and timeline are unchanged relative to `f3646f1`. Existing Clerk working mode and keys are configured in the running local container. GitHub App and transactional mail provider configuration are absent. Live health and readiness returned 200, unauthenticated projects 401, and signin/register 200.

## Milestone

The first implementation pass addresses three explicit gaps in parallel at source level. The Phase 8 harness must use a real Clerk test session for the browser portion, Redis connections require consistent authentication, and web/worker containers need compatible non-root execution and permission restrictions. Heavy build and integration runs will be coordinated sequentially. Existing approved visual design is frozen.

Next exact action is complete the source changes, check dependency and container policy, then run the isolated Phase 8 fixture with real Ollama and Clerk before the remaining affected regressions. No live credential changes or external publication have been performed yet.

Baseline hosted GitHub Actions runs for `3ed10f7` were confirmed using the GitHub connector. Phase 6A infrastructure run 52602434039 succeeded, as did application run 52602434116. The local approval signing and public URL helpers now support provider-neutral configuration while maintaining the existing legacy rollback fixtures. All 24 scoped approval and request-origin tests passed. Existing action keys remain valid when the new variable is unset.

The seven exercised legacy auth mutation routes returned HTTP 410 from the live Clerk app. Database GitHub connections count is zero and App credentials are absent, so live installation and webhook testing requires external setup and explicit approval for a restricted HTTPS endpoint. Mail provider configuration is also absent. The signed fixture paths remain the local verification route.

Non-root platform Dockerfiles, capability drops, no-new-privileges, bounded resources, explicit isolated runtime mTLS configuration and fail-closed public-execution policy are implemented. Twenty-one focused builder tests passed and a disposable non-root Docker socket probe returned 200 with dropped capabilities and no network. This probe verifies local functionality only. Redis file-based secret wiring and authenticated queue clients are implemented. The actual Windows mount was readable by UID 1000. A local Redis secret was generated under the D: workspace with restricted account access, and only its path is stored in ignored environment files. Live Redis has not yet been recreated.

The Phase 8 harness now switches the independent fixture to Clerk for the browser, creates temporary test identities and verifies actual model-generated investigation and eligible rollback through browser controls. Integrated execution is pending. The first current unit run passed 254 tests (204 web, 50 worker), before the last additional Redis tests. Repeat the final full unit run after all changes are settled.

## Resumed verification

The earlier session ended before integration execution completed. Resume evidence is still under the same definitive-final-release directory. Terraform 1.13.5 fmt, offline init using the existing provider mirror, validate and eight mock-provider tests passed. Cloud policy passed with Git Bash. No cloud resources created.

The original Redis snapshot passed redis-check-rdb. Its SHA256 and backup location are in database/redis-backup.json. Converted the running RDB service to AOF first and verified completion. After authenticated recreation the original /data volume and six persistent queue keys matched. Anonymous PING and an incorrect password were denied. Authenticated PING, pub/sub and blocking queue consumers passed. A guard prevents an accidental snapshot-only upgrade. Linux archive extraction now allows non-root service reads within a private staging root. Independent review also led to public URL checks, key-safe fixture errors and audit matching for the exact rollback.

Web and worker rebuilt and passed health checks as node with no effective capabilities, no-new-privileges and an explicit local socket group only for worker. Worker readiness checks running BullMQ, a live Redis operation and SQL. The August CLONING record had no corresponding job or resources. Reconciliation recorded its interruption as FAILED and appended one log without deleting history, replaying a build or changing ownership. Counts remain 21 users, 11 projects and two deployments. Compare database/after.txt with the verified restore. The approved auth MP4 remains unchanged. Its untracked source copy is excluded from future images.

Patched the moderate development-only minimatch advisory. Prior Codex run passed 204 web and 69 worker tests (`final/units-final.log`), lint, TypeScript, both Prisma schema validations and both audits. Fresh public browser results show zero automated homepage and signin axe findings, advancing video, zero browser errors and no mobile signup overflow. Initial integration verified both migration histories, real builds, controlled failure, Redis restart, worker interruption, lifecycle, account controls and proxy checks. The subsequent rollback-only Chromium form timed out. Recheck separately after hydration synchronization. Phase 5 opt-in delivery to the local HTTP receiver and cross-owner denial passed.

The focused AI browser run caught an incorrect environment deletion status expectation, then verified real Clerk sessions, actual Qwen inference, mobile citation, outage and retry. The second run reached a login page instead of the monitoring fixture after long inference. Both temporary identities removed. The next run requests a current Clerk session token before full navigations and verifies the application session, without bypassing authentication. Final suite results, current AI workflow and publication remain pending.

## Integration recovery

The complete focused Clerk Phase 8 suite passed, including isolated teardown. Evidence in ai-copilot/copilot-browser.json proves two real Clerk tenants, health diagnosis, approval, audit, exact checkout and recovered workload. The logs endpoint returns 403 with only the Forbidden error to a different tenant. Copilot returns 404. The tests verify each contract. Earlier second and third attempt cleanup receipts and the passing run each confirm removal of both test identities. The independent --real database test passed pgvector 0.8.7, both migration lineages, restore and cascades. The fresh public scene test captured stage 0, stage 4 and stage 0 again with interactive motion enabled. The initial successful mobile rollback screenshot exposed poor success/refresh contrast in light mode. A scoped CSS adjustment and a result-state axe assertion are being retested in ai-copilot/contrast.

Hydration synchronization resolved the separate rollback-only login timeout. The focused Browser and complete Full rerun passed, including teardown (final/Browser.log and final/Full-recheck.log). The full Phase5Browser run passed owner-only opt-in delivery to the local HTTP receiver, disabled suppression, fixture GitHub installation and repository selection, push, PR, exact SHA, retries, rollback, healthy-original preservation, revocation and disconnect. The original and restored live ownership check matched all 34 relationships. Unauthenticated Redis and incorrect password probes deny access. Independent Linux archive installation confirmed UID 1000 access to the application files inside the private staging root. The snapshot-only Redis upgrade guard rejected an unsafe fixture.

Phase 7 (`final/Phase7-fixed.log`) passed dashboards, scrapes, traces, logs, browser widths, database restart, firing and resolved notifications, and collector-off deployment after adding the timeout/DNS private IPv4 probe fallback. Fresh `grafana/k6:1.6.0` `Phase7Baseline` baseline (`261` requests, `8.62/s`, p95 `418.01 ms`, `0%` errors) and Phase 6A cloud Compose local rehearsal (`infrastructure/cloud.log`) also passed.

## Independent review & final hardening

Two independent read-only reviews (Security & Infrastructure, QA & Docs) returned `PASS WITH NOTES`. Follow-up fixes applied and unit-verified (`35/35` web = `204` tests, `11/11` worker = `74` tests, **`278/278` total**, `tsc --noEmit` 0, `eslint` 0, `prisma validate` identical, `check-compose.sh` PASS, `npm audit` full & `--omit=dev` `0` vulnerabilities):
- `apps/worker/isolated-builder.js`: proper IPv6 / IPv4-mapped IPv6 blocking (`::`, `::1`, `fe80::/10`, `::ffff:0/127/169.254`) and explicit `loadStream.destroy()` cleanup.
- `apps/worker/docker-client.js` & `apps/worker/worker.js`: gated private IPv4 health fallback to non-`isolated` mode and latched `timedOut` across retries.
- `apps/worker/reconcile-interrupted.js`: reset `githubStatusAttempts: 0, githubStatusRetryAt: now` on interrupted `FAILED` transition.
- `apps/worker/github-deployments.js`: reject credentialed `publicUrl`.
- `apps/web/src/lib/copilot/actions-policy.ts`: enforce 32-char minimum on `CLOUDSCALE_ACTION_SIGNING_SECRET` when set.
- `.dockerignore`: added `**/*.key`, `infra/compose/builder-tls`, `infra/compose/runtime-tls`.
- `infra/scripts/release-cloudscale.sh`: added preflight validation for `cloudscale_redis` secret file permissions/length/distinctness, optional `CLOUDSCALE_ACTION_SIGNING_SECRET`, and `isolated` TLS bind directories.
- `apps/web/src/app/copilot-workspace.css`: added `white-space: nowrap; flex-shrink: 0;` to `.copilot-source-id` to prevent `[E2]`/`[E6]` wrapping on 390 px mobile.
- `scripts/phase8-browser.cjs`: awaited cancelled `POST /api/copilot` response instead of fixed 2.2 s sleep, unrouted `savedLogs` in `finally`, and isolated `browser.close()` in its own `finally`.
- Reconciled stale docs (`FINAL_RELEASE_ACCEPTANCE_REPORT.md`, `SECURITY.md`, `ARCHITECTURE.md`, `TESTING.md`, `DEPLOYMENT.md`, `README.md`, and historical banners).

## Final hardening closure & fresh E2E verification

Completed remaining locally achievable hardening items (published after `66004a5`):
- Pinned both `apps/web/Dockerfile` and `apps/worker/Dockerfile` to multi-arch `node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5` and excluded `test-producer.js`/`test-docker.js` from the production worker image (`ABSENT_OK`).
- Added `read_only: true`, UID-1000 `tmpfs` mounts, and `mem_limit` (`512m` postgres, `256m` redis, `1024m` web/worker) to `docker-compose.yml` + assertions in `infra/scripts/check-compose.sh`.
- Tightened `infra/compose/redis-auth.sh` to reuse `/tmp/cloudscale-redis-acl` (`ACL_DIRS=1`) and deny destructive admin commands (`FLUSHALL`, `FLUSHDB`, `CONFIG SET`, `ACL LIST`, `SHUTDOWN` all returned `NOPERM` live while `CONFIG GET appendonly=yes` passed).
- Updated `apps/web/src/lib/email.ts` to prefer `CLOUDSCALE_PUBLIC_URL` ahead of `NEXTAUTH_URL`.
- Removed unattached leftover `cloudscale-phase4-*` Docker artifacts (`3` volumes, `2` networks, `17` images) and fixed relative links in `final/matrix.md`.
- Added `python3` AST validation for `release-cloudscale.sh` embedded preflight check in `.github/workflows/infrastructure.yml`.
- Fresh verification passed: `tsc` `0`, `eslint` `0`, **`278/278` unit tests**, `npm audit` full & `--omit=dev` `0`, live rebuilt stack healthy (`ro=true`, `mem=1073741824`, `user=node`), **`final/Core-hardened.log` PASS**, **`infrastructure/cloud-final.log` PASS**, **`final/Phase5Browser-final.log` PASS**, **`final/Phase7-final.log` PASS**, and **`ai-copilot/final-verify/run.log` PASS** (`rollback-contrast.json: []`, `[E2]`–`[E7]` nowrap visually confirmed, `2/2` synthetic Clerk identities removed, Ollama stopped). Hosted GitHub Actions on `0b2b137` (`52694151442` & `52694151587`) both passed `success`; `README.md` and `docs/` have `0` broken local links.

## Master automated closure pass

Closed all remaining locally achievable hardening and verification items (`D:\CloudScale-workspace\test-artifacts\definitive-final-release\closure`):
- `apps/worker/worker-metrics.js` & `worker.js`: `/ready` and `worker` dependency gauge now verify both `worker.isRunning()` and `lifecycleWorker.isRunning()`.
- `packages/observability.cjs`: redacts mounted `CLOUDSCALE_METRICS_TOKEN_FILE` contents.
- `apps/web/src/lib/encryption.ts` & `apps/worker/env-crypto.js`: versioned `v2` per-record random scrypt salts with backwards-compatible `v1` decryption.
- `apps/worker/cleanup-records.js`: hourly TTL purge for expired `VerificationToken`, `EmailOtpChallenge` (> 24 h), and `ClerkWebhookDelivery` (> 30 d) with per-table error isolation.
- `apps/web/src/app/api/auth/providers-config/route.ts`: removed public `clerkWebhookConfigured` boolean.
- `apps/worker/git-repository.js` & `scripts/Test-Phase4.ps1`: locked `GIT_ALLOW_PROTOCOL` to `https` unless `CLOUDSCALE_ALLOW_FILE_GIT_FIXTURE=1`.
- `apps/web/src/lib/ratelimit.ts`: added `limitUserMutation()` across 14 mutating API routes (`GET /api/projects` remains unthrottled).
- `apps/web/next.config.ts` & `infra/compose/Caddyfile`: enforced baseline `Content-Security-Policy: object-src 'none'; base-uri 'self'; frame-ancestors 'none'`.
- Verified fresh: `check-compose.sh` PASS, `tsc` `0`, `eslint` `0`, **`284/284` unit tests** (`205` web + `79` worker, `47` files), `prisma validate` identical, `npm audit` full & `--omit=dev` `0`, live stack healthy with live CSP + `/ready` + no `clerkWebhookConfigured`, `Core.log` PASS, `verify-public-auth.cjs` PASS (`0` axe/errors, `lcpMs: 1920`), `CloudCompose.log` PASS, `Phase5Browser.log` PASS, `Phase7.log` PASS, `db-real.log` PASS, `eval-24.log` **`24/24`** (med `3,037 ms`), `phase8-browser/run.log` PASS (`0` axe across 4 widths, `2/2` Clerk test users removed, Ollama stopped), and `k6-baseline.log` PASS (`342` reqs, `11.30/s`, p95 **`50.41 ms`**, `0%` errors).

## Final integration checkpoint · 2026-12-31

Fast-forwarded main to fbeaf59 after verifying ancestry. Preserved unrelated working files and saved a private Git bundle on D:. Vercel connector denied team access, signed-in browser located. Preview investigation continues. Local changes narrow webhook deduplication, bound input streams and exclude automation credentials from workload forwarding. Full audit clean after the js-yaml patch. Web 220 and worker 79 passed, TypeScript and lint clean. Terraform 1.13.5 and all eight mocks passed. See D:/CloudScale-workspace/test-artifacts/final-integration-acceptance for local results. Next check the Full suite log and correlate Preview configuration with provider delivery evidence before claiming external success.
