# GenAI Deployment Copilot (Phase 8)

CloudScale's optional local **Deployment Copilot** diagnoses deployment failures using authorized deployment records, worker logs, and optional `pgvector` semantic retrieval — running completely locally on **Ollama** without sending logs or secrets to external LLM providers.

## Local Setup

1. Start PostgreSQL with `pgvector` (or enable the extension on an existing pgvector instance using `infra/copilot/enable-vector.sql`):
   ```powershell
   docker compose -f infra/copilot/compose.vector.yml up -d
   ```
2. Start Ollama locally with your models stored on `D:`:
   ```powershell
   $env:OLLAMA_MODELS = "D:\CloudScale-workspace\ollama-models"
   D:\CloudScale-workspace\bin\ollama-v0.40.21\ollama.exe serve
   ```
3. Ensure both models are available (`all-minilm:22m` for embeddings and `qwen3:4b-instruct-2507-q4_K_M` for generation).
4. Set `CLOUDSCALE_COPILOT_ENABLED=1` and `CLOUDSCALE_OLLAMA_URL=http://host.docker.internal:11434` on the web service (optional; when disabled, the UI renders a structured disabled state with links to Deployment details, Logs, and Monitoring).

## Safety & Verification

- Evidence citations (`[E1]`, `[E2]`, ...) link directly to authorized deployment log entries.
- Deterministic facts are separated from **Still unknown** notes and **Model interpretation**.
- Eligible GitHub production rebuilds/rollbacks require **explicit single-use human approval** with exact commit SHA, environment fingerprint, session check, and expiry verification.
- Verify database isolation, migrations, rollback, and `pg_dump`/`pg_restore`:
  ```powershell
  node scripts/Test-Phase8Database.cjs
  ```
- Verify real-model browser diagnosis, cancellation, citations, history, approval controls, and axe accessibility:
  ```powershell
  .\scripts\Test-Phase4.ps1 -Suite Phase8 -CopilotBrowserOnly
  ```

For full implementation details, see [phase8-copilot.md](phase8-copilot.md), [phase8-actions.md](phase8-actions.md), and [PHASE8_FINAL_VERIFICATION.md](PHASE8_FINAL_VERIFICATION.md).
## Definitive browser acceptance

Run from the repository root in PowerShell with Docker Desktop, installed Edge or Chrome, Playwright and axe-core under CLOUDSCALE_STUDIO_TOOLS, an existing local Ollama service with both configured models and development Clerk keys. Set TEMP, TMP and CLOUDSCALE_PHASE8_EVIDENCE to private D-drive folders.

```powershell
./scripts/Test-Phase4.ps1 -Suite Phase8 -CopilotBrowserOnly
node scripts/Test-Phase8Database.cjs --real
```

The first command creates an isolated application database and local Git fixtures, then starts real production images. Legacy rollback mode is limited to disposable setup. The harness switches the browser server to Clerk with rollback disabled, creates two synthetic development identities, verifies server sessions and removes only those identities. Review clerk-synthetic-cleanup.json for matching counts. Never run with live keys. The second command independently exercises vector storage, historical migrations, ownership and backup restoration.

A controlled invalid Dockerfile and failed workload health check provide actual worker evidence. The browser verifies local inference, cancellation, citations, stored history, deletion, provider transport failure and retry. Approval of an eligible rollback must persist exactly once, deploy the expected source SHA, pass the workload health check and return the expected HTTP body. Simulated control-state, monitoring label and empty-log scenarios are separate assertions. GitHub transport is simulated. Local Docker execution and Clerk development sessions are real.
