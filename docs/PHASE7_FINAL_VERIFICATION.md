# Phase 7 verification

## Scope and starting point

Verification ran locally on December 4, 2026 in `D:/CloudScale-project` using disposable Compose projects, fixture users and a bundled Git repository. The starting commit was `e5d627d`. The pre-existing deletion of `null` and modification of `opencode.json` were outside the Phase 7 change. The tests use the existing Docker Desktop Linux engine. AWS credentials and live GitHub App infrastructure were outside the session's scope.

Phase 7 adds tenant deployment monitoring and a Logs Explorer, opt-in operator dashboards and alerts, structured event logs, and optional diagnostic export. Both Prisma migration lineages have the same additive `DeploymentLog.traceId` migration. See the [configuration and incident runbook](phase7-observability.md) for service boundaries, retention, and deployment instructions.

## Application and earlier phases

| Check | Local result |
| --- | --- |
| Unit tests | 95 passed across 19 files, including 74 web tests and 21 worker tests |
| TypeScript | Passed |
| ESLint | Zero errors and 54 existing warnings |
| npm audit | Zero advisories in both the full and production dependency trees |
| Docker production builds | Web and worker built successfully, including Prisma generation and Next.js production compilation |
| Core integration | Passed with isolated teardown, including Redis reconnection, interrupted-worker redelivery, controlled Docker build failure, tenant isolation, lifecycle, proxy and SSE, and both historical migration paths |
| Full integration | Passed, including Chromium guest redirect, account session removal, deployment controls, request validation, and isolated teardown |
| Phase 5 integration | Passed with simulated GitHub delivery, API and status retries, pinned revisions, preview environment isolation, fork denial, and lifecycle cleanup |
| Phase 5 Chromium | Passed GitHub installation selection, repository settings and disconnect in a real browser against the local GitHub fixture |
| Phase 6A offline Terraform | Formatting, locked provider initialization, validation and eight mocked Terraform tests passed |
| Phase 6A cloud Compose | Passed with isolated teardown on Docker Desktop |

## Monitoring configuration

Both optional Compose configurations rendered successfully. All seven dashboard files parsed with distinct UIDs and nonempty panels. Prometheus configuration syntax and deterministic alert cases passed, including worker and PostgreSQL failures and recovery. Alertmanager, Loki, Tempo, and the OpenTelemetry Collector passed their own configuration validators. The collector's retry intervals are explicitly shorter than its retry budget.

## Live monitoring, security and recovery

| Check | Local result |
| --- | --- |
| Platform metrics | Both real Prometheus scrape targets reached `up=1`. A fixture project submission increased the API latency histogram count, and a Docker build increased the successful build histogram count. The web scrape required a bearer token. |
| Logs and traces | Loki returned real structured `docker.build` events. Tempo returned one trace containing the request, queue producer, worker job, checkout, build, and workload health spans. Its ID matched a persisted `RUNNING` deployment log. |
| Grafana | The host loopback listener answered successfully. Grafana required its own authentication and reported all seven dashboards and the Prometheus, Loki, and Tempo sources. |
| Tenant authorization | Guest monitoring returned 401. An authenticated second tenant could neither view the owner's log stream in Logs Explorer nor see the owner's deployment in their overview. Invalid time ranges returned 400. |
| Alert lifecycle | Stopping the isolated worker caused Prometheus to fire the worker alert and Alertmanager to receive it. Restarting the worker cleared the Prometheus alert. |
| Diagnostics outage | Readiness stayed successful with the collector stopped. A second authenticated fixture deployment reached `RUNNING` and passed the Docker ownership and health checks. |
| PostgreSQL outage | Readiness returned 503 during the outage and 200 after restoration. Process liveness remained 200. The repeat run also required `/api/health` to return 200 through Prisma after the same restart. |
| Redaction | Unit tests exercised header, credential, token, and private-key patterns and confirmed that forbidden event fields stay out of exports. The Loki query checked real event payloads. |

The first live setup exposed a Docker Desktop behavior that suppressed Grafana's published port on an internal-only bridge. Grafana now joins a dedicated access bridge and still binds the host port to `127.0.0.1`. Other service ports stay internal. A later verification run exhausted the original alert-test window. The recovery test now allows for scrape timeouts, the rule's one-minute hold, evaluation alignment, and multiple alert series. The production alert rule uses the same threshold throughout.

A PostgreSQL restart also exposed intermittent readiness recovery. The readiness endpoint now uses bounded direct PostgreSQL probes with a shared in-flight check and a 1.5-second result window. The final restart reproduced the dependency outage and verified recovery through both the new readiness endpoint and the original Prisma health check. Pre-existing application volumes and workloads were outside every failure and cleanup fixture.

## Chromium and visual review

The authenticated browser returned real deployment and log data and verified the overview, log detail expansion, level filtering, the empty state, live-update controls, and account-menu sign-out. At 390 px the test opened the mobile drawer, moved into it with Tab, closed it with Escape, and verified focus returned to the trigger. Signed-out requests to the page and API were denied.

