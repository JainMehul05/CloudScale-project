# Final Remaining Tasks

Only genuinely remaining user decisions, external integrations, production deployment prerequisites, and optional backlog items remain below. *(Clerk dev keys, additive DB migrations, real Ollama AI verification, `k6` load testing, 12-route Light/Dark/Compact QA, security/architecture audits, and hosted CI on `eae90dc` are all DONE — see [FINAL_RELEASE_ACCEPTANCE_REPORT.md](./FINAL_RELEASE_ACCEPTANCE_REPORT.md).)*

## User actions genuinely required

1. **Decide on the 1 collided local account (`ClerkIdentityState` tombstone)** — Your first Clerk Email-OTP account safely triggered the anti-takeover guard against an unmapped local row (`0` projects, `0` deployments). Decide whether to explicitly link it or use a different email address.
2. **Approve legacy Auth.js cutover & dependency removal** — After you confirm live GitHub OAuth & password recovery interactively, approve migrating `NEXTAUTH_SECRET`/`NEXTAUTH_URL` to provider-neutral env vars and removing `next-auth`, `@auth/prisma-adapter`, legacy rollback endpoints, and legacy DB tables (preserving `User.lockedUntil`).
3. **Historical credential rotation decision** — `cloudscale_backup.sql` (added `5187c83`) and `test_env.json` (added `bba0a5c`) were removed from HEAD in `a3f1a13` but remain recoverable in Git history. Rotate any credential historically stored in them and decide whether to rewrite history with `git filter-repo`.
4. **Interactive manual browser checks** — Click through live **GitHub OAuth** sign-in, **password reset** email link, and **physical mobile / Safari** display review (not automatable locally without external credentials/devices).

## External integrations (can be completed before AWS)

- **Live Clerk webhook delivery** — Expose HTTPS endpoint for `POST /api/webhooks/clerk` and set `CLERK_WEBHOOK_SIGNING_SECRET` (already verified locally with signed Svix fixtures: `6/6` cases PASS).
- **Live GitHub App installation & webhooks** — Configure `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, and HTTPS callback URL (already verified locally with HMAC fixtures).
- **Live deployment outcome email delivery** — Optional; set `RESEND_API_KEY` + `RESEND_FROM_EMAIL` (auth emails are handled by Clerk).
- **Live production alert receivers** — Configure Slack/email/PagerDuty credentials for Alertmanager.

## Production deployment prerequisites (Phase 6B)

- **Dedicated isolated builder host / hostile multi-tenant isolation** — Required before accepting untrusted builds (`CLOUDSCALE_PUBLIC_EXECUTION=1` remains blocked in code). Configure `CLOUDSCALE_BUILDER_HOST`, mTLS certs, rootless BuildKit or gVisor/Firecracker/Kata sandbox, and drop `DAC_OVERRIDE` / enforce non-root workload `User`.
- **Phase 6B AWS provisioning** — Provision VPC/EC2/RDS/Redis ACLs, domain/DNS/TLS, `CLOUDSCALE_OPERATOR_CIDRS`, `TRUSTED_CLIENT_IP_HEADER`, secrets manager, IMDSv2 hop-limit=1, and execute `terraform apply` only after explicit approval.

## Optional future hardening & test backlog

- **Platform container hardening:** Add non-root `USER node`, `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, and digest-pinned base images in `apps/web/Dockerfile` and `apps/worker/Dockerfile`.
- **Redis authentication:** Enable `requirepass`/ACLs across Compose files and `ioredis`/BullMQ clients.
- **Database maintenance & consolidation:** Add TTL cleanup jobs for `ClerkWebhookDelivery`, `GitHubDelivery`, `EmailOtpChallenge`, `PasswordResetToken`; add `processedAt` index on `ClerkWebhookDelivery`; consolidate duplicated `apps/web/prisma` and `apps/worker/prisma` schemas/migrations with `.gitattributes` LF rules.
- **Provider-neutral signing & URLs:** Replace `NEXTAUTH_SECRET` in `actions-policy.ts` and `NEXTAUTH_URL` in URL helpers with `CLOUDSCALE_ACTION_SIGNING_SECRET` / `CLOUDSCALE_PUBLIC_URL`.
- **Streaming tar & serialized build logs:** Convert `worker.js` `createTarStream` from sync `readFileSync` to streaming `createReadStream` and serialize `publishLog` per job.
- **Legacy `phase8-browser.cjs` harness fix:** Align random host port (`127.0.0.1:<port>`) with legacy `NEXTAUTH_URL` or migrate `phase8-browser.cjs` to Clerk ticket sign-in so the real-model Chromium DOM flow runs cleanly end-to-end.
- **Broader API/SSE rate limits & strict CSP:** Add per-user rate limits on project/deploy/lifecycle/SSE endpoints and evaluate nonce-based CSP headers.
- **Physical device & screen-reader QA:** Manual NVDA/VoiceOver pass and Safari/iOS/Android hardware verification.
