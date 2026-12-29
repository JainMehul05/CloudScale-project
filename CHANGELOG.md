# Changelog

All notable changes to CloudScale are documented in this file.

## Unreleased — Field Station (Premium Experience)

- Added reactive Canvas 2D `FieldEnvironment` with radius culling, alpha batching, pointer lighting, crosshair, idle shimmer, and reduced-motion/pause suspension.
- Protected and preserved the approved WebGL2 scroll-driven 3D scene (`InfrastructureScene.tsx`, `infrastructure-renderer.ts`, `living-timeline.ts`).
- Added prominent reduced-motion opt-in CTA and clickable `01`–`06` stage-jump rail (WCAG 2.5.3 compliant).
- Upgraded `ProductShowcase` with interactive synthetic demos (`Deployments`, `Monitoring`, `Logs`, `Copilot`) and refreshed real Field Station `Capture` mode screenshots.
- Added auth route redirects (`/login`, `/signup`, `/register`, `/auth/verify`), pointer-reactive auth aside lighting (`AccountAsideField`), live 5-rule password checklist, mismatch validation, and fixed Edge's duplicate password reveal eye icon.
- Fixed Settings password validation mismatch (`8` → `12+` characters matching `/api/auth/change-password`).
- Aligned Dashboard, Projects, Deployments, Monitoring, Logs, Copilot, Settings, dialogs, and toasts to Field Station (unified `h23` timestamps, intrinsic `Production` pill, narrowed single-bucket bars, underline Settings tabs, sliding toggle thumbs, structured disabled Copilot panel).
- Verified **0 failures** across Edge + Firefox public QA, **100/100/100/100** desktop and **99/100/100/100** mobile Lighthouse lab scores, offline Terraform (`8/8`), `Core`, `Phase5`, `Phase7Browser`, `Test-Phase8Database`, and real-model `Phase8 -CopilotBrowserOnly`.
- Added curated `docs/screenshots/`, rewritten `README.md`, Mermaid `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `docs/DEPLOYMENT.md`, `docs/TESTING.md`, `docs/SECURITY.md`, `docs/GENAI-COPILOT.md`, `docs/INFRASTRUCTURE.md`, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE`, `.editorconfig`, and GitHub templates.

## Earlier Checkpoints

- `f3646f1` / `45da120` — Scroll-driven Living Infrastructure scene & reduced-motion opt-in.
- `3d4d29b` — Carbon Aperture / Living Infrastructure frontend and operator workspace.
- `29b6c60` — Relay Atlas native WebGL2 renderer and six-stage deployment narrative.
- `2d60e90` — Phase 8 local AI Deployment Copilot (`Ollama` + `qwen3` + `pgvector`).
- `80310f5` — Release Record Blender renders and operational deployment ledger.
- `ae85fcb` — Phase 7 observability stack and tenant monitoring.
- `372358f` — Phases 1–5 integration and offline-verified AWS Phase 6A Terraform.
