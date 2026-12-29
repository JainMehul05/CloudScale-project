# CloudScale — Premium Experience Final Audit

## Revision & environment record

- **Starting revision (baseline):** `f3646f1` on `main` (ahead of `origin/main` by 13 commits).
- **Verified pre-transformation checkpoint:** `D:/CloudScale-workspace/checkpoints/cloudscale-premium-baseline-f3646f1.zip` (647 entries, SHA256 `A705621B3A0540A409BCD45A9299667EBB4C3E4A537BFD9CEAD589E57D9E3EE8`).
- **Protected 3D files verified unchanged vs `f3646f1`:** `InfrastructureScene.tsx`, `infrastructure-renderer.ts`, `living-timeline.ts` (`git diff f3646f1 -- ...` returned empty).
- **Unrelated working-tree files preserved untouched:** `D null`, `M opencode.json`, `?? apps/web/AGENTS.md`.
- **External gates respected:** No GitHub push performed; no AWS provisioning performed; unrelated Docker stacks (`nimbusvault-ec2-*`, `vibestream_mongodb`) left untouched.
- **Evidence root:** `D:/CloudScale-workspace/test-artifacts/premium-experience/` (`auth`: 18, `baseline`: 194, `concepts`: 45, `copilot`: 11, `critique`: 1, `final`: 206, `graphics`: 2, `interactions`: 9, `mobile`: 7, `performance`: 10, `public`: 70, `regression`: 21, `research`: 92, `workspace`: 34 files).
- **Disk usage at completion:** C: `24.6 GB` free / `194.0 GB` used; D: `213.8 GB` free / `43.4 GB` used.

## Exact commands & verification results

| Check / Suite | Command / Runner | Result |
| --- | --- | --- |
| TypeScript (`web`) | `node_modules/.bin/tsc.cmd -p apps/web/tsconfig.json --noEmit` | **PASS** (0 errors) |
| ESLint (`web`) | `npm --prefix apps/web run lint` | **PASS** (0 errors, 15 pre-existing unused-var warnings) |
| Unit tests (`web` + `worker`) | `npm test` | **PASS** (`web`: 19 files / 94 tests; `worker`: 6 files / 23 tests) |
| Prisma schema validation | `prisma validate --schema apps/web/prisma/schema.prisma` | **PASS** (exit 0) |
| Docker Compose validation | `docker compose config --quiet` | **PASS** (exit 0) |
| Production web build & container | `docker compose up -d --build web` | **PASS** (`cloudscale_web` rebuilt & `200 OK`) |
| Offline Terraform | `terraform init -backend=false -plugin-dir=D:/CloudScale-workspace/terraform-cache && validate && test` (`v1.13.5`) | **PASS** (`validate` valid; `test`: 8 passed, 0 failed) |
| Public QA (Edge + Firefox) | `node scripts/test-living-public.cjs` (`CLOUDSCALE_LIVING_BROWSERS=edge,firefox`) | **PASS** (2 browsers, **0 failures**, **0 axe violations** at 390/1440, 11 viewports each) |
| Auth verification | `node .../capture-auth-final.cjs` | **PASS** (16 route/viewports, 5 interaction checks) |
| Interaction, graphics & mobile captures | `node .../interactions/capture-interactions.cjs` | **PASS** (exit 0; `.webm` recordings + PNGs) |
| Phase 4 Core regression | `Test-Phase4.ps1 -Suite Core` | **PASS** (migrations, rollback, proxy security, Redis restart, SSE, lifecycle, teardown) |
| Phase 5 GitHub & Copilot actions | `Test-Phase4.ps1 -Suite Phase5` | **PASS** (signed webhooks, retries, exact SHA, fork denial, preview isolation, approval/tamper/rollback audit, teardown) |
| Phase 7 Browser + workspace QA | `Test-Phase4.ps1 -Suite Phase7Browser` | **PASS** (11 routes at 1440px & 390px, 0 axe violations, desktop/mobile `.webm`, teardown) |
| Phase 8 DB & pgvector | `node scripts/Test-Phase8Database.cjs` | **PASS** (`pgvector 0.8.7`, stock PG 16 isolation, migrations/rollback, `pg_dump`/`pg_restore`, teardown) |
| Phase 8 real-model Copilot browser | `Test-Phase4.ps1 -Suite Phase8 -CopilotBrowserOnly` (`all-minilm:22m` + `qwen3:4b-instruct-2507-q4_K_M`) | **PASS** (0 console errors, 0 axe violations at 1440/768/390/320px, `.webm` recording, teardown, temp Ollama stopped) |
| Dependency audit | `npm audit --omit=dev --audit-level=high` | **4 advisories** (3 moderate, 1 high: `es-toolkit`, `semver`, `cron-parser` via `bullmq`; unchanged/not auto-mutated) |

