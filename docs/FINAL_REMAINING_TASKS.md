# Remaining Manual & Production-Only Actions

See [FINAL_RELEASE_ACCEPTANCE_REPORT.md](FINAL_RELEASE_ACCEPTANCE_REPORT.md) for the latest verified status (`2026-12-31`). Never paste secrets or full connection URIs into chat or Git.

## Consolidated Owner Checklist (Preview & Governance)

1. **Completed — `REDIS_URL` & `DATABASE_SSL_CA` live on Vercel Preview (`DPsV86qTgtREVoTprUQDhxZwPbfu` @ `e342555`)**
   - `GET /api/health` → `200`, `GET /api/ready` → `200 {"status":"ready"}`, `GET /api/auth/providers-config` → `200`, `GET /auth/clerk/sign-in` → `200`, `0` runtime errors/warnings, `Production` (`main`) untouched at `8JDJq2ZQLX91RDSqn4VEeMq9Bq75`.
   - **Completed:** Supabase `sltupmsjnrfiodpnmnlw` **Enforce SSL on incoming connections** enabled (`database: true`, plaintext `5432`/`6543` rejected with `ESSLREQUIRED`), and GitHub `main` branch protection (`application`, `monitoring`, `Vercel`) + `15` repo topics configured (`HTTP 200`).
   - **Owner script ready (hidden input):** Run `D:\CloudScale-workspace\test-artifacts\final-release\master-20261231\Run-UpstashProbe.ps1` locally with Upstash `REDIS_URL` to verify live Lua rate-limiting & BullMQ complete/retry/cancel/cleanup (verified against local Redis: all `PASS`).

2. **Apply the 1 new forward migration to Supabase Preview (`cs_preview`)** (*blocks trigger `search_path` hardening on Preview*)
   - **Why manual:** Direct/Session-pooler `cs_preview` credentials are not stored locally.
   - **Where:** PowerShell (`D:\CloudScale-project`) using the `cloudscale-preview-integration` (`sltupmsjnrfiodpnmnlw`) port-`5432` URI with `?schema=cs_preview&sslmode=require`.
   - **Action:** Run `npx prisma migrate deploy --schema apps/web/prisma/schema.prisma` with `$env:DATABASE_URL` set transiently, then clear `$env:DATABASE_URL`. (Do **not** use `apps/worker/prisma/migrations` or port `6543`.)
   - **Verify:** `applied_migrations = 15`, `incomplete_migrations = 0`, and `pg_proc.proconfig` contains `search_path=pg_catalog, cs_preview, pg_temp` for `cloudscale_enqueue_deployment_notice`.

3. **Verify live Clerk Development webhook delivery** (*blocks live Clerk webhook acceptance*)
   - **Why manual:** Clerk's `app.svix.com` iframe is cross-origin redacted in automated browser panes.
   - **Where:** Clerk Dashboard → `CloudScale` (Development) → **Webhooks**.
   - **Action:** Confirm endpoint URL is `https://cloud-scale-project-web-git-preview-clerk-16ff01-the-achievers4.vercel.app/api/webhooks/clerk` with custom header `x-vercel-protection-bypass` set to `Clerk Preview header 2026-12-31`, subscribed to `user.created`, `user.updated`, `user.deleted`. Send/trigger invalid signature (`400`), create (`200`), duplicate `svix-id` (`200`), update (`200`), stale update (`200`), and disposable delete (`200` + tombstone).
   - **Verify:** Inspect Vercel Runtime Logs + read-only `cs_preview."ClerkWebhookDelivery"` / `"ClerkIdentityState"` counts. Also complete interactive GitHub OAuth consent and mailbox password-recovery check if enabled.

4. **Completed — GitHub `main` branch protection & topics (`HTTP 200`)**
   - `strict: true`, required checks `application`, `monitoring`, `Vercel` (no path-filtered `validate`), conversation resolution required, force-pushes & deletions blocked, `15` topics applied.

5. **Rotate historically exposed keys** (*required before public/real deployment*)
   - **Why manual:** Credential rotation requires coordinated owner approval across active environments.
   - **Action:** Rotate `ENV_ENCRYPTION_KEY` (with backup + controlled re-encryption of `EnvironmentVariable` rows), `NEXTAUTH_SECRET` (if legacy rollback could ever be used), and any real service credential if `test_env.json` ever contained one. Decide separately whether to rewrite Git history (`git filter-repo`). All 4 historical files remain absent from `HEAD`.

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
