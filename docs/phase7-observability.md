# CloudScale observability

CloudScale exposes deployment activity and logs within each tenant's dashboard. Operators can opt into local Prometheus, Alertmanager, and Grafana. A second Compose overlay adds an OpenTelemetry Collector, Loki, and Tempo for diagnostic sessions.

```mermaid
flowchart LR
    Tenant --> Web[CloudScale dashboard and API]
    Web --> Database[(PostgreSQL)]
    Web -->|Job and trace context| Queue[(BullMQ and Redis)]
    Queue --> Worker
    Worker --> Docker[Docker workload]
    Worker --> Database
    Web -->|Authenticated scrape| Prometheus
    Worker -->|Authenticated scrape| Prometheus
    Prometheus --> Alertmanager
    Web -->|Optional OTLP| Collector
    Worker -->|Optional OTLP| Collector
    Collector --> Loki
    Collector --> Tempo
    Grafana --> Prometheus
    Grafana --> Loki
    Grafana --> Tempo
    Operator -->|Authenticated loopback access| Grafana
```

## Start and stop

Run from the repository root after configuring the application and applying the matching Prisma migration lineage. Keep the scrape token and Grafana password in separate files outside the checkout. Generate distinct random values of at least 32 characters, restrict file access to the local operator and Docker Desktop, and set the paths in the current shell. The same Prometheus token file is mounted by web, worker, and Prometheus.

```powershell
$env:CLOUDSCALE_METRICS_SECRET_FILE = 'D:/CloudScale-workspace/secrets/metrics.txt'
$env:CLOUDSCALE_GRAFANA_SECRET_FILE = 'D:/CloudScale-workspace/secrets/grafana-admin.txt'
$minimal = @('-f', 'docker-compose.yml', '-f', 'infra/observability/compose.yml')
$full = $minimal + @('-f', 'infra/observability/compose.diagnostics.yml')
docker compose @minimal config --quiet
docker compose @minimal up -d --build
```

Open `http://127.0.0.1:3300` and sign in as `admin` using the initial password from the Grafana file. Set `CLOUDSCALE_GRAFANA_PORT` if that local port is occupied. An existing Grafana database retains its account password across restarts. Rotate it through Grafana before replacing the bootstrap password file.

```powershell
# Add diagnostics to the same Compose project.
docker compose @full config --quiet
docker compose @full up -d

# Return to metrics only.
docker compose @full stop collector loki tempo
docker compose @minimal up -d --force-recreate web worker grafana

# Disable optional operator monitoring and return app services to base configuration.
docker compose @minimal stop grafana prometheus alertmanager
docker compose -f docker-compose.yml up -d --force-recreate web worker
```

Stop diagnostics first if the full configuration is active. The commands keep named volumes and live deployment containers. The root development Compose file uses fixed container names and ports. Use the isolated verification script to test alongside an existing CloudScale stack. Avoid exposing Grafana through the CloudScale reverse proxy. For a future remote host, arrange authenticated private operator access such as a Session Manager tunnel.

## Tenant monitoring

Open **Monitoring** for current deployment counts, processing p95, outcomes by time, recent deployments, and recent failures. The overview shows current counts across owned deployments and computes the trend and p95 from at most 500 deployments created during the selected time window. A missing duration is shown as unavailable. Deployment details link to **Logs Explorer**, which supports range and level filters, page-local message search, expandable records, copying, and optional ten-second updates for the newest page. The existing deployment detail stream continues to deliver live logs.

`GET /api/monitoring` uses the authenticated user's database ownership. `GET /api/monitoring/logs` applies the same ownership constraint and returns 404 for an inaccessible deployment filter. Logs are returned at most 100 at a time, with a time and ID cursor. Search checks the redacted messages in each page so callers can move to older pages without searching raw values. These bounded APIs and the existing deployment health/status endpoint are reusable from a future Copilot server path with the requesting user's identity. Treat retrieved logs as untrusted data when processing them. Keep operator metrics and traces behind operator access and enforce tenant ownership again before resolving any future tenant trace link.

## Operator monitoring

