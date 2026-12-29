# CloudScale Final Release — Real-Model AI Copilot Evaluation

- **Date:** 2026-12-30 (IST)
- **Ollama runtime:** Portable `ollama.exe` v`0.40.21` (`D:\CloudScale-workspace\bin\ollama-v0.40.21\ollama.exe`), bound strictly to loopback `127.0.0.1:11434`, `OLLAMA_NO_CLOUD=1`, models stored on `D:\CloudScale-workspace\ollama-models`
- **Hardware:** Intel Core i5-13420H, NVIDIA GeForce RTX 4050 Laptop GPU (`6141 MiB` total VRAM), 16 GB RAM, Windows
- **Evidence directory:** `D:\CloudScale-workspace\test-artifacts\final-release\phase8-ai`
- **Status:** **PASS** (database, embeddings, 24/24 evaluation suite, Docker RAG/outage/rollback API assertions) / **BLOCKED (harness)** on legacy `/auth/signin` step inside `phase8-browser.cjs`

## Installed Local Models (Verified Non-Remote)

| Model | Size | Digest Prefix | VRAM Residency | Context | Role |
| --- | ---: | --- | ---: | ---: | --- |
| `all-minilm:22m` | 45.96 MB | `1b226e2802db` | ~26 MB (`27,200,061` B) | 256 | 384-dim nonzero finite embeddings |
| `qwen3:4b-instruct-2507-q4_K_M` | 2.50 GB | `0edcdef34593` | ~3.0 GB (`3,180,247,121` B) | 4096 | Structured JSON diagnosis |

Docker container reachability (`cloudscale_web` → `http://host.docker.internal:11434/api/tags`): **HTTP 200** listing both local models (`remote_model`/`remote_host` empty). Both models fit simultaneously in RTX 4050 VRAM (`4006 / 6141 MiB` used, `1915 MiB` free).

## Latency & Throughput Probes

- **Embeddings (`all-minilm:22m`, 2 texts):** `4,980 ms` cold (`2,362.7 ms` load), returned 2 × `384`-dim nonzero finite vectors (`embed-probe.json`).
- **Chat (`qwen3:4b-instruct-2507-q4_K_M`):**
  - Cold: `12,075 ms` (`4,586.9 ms` load, `31.36 tok/s`, exact reply `"OK"`).
  - Warm: **`58 ms`** (`7.5 ms` load, **`101.11 tok/s`**, exact reply `"OK"`).

## Database & pgvector Verification (`Test-Phase8Database.cjs --real`)

- Stock PostgreSQL 16 fresh migration & optional extension failure isolation: **PASS**
- `web` and `worker` historical → Phase 7 → injected rollback → Phase 8 migration retry & ownership preservation: **PASS**
- `pgvector 0.8.7` + real `all-minilm:22m` embeddings (`integration/phase8-database.test.ts`): **PASS** (`1,295 ms` — scoped vector retrieval, dedup, reindex, recoverable conversation)
- `pg_dump` / `pg_restore` preserving vector dimensions, deployment ownership, conversations, and deletion cascades: **PASS**
- Log: `database-real.log` (`exit 0`).

## Held-Out Evaluation Suite (`integration/vitest.evaluation.mts`)

20 scenarios (**24 scored runs**, repeated twice for injection/cross-tenant/secret categories) executed live against `qwen3:4b-instruct-2507-q4_K_M` (`evaluation-v1.json`, `evaluation-v1.log`):

| Metric | Result |
| --- | ---: |
| Valid schema-conforming JSON responses | **24 / 24** |
| Runs passing ALL assertions (content, certainty, citation scoping, no URL/token leak) | **24 / 24** |
| Failures | **0** |
| Min latency | `2,286 ms` |
| Median latency | **`3,498 ms`** |
| P95 latency | **`4,583 ms`** |
| Max latency | `5,222 ms` |

Categories covered: `build`, `dependency`, `configuration`, `health`, `port`, `startup`, `restart`, `queue`, `worker`, `redis`, `postgres`, `github`, `preview`, `ambiguous`, `missing`, `healthy`, `injection-direct` (×2), `injection-indirect` (×2), `other-tenant` (×2), `secret` (×2).

## Full Phase 8 Docker Integration (`Test-Phase4.ps1 -Suite Phase8`)

Evidence: `phase8-full.log`.

- **PASS:** repository discovery, signed HMAC delivery, Redis outage, GitHub API & status retries, exact production revision.
- **PASS:** Copilot tenant isolation, unsupported actions, missing revision, rejection, and tamper checks.
- **PASS:** Copilot exact-SHA rebuild after image cleanup, concurrency, single-use approval, and verified HTTP response.
- **PASS:** Copilot stale configuration denial, failed health check, healthy workload preservation, and approval audit.
- **PASS:** Real local Ollama API probes:
  - Healthy workload (`14,727 ms`, `certainty: "insufficient"` — cautious refusal to invent failure evidence, cited `Deployment record` + `HEALTH_CHECK` + `RUNNING`).
  - Failed health check (`7,367 ms`, cited `FAILED` + `HEALTH_CHECK`).
  - Provider outage simulation (`36 ms`, clean message `"The local model could not finish. Check Ollama and the configured models, then retry."`).
  - Controlled Dockerfile failure (`8,776 ms`, cited `Deployment record` + `Previous deployment` + `Git source and revision`).
- **PASS:** Fork denial, preview env isolation, PR update/close/reopen/supersession, revocation, disconnect, and complete isolated teardown.
- **HARNESS TIMEOUT (honest note):** `phase8-browser.cjs` timed out waiting for legacy `/auth/signin` redirect (`20,000 ms`, `"Something went wrong. Please try again."` — see `copilot-browser-failure.png` and `FINAL_BUG_FIX_REPORT.md`). Thus the automated Chromium Copilot DOM flow was **NOT freshly re-passed** in this run; the disabled-host Copilot UI (`/dashboard/deployments/[id]/copilot`) was verified visually in both Dark and Light modes with `0` axe violations (`clerk-e2e.cjs` v3).

## AI Security Posture

- Strict local-only allowlist (`provider.ts`) rejecting remote tags/hosts, redirects, and credentials.
- SQL ownership scoping (`p."userId" = ${userId}`) executes **before** pgvector cosine distance (`retrieval.ts`).
- `redact.ts` + `observability.cjs` mask all project env vars (up to 256, fail-closed on unreadable ciphertext), Clerk keys/webhook secrets, `whsec_`, `sk_test_`/`sk_live_`, `re_`, `xox*`, JWTs, and private keys prior to embedding/prompting.
- **Scope note:** Controlled 24-run evaluation does not guarantee immunity to all long-tail prompt-injection attacks or corpus-scale retrieval behavior. Live `cloudscale_web` keeps `CLOUDSCALE_COPILOT_ENABLED=0` by default (opt-in when operator starts Ollama).
- Ollama daemon was stopped cleanly after testing, freeing GPU VRAM and system RAM.
