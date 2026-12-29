# Contributing to CloudScale

Thank you for your interest in CloudScale!

## Development Workflow

1. Fork and clone the repository.
2. Follow [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) to install dependencies (`npm ci`), start PostgreSQL & Redis, and apply Prisma migrations.
3. Create a focused branch for your change (`feat/...`, `fix/...`, `docs/...`).
4. Keep unrelated local files out of your commits and never commit `.env` files, credentials, model weights, or generated caches.

## Before Opening a Pull Request

Run the applicable checks from the repo root:

```powershell
npm exec --workspace=web -- tsc --noEmit
npm run lint --workspace=web
npm test
```

For UI changes, verify both desktop (`1440×900`) and mobile (`390×844`) viewports, reduced-motion behavior, and keyboard accessibility. For the landing page, keep `apps/web/src/components/third/InfrastructureScene.tsx`, `infrastructure-renderer.ts`, and `living-timeline.ts` intact unless fixing a documented defect.

For backend, worker, auth, or GitHub webhook changes, run the relevant isolated suite in `scripts/Test-Phase4.ps1` (see [docs/TESTING.md](docs/TESTING.md)).

## Commit Guidelines

Use clear, scoped imperative commit messages describing *what* changed and *why*.
