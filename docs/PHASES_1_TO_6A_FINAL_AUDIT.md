# CloudScale Phases 1–6A final audit

**PHASES 1–5 LOCALLY VERIFIED; PHASE 6A COMPLETE AND OFFLINE-VERIFIED; LIVE GITHUB VERIFICATION PENDING**

4 December 2026, India Standard Time.

## Executive summary

The assignment began on `main` at `3e2740a7d254082b84c7f2894e5cb652ef1e2b11` with the Phase 1–5 changes in the working tree. The existing application, including Phase 5 and its tests and migrations, was included in the reviewed local commit. No application rewrite was needed. Phase 6A adds the AWS Terraform design, a cloud Compose overlay and release scripts, an offline test suite, and an infrastructure CI workflow.

During Phase 6A verification, image tags were scoped to the release archive digest so preparing a candidate cannot overwrite the active release's tags. The cloud restart policies also preserve an intentional service stop across Docker daemon restarts. Final checks used disposable local infrastructure. AWS deployment remains Phase 6B work.

## Phase status

| Phase | Implementation | Verification | Live status | Verdict |
| --- | --- | --- | --- | --- |
| 1 Foundation | Workspaces, PostgreSQL, Prisma, Redis, BullMQ and production containers | Core and Full passed, including migration replay, rollback, startup and recovery | Local Docker exercised | Locally verified |
| 2 Deployment | Git checkout, build, health, routing and log flow | Real Git checkout, Docker build, workload HTTP response, failed build and redelivery passed | Local workloads exercised | Locally verified |
| 3 Lifecycle | Start, stop, restart and controlled cleanup | Core, Full and concurrent-stop unit coverage passed | Local Docker exercised | Locally verified |
| 4 SaaS | Authentication, accounts, ownership, dashboard and SSE | Full passed, including two-user ownership, account changes, expired and revoked sessions, SSE and Chromium | Local browser and APIs exercised | Locally verified |
| 5 GitHub CI/CD | App selection, signed events, SHA-pinned deployment, preview lifecycle, status retries and disconnect | Phase5 and Phase5Browser passed with the simulated provider and real Docker workloads | Live GitHub App configuration unavailable | Locally verified |
| 6A AWS design | Single-host Terraform, secure bootstrap, release activation, cloud Compose and CI | Terraform and local cloud Compose passed | Offline design phase | Offline verified |
| 6B live AWS | Deferred | No provisioning or cloud integration tests | AWS account unavailable | Deferred |

## Test results

| Check | Status | Evidence |
| --- | --- | --- |
| `npm test` | PASS | 71 web and 19 worker tests passed, zero failed or skipped |
| `npm exec --workspace=web -- tsc --noEmit --incremental false` | PASS | Exit 0 |
| `npm run lint --workspace=web` | PASS | Zero errors and 54 existing warnings |
| Prisma schema validation and local Compose configuration | PASS | Both schemas validated and Compose rendered |
| Next.js production build and Linux worker build/start | PASS | Real Docker builds and startup in integration suites |
| `scripts/Test-Phase4.ps1 -Suite Core` | PASS | `PASS Core and isolated teardown` |
| `scripts/Test-Phase4.ps1` | PASS | `PASS Phase 4 integration and isolated teardown` |
| `scripts/Test-Phase4.ps1 -Suite Phase5` | PASS | `PASS Phase5 and isolated teardown` |
| `scripts/Test-Phase4.ps1 -Suite Phase5Browser` | PASS | `PASS Phase5Browser and isolated teardown` |
| Full and production-only `npm audit` | PASS | Zero known vulnerabilities reported |
| `infra/scripts/Test-Infrastructure.ps1` | PASS | Format, backend-disabled initialization with the checked-in lockfile, validation, and eight mock tests |
| IaC security policies | PASS | Mock assertions covered ingress, egress, instance profile, metadata, retention and encryption. Rendered Compose policy checked exposed ports, network membership, image identity and secret wiring |
| Standalone IaC scanner and hosted GitHub Actions | NOT RUN | Local policy checks ran. The workflow awaits publication |
| Bootstrap and release checks | PASS locally | Bash syntax and PowerShell parsing passed. An isolated Ubuntu container installed a Git archive and rejected a bad checksum and duplicate archive |
| `infra/scripts/Test-CloudCompose.ps1` | PASS | Database migration, worker startup/restart, Redis, HTTPS, operator denial, webhook routing and isolated teardown |
| Live GitHub App | BLOCKED | App ID, private key, installation grant, webhook secret and reachable HTTPS endpoint are required |

