# Requirements and acceptance evidence

Starting revision ae85fcb. Prior results are described in PHASE7_FINAL_VERIFICATION.md and PHASES_1_TO_6A_FINAL_AUDIT.md. The starting status and planned checks are followed by current verification evidence.

|Phase|Required behavior and implementation|Current status at intake|Acceptance test / corrective work|
|---|---|---|---|
|1|Workspace configuration, database migration, Redis recovery in docker-compose.yml and both Prisma lineages|IMPLEMENTED, NOT VERIFIED|Core, schema validation, fresh and upgraded database, restore|
|2|Queue consumption, commit checkout, Docker build, health, failure and live logs in apps/worker/worker.js|IMPLEMENTED, NOT VERIFIED|Core and Full fixture build, failed build and SSE|
|3|Start, stop, restart, delete and proxy isolation in deployment API and worker|IMPLEMENTED, NOT VERIFIED|Full, controlled pinned replacement and rollback|
|4|Sessions, project ownership, encrypted environment, account workflows under apps/web/src/app/api|IMPLEMENTED, NOT VERIFIED|Full authenticated browser and two-tenant tests|
|5|Webhook signature, deduplication, preview isolation and exact revision in github-webhook.ts and worker|IMPLEMENTED, NOT VERIFIED|Phase5 and Phase5Browser; live GitHub App EXTERNALLY BLOCKED|
|6A|infra/terraform and infra/compose offline provisioning configuration|VERIFIED (Terraform); IMPLEMENTED, NOT VERIFIED (cloud overlay)|Eight mocked cases passed; run cloud Compose against fixture|
|6B|Actual AWS provisioning|INTENTIONALLY DEFERRED|External account and separately authorized deployment|
|7|Tenant logs and monitoring, tracing, queues, readiness, collector failure and alerts in infra/observability|IMPLEMENTED, NOT VERIFIED|Phase7 integration, local receiver, controlled resource and load samples|
|7B|Release Record pages and workflows, artwork and command palette|VERIFIED (source checkpoint); IMPLEMENTED, NOT VERIFIED (candidate UI)|80310f5 includes original six WebPs and assets; run responsive browser regression|
|8|Local inference and embeddings, bounded provider and offline mode|MISSING|Set up Ollama on D:, exercise real inference, cancellation and outages|
|8|PostgreSQL vector search, exact evidence, data isolation and retention|MISSING|Implement scoped indexing, migration compatibility, backup and two-tenant cases|
|8|Grounded answers and scoped conversations in dashboard|MISSING|Validate citations, bounded follow-ups, accessible panel, disabled/error states|
|8|Approval-controlled pinned remediation|MISSING|Reject stale, unrelated and replayed proposals; verify actual result|
|8|Evaluation, metrics, documentation and reproducible local demo|MISSING|Score real model separately from deterministic gates and capture actual resource use|

## Candidate status

| Requirement | Status | Current evidence |
|---|---|---|
| Phases 1–4 foundation, deployment, lifecycle and accounts | VERIFIED | Full Docker and Chromium integration, migration replay, startup denial, account revocation, tenant ownership, SSE, workload proxy and recovery |
| Phase 5 local GitHub workflow | VERIFIED | Phase5Browser with signed webhook, idempotency and recovery scenarios, pinned production, previews, Chromium configuration and disconnect |
| Phase 5 live GitHub App and hosted Actions | EXTERNALLY BLOCKED | Local fixture exercised, live installation and external hosted execution pending |
| Phase 6A provision design and static validation | VERIFIED | Terraform offline eight tests and the local cloud Compose simulation |
| Phase 6B AWS | INTENTIONALLY DEFERRED | External deployment gate |
| Phase 7 workload statistics | VERIFIED | Real Dockerd CPU and memory captured through worker labels, scoped API sample and other-user exclusion exercised |
| Phase 7 local performance and recovery | VERIFIED | Three k6 profiles met thresholds, plus diagnostic correlation, DB restart, local alert firing/resolution and a deployment with the collector unavailable |
| Phase 7B source preservation and public UI | VERIFIED | 80310f5, restored archive, six widths on Edge and Firefox, original artwork stages, reduced motion, blocked-art fallback, Lighthouse |
| Phase 7B private UI | VERIFIED | 11 signed-in routes, 22 final responsive axe scans with zero findings, command palette focus and empty-log contrast regression |
| 8A Actual model and embeddings | VERIFIED | Two models installed on D:, real Qwen3 generation, real 384-dimensional embeddings, bounded provider timeout tests and integrated outage recovery |
| 8B Database lifecycle | VERIFIED | Stock and pgvector startup, both historic lineages, rollback, index update, backup/restore and deletion cascades |
| 8C Retrieval and citations | VERIFIED | Real scoped vector search and lexical scoring, exact-error rank, synthetic isolated tenant fixtures and structured citation validation |
| 8D Conversations and UI | VERIFIED | Authenticated scope, history, delete, cancellation, follow-up, unavailable/retry and citation navigation verified. Chromium passed across four widths. |
| 8E Explicit approval and rollback | VERIFIED | Real Docker reproduction at the prior commit, audit, concurrent approval, one-use token, stale configuration, correct denial and unhealthy replacement preservation |
| 8F Model and tenant trust boundaries | VERIFIED | Scoped fixtures, masked values, cancellation, bounded output, origin guard, no enabled shell capability, blocked provider destination and both npm audits |
| 8G Quality and performance evaluation | VERIFIED | 24 real generation runs, nine-record vector ranking and GPU/latency measurements. Production distributions remain external. |
| 8H Frontend preservation | VERIFIED | Source and six WebP assets checkpointed. Public and signed-in regression plus affected-page axe checks recorded. |
| 8J Engineering and release | VERIFIED | Builds, 111 units, schema validation, typecheck, lint, two clean dependency audits, actual Docker fixtures, model evaluation and isolated teardown. |
