# Clerk Manual Setup Checklist

CloudScale is configured to use **Clerk as its sole authentication provider** (`CLOUDSCALE_AUTH_PROVIDER="clerk"`). All code, identity mapping, Svix webhook handling, `410 Gone` legacy guards, frosted-glass auth UI, and account management screens are implemented.

Complete these steps in order to activate live sign-in locally (about 2 minutes, \$0 free tier).

## Required for local development

| # | Step | Where | Exact value / action | Cost | Verify |
|---|---|---|---|---|---|
| 1 | Create free Clerk app | `https://dashboard.clerk.com` | Create application named `CloudScale` | Free (up to 50,000 MRU) | App dashboard opens |
| 2 | Enable auth methods | Clerk Dashboard → **User & authentication** | Turn on **Email address** (required + verify), **Password**, **Email verification code** (OTP), **Google**, and **GitHub** | Free (Clerk dev OAuth included) | Sign-in preview shows Email, Google, GitHub |
| 3 | Copy API keys | Clerk Dashboard → **API Keys** | Copy `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (`pk_test_...`) and `CLERK_SECRET_KEY` (`sk_test_...`) | Free | Keys start with `pk_test_` and `sk_test_` |
| 4 | Add keys to local `.env` | `D:\CloudScale-project\.env` | Set `CLOUDSCALE_AUTH_PROVIDER="clerk"`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_test_..."`, and `CLERK_SECRET_KEY="sk_test_..."` | Free | Keys never committed (`.env` is gitignored) |
| 5 | Apply additive DB migrations *(requires your approval)* | PowerShell in `D:\CloudScale-project` | `npx prisma migrate deploy --schema=apps/worker/prisma/schema.prisma` (backup verified at `D:\CloudScale-workspace\backups\clerk-migration\pre-clerk-20261229-190543.dump`) | Local | `User.clerkUserId`, `ClerkIdentityState`, `ClerkWebhookDelivery`, `NotificationDelivery` exist; row counts `(20, 10, 1)` unchanged |
| 6 | Rebuild & restart web container | PowerShell in `D:\CloudScale-project` | `docker compose up -d --build --wait web` | Local | `http://localhost:3000/auth/clerk/sign-in` renders styled Clerk form inside the glassmorphic split layout |

## Optional for local development (needed for delete/ban sync & production)

| # | Step | Where | Exact value / action | Required when |
|---|---|---|---|---|
| 7 | Configure Clerk webhook | Clerk Dashboard → **Webhooks** → Add endpoint | URL: `https://<your-https-endpoint>/api/webhooks/clerk`; events: `user.created`, `user.updated`, `user.deleted`; copy signing secret to `CLERK_WEBHOOK_SIGNING_SECRET="whsec_..."` | Real-time ban/delete sync (new-user JIT provisioning works without it) |
| 8 | Existing 20 local users | Review `scripts/clerk-migration.cjs` | Run dry-run: `node scripts/clerk-migration.cjs` (never transfers real users automatically) | Only if migrating legacy accounts into Clerk |

## Required only for public production (deferred)

- Create a **Clerk Production instance** with `pk_live_` / `sk_live_` keys.
- Register your own **production Google OAuth** and **production GitHub OAuth** client credentials inside Clerk Dashboard (development shared OAuth credentials cannot be used in production).
- Configure your custom domain DNS records inside Clerk.
- Keep **GitHub App** credentials (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`) separate — Clerk GitHub login does **not** replace Phase 5 GitHub App repository webhooks/deployments.

## What you no longer need to configure for authentication

- Separate `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` for dev login.
- Separate `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` for dev login.
- Resend (`RESEND_API_KEY`) strictly for signup verification, email OTP, or password reset (Clerk sends those emails automatically). Resend is only optional if you want **deployment outcome notification emails** (`RUNNING` / `FAILED`).
- Custom `AUTH_OTP_SECRET`.