The web Linux image emitted optional Valkey and SSH-module warnings. Test stacks used Redis and the local Docker Unix socket. Historical cookie exports were removed from the candidate tree and remain in Git history. Their latest recorded expiry was 22 September 2026. The current auth guard rejects legacy payloads that lack the session version. If a deployed legacy instance shared its signing secret, credential rotation on that instance remains an operator action. No known credential patterns or generated secret paths were found in the staged candidate.

## Phase 6A infrastructure

The single Terraform root separates network, IAM/compute, inputs and outputs into focused files. It defines an IPv4 VPC and subnet, an internet route and security group, a stable Elastic IP, an SSM instance profile, and an Ubuntu EC2 host with IMDSv2 and encrypted retained gp3 storage. Cloud-init prepares the OS and Docker tooling. A root-owned runtime settings file stays outside Terraform and the repository. The release script verifies archives, prepares digest-specific images, migrates the database, and switches the active release.

Mock tests cover subnet derivation, route wiring, port restrictions, SSM trust and policy, volume encryption and retention, IMDSv2, tags, output contracts, custom values, and invalid or missing inputs. The cloud Compose smoke test used a local TLS CA. Live cloud-init, SSM registration, public certificate issuance, cost, and backup restore remain AWS acceptance checks.

## Storage and Docker safety

Measurements were captured around the final local tests and before the audit-only commit. File measurements are logical byte counts. Docker figures are the engine's own size estimates.

| Storage | Before | After | Observed change |
| --- | ---: | ---: | --- |
| C: free bytes | 27,399,958,528 | 27,338,776,576 | 61,181,952 fewer free bytes |
| D: free bytes | 257,992,716,288 | 255,655,780,352 | 2,336,935,936 fewer free bytes |
| Project logical bytes | 2,001,788,404 | 2,002,094,096 | 305,692 more bytes |
| Next.js logical bytes | 1,031,703,947 | 1,031,703,947 | 0 reclaimed |
| Existing C: npm cache bytes | 1,197,133,830 | 1,197,133,830 | 0 reclaimed |
| D: npm cache bytes | Absent | 53,951 | Generated on D: |
| D: Terraform provider cache bytes | Absent | 825,754,365 | Generated on D: |
| Docker images, reported | 24.46 GB | 23.66 GB | 0.80 GB lower in engine inventory |
| Docker build cache, reclaimable | 20.85 GB | 21.34 GB | 0.49 GB more reclaimable |
| Docker WSL disk logical bytes | 70,291,292,160 | 70,324,846,592 | 33,554,432 more bytes |

Regression logs, test profiles, Terraform data, and downloads were directed to `D:\CloudScale-workspace`. The protected Windows Docker disk stayed on C:. Its GUI relocation requires approved downtime and a recoverable backup. The two ignored Next.js directories still account for 855,547,550 bytes, after the previous command-policy refusal. They were retained.

The executed test suites removed their own disposable containers, images, networks and volumes. Their project IDs were `6caf6bba527f`, `8bf162589361`, `19ad0812fe8d`, and `db4e5aa557c8` under `cloudscale-phase4-`, and `497932f31b06`, `20b93a9c0c31`, and `2f4fc76a8999` under `cloudscale-6a-test-`. The Ubuntu archive test used an ephemeral container without volumes. Exact image and volume removal records are in `artifacts/storage-audit/disposable-teardown.txt`. The final container inventory found none of those isolated stacks. No operation targeted a pre-existing Docker volume. The two volumes that disappeared from the initial inventory were mounted by the already-running, separate disposable test project `cloudscale-phase4-875fd0806fa4`, outside the executed cleanup scope.

## GitHub and remaining gates

- Verified local code commit on `main` is `372358fe900d0cf00bba0ad7b187d1661dc270c3`. The subsequent report commit contains documentation only. The remote `origin/main` was observed at `3e2740a7d254082b84c7f2894e5cb652ef1e2b11`. Publication is blocked.
- For live GitHub verification, configure the App settings server-side, install it on an authorized disposable repository, make the HTTPS webhook reachable, and follow the delivery and preview steps in the [GitHub App guide](github-cicd.md). The working tree retains unrelated changes to `opencode.json` and the `null` pathname outside the release commits.
- Docker data relocation and lint-warning cleanup remain separate follow-up work. The [Phase 6B runbook](phase6b-aws-deployment.md) covers deferred cloud acceptance. Phase 7 and Phase 8 remain future work.
