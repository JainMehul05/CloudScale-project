# CloudScale release verification

Verification took place on 4 December 2026 in the Windows checkout at `D:\CloudScale-project` with Node.js 24 and Docker Desktop's Linux engine. The starting `main` checkout contained uncommitted Phase 4 work, which was used as the functional baseline.

## Engineering changes

- Added administrator-granted GitHub App installation access, repository discovery and selection, project-level deployment settings, and repository disconnect.
- Added raw-body HMAC verification, bounded webhook reads, PostgreSQL delivery deduplication, queue reconciliation, and SHA-pinned Git checkout. Removed `simple-git` from the active deployment path.
- Added same-repository PR previews with isolated environment variables and routing. A successful replacement retires the older GitHub workload in the same scope. PR closure, access revocation, and disconnect schedule ownership-checked cleanup.
- Added GitHub commit statuses with independent retries, and dashboard controls and metadata for GitHub deployments.
- Resolved the duplicate Next.js middleware/proxy build error. Updated the historical migration replay fixture to exclude later migrations until the earlier rollback has been verified.
- Gated project submission until the form is interactive, after Chromium exposed a pre-hydration native form submission.
- Bound Compose PostgreSQL and Redis development ports to loopback and added a separate workload bridge.

## Quality and integration evidence

| Check | Result | Evidence |
| --- | --- | --- |
| Web unit tests | PASS | 71 passed |
| Worker unit tests | PASS | 19 passed |
| TypeScript, both Prisma validations, matching Phase 5 migration SQL, Compose validation, PowerShell parsing, and lockfile consistency | PASS | Local commands and isolated Linux builds |
| ESLint | PASS | Zero errors and 54 warnings for unused declarations and hook dependencies |
| Linux images and startup | PASS | The isolated web and worker images built and started. The Linux Prisma engines loaded and fresh migrations applied |
| Phases 1–3 Core | PASS | Historical rollback and replay for both lineages, Redis restart, controlled build failure, queue reconciliation, worker interruption and redelivery, workload response, SSE reconnect, lifecycle, and isolated teardown |
| Full Phase 4 | PASS | Registration, verification, tenant denial, password hashing and change, profile update, session expiry and revocation, account deletion, browser project validation and lifecycle controls, and isolated teardown |
| Phase 5 Docker | PASS | Signed deliveries, Redis outage, GitHub API and status retry, exact Git clone, workload HTTP responses, preview isolation, supersession, revocation, and teardown |
| Phase 5 Chromium | PASS | Installation selection, repository selection, persistence of CI/CD settings, and disconnect through the dashboard |
| Live GitHub App | BLOCKED | App credentials, an authorized fixture repository installation, and a public HTTPS webhook endpoint are required |

The web build emitted optional Valkey and SSH-native module warnings. CloudScale uses Redis over TCP and Docker over a Unix socket in these runs. A representative isolated build reported a 1.47 GB web image and a 731 MB worker image.

| Phase | Implementation checked | Unit and integration evidence | Release verdict |
| --- | --- | --- | --- |
| 1 Foundation | Workspaces, Prisma, Compose, Redis, and BullMQ | Fresh schema, historical rollback and replay, Linux native engines, and running web and worker | PASS locally |
| 2 Deployment | Git checkout, Docker build, health checks, and routing | Controlled build failure, worker redelivery, and real container responses through host ports and the authenticated proxy | PASS locally |
| 3 Lifecycle | Start, stop, restart, and delete | Overlapping stop regression and successful API and Chromium lifecycle workflows | PASS locally |
| 4 SaaS | Auth, ownership, dashboard, and logs | Account and session API checks, SSE reconnect, and Chromium auth and workload-origin checks | PASS locally |
| 5 GitHub CI/CD | App configuration, durable events, pinned deployment, previews, and statuses | Signature and validation units, simulated-provider Docker suite, and Chromium configuration controls | BLOCKED on live provider verification |

The final success markers were `PASS Core and isolated teardown`, `PASS Phase 4 integration and isolated teardown`, `PASS Phase5 and isolated teardown`, and `PASS Phase5Browser and isolated teardown`. These are the exercised scenarios. Independent fault-injection coverage for every Docker failure mode and concurrent lifecycle pair remains incomplete.

## Cleanup

| Workspace measurement | Bytes |
| --- | ---: |
| Before local artifact cleanup attempts | 2,001,572,456 |
| After local artifact cleanup attempts | 2,001,572,456 |
| Workspace bytes reclaimed | 0 |

The command policy rejected deletion of the verified generated directories `apps/web/.next/cache` and `apps/web/.next/dev`. They account for 855,547,550 bytes. The disposable integration stacks removed their own workloads, images, networks, browser profiles, and database volumes. The existing dependencies, backups, migrations, source, logs, and database volumes were kept.

## Security and release

The initial npm audit reported 36 affected packages, including seven critical, fourteen high and fifteen moderate results. The final full and production-only audits each reported zero vulnerabilities.

| Dependency area | Remediation |
| --- | --- |
| Next.js | Pinned Next.js and its lint preset to 16.5.0 |
| `simple-git` and `@simple-git/argv-parser` | Removed from the active worker dependency graph |
| Vitest, Vite, and Tinypool | Updated the test toolchain and adjusted the existing constructor mock |
| Monaco and DOMPurify | Removed unused Monaco packages from the worker |
| Node cron and UUID | Updated the scheduler |
| Prisma CLI configuration | Kept Prisma 6.19.3 and scoped patched `deepmerge-ts` and `effect` versions to `@prisma/config` |
| Axios, Sharp, gRPC, and other compatible dependencies | Applied non-forced npm audit fixes and verified the lockfile |

Both historical cookie-export paths are in `origin/main` history. Each contained one populated localhost session cookie. The latest recorded expiry was 22 September 2026 at 10:57 IST. No cookie values were printed. The current auth callback rejects sessions that lack the required account session version. Account identity and past replay could not be verified from the exports. If a legacy shared instance reused the same signing secret, rotate that instance's `NEXTAUTH_SECRET` and redeploy it.

The cookie exports are absent from the working tree and excluded by Git and Docker ignore rules. A filename-only scan found no common GitHub, AWS, or private-key patterns across 33 reachable revisions. The scan used known patterns and the historical cookie exports were reviewed separately.

This setup assumes trusted repository contributors and a dedicated Docker host. Docker socket access and networking between workloads on the same bridge remain infrastructure trust boundaries.

GitHub `origin/main` and local `HEAD` were both `3e2740a7d254082b84c7f2894e5cb652ef1e2b11`. The release changes are in the working tree. Commit and push are gated on final verification, including a real GitHub App run. See the [GitHub App setup](github-cicd.md).

**PHASES 1–5 IMPLEMENTED — VERIFICATION INCOMPLETE**
