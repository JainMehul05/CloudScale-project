# CloudScale Architecture

CloudScale separates its user-facing control plane (`apps/web`), asynchronous build/runtime engine (`apps/worker`), data stores (PostgreSQL 16 + Redis 7), optional local AI stack (Ollama + pgvector), and optional observability overlay.

## 1. Overall System Architecture

```mermaid
flowchart TB
  Browser["Browser (Public 3D + Operator Workspace)"]
  GitHub["GitHub App / Webhooks"]
  Web["apps/web\nNext.js 16 + React 19 + Clerk Auth"]
  PG["PostgreSQL 16\n(Prisma + optional pgvector)"]
  Redis["Redis 7 (ACL Auth + AOF)\n(BullMQ + Pub/Sub + Rate Limits)"]
  Worker["apps/worker (UID 1000)\nNode.js 24 + Dockerode"]
  Docker["Docker Engine\nHardened Workload Containers"]
  Ollama["Ollama (Optional Local Host)\nqwen3 + all-minilm"]
  Obs["Observability Overlay (Optional)\nPrometheus / Alertmanager / Grafana / Loki / Tempo"]

  Browser -->|HTTPS / Cookies / SSE| Web
  GitHub -->|HMAC-SHA256 webhook| Web
  Web -->|Queries & mutations| PG
  Web -->|Auth Redis via packages/redis.cjs| Redis
  Web -->|Subscribe logs:id| Redis
  Web -->|Local RAG & inference| Ollama
  Redis -->|deployment-queue & lifecycle-queue| Worker
  Worker -->|Clone exact SHA, build & stop/delete| Docker
  Worker -->|Reconcile stale pre-build jobs| PG
  Worker -->|Update status & logs| PG
  Worker -->|Publish logs:id| Redis
  Web -.->|Metrics / OTLP| Obs
  Worker -.->|Metrics / OTLP & loopback /ready| Obs
```

## 2. Deployment Lifecycle

```mermaid
sequenceDiagram
  actor Dev as Developer
  participant Web as apps/web
  participant DB as PostgreSQL
  participant Q as Redis / BullMQ
  participant W as apps/worker
  participant D as Docker Engine

  Dev->>Web: Create project / trigger deployment
  Web->>DB: Insert Deployment (QUEUED)
  Web->>Q: Enqueue job on deployment-queue
  Q->>W: Deliver job {deploymentId, repoUrl, sha/branch, env}
  W->>DB: VALIDATING -> CLONING -> DETECTING -> BUILDING -> STARTING -> HEALTH_CHECK
  W->>W: Validate URL & checkout exact Git SHA
  W->>W: Exclude .git, node_modules, .env* from context
  W->>D: Build image & start hardened container (512 MB, 0.5 CPU, ro rootfs)
  W->>D: Run HTTP readiness health check
  alt Health check passes
    W->>DB: Update status = RUNNING + container metadata
    W-->>Q: Publish log events (logs:deploymentId)
  else Build or health check fails
    W->>DB: Persist failure logs & status = FAILED (keep prior healthy container)
  end
  Dev->>Web: Stop / Delete deployment
  Web->>Q: Enqueue stop/delete on lifecycle-queue (no Docker socket in web)
  Q->>W: Worker verifies labels, removes container/image, updates DB
  Q-->>Web: SSE stream to Logs Explorer & Deployment Details
```

## 3. GitHub Webhook & Preview Workflow (Phase 5)

```mermaid
flowchart LR
  GH["GitHub Push / PR Event"] -->|X-Hub-Signature-256| WH["/api/github/webhook"]
  WH -->|Verify HMAC & deduplicate delivery ID| Check{"Authorized installation\n& non-fork PR?"}
  Check -->|No| Deny["Reject / Ignore safely"]
  Check -->|Yes| SHA["Pin exact commit SHA"]
  SHA -->|Push to prod branch| Prod["Queue production deployment"]
  SHA -->|PR open/sync| Prev["Queue isolated preview deployment"]
  SHA -->|PR close / disconnect| Stop["Supersede / stop & clean preview"]
  Prod --> Status["Report commit status back to GitHub"]
  Prev --> Status
```

## 4. GenAI Copilot Retrieval & Approval Workflow (Phase 8)

```mermaid
flowchart TB
  Op["Operator on /dashboard/deployments/[id]/copilot"] -->|Ask question| API["Authenticated Copilot API"]
  API -->|Verify ownership & sessionVersion| DB["PostgreSQL + pgvector"]
  API -->|Retrieve deployment logs, stages & scoped embeddings| RAG["Tenant-scoped Evidence Set"]
  RAG -->|Deterministic facts + prompt| LLM["Local Ollama (qwen3:4b-instruct)"]
  LLM -->|Cited response [E1], [E2] + Unknowns| UI["Copilot Workspace"]
  UI -->|Optional eligible rebuild/rollback| Prop["Proposal (exact SHA + env fingerprint + expiry)"]
  Prop -->|Explicit human click: Approve| Exec["Server verifies single-use, session, config hash & SHA"]
  Exec -->|Queue rebuild & wait for health check| Verified["Verified running or failed outcome"]
```

## 5. AWS Single-Node Architecture (Phase 6A — Offline Terraform)

```mermaid
flowchart TB
  Internet["HTTPS Traffic"] --> SG["Security Group (443 only)"]
  SSM["AWS Systems Manager (Session Manager)"] --> EC2["EC2 Instance (IMDSv2 required, encrypted EBS)"]
  SG --> EC2
  subgraph EC2["Trusted Single-Node Host"]
    Proxy["TLS Reverse Proxy"] --> WebC["CloudScale Web"]
    WebC --> PGC["PostgreSQL 16 (encrypted volume)"]
    WebC --> RC["Redis 7"]
    WorkerC["CloudScale Worker"] --> Workloads["Isolated Workload Network"]
  end
```

> Actual AWS provisioning (Phase 6B) has **not** been executed; Terraform configurations are offline-verified with mocked security tests (`8/8` passing).

## 6. Observability Architecture (Phase 7)

```mermaid
flowchart LR
  Web["apps/web\n(/internal/metrics + OTLP)"] --> Prom["Prometheus (v3.9.1)"]
  Worker["apps/worker\n(metrics + OTLP)"] --> Prom
  Web -.->|Traces & structured logs| OTel["OTel Collector (optional diagnostics)"]
  Worker -.->|Traces & structured logs| OTel
  OTel -.-> Tempo["Tempo (Traces)"]
  OTel -.-> Loki["Loki (Logs)"]
  Prom --> AM["Alertmanager (v0.30.0)"]
  Prom --> Graf["Grafana (7 provisioned dashboards)"]
  Loki -.-> Graf
  Tempo -.-> Graf
```

## Frontend Layering (Field Station)

- **Protected 3D experience:** `InfrastructureScene.tsx`, `infrastructure-renderer.ts`, `living-timeline.ts` (WebGL2, 6 scroll-driven stages, scientific leader lines, context-loss recovery, reduced-motion opt-in).
- **Reactive background:** `FieldEnvironment.tsx` (single bounded Canvas 2D dot matrix with radius culling and alpha batching, zero extra WebGL context).
- **Public showcase:** `ProductShowcase.tsx` (interactive synthetic fixtures + fresh captured workspace screenshots).
- **Auth & workspace:** `AccountLayout.tsx` + `AccountAsideField.tsx`, shared graphite/platinum/champagne design system across Dashboard, Projects, Deployments, Monitoring, Logs, Copilot, and Settings.
