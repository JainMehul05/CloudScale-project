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
