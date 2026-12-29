# Security Architecture & Audit Summary

## Implemented Controls

- **Authentication & sessions:** NextAuth credentials with bcrypt (cost 12), `12+` character mixed-case/number/symbol password policy (`apps/web/src/lib/password.ts`), email verification tokens (SHA-256 hashed at rest), and `sessionVersion` checks that immediately invalidate existing sessions on password change or session revocation.
- **Multi-tenancy & authorization:** Every project, deployment, environment variable, log stream (SSE), monitoring view, Copilot conversation, and remediation action enforces ownership checks server-side. Cross-tenant access attempts are tested in `Test-Phase4.ps1`.
- **Environment-variable secrecy:** Values are encrypted at rest with AES-256-GCM using `ENV_ENCRYPTION_KEY` (shared between web and worker) and redacted from logs and telemetry.
- **Build & runtime hardening:** `validateRepoUrl()` blocks private IPs, non-HTTPS URLs, and non-`github.com` hosts. `.git`, `node_modules`, and `.env*` are excluded from Docker build contexts. Workload containers run with read-only rootfs, 512 MB memory limit, and 0.5 CPU limit; proxy routing strips sensitive credentials.
- **Webhooks & replay protection:** GitHub webhooks verify `X-Hub-Signature-256` HMAC signatures, deduplicate delivery IDs, pin exact Git SHAs, and deny untrusted fork PR previews.
- **Rate limiting:** Redis-backed rate limiter denies governed auth requests if Redis is unavailable. Set `TRUSTED_CLIENT_IP_HEADER` only behind a trusted reverse proxy that overwrites the header.
- **Copilot & remediation safety:** Evidence retrieval is tenant-scoped; answers separate confirmed facts from unknowns; secret patterns are redacted (`telemetry.redactText`); recovery proposals require explicit human approval, exact SHA match, config/env fingerprint match, session validity, expiry checks, and single-use consumption.

## Known Findings & Operator Actions

| Severity | Finding | Current Status | Recommended Mitigation |
| --- | --- | --- | --- |
| **High (ops)** | Worker mounts host Docker socket (`/var/run/docker.sock`) | Documented architectural risk for self-hosted builds | For untrusted multi-tenant builds, run builds inside an isolated daemon (rootless Docker / DinD / BuildKit sandbox) rather than the host socket. |
| **High (deps)** | `es-toolkit` (`>=1.26.0 <1.53.1`, GHSA-mc5p-3gj7-h877) | Reported by `npm audit --omit=dev` (transitive) | Upgrade upstream package when compatible and re-run full regression suite. |
| **Moderate (deps)** | `semver` (`7.0.0 - 7.8.5`, ReDoS) & `cron-parser` via `bullmq` | Reported by `npm audit --omit=dev` (transitive) | Track `bullmq` upgrades; do not force-override blindly without re-testing worker queue scheduling. |
| **Medium (history)** | Historical cookie exports noted in earlier audits were removed from HEAD; legacy `cloudscale_backup.sql` and `test_env.json` remain tracked from an early commit (`bba0a5c`). | Untracking/rotation guidance documented | Rotate any signing secret shared with legacy deployments; keep `.env*` and backups ignored. |
| **Low (ops)** | `TRUSTED_CLIENT_IP_HEADER` unset by default | Shared fallback IP bucket without proxy | Configure behind TLS reverse proxy in production. |

For reporting vulnerabilities, see the root [SECURITY.md](../SECURITY.md).
