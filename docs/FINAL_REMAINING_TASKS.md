# Remaining Manual & Production-Only Actions

See [FINAL_RELEASE_ACCEPTANCE_REPORT.md](FINAL_RELEASE_ACCEPTANCE_REPORT.md) for the latest verified status (`2027-01-01`). Never paste secrets or full connection URIs into chat or Git.

## Consolidated Owner Checklist (Preview & Governance)

1. **FIX NEEDED — Preview `REDIS_URL` currently uses read-only `default_ro` user (`upstash-kv-rose-school`)**
   - **Completed:** Upstash secret rotation finished at **`2027-01-01 10:39:01 AM`**, Data Browser verified **`0 keys`**, and prior isolated TLS/Lua/BullMQ probe passed (`2026-12-31`).
   - **Confirmed live issue (`11:49:03.52Z` Runtime Logs):** `GET /api/ready` returned `200`, **but** logged `NOPERM User default_ro has no permissions to run the 'info' command`. Per Upstash's docs, `default_ro` is the **read-only** token user — rate limiting (`INCR`/`EVAL`) and BullMQ writes (`deployment-queue`, `lifecycle-queue`) will fail on Preview until `REDIS_URL` uses the **read-write `default`** URI (`rediss://default:...`).
   - **Single next action:** In Upstash (`upstash-kv-rose-school` → **Connect → TCP**), copy the **standard read-write** `rediss://default:...` URI (with **Read-Only Token** toggled **OFF**), update **`REDIS_URL`** on Vercel (**`cloud-scale-project-web` → Settings → Environment Variables → `Preview` → branch `preview/clerk-integration`**), redeploy Preview, and delete the old exposed screenshot if still saved.
   - **Note (scope distinction):** Full CloudScale application worker acceptance (`deployment-queue`, `lifecycle-queue`, `recoveryQueue`, real Docker builds, or Preview queue isolation via `CLOUDSCALE_QUEUE_PREFIX`) against hosted Preview has **not** yet been executed.
   - **Completed:** Supabase `sltupmsjnrfiodpnmnlw` **Enforce SSL on incoming connections** enabled (`database: true`, plaintext `5432`/`6543` rejected with `ESSLREQUIRED`), and GitHub `main` branch protection (`application`, `monitoring`, `Vercel`) + `15` repo topics configured (`HTTP 200`).

2. **Completed — All `15` canonical web migrations applied to Supabase Preview (`cs_preview`)**
   - Verified read-only on `sltupmsjnrfiodpnmnlw` (`2027-01-01`): `applied_migrations = 15`, `incomplete_migrations = 0`, `cs_tables = 21`, `pub_tables = 0`, `User = 1`, `Project = 0`, `Deployment = 0`, `EnvironmentVariable = 0`, `ClerkIdentityState = 4`, `ClerkWebhookDelivery = 5`, `fn_owner = cs_preview`, `fn_proconfig = {"search_path=pg_catalog, cs_preview, pg_temp"}`, `has_cs_migrator = 0`, `memberships = 0`, `active_sessions = 0`. Live Preview `/api/health` & `/api/ready` both return `200`.

3. **Largely completed — Live Clerk Development webhook delivery verified on `preview/clerk-integration`**
   - **Verified (`2027-01-01` Runtime Logs + read-only DB counts):** Clerk is no longer hitting `stabilization-c9eaf4`. **6 invocations** (`11:09:10Z`–`11:26:01Z`) hit **`7JZgKFXKhrQgNDhzTQgBQJdDfFpZ`** (`b5ec639`, `preview/clerk-integration`), all returning **`POST 200`**, with **`ClerkIdentityState = 4`**, **`ClerkWebhookDelivery = 5`**, and **`User = 1`** in `cs_preview`.
   - **Optional final manual check:** Because `ClerkWebhookDelivery` stores only `id` and `processedAt`, confirm in Clerk Dashboard (**Configure → Webhooks → Testing/Attempts**) that invalid-signature (`400`), duplicate `svix-id` (`200`), stale `updated_at` (`200`), and disposable `user.deleted` (`200` tombstone) all pass if not already exercised, and interactively test GitHub SSO, Google SSO, and Email OTP sign-in.

4. **Completed — GitHub `main` branch protection & topics (`HTTP 200`)**
   - `strict: true`, required checks `application`, `monitoring`, `Vercel` (no path-filtered `validate`), conversation resolution required, force-pushes & deletions blocked, `15` topics applied.

5. **Rotate historical credentials** (*required before real/public deployment*)
   - **Completed (`2027-01-01 10:39:01 AM`):** `upstash-kv-rose-school` secret rotated (still confirm the old screenshot is deleted and replace `default_ro` in Vercel Preview `REDIS_URL` per item 1).
   - **Tooling ready (`2027-01-01`):** Use [scripts/rotate-env-encryption-key.cjs](../scripts/rotate-env-encryption-key.cjs) (dry-run default, `--apply --rollback-file`, `--rollback`; verified live against disposable PostgreSQL 16) when rotating `ENV_ENCRYPTION_KEY`.
   - **Historical Git exposure:** Rotate `ENV_ENCRYPTION_KEY`, `NEXTAUTH_SECRET` (if legacy rollback could ever be used), and any real service credential if `test_env.json` ever contained one. Decide separately whether to rewrite Git history (`git filter-repo`). All 4 historical files remain absent from `HEAD`.

6. **Optional live external integrations** *(only when ready to test real third-party delivery)*
   - **GitHub App:** Create/select App with least-privilege permissions (`Contents: read`, `Pull requests: read`, optional `Commit statuses: write`), install on a single disposable repo, set `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_INSTALLATION_GRANTS`, `GITHUB_WEBHOOK_SECRET`, and approve a restricted HTTPS webhook URL.
   - **Resend / email:** Supply verified sender & authorized recipient (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`).
   - **Alertmanager:** Configure an approved external receiver and verify firing/resolved delivery, then remove temporary test routing.

7. **Optional hosted `pgvector` on Supabase Preview**
   - Only if you want Copilot vector storage on Preview: enable `vector` extension and initialize `cs_preview."CopilotEmbedding"` referencing `cs_preview."Deployment"` / `cs_preview."DeploymentLog"` (Ollama inference remains local-only).

---

## Production-Only Requirements (Deferred / Excluded)

- AWS Phase 6B provisioning (`terraform apply`, VPC, EC2, DNS, TLS, operator CIDRs, SSM/Secrets Manager).
- Permanent worker hosting (Vercel hosts only the web/API control plane, not Docker builds).
- Isolated hostile multi-tenant builder & runtime infrastructure (local `cloudscale_worker` retains `/var/run/docker.sock`; keep `CLOUDSCALE_PUBLIC_EXECUTION=0`).
- Production Redis ACLs, private networking, capacity testing, backup/DR drills.
- Physical Safari, mobile device, and screen-reader accessibility testing.
- Legacy Auth.js complete retirement after owner cutover sign-off.