The overview was captured and visually reviewed at 1440, 1280, 768, and 390 px. Logs Explorer was captured and reviewed at 1280 and 390 px. The review found an incorrect desktop sidebar offset and a mobile drawer that opened over the content by default. The corrected layouts place the header at the top and keep the mobile drawer closed until requested. The browser test asserts title position and horizontal fit to guard both layouts.

## Performance evidence

The authenticated smoke run used one read VU for 12 seconds alongside one queued fixture deployment. It completed 52 HTTP requests at 4.31 requests per second with zero HTTP failures. Latency was 18.7 ms p50, 45.0 ms p95, and 64.4 ms p99. The new deployment reached `RUNNING` in 5.19 seconds. The test thresholds passed. The fixture signs in through the verified application flow and passes its disposable session to k6 through a read-only scratch file. The smoke measurement preceded the readiness recovery fix. The moderate measurements below use the corrected implementation.

The moderate profile used eight read VUs for 45 seconds and one concurrent fixture deployment. Docker reported 12 vCPUs and 7.58 GiB of memory. The read mix included the landing page, liveness, readiness, project and deployment listings, deployment status, and tenant monitoring.

| Profile | HTTP requests | Requests/s | p50 / p95 / p99 | HTTP failures | One deployment to `RUNNING` | Idle Compose memory | Added monitoring memory | Startup |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Disabled | 1,340 | 29.59 | 13.2 / 62.2 / 133.8 ms | 0 | 5.50 s | 216 MiB | 0 MiB | 3.37 s |
| Minimal | 1,321 | 29.24 | 14.6 / 63.6 / 162.8 ms | 0 | 6.59 s | 422 MiB | 173 MiB | 13.75 s |
| Full diagnostics | 1,352 | 29.92 | 11.9 / 57.7 / 96.5 ms | 0 | 5.34 s | 801 MiB | 531 MiB | 23.65 s |

These are single local runs. Startup measures service launch and readiness after image build, and memory is a point-in-time Docker stats snapshot after the initial deployment. PostgreSQL, Redis and the mail fixture are included in total Compose memory. Build times, background Docker activity, and cache state varied. The individual deployment time measures queue submission through a successful health check and is too small a sample to estimate sustained worker throughput.

All three moderate runs passed the thresholds. The one-shot summed CPU samples were 4.03%, 8.64%, and 3.76% for disabled, minimal, and full respectively. Sustained CPU cost and causal latency differences require repeated measurements under controlled background load. Named monitoring volumes used about 50.6 MB for minimal and 51.0 MB for full during the short runs. Grafana's database accounted for about 50.6 MB in each. The full run sampled 100% of fixture traces to prove correlation. The default is 10%.

The accepted machine-readable files are `Phase7Baseline-smoke-cloudscale-phase4-fae01e5465eb.json`, `Phase7Baseline-moderate-cloudscale-phase4-5e5832e35b08.json`, `Phase7Minimal-moderate-cloudscale-phase4-0ec12d1e43ba.json`, and `Phase7-moderate-cloudscale-phase4-88eaf962d705.json`. Each benchmark has a matching resource snapshot. The two monitored profiles also have named-volume storage reports.

## Storage and teardown

| Measurement | Before at 17:40 IST | After at 23:25 IST |
| --- | ---: | ---: |
| C: free | 25.48 GiB | 11.75 GiB |
| D: free | 238.10 GiB | 238.06 GiB |
| Docker data VHDX file length | 65.50 GiB | 70.18 GiB |
| Docker local volume count | 42 | 42 |

The before and after readings are system-wide. C: free space fell during the session. Configurable scratch files, Chromium profiles, logs, benchmarks, and the npm cache used `D:/CloudScale-workspace`. Docker Desktop continued to manage its disk at the existing location. The final inventory found zero test containers and test volumes for the isolated run prefixes and zero workload images labeled with this session's test project IDs. Nine images labeled with older fixture IDs were preserved. The measurement files are `storage-before.json` and `storage-after.json` in the Phase 7 evidence directory.

## Known limits

- Resource dashboards cover the CloudScale service processes, filesystem availability, and observed workload health checks. Per-workload CPU and memory time series remain open.
- Tenant monitoring presents recorded deployment failures. The platform alert history and trace backend remain operator-only. Sampling and retention can leave a visible correlation ID without a stored trace.
- Local alert delivery was verified through Alertmanager. External receivers, hosted CI, and long-window production SLOs require deployment-specific setup and evidence. The stress profile remains unrun.
- Measurement covers isolated fixture builds and the measured API mix. It leaves sustained build throughput, long-duration retention, and real traffic behavior to a future release validation.

## Evidence and release gates

Local evidence is under `D:/CloudScale-workspace/test-artifacts/phase7` and `D:/CloudScale-workspace/benchmarks`. The final combined suite passed in `release-ready.log`. The repository tracks implementation, configuration, fixtures, and this report. Hosted Actions execution and live GitHub App verification require a separate release step. Phase 6B AWS deployment and Phase 8 Copilot remain deferred.
