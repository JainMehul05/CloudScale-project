# Remaining Manual & Production-Only Actions

See [FINAL_RELEASE_ACCEPTANCE_REPORT.md](FINAL_RELEASE_ACCEPTANCE_REPORT.md) for the latest verified status (`2027-01-01`). Never paste secrets or full connection URIs into chat or Git.

## Consolidated Owner Checklist (Preview & Governance)

1. **Completed (read-write Redis + Prisma TLS + live `e9407df` Preview) / Pending disposable hosted worker test**
   - Latest verified code commit **`e9407df`** is live on Vercel Preview **`dpl_AQ7QsaL8qMFEiGkL3cqSb2Ucrgwt`**: `/api/health`, write-aware `/api/ready`, and `/api/auth/providers-config` all return `200` with **`0` errors and `0` warnings** (`0` `DATABASE_SSL_CA`, `ssl`, `prisma`, `default_ro`, or `NOPERM` issues). Fresh `apps/web` & `apps/worker` Docker images and `prisma validate` passed.
   - Zero obsolete `stabilization` bypass secret exists on Vercel (`Clerk Preview header 2026-12-31` and `Clerk Preview Webhook 2027-01-01` remain — revoke whichever duplicate Clerk doesn't use). `GITHUB_APP_*`, `RESEND_*`, `ALERTMANAGER_*`, and `ENV_ENCRYPTION_KEY` are absent on Preview (11 total vars).
   - **Historical & temp file audit complete:** `0` tracked non-example `.env` files; all 4 historical files absent from `HEAD`; `test_env.json@bba0a5c` decoded metadata shows `{key:13, value:27}` with no standard provider token prefix; `.env.preview.tmp` contains no unique required secrets (safe to delete).
   - **Single next manual action (Priority 1 — full hosted worker test):** To execute [scripts/Test-PreviewWorker.cjs](../scripts/Test-PreviewWorker.cjs) against hosted Supabase Preview + Upstash without touching `cs_preview`, create a temporary empty disposable schema + matching login role named `cs_probe_<8-hex>` on `sltupmsjnrfiodpnmnlw` (grants scoped strictly to `cs_probe_<8-hex>`), and supply its `DATABASE_URL`, `DATABASE_SSL_CA_FILE`, and read-write `REDIS_URL` via secure local process env (never chat). After verifying, drop the disposable role/schema.
2. **Completed — All `15` canonical web migrations applied to Supabase Preview (`cs_preview`)**
   - Verified read-only on `sltupmsjnrfiodpnmnlw` (`2027-01-01`): `applied_migrations = 15`, `incomplete_migrations = 0`, `cs_tables = 21`, `pub_tables = 0`, `User = 1`, `Project = 0`, `Deployment = 0`, `EnvironmentVariable = 0`, `ClerkIdentityState = 4`, `ClerkWebhookDelivery = 5`, `fn_owner = cs_preview`, `fn_proconfig = {"search_path=pg_catalog, cs_preview, pg_temp"}`, `has_cs_migrator = 0`, `memberships = 0`, `active_sessions = 0`. Live Preview `/api/health` & `/api/ready` both return `200`.

3. **Largely completed — Live Clerk Development webhook delivery verified on `preview/clerk-integration`**
   - **Verified (`2027-01-01` Runtime Logs + read-only DB counts):** Clerk is no longer hitting `stabilization-c9eaf4`. **6 invocations** (`11:09:10Z`–`11:26:01Z`) hit **`7JZgKFXKhrQgNDhzTQgBQJdDfFpZ`** (`b5ec639`, `preview/clerk-integration`), all returning **`POST 200`**, with **`ClerkIdentityState = 4`**, **`ClerkWebhookDelivery = 5`**, and **`User = 1`** in `cs_preview`.
   - **Optional final manual check:** Because `ClerkWebhookDelivery` stores only `id` and `processedAt`, confirm in Clerk Dashboard (**Configure → Webhooks → Testing/Attempts**) that invalid-signature (`400`), duplicate `svix-id` (`200`), stale `updated_at` (`200`), and disposable `user.deleted` (`200` tombstone) all pass if not already exercised, and interactively test GitHub SSO, Google SSO, and Email OTP sign-in.

4. **Completed — GitHub `main` branch protection & topics (`HTTP 200`)**
   - `strict: true`, required checks `application`, `monitoring`, `Vercel` (no path-filtered `validate`), conversation resolution required, force-pushes & deletions blocked, `15` topics applied.

5. **Rotate historical credentials** (*required before real/public deployment*)
   - **Completed (`2027-01-01 10:39:01 AM`):** `upstash-kv-rose-school` secret rotated (still confirm the old screenshot is deleted and the branch-specific read-write `REDIS_URL` correction is complete).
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