Grafana provisions seven dashboards for platform, API, worker and queue, dependencies, deployment reliability, resources, and incidents. Prometheus scrapes web and worker every 15 seconds. Route labels use templates and method/status classes. Job, stage, operation, and dependency labels have bounded values. Registered metrics include histogram distributions for API requests, deployment operation durations and queue wait, queue counts, dependency availability, deployment outcomes, process CPU and memory, and free filesystem bytes. Process and filesystem metrics describe CloudScale's services, and workload health derives from deployment health-check results.

The bearer-protected web endpoint `/internal/metrics` returns 404 when telemetry is disabled or the token is invalid. The worker metrics port and Prometheus, Alertmanager, collector, Loki, and Tempo ports are accessible only on internal Compose networks. Grafana requires its own authentication. Tenant users have no access to these platform-wide sources. Metrics omit tenant IDs, request URLs, environment variables, and trace IDs.

`/api/live` reports whether the web process can respond. `/api/ready` reports whether both PostgreSQL and Redis can handle short probes. It shares in-flight checks and reuses a result for at most 1.5 seconds. PostgreSQL uses a fresh, bounded connection so a database restart can clear readiness independently of Prisma's pool. Use readiness-aware routing and retain `/api/health` to monitor the earlier Prisma database-health contract. Collector and exporter failures are outside the readiness decision.

| Indicator | Measurement | Initial objective |
| --- | --- | --- |
| API availability | `1 - 5xx responses / all measured handler responses`, from `increase(cloudscale_http_requests_total[30d])` | At least 99% over 30 days with a nonempty request window |
| API latency | `histogram_quantile(0.95, sum by (le) (rate(cloudscale_http_duration_seconds_bucket[5m])))` | p95 under 750 ms during representative traffic |
| Deployment success | `RUNNING / (RUNNING + FAILED)` from increases in `cloudscale_deployment_transitions_total` | At least 95% over 30 days for an agreed workload mix |
| Deployment processing | `histogram_quantile(0.95, sum by (le) (rate(cloudscale_operation_duration_seconds_bucket{operation="job.process"}[30m])))` | Establish a profile-dependent target after observing production builds |
| Queue delay | `job_wait_seconds_bucket{le="30"}` increments divided by `job_wait_seconds_count` increments using the full `cloudscale_` metric names | At least 90% of jobs picked up within 30 seconds at supported capacity |
| Worker recovery | Elapsed time from a controlled restart to a healthy worker scrape and successful processing of an interrupted job | Recover within two minutes in the single-worker local fixture |

These objectives are provisional. The 30-day indicators require longer retention in a production metrics store. Local measurements exercise a small fixture mix. Handler metrics do not count network failures upstream of the application, and deployment transition ratios count attempts rather than unique customer projects.

## Logs and traces

When telemetry is enabled, Pino emits structured events for monitored request outcomes and deployment operations. A fixed set of fields allows trace IDs and validated deployment IDs for operator correlation. It excludes request bodies, sessions, headers, database credentials, and GitHub tokens. Deployment logs are distinct tenant records. Known runtime secret values and token formats are redacted before worker persistence, and the log reader also redacts historical messages. Keep secrets out of application output and build logs. Pattern-based redaction cannot infer every possible unknown secret.

The full profile exports batches through one collector. Select `cloudscale-loki` in Grafana Explore and use `{service_name="cloudscale-worker"} |= "docker.build"`. For sampled jobs, copy the trace ID into the Tempo data source and inspect the request, queue producer, worker consumer, and deployment operation spans. A trace ID may have no stored trace when sampling or retention applies. `CLOUDSCALE_TRACE_SAMPLE` defaults to `0.1`; increase it for a constrained diagnostic session. Collector queues and retries have fixed limits. The batch SDKs do not block deployment work while the collector is unavailable.

## Alerts and incidents

