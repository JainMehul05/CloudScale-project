# Final Remaining Tasks

Only genuinely remaining actions, external integrations, deferred infrastructure, and public-production blockers are listed below.

## User actions

1. **Add free Clerk development keys** — Follow [CLERK_MANUAL_SETUP_CHECKLIST.md](./CLERK_MANUAL_SETUP_CHECKLIST.md) (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, optional `CLERK_WEBHOOK_SIGNING_SECRET`). *Blocks live sign-in locally; does not block building or running public pages.*
2. **Approve additive database migrations** — Run `npx prisma migrate deploy --schema=apps/worker/prisma/schema.prisma` to apply `20261229150000_deployment_notifications`, `20261229180000_clerk_identity`, and `20261229190000_notification_disabled_guard`. Backup verified at `D:\CloudScale-workspace\backups\clerk-migration\pre-clerk-20261229-190543.dump`. *Blocks Clerk identity mapping and notification deliveries on the live dev DB.*
3. **Approve existing-user migration & Auth.js removal** — Review `node scripts/clerk-migration.cjs` dry-run output; after confirming live Clerk flows and approving cutover, remove `next-auth` / `@auth/prisma-adapter` and legacy rollback handlers.
4. **Rotate any historical credentials** — If `cloudscale_backup.sql` or `test_env.json` ever contained real secrets, rotate them and decide whether to rewrite Git history.
5. **Subjective visual & physical-device review** — Inspect the updated floating glassmorphic auth UI and light/compact workspace modes on your preferred displays/phones.
6. **Git staging / commit / push approval** — Review `git status` and approve commit groups before any `git add`, `git commit`, or `git push`.

## External integration verification

- **Live Clerk E2E** (Google OAuth, GitHub OAuth, email OTP, password recovery, webhook ban/delete sync) — requires Clerk keys and HTTPS webhook endpoint.
- **Live GitHub App integration** — requires `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, and HTTPS callback URL.
- **Live deployment outcome email delivery** — optional; requires `RESEND_API_KEY` + `RESEND_FROM_EMAIL` (auth emails are handled by Clerk).
- **Live production alert receivers** (Slack/email/PagerDuty) — requires receiver credentials.
- **Fresh live Ollama AI Copilot run** — requires running local Ollama (`qwen3:4b` + embedding model) on the host (not running during this session).
- **Hosted GitHub Actions CI run** — requires approved push to GitHub.

## Deferred infrastructure & public-production blockers

- **Dedicated isolated builder host / hostile multi-tenant isolation** (`CLOUDSCALE_BUILDER_HOST`, mTLS certs, egress/IMDS firewalling, microVM/Firecracker/Kata/gVisor verification). Blocks unrestricted public multi-tenant production (`CLOUDSCALE_PUBLIC_EXECUTION=1` remains hard-gated).
- **Phase 6B AWS provisioning** — VPC/EC2/RDS/Redis ACLs, domain/DNS/TLS, `CLOUDSCALE_OPERATOR_CIDRS`, secrets management, IMDSv2 hop-limit=1.
- **Secondary hardening backlog (Low)** — Redis `requirepass`/ACLs, non-root `USER` in `apps/web/Dockerfile`, `user.updated` verified primary email sync, `activity` pagination clamp, `env` POST strict type/length validation, `git clone` `GIT_ALLOW_PROTOCOL=https` parity, and `VERIFICATION_MAIL_ENDPOINT` HTTPS validation.
