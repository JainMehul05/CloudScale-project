# Remaining Manual & Production-Only Actions

See [FINAL_RELEASE_ACCEPTANCE_REPORT.md](FINAL_RELEASE_ACCEPTANCE_REPORT.md) for the latest verified status (`2027-01-02`). Never paste secrets or full connection URIs into chat or Git.

## Consolidated Owner Checklist (Preview & Governance)

1. **Completed — Hosted worker acceptance (`5/5 PASS`) & full Preview cleanup (`0` artifacts left)**
   - [hosted-worker-acceptance.log](file:///D:/CloudScale-workspace/test-artifacts/final-release/master-20261231/hosted-worker-acceptance.log) confirmed all 5 stages end-to-end: strict TLS + `15` canonical migrations, project/queue/BullMQ/Docker build/running workload health, `lifecycle-queue` + `QueueEvents` `stop`/`delete`, graceful shutdown/restart/DB-to-queue recovery, and cancelled deployment cleanup.
   - **Verified clean:** `cs_probe_%` schemas = `0`, roles = `0`, sessions = `0`; `cs_preview` intact (`21` tables, `15/15` migrations, `0` incomplete, `0` public tables); Docker `cs-test-*` artifacts = `0` (`cs-test-439ca093-workloads` removed); **Upstash `cs-test-439ca093:*` keys = `0`** (`11` deleted, independently confirmed `No keys in this database` in Data Browser on `2027-01-02`).
   - **Cleanup tool hardened & tested:** [Clean-PreviewTestKeys.ps1](file:///D:/CloudScale-workspace/test-artifacts/final-release/master-20261231/Clean-PreviewTestKeys.ps1) + [clean-preview-test-keys.cjs](file:///D:/CloudScale-workspace/test-artifacts/final-release/master-20261231/clean-preview-test-keys.cjs) passed `test-clean-preview-test-keys.cjs` (`unitTests`, `powerShellChecks`, `liveTlsRedisIntegration`: `PASS`).
   - **Verified live on Vercel Preview:** `9b4c2c4` (`6rw4TPs8X4xbTCo5XFoENr3cZyHA`, `Ready`, `1m 32s`) and `7072b8e` (`GXS5JH6ngU4xhfDAEufNR4WWaFvp`, `Ready`, `1m 28s`); `/api/health`, `/api/ready`, `/api/auth/providers-config` all **`200`** (`Warning: 0`, `Error: 0`, `Fatal: 0`).
- **Verified published checks:** application, monitoring and Vercel passed for both requested commits; run links are in the acceptance report.
- Path-filtered infrastructure validation is unaffected. No CI failure remains for these two commits.
- GitHub App, Resend and external Alertmanager settings remain unconfigured or unverified. Preview ENV_ENCRYPTION_KEY and dedicated action signing secret are missing; local services do have an encryption key.
2. **Completed — All `15` canonical web migrations applied to Supabase Preview (`cs_preview`)**
   - Verified read-only on `sltupmsjnrfiodpnmnlw` (`2027-01-01`): `applied_migrations = 15`, `incomplete_migrations = 0`, `cs_tables = 21`, `pub_tables = 0`, `User = 1`, `Project = 0`, `Deployment = 0`, `EnvironmentVariable = 0`, `ClerkIdentityState = 4`, `ClerkWebhookDelivery = 5`, `fn_owner = cs_preview`, `fn_proconfig = {"search_path=pg_catalog, cs_preview, pg_temp"}`, `has_cs_migrator = 0`, `memberships = 0`, `active_sessions = 0`. Live Preview `/api/health` & `/api/ready` both return `200`.

3. **Partially verified — Live Clerk auth config & webhooks (`preview/clerk-integration`)**
- **Verified:** signed Clerk creation and update returned 200 processed. Recorded deletion returned 200 processed and a scoped aggregate query confirmed its tombstone. The later signed update also returned 200 processed. Stable branch alias, protected delivery, provider configuration and actual GitHub/Google sign-in options are verified.
   - **Unit-tested in repo (`route.test.ts`, `clerk-identity.test.ts`):** `503` missing secret, `400` missing `svix-id` / invalid signature, `413` oversized body, `500` redacted DB error + `X-Webhook-Reference`, replay (`duplicate`), out-of-order (`stale`), unique-conflict rollback/retry, `user.deleted` soft-disable tombstone, and verified primary email sync.
- **Outstanding live auth:** Complete actual GitHub OAuth, Google OAuth, email OTP registration and login, mailbox password recovery, and remaining live duplicate/stale/invalid-signature checks in the development instance. Local application tests cover these server behaviors; interactive provider consent and mailbox access remain user-dependent.

4. **Completed — GitHub `main` branch protection & topics (`HTTP 200`)**
   - `strict: true`, required checks `application`, `monitoring`, `Vercel` (no path-filtered `validate`), conversation resolution required, force-pushes & deletions blocked, `15` topics applied.

5. **Rotate historical credentials & remove local leftover files** (*required before real/public deployment*)
   - **Completed (`2027-01-01 10:39:01 AM`):** `upstash-kv-rose-school` secret rotated (still confirm any old screenshot is deleted).
   - **Tooling ready (`2027-01-01`):** Use [scripts/rotate-env-encryption-key.cjs](../scripts/rotate-env-encryption-key.cjs) (dry-run default, `--apply --rollback-file`, `--rollback`; verified live against disposable PostgreSQL 16) when rotating `ENV_ENCRYPTION_KEY`.
   - **Local & historical audit (`2027-01-02`, metadata only — zero values printed):** Only `.env.example` is tracked in `HEAD`; all 4 historical files (`cloudscale_backup.sql`, `test_env.json`, `cookies.txt`, `cookies2.txt`) remain absent from `HEAD`. However, ignored local copies of `cloudscale_backup.sql` (`17,090` B, `utf16le-bom`, matches `5187c83`, `1` `EnvironmentVariable` row) and `test_env.json` (`128` B, `utf16le-bom`, matches `bba0a5c`, `{key:13, value:27}`) still sit on disk, along with `.env.preview.tmp` (`2,757` B, `VERCEL_OIDC_TOKEN` JWT + empty Clerk secrets + `11`-char DB placeholder). `cookies.txt`/`cookies2.txt` are absent on disk (historical `#HttpOnly_` entries were `localhost`, `secure=FALSE` Auth.js cookies). **Note:** `.env` and `.env.docker` still contain the `.env.example` placeholder `NEXTAUTH_SECRET` and share 1 local `ENV_ENCRYPTION_KEY` (`len=60`) with `apps/web/.env` and `apps/worker/.env`.
- **Needs approval:** Archive or remove expired OIDC-only .env.local and .env.preview.tmp after confirming no tooling requires them. Retain historical SQL/JSON backups until retention and recovery are agreed. The local key is shared by both runtimes and historical encrypted backup records may need it. Establish a rollback snapshot and coordinated rotation; configure a dedicated strong action signing secret and replace the public NEXTAUTH_SECRET template before legacy rollback or real approvals. Review the old screenshot location without exposing it.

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

## Fresh verified results (2027-01-02 IST)

- Hosted worker evidence contains all five PASS stages and Upstash read-only DBSIZE is zero. A fresh Supabase query revealed the exact disposable schema and role had reappeared with no tables or sessions and a valid login. Following explicit approval, removed only the empty schema with RESTRICT and its role in a guarded transaction. Verified zero probe schemas/roles/sessions and intact cs_preview (21 tables, 15 applied migrations, zero incomplete). No fixture cleanup remains.
- Active Clerk custom automation header matches the Jan 1 bypass. The Dec 31 bypass does not match but is system-designated as VERCEL_AUTOMATION_BYPASS_SECRET. Revocation requires checking other automation consumers and obtaining approval; no change was made.
- Current published version is 9b4c2c4, both requested CI runs and Vercel checks passed. Additional local signing-key guard validated with 351 tests, TypeScript, ESLint and 25/25-page production build. This code and documentation are local pending deployment authorization.
- Credential review confirmed historical SQL/JSON file hashes, both expired OIDC tokens, shared local encryption key and public fallback signing template. Local database has zero current encrypted environment rows, but retained backups may require the old key. The needed credentials and receiver destinations must be configured privately after authorization.
- Production requirements remain permanent infrastructure, independently verified hostile-workload isolation, backup/DR and capacity checks, authorized integration configurations, and final security and deployment approval.
- Approved disposable private transfer key cleanup remains blocked: the shell policy rejected deletion of exactly D:/Codex-Creative-Studio/caches/temp/cloudscale-credential-439ca093/private.pem even after explicit owner consent. A read-only check confirmed the file remains present. The associated disposable database login has already been removed. No other credential files were changed.
