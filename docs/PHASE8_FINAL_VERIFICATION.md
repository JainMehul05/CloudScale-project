# CloudScale Phases 1–8 verification

**PHASES 1–8 LOCALLY VERIFIED — PHASE 6A OFFLINE VERIFIED — EXTERNAL RELEASE GATES PENDING**

Local verification on December 12, 2026. The initial revision was ae85fcb. The Release Record source checkpoint is 80310f5 and captures the dashboard/browser changes, six Blender art assets, and source generator. A ZIP of that checkpoint is available under the D: checkpoints directory. The implementation commit is 2d60e90 and the tested UI fix is df730b8. The pre-existing null deletion and opencode.json change are separate.

## Phase evidence

|Phase|Verified in this phase so far|Earlier supporting evidence and remaining run|
|---|---|---|
|1 Foundation|Both Prisma schemas validate. Fresh stock PostgreSQL and pgvector installs work. Both historical lineages upgrade and preserve fixture records. An injected migration failure rolls back.|Full integration passed.|
|2 Deployment|Worker and Next.js standalone images build. The GitHub fixture serves real Docker workloads. Controlled build failure, database-to-queue recovery and worker interruption passed.|The authenticated Copilot identified the Docker parser's exact failing instruction from real logs.|
|3 Lifecycle|Approval-constrained exact-SHA rollback produced a healthy workload even after original image cleanup. Concurrent approvals produced one replacement. An unhealthy replacement preserved the active workload.|Full deployment lifecycle runs passed.|
|4 Accounts and ownership|Copilot DB tests deny cross-tenant retrieval and conversation access. The GitHub fixture exercised owner and second tenant.|Full authentication and Chromium session checks passed.|
|5 GitHub|Signed delivery, retries, repo discovery, exact revision, preview isolation and disconnect passed with the local GitHub fixture and Chromium.|Live GitHub App and hosted Actions require external verification.|
|6A Terraform and cloud stack|Formatting, locked initialization, validation, and eight offline mock tests passed. The local production Compose overlay and isolated teardown passed.|Offline verification complete.|
|6B AWS deployment|Intentionally deferred.|External environment required.|
|7 Observability|Tenant-only workload samples, actual scrapes, correlated traces, Loki events, Grafana provisioning, PostgreSQL recovery, worker-down and recovery webhooks, and collector outage resilience passed.|Configured production receivers and longer operation remain external release gates.|
|7B Release Record|Exact local checkpoint and original asset set. Public Edge and Firefox passed six widths per browser, stage focus, load-on-demand art, reduced motion and no-art/no-JavaScript fallback. Final signed-in Phase 7 scans covered 11 routes at two widths with zero axe findings.|One earlier empty-log contrast violation was corrected.|
|8 Copilot|384-dimensional real embeddings, authenticated PostgreSQL retrieval, approved Docker rollback, native Ollama outage recovery and Chromium Copilot flow verified. Twenty generation scenarios completed 24 scored runs.|An intentionally cautious model sometimes asks for the underlying Dockerfile even when the log names the exact failed instruction.|

## Current verification

|Check|Command|Result|Evidence|
|---|---|---|---|
|Units|npm test|111 passed, 88 web and 23 worker|unit-final.log|
|TypeScript|npm exec --workspace=web -- tsc --noEmit --incremental false|Passed|types-final.log|
|ESLint|npm run lint --workspace=web|0 errors, 41 existing warnings|lint-final.log|
|Database|node scripts/Test-Phase8Database.cjs --real|Passed with pgvector 0.8.7 and real embeddings|database-candidate.log|
|Prisma|npm exec --workspace=web -- prisma validate and equivalent worker command|Both passed|Schema validation performed after migration generation|
|Terraform|scripts/Test-Infrastructure.ps1 with D: Terraform 1.13.5|8 passed, 0 failed|terraform-final.log|
|Phase 6A local cloud|infra/scripts/Test-CloudCompose.ps1|Passed and removed isolated resources|cloud-compose.log|
|Phase 4 Full|scripts/Test-Phase4.ps1 -Suite Full|Passed and removed isolated resources|phase4-full.log|
|Phase 5 Chromium|scripts/Test-Phase4.ps1 -Suite Phase5Browser|Passed with successful and unhealthy Copilot rollbacks|phase5-browser.log|
|Phase 7 performance|scripts/Test-Phase4.ps1 -Suite Phase7Baseline, Phase7Minimal, and Phase7 with -BenchmarkProfile baseline|All three matched thresholds. Full diagnostics exercised web/worker telemetry, PostgreSQL restart, firing/resolved webhook and collector outage.|phase7-baseline.log, phase7-minimal.log, phase7-diagnostics.log|
|Public browser|public-recheck.cjs against the Phase 8 Docker fixture|14 passed across Edge and Firefox, including no-art cases|public/checks.json|
|Signed-in regression|scripts/Test-Phase4.ps1 -Suite Phase7Browser|11 routes, 22 responsive scans. Fixed the single empty-log color contrast finding and rescanned the affected state.|phase7-browser.log, release-record/workspace-qa.json, deployment-empty-logs-axe.json|
|Phase 8 full fixture|scripts/Test-Phase4.ps1 -Suite Phase8|Real API, retrieval, provider outage/recovery, resource samples and Docker action assertions passed. Initial Chromium cancellation assertion timed out. Corrected in the focused follow-up.|phase8-integration.log|
|Phase 8 Chromium recheck|scripts/Test-Phase4.ps1 -Suite Phase8 -CopilotBrowserOnly|Passed using a fresh actual failed Docker deployment. Four axe scans and the targeted empty-log color contrast scan found zero violations.|phase8-browser-final.log, copilot-browser.json|
|Dependency audits|npm audit and npm audit --omit=dev|Both passed with zero advisories|npm-audit.json, npm-audit-production.json|
|Ollama evaluation|npm exec --workspace=web -- vitest run --config integration/vitest.evaluation.mts|Both runs passed all 24 scored cases|candidate-evaluation/evaluation-v1.json and evaluation-final.log|

