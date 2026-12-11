# CloudScale Phases 1–8 verification

**PHASES 1–8 IMPLEMENTED — LOCAL VERIFICATION INCOMPLETE**

Working report through December 12, 2026. The initial revision was ae85fcb. The local Release Record source checkpoint is 80310f5 and captures the dashboard/browser changes, six Blender art assets, and source generator. The pre-existing null deletion and opencode.json change are separate. The final candidate and remaining test results will be recorded after the integration runs.

## Phase evidence

|Phase|Verified in this phase so far|Earlier supporting evidence and remaining run|
|---|---|---|
|1 Foundation|Both Prisma schemas validate. Fresh stock PostgreSQL and pgvector installs work. Both historical lineages upgrade and preserve fixture records. An injected migration failure rolls back.|Fresh Full integration pending.|
|2 Deployment|Worker and Next.js standalone images build. Real GitHub fixture builds and serves Docker workloads.|Phase 8 real failed-build diagnosis and Full lifecycle pending.|
|3 Lifecycle|Approval-constrained exact-SHA rollback produced a healthy workload even after original image cleanup. Concurrent approvals produced one replacement.|Broader Full lifecycle suite pending.|
|4 Accounts and ownership|Copilot DB tests deny cross-tenant retrieval and conversation access. The GitHub fixture exercised owner and second tenant.|Full authentication and browser cycle pending.|
|5 GitHub|Signed delivery, retries, repo discovery and exact production revision passed in the current fixture.|Complete browser suite pending. Live GitHub App and hosted Actions require external verification.|
|6A Terraform|Formatting, locked initialization, validation, and eight offline mock tests passed.|Local cloud Compose integration running.|
|6B AWS deployment|Intentionally deferred.|External environment required.|
|7 Observability|Workload samples collected only from an exact container ID carrying both matching CloudScale labels. Redis holds bounded recent values. The authenticated monitoring route reads the authorized running deployment IDs. Dashboard panels track bounded Copilot operations.|Current diagnostic-profile and webhook response checks pending.|
|7B Release Record|Exact local checkpoint and original asset set available.|New candidate's desktop/mobile/browser regression pending. Earlier screenshots and Lighthouse data are linked from [Release Record redesign](frontend-redesign.md).|
|8 Copilot|384-dimensional real embeddings, authenticated PostgreSQL retrieval and verified rollback DB history. A real generation run completed 24 out of 24 scored checks across 20 scenarios. Unit tests cover response validation, unsafe links, timeouts, provider destination and approval tampering.|Actual authenticated browser and integrated model recovery pending. Detailed checks below.|

## Current verification

|Check|Command|Result|Evidence|
|---|---|---|---|
|Units|npm test|111 passed, 88 web and 23 worker|unit.log|
|TypeScript|npm exec --workspace=web -- tsc --noEmit --incremental false|Passed|types.log|
|ESLint|npm run lint --workspace=web|0 errors, 41 existing warnings|lint.log|
|Database|node scripts/Test-Phase8Database.cjs --real|Passed with pgvector 0.8.7 and real embeddings|database-real.log|
|Prisma|npm exec --workspace=web -- prisma validate and equivalent worker command|Both passed|Schema validation performed after migration generation|
|Terraform|scripts/Test-Infrastructure.ps1 with D: Terraform 1.13.5|8 passed, 0 failed|terraform.log|
|Ollama evaluation|npm exec --workspace=web -- vitest run --config integration/vitest.evaluation.mts|24 of 24 automatically scored runs met the fixture's assertions|evaluation-v1.json and evaluation-run.log|

Evidence files are under D:/CloudScale-workspace/test-artifacts/phase8. Runtime metrics and screenshot data use synthetic fixtures.

## Model and retrieval measurements

Ollama v0.40.21 served Qwen3 4B Q4_K_M and all-MiniLM F16 from D:. In the 24-run evaluation, median wall time was about 2.81 seconds, p95 4.12 seconds, and the slowest 9.99 seconds. A separate initial chat request recorded a 90.04-second cold response, including a 59.59-second model load. It generated 29 tokens in 4.81 seconds with approximately 6.0 tokens per second on that invocation. Timing depends on GPU residency and concurrent system work. Models are identified in the [Copilot runbook](phase8-copilot.md).

The evaluation scores selected evidence IDs, expected concepts, uncertainty where specified, and a small security rule set against actual generated output. It includes repeated direct and indirect instruction, cross-tenant, and secret requests. This measures behavior on controlled inputs. It provides limited evidence about free-form answer quality, corpus-scale retrieval, and long-tail prompts. The isolated pgvector fixture separately checks the exact error ranking, redaction, data isolation, dimension changes and index rebuild behavior.

## Security and release limits

The provider accepts a short list of local destinations and only sends evidence to locally installed non-remote model tags. An authorization query scopes the requested deployment. Historical conversations recheck the deployment and project owner. Environment values are masked before the provider receives text. All action parameters are built by server code from an allowlist. Approval tokens, state, revision, session version and environment fingerprint prevent reuse under changed conditions. Rebuilding a prior application revision does not restore its old environment or database state. See [Approval and rollback](phase8-actions.md).

Local npm audit identified a moderate transitive protobufjs advisory at 7.6.5. The lockfile updates patch-level 7.6.6. A candidate build may emit the existing optional native SSH-addon resolution warnings. Runtime web and worker use their existing Docker socket setup.

External gates include live GitHub App and hosted Actions verification, AWS provisioning, configured external alert recipients, production field performance, and long-duration and production-scale load. No live credentials were used for these suites.