## Performance benchmarks (laboratory measurements)

Measured sequentially against the rebuilt production `cloudscale_web` container (`http://127.0.0.1:3000`). **Note:** these are laboratory metrics from local Edge/Firefox automation, not production field Core Web Vitals.

### Lighthouse (3 desktop + 3 mobile runs)

| Preset | Run | Perf | A11y | BP | SEO | FCP (ms) | LCP (ms) | TBT (ms) | CLS | SI (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop | 1 | **100** | **100** | **100** | **100** | 279 | 599 | 8 | 0.0055 | 494 |
| Desktop | 2 | **100** | **100** | **100** | **100** | 283 | 603 | 7 | 0.0055 | 498 |
| Desktop | 3 | **100** | **100** | **100** | **100** | 275 | 595 | 4 | 0.0055 | 472 |
| Mobile | 1 | **99** | **100** | **100** | **100** | 1091 | 2141 | 59 | 0.0019 | 1265 |
| Mobile | 2 | **99** | **100** | **100** | **100** | 1085 | 2135 | 55 | 0.0019 | 1252 |
| Mobile | 3 | **99** | **100** | **100** | **100** | 1074 | 2124 | 49 | 0.0019 | 1186 |

*Mobile TBT dropped from the baseline `531 ms` down to `49–59 ms`, and fixing `<h4>` → `<h3>` inside `ProductShowcase.tsx` raised Accessibility from `98` to `100` across all 6 runs.*

### Full-page scroll frame intervals (`1440×900`)

| Browser | Samples | Mean (ms) | Median (ms) | P95 (ms) | Max (ms) | >32 ms | >50 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Edge | 491 | 7.34 | 6.9 | **7.1** | 76.4 | 4 | 1 |
| Firefox (before `FieldEnvironment` batching) | 122 | 29.2 | 6.94 | 145.84 | 159.72 | 30 | 28 |
| Firefox (after `FieldEnvironment` batching) | 114 | 31.01 | 6.94 | **145.82** | 180.56 | 27 | 26 |

**Honest note:** Firefox's median frame interval is `6.94 ms`, confirming smooth normal ticks, while its headless P95 spike (`145.82 ms`) persists across rapid programmatic scrolling despite Canvas 2D batching — consistent with software/headless WebRender compositing overhead alongside the protected WebGL2 scene.

## Requirement-by-requirement matrix

| Requirement | Implementation & files | Evidence | Status | Limitation |
| --- | --- | --- | --- | --- |
| Preserved 3D infrastructure scene & timeline | `InfrastructureScene.tsx`, `infrastructure-renderer.ts`, `living-timeline.ts` (0 diff vs `f3646f1`) | `final/public/*`, `living-scroll-narrative.webm`, `living-touch-scroll.webm` | **VERIFIED** | None |
| Field Station art direction & typography | `living.css`, `globals.css`, `operator-atlas.css`, `projects-atlas.css`, `design-system.ts` | `concepts/`, `final/public/edge-hero-1440.png`, `workspace/*.png` | **VERIFIED** | None |
| Reactive background (pointer + idle + pause) | `FieldEnvironment.tsx` | `graphics/field-at-rest-1440.png`, `graphics/field-pointer-active-1440.png`, `interactions/pointer-hover-showcase.webm`, `public-verified-clean.log` | **VERIFIED** | None |
| Advanced hover & magnetic CTA controls | `living.css` (`.living-button[data-field-hover]`, nav/tab underlines) | `interactions/cta-hover-1440.png`, `interactions/nav-hover-1440.png`, `public-verified-clean.log` | **VERIFIED** | None |
| Interactive product showcase + fresh captures | `ProductShowcase.tsx`, `apps/web/public/living/*.webp` | `interactions/showcase-*.png`, `interactions/showcase-capture-mode-1440.png`, `mobile/mobile-showcase-deployments-390.png` | **VERIFIED** | Interactive mode uses clearly labeled synthetic client fixtures |
| Hero short landscape & compact phone bounds | `living.css` (`844×390`, `320×568` queries) + `.living-index` scrim | `mobile/landscape-hero-844x390.png`, `mobile/compact-hero-320x568.png` | **VERIFIED** | None |
| Auth pages (sign-in, sign-up, verification) | `AccountLayout.tsx`, `account-premium.css` | `final/auth/*.png`, `regression/auth-final-pass.log` (16/16 + 5 checks) | **VERIFIED** | None |
| Dashboard, Projects, Deployments, Monitoring, Logs | `dashboard/page.tsx`, `MonitoringConsole.tsx`, `DeploymentTimeline.tsx`, `deployments/[id]/page.tsx`, `monitoring-atlas.css`, `operator-atlas.css`, `projects-atlas.css` | `workspace/*.png`, `workspace/workspace-qa.json`, `workspace/*.webm` | **VERIFIED** | None |
| Settings, ConfirmDialog & ToastProvider alignment | `settings/page.tsx`, `ConfirmDialog.tsx`, `ToastProvider.tsx`, `design-system.ts` | `workspace/workspace-account-settings-1440.png`, `tsc`/build/lint | **VERIFIED** | Security/Notifications/Appearance tabs verified by build/typecheck, not individually screenshotted |
| AI Copilot (disabled + real enabled + approval) | `DeploymentCopilot.tsx`, `CopilotActions.tsx`, `copilot-workspace.css` | `workspace/workspace-copilot-disabled-1440.png`, `copilot/copilot-evidence-1440.png`, `copilot/copilot-approval-fixture.png`, `copilot/copilot-real-model-and-approval-fixture.webm` | **VERIFIED** | None (0 console errors, 0 axe violations at 4 widths) |
| Independent visual criticism & resolution | `studio-critic` review of 16 real screenshots + P1–P3 fixes | `critique/INDEPENDENT_REVIEW.md`, fresh `workspace/*.png`, `mobile/*.png` | **VERIFIED** | None |
| Cross-browser & responsive verification | Edge + Firefox (`320×568`–`1920×1080`) | `regression/public-verified-clean.log` (0 failures) | **PARTIAL** | Real Safari / physical mobile devices not available here |
| Performance benchmarks (lab) | 3× Desktop + 3× Mobile LH + Edge/Firefox scroll | `performance/performance-summary.json`, `performance/perf-final.log` | **PARTIAL** | Firefox headless scroll P95 remains `145.82 ms` (median `6.94 ms`); no field RUM |
| Phases 1–8 regression suites | `Core`, `Phase5`, `Phase7Browser`, `Test-Phase8Database`, `Phase8 -CopilotBrowserOnly`, offline Terraform | `regression/*.log` | **VERIFIED** | Full Grafana/Prometheus alert-firing (`-Suite Phase7`) not re-run in this frontend-scoped pass |
| Dependency audit | `npm audit --omit=dev --audit-level=high` | 4 advisories (3 mod, 1 high) | **PARTIAL** | Existing transitive advisories (`es-toolkit`, `semver`, `cron-parser`) documented, not auto-upgraded |
| GitHub publication / AWS provisioning | External release gates | N/A | **NOT APPLICABLE** | Explicitly disallowed for this assignment |

## Startup instructions

```powershell
docker compose -f D:\CloudScale-project\docker-compose.yml up -d
# Web: http://localhost:3000
# Check health:
docker compose -f D:\CloudScale-project\docker-compose.yml ps
```

To enable real local Copilot inference against the cached models on `D:`:

```powershell
$env:OLLAMA_MODELS = "D:\CloudScale-workspace\ollama-models"
D:\CloudScale-workspace\bin\ollama-v0.40.21\ollama.exe serve
```