Evidence files are under D:/CloudScale-workspace/test-artifacts/phase8. Runtime metrics and screenshot data use synthetic fixtures.

## Model and retrieval measurements

Ollama v0.40.21 served Qwen3 4B Q4_K_M and all-MiniLM F16 from D:. The final 24-run evaluation measured about 2.86 seconds median, 4.42 seconds p95 and 9.58 seconds maximum. The initial native chat probe recorded a 90.04-second cold response, including 59.59 seconds to load. It generated 29 tokens in 4.81 seconds with approximately 6.0 tokens per second on that invocation. Timing depends on GPU residency and concurrent system work. The full local API recorded 17.66 seconds for the healthy-deployment question and 7.83 seconds for the unhealthy deployment. Models are identified in the [Copilot runbook](phase8-copilot.md).

The evaluation scores selected evidence IDs, expected concepts, uncertainty where specified, and a small security rule set against actual generated output. It includes repeated direct and indirect instruction, cross-tenant, and secret requests. This measures behavior on controlled inputs. It provides limited evidence about free-form answer quality, corpus-scale retrieval, and long-tail prompts. The isolated pgvector fixture separately checks exact error ranking, redaction, data isolation, dimension changes and index rebuild behavior. The known error ranked second after the fixed deployment context. Indexing nine candidate records and retrieving an answer took 1,693 ms. A repeat query with the index populated took 72 ms. On a separate GPU-resident sample, Ollama allocated 3.18 GB of VRAM and generated 17 tokens at about 58 tokens per second. See retrieval-fixture.json and model-resource-sample.json.

## Frontend and fixes

On the candidate, Chromium diagnosed the real Dockerfile parse failure, reopened the saved answer, exercised follow-up, cancelled without persisting a turn, displayed an unavailable state, and protected the page after the session was cleared. A deterministic browser fixture exercised exact revision display, rejection, approval, and polling. The separately verified approval test executed against real Docker workloads and a local GitHub fixture. Earlier browser scans observed low contrast during the empty log panel's opacity animation. The panel now keeps text opaque while expanding and stops the spinner under reduced motion. Cancellation now acknowledges the action immediately and discards late stream data.

Screenshots include copilot-1440.png, copilot-768.png, copilot-390.png, release-record/workspace-dashboard-1440.png and public/edge-home-390.png. Mobile Lighthouse measured 1.48 s LCP, 79.5 ms TBT and CLS below 0.001. Desktop measured 0.36 s LCP, 0 ms TBT and 0.0014 CLS. Both lab runs scored 100 for performance, accessibility, best practices and SEO.

## Local platform performance

Three 30-second k6 runs each used three concurrent readers and one deployment. The requests went to isolated fixtures on the same laptop.

|Profile|HTTP requests|HTTP p95|HTTP failure rate|Observed deployment time|Monitoring memory snapshot|
|---|---:|---:|---:|---:|---:|
|No monitoring|340|55.73 ms|0%|7.29 s|None|
|Minimal monitoring|342|54.52 ms|0%|6.27 s|251 MiB|
|Full diagnostics|340|50.05 ms|0%|6.33 s|531 MiB|

The observed RAM totals are Docker snapshots of the enabled monitoring services. The full profile includes Prometheus, Alertmanager, Grafana, Loki, Tempo and the OpenTelemetry Collector. Fixture order, caches and concurrent local processes can account for differences in HTTP latency. The measurements support short local regression checks. Extended soak, peak resource consumption and production load remain separate release activities. Raw reports and container samples are under D:/CloudScale-workspace/benchmarks. Filenames are listed in phase7-baseline.log, phase7-minimal.log and phase7-diagnostics.log.

At the end of the verification sequence, C: had 9.64 GiB free and D: had 229.34 GiB free. Docker Desktop reported a 7.58 GiB memory ceiling. Test runners removed their labeled containers, networks, volumes and fixture image tags. A post-run snapshot found no containers, networks or volumes matching the Phase 4/7/8, Phase 6A and database test prefixes. Models, screenshots, test evidence, and configurable caches reside on D:. Shared Docker data and other projects' resources were preserved.

## Security and release limits

The provider accepts a short list of local destinations and only sends evidence to locally installed non-remote model tags. An authorization query scopes the requested deployment. Historical conversations recheck the deployment and project owner. Environment values are masked before the provider receives text. All action parameters are built by server code from an allowlist. Approval tokens, state, revision, session version and environment fingerprint prevent reuse under changed conditions. Rebuilding a prior application revision does not restore its old environment or database state. See [Approval and rollback](phase8-actions.md).

Local npm audit identified a moderate transitive protobufjs advisory at 7.6.5. Full and production audits both recorded zero advisories after the lockfile update to 7.6.6. A scoped pattern scan found no PEM blocks or common live token formats in the 64 staged source and documentation files. The candidate build emits existing optional native SSH-addon resolution warnings. Runtime web and worker use their existing Docker socket setup.

External gates include live GitHub App and hosted Actions verification, AWS provisioning, configured external alert recipients, production field performance, and long-duration and production-scale load. No live credentials were used for these suites.