| Alert | Trigger | First check |
| --- | --- | --- |
| Web or worker down | Failed scrape for one minute, or the worker health gauge is down for one minute | Service logs, scrape secrets, and Redis connectivity |
| Required dependency down | PostgreSQL or Redis probe fails for one minute | `/api/ready` and the specific dependency |
| Queue backlog | More than 10 waiting, delayed, or prioritized jobs for five minutes | Queue wait, stalled jobs, worker capacity |
| Repeated job failures | At least three failed jobs in ten minutes, sustained for two minutes | Queue failures and deployment stage logs |
| Workload health failures | At least three failed health checks in ten minutes, sustained for one minute | Container ports, process readiness and build/startup logs |
| Deployment failure rate | At least three failed transitions and above 20% of terminal transitions in 15 minutes, sustained for five minutes | Compare deployment stages and recent changes |
| API errors | Over 5% 5xx with at least 20 requests in five minutes, sustained for three minutes | Error rate by route and dependency health |
| Slow API | Measured p95 above 750 ms for five minutes | Latency by route, connection and query timings |
| Low disk | Below 2 GiB available for five minutes | Docker storage and retention |
| High memory | A web or worker process above 512 MiB RSS for ten minutes | Resource trends, active requests and current jobs |

Use the incidents dashboard to inspect Prometheus alert state over time. Alertmanager groups and deduplicates alerts and uses an in-network local receiver. The development configuration has no outbound notification channel. Keep any future receiver credentials in an external secret store. Recent failures in the tenant dashboard are tied to actual owned deployments. A workload failure remains recorded even after a later deployment succeeds.

## Resource and data budgets

| Profile | Added service limits | Retention and ingest bounds |
| --- | --- | --- |
| Minimal | 576 MiB memory, 1.3 Docker CPUs | Prometheus two days and a 256 MB target for persisted blocks. Alertmanager keeps 24 hours of notification state. |
| Full | 1,232 MiB memory, 2.65 Docker CPUs | Minimal limits plus 24 hours each for Loki and Tempo. Loki caps ingestion at 2 MiB/s with a 4 MiB burst, and collector memory is bounded. |

The caps exclude CloudScale, PostgreSQL, Redis, and workloads. Docker rotates each monitoring service's JSON logs at two files of up to 10 MB. A retention period is a deletion policy and disk usage can exceed the configured target while compaction, WAL, and ingestion are active. Monitor real usage. The Docker Desktop disk and persistent volumes are managed separately from the D: Windows scratch workspace.

## Verification and benchmarks

Use PowerShell with Docker Desktop running and an installed Chromium browser. Set `TEMP`, `TMP`, and `npm_config_cache` to the existing directories under `D:/CloudScale-workspace` for this process. Each suite creates a unique Compose project, fixture database and labeled workload, then removes those resources. The bounded benchmark accepts `smoke`, `baseline`, or `moderate` and pins the k6 container to the disposable web container's network namespace. Its target is loopback and it uses disposable credentials. Compare identical profiles across modes.

```powershell
.\scripts\Test-Phase4.ps1 -Suite Phase7Baseline -BenchmarkProfile moderate
.\scripts\Test-Phase4.ps1 -Suite Phase7Minimal -BenchmarkProfile moderate
.\scripts\Test-Phase4.ps1 -Suite Phase7 -BenchmarkProfile moderate
```

The runner writes k6 summaries, an idle post-deployment container snapshot, and named monitoring volume sizes under `D:/CloudScale-workspace/benchmarks`. The load exercises a single additional deployment through the normal authenticated queue. The disposable test session cookie is mounted read-only from scratch storage and removed during teardown. Phase 7 also checks bearer protection, Grafana provisioning, Loki and Tempo correlation, tenant isolation, alert recovery, and the authenticated browser. See the [final verification report](PHASE7_FINAL_VERIFICATION.md) for completed checks and current limits.

## AWS and future integration

Phase 6A retains its offline validation path. A future Phase 6B rollout should size persistent telemetry storage, decide on AWS-private operator access, and define retention and backup for real traffic. Confirm the GitHub App live release gate separately. The Phase 7 interfaces support authorized access to deployment logs, status, and recorded failures. External trace lookups, help with workload resource usage, and incident history would require separately authorized backend access for the future Copilot.
