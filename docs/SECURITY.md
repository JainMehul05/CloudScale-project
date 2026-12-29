# Security Architecture & Audit Summary

## Implemented Controls

- **Authentication & sessions:** NextAuth credentials with bcrypt (cost 12), `12+` character mixed-case/number/symbol password policy (`apps/web/src/lib/password.ts`), email verification tokens (SHA-256 hashed at rest), and `sessionVersion` checks that immediately invalidate existing sessions on password change or session revocation.
- **Multi-tenancy & authorization:** Every project, deployment, environment variable, log stream (SSE), monitoring view, Copilot conversation, and remediation action enforces ownership checks server-side. Cross-tenant access attempts are tested in `Test-Phase4.ps1`.
- **Environment-variable secrecy:** Values are encrypted at rest with AES-256-GCM using `ENV_ENCRYPTION_KEY` (shared between web and worker) and redacted from logs and telemetry.
- **Build & runtime hardening:** `apps/web` has **no Docker socket mount** and **no `dockerode` dependency** — `stop` and `delete` delegate through the BullMQ `lifecycle-queue` to `apps/worker`, which verifies ownership labels before mutating Docker. Enforced by `infra/scripts/check-compose.sh` and runtime assertions in `scripts/phase4-api.cjs` / `scripts/phase5-api.cjs`. `validateRepoUrl()` blocks private IPs, non-HTTPS URLs, and non-`github.com` hosts. `.git`, `node_modules`, and `.env*` are excluded from Docker build contexts. Workload containers run with read-only rootfs, 512 MB memory limit, and 0.5 CPU limit; proxy routing strips sensitive credentials. `apps/worker/docker-client.js` supports `unix://`, `tcp://`, and TLS-verified `https://` (`DOCKER_CERT_PATH` required for TLS) so the worker can target an isolated remote builder host.
- **Webhooks & replay protection:** GitHub webhooks verify `X-Hub-Signature-256` HMAC signatures, deduplicate delivery IDs, pin exact Git SHAs, and deny untrusted fork PR previews.
- **Rate limiting:** Redis-backed rate limiter denies governed auth requests if Redis is unavailable. Set `TRUSTED_CLIENT_IP_HEADER` only behind a trusted reverse proxy that overwrites the header.
- **Copilot & remediation safety:** Evidence retrieval is tenant-scoped; answers separate confirmed facts from unknowns; secret patterns are redacted (`telemetry.redactText`); recovery proposals require explicit human approval, exact SHA match, config/env fingerprint match, session validity, expiry checks, and single-use consumption.

## Known Findings & Operator Actions

| Severity | Finding | Current Status | Recommended Mitigation |
| --- | --- | --- | --- |
| **High (release blocker for untrusted builds)** | `cloudscale_worker` still mounts host `/var/run/docker.sock` and executes `docker.buildImage` on the host daemon (`cloudscale_web` is **now decoupled** — `0` mounts, `DOCKER_HOST` unset, `dockerode` removed). | **Partially mitigated** — web control-plane attack surface eliminated; worker build isolation still open | **Do not expose CloudScale publicly for arbitrary untrusted multi-tenant builds.** Before accepting untrusted builds, run builds on a dedicated ephemeral builder host, rootless BuildKit, or gVisor/Firecracker sandbox without access to control-plane DB/Redis/secrets. |
| **High (deps)** | `es-toolkit` (`>=1.26.0 <1.53.1`, GHSA-mc5p-3gj7-h877) | **Resolved** (`1.54.0` via non-breaking `npm audit fix`) | `npm audit` returns **0 vulnerabilities**. |
| **Moderate (deps)** | `semver` (`6.0.0–6.3.1`, `7.0.0–7.8.5`, ReDoS) & `cron-parser` (`<=5.10.0`) via `bullmq@6.1.0` | **Resolved** (`bullmq@6.9.6`, `cron-parser@5.11.0`, `semver@6.3.2`/`7.8.6`) | `npm audit --omit=dev` returns **0 vulnerabilities**; `Core` and `Phase7` verified. |
| **Medium (history)** | Historical cookie exports noted in earlier audits were removed from HEAD; legacy `cloudscale_backup.sql` and `test_env.json` remain tracked from an early commit (`bba0a5c`). | Untracking/rotation guidance documented | Rotate any signing secret shared with legacy deployments; keep `.env*` and backups ignored. |
| **Low (ops)** | `TRUSTED_CLIENT_IP_HEADER` unset by default | Shared fallback IP bucket without proxy | Configure behind TLS reverse proxy in production. |

For reporting vulnerabilities, see the root [SECURITY.md](../SECURITY.md).
