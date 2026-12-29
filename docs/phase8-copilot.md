# Deployment Copilot

CloudScale investigates a selected deployment using deployment state, recent scoped worker logs, comparison against an earlier deployment from the same environment, optional Docker resource samples and built-in troubleshooting guides. Project and Logs Explorer links carry the deployment into the investigation. Each conversation stays on that deployment.

## Local operation

Use Ollama v0.40.21 on Windows with the GPU driver available to the host. Use the operator's approved Ollama installation and set the model directory before starting the service. The verification laptop used the portable ZIP on D: and kept Ollama unexposed on loopback.

```powershell
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:OLLAMA_MODELS = 'D:/CloudScale-workspace/ollama-models'
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_NUM_PARALLEL = '1'
$env:OLLAMA_MAX_LOADED_MODELS = '2'
$env:TEMP = 'D:/CloudScale-workspace/temp'
$env:TMP = $env:TEMP
ollama serve
```

Run the following from a second PowerShell session while the service is running.

```powershell
ollama pull qwen3:4b-instruct-2507-q4_K_M
ollama pull all-minilm:22m
ollama list
```

|Model|Installed size|Digest prefix|License|Application use|
|---|---:|---|---|---|
|qwen3:4b-instruct-2507-q4_K_M|2.50 GB|0edcdef34593|Apache 2.0|Structured diagnosis, 4096-token context and 650 generated tokens|
|all-minilm:22m|46.0 MB|1b226e2802db|Apache 2.0|384 dimensions and nonzero finite vectors|

Model cards and distribution metadata are available from [Qwen](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507), [Ollama Qwen3](https://ollama.com/library/qwen3:4b-instruct-2507-q4_K_M), and [Ollama all-minilm](https://ollama.com/library/all-minilm:22m).

Set `CLOUDSCALE_COPILOT_ENABLED=1` for the Next.js server and worker. Native Next.js uses loopback by default. On Docker Desktop add `-f infra/copilot/compose.desktop.yml` after the base Compose file. This enables the named desktop gateway with the fixed port 11434. Run the normal Prisma migrations for your database lineage.

## pgvector

Use PostgreSQL 16 with pgvector available. For a new local environment add `-f infra/copilot/compose.vector.yml` after the base Compose file. Apply the normal Prisma migrations first. Run `psql -v ON_ERROR_STOP=1 -f infra/copilot/enable-vector.sql` on the intended database using an operator credential authorized to install the extension. On existing installations rehearse the image upgrade and restore on a copy before changing the database container. The local rehearsal restored both application records and derived vectors. The initialization SQL is idempotent. Stock PostgreSQL uses lexical retrieval while the optional vector table is absent.

The index stores vectors, content hashes, source keys and model digests. Text remains in authorized source records. The embedder batches at most eight excerpts and on demand computes or refreshes vectors for the selected candidate window. PostgreSQL cosine distance combines with exact term matching and scope-specific ranking. Each query considers a bounded recency window and checks ownership in SQL before vector comparison. No global vector query is exposed. Cached vectors age out after 30 days or disappear with their source. The operator can rebuild them by applying the setup SQL and asking new questions.

## Diagnoses and actions

On a deployment choose **Copilot** or **Analyze failure**. Progress reports retrieval, local generation and validation. Answers show qualitative uncertainty and numbered citations. Citations resolve to observations selected on the server. The provider verifies local model tags and follows no redirects. No provider credentials, shell command tool or external AI connection is required.

Copilot asks a maximum of ten questions per minute per user and admits one active inference across web processes. Questions, excerpts, responses, thread count and turns are bounded. The server returns backpressure immediately while occupied. Cancellation interrupts local generation where the transport supports it. Questions and model output are rendered as plain text. Raw prompts are excluded from logs. Known project environment values are masked in memory, along with common credential patterns. The original telemetry and build log can still require careful access and retention controls.

Fourteen days is the default conversation retention. Set `CLOUDSCALE_COPILOT_RETENTION_DAYS` to 1–90. A worker with Copilot enabled removes bounded batches on its periodic recovery loop. Users can delete a conversation from its sidebar. Deleting a project, deployment or account cascades to conversations and private vectors. Audit metadata follows the application's separate policy.

Available actions are server-generated from the current production state. Review the exact revision and consequences before approval. A healthy replacement becomes active through the normal worker pipeline. Review the detailed eligibility, expiry, and rollback semantics in [Action approvals](phase8-actions.md).

## Verify with disposable fixtures

Set `TEMP`, `TMP`, and `npm_config_cache` to D: workspace folders. Stop or close other resource-intensive development tasks before running the full set. The local suite uses a new Docker project and never needs AWS credentials or a paid provider. Studio supplies Playwright and axe via `CLOUDSCALE_STUDIO_TOOLS` or the documented D: installation.

```powershell
npm exec --workspace=web -- prisma generate
node scripts/Test-Phase8Database.cjs --real
.\scripts\Test-Phase4.ps1 -Suite Phase8
$env:CLOUDSCALE_TEST_REAL = '1'
$env:CLOUDSCALE_COPILOT_ENABLED = '1'
npm exec --workspace=web -- vitest run --config integration/vitest.evaluation.mts
```

`--real` uses the local embedding model. The integration suite creates a GitHub fixture, exercises approved rollbacks, checks actual health failure, simulates a model outage at the test transport, and opens a failed Docker build in Chromium for diagnosis. Run the model evaluation and browser suite sequentially so their generation requests do not compete. Release verification and acceptance limits are recorded separately.
