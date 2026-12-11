# Requirements and acceptance evidence

Starting revision ae85fcb. Prior results are described in PHASE7_FINAL_VERIFICATION.md and PHASES_1_TO_6A_FINAL_AUDIT.md. The final verification report records subsequent executions and supersedes the initial status below.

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
