# CloudScale Final Release — Frontend, Responsive & Accessibility QA Report

## Definitive regression

The production build preserved the approved authentication clip and the three protected source files relative to f3646f1. Verified interactive lifecycle progress 0 → 0.8015 → 0, stages 0 → 4 → 0. Presentation updates scoped light-mode text and button colors to Copilot remediation and added `white-space: nowrap; flex-shrink: 0;` to `.copilot-source-id` (`copilot-workspace.css:244`). Inspection of the initial 320 px real rollback screenshot revealed a low-contrast message and refresh control, and `[E2]`/`[E6]` wrapping at 390 px. Both were fixed and visually re-verified in `ai-copilot/final-verify/copilot-real-rollback-running.png` (`[E2]`–`[E7]` single-line, `rollback-contrast.json: []`, `deployment-empty-logs-axe.json: []`). Four Copilot widths, the empty-log state, public page and Clerk sign-in reported no automated findings. The auth video advanced, mobile registration fit, and no browser errors were reported in the public run.

Default headless Edge measured a ready scene, LCP 1400 ms, CLS 0.030, four long tasks with 116 ms maximum, 88 ms sampled auth interaction, and 812 ms from auth navigation to video playback. JavaScript heap samples were 14.1 MB before scrolling and 9.4 MB afterwards. Approximately 135 requestAnimationFrame callbacks/s were observed over 5.5 seconds. Callbacks are not rendered GPU frame counts. A separate forced SwiftShader run with other workloads active was much slower at 5.2 callbacks/s, 3008 ms LCP and 1220 ms longest task. A cold public check during builds measured LCP 4764 ms. These single-machine observations cannot establish mobile GPU or real-user performance. Preserve reduced-motion and static fallbacks. Physical Safari, assistive technology and device review remain external checks.

See [release acceptance](FINAL_RELEASE_ACCEPTANCE_REPORT.md) for revision scope. Evidence under D:/CloudScale-workspace/test-artifacts/definitive-final-release includes frontend-regression, frontend-auth, ai-copilot/contrast, observability and performance/frontend-default.log.

## Earlier acceptance record

- **Date:** 2026-12-30 (IST)
- **Browser engine:** Microsoft Edge `159.0.4402.78` (Playwright headless + SwiftShader WebGL2)
- **Standards tested:** `axe-core` WCAG `2A`, `2AA`, `2.1AA`, `2.2AA` + horizontal overflow + console/page/network errors + keyboard navigation
- **Protected 3D files:** `InfrastructureScene.tsx`, `infrastructure-renderer.ts`, `living-timeline.ts` — **0 diff** (SHA256 verified identical to baseline checkpoint `checkpoint.json`).

## Public Landing & Clerk Auth QA (`verify-public-auth.cjs`)

Evidence: `D:\CloudScale-workspace\test-artifacts\final-release\{frontend-public,frontend-auth,performance}`

| Check | Result |
| --- | --- |
| Landing `/` (`1440×900`) `axe-core` violations | **0** |
| Landing `/` console / page errors | **0** |
| Landing `/` lab metrics (SwiftShader software WebGL2) | `fcpMs: 2280`, `lcpMs: 2280`, `transferKB: 751`, `overflow: false` |
| Auth `/auth/clerk/sign-in` (`1917×932`) `axe-core` violations | **0** |
| Auth video playback (`cloudscale-auth.mp4`) | **`videoAdvancing: true`** (`autoPlay`, `muted`, `loop`, `playsInline`) |
| Visible playback toggle buttons (`Pause` / `Play` / `Resume`) | **`0`** (removed per user requirement) |
| Auth mobile `/auth/clerk/sign-up` (`390×844`) overflow | **false** |

Note: Prior 11-viewport Edge (`320×568`–`1920×1080`) and Firefox smoke runs of `test-living-public.cjs` passed with `0` failures on protected 3D code (unchanged since `eae90dc`).

## Authenticated Workspace QA — 12 Routes × Dark / Light / Compact / Mobile (`clerk-e2e.cjs` v3)

Evidence: `D:\CloudScale-workspace\test-artifacts\final-release\{frontend-workspace,accessibility,phase4-clerk}`

Executed live against freshly rebuilt `cloudscale-project-web:latest` in strict Clerk mode using isolated disposable PostgreSQL 16 + Redis + temporary Clerk test identity (cleaned up afterward; Clerk user count restored `2 → 2`).

| Route | Dark `axe` | Light `axe` | Overflow (Dark / Light / Compact / Mobile `390×844`) |
| --- | ---: | ---: | --- |
| `/dashboard` | **0** | **0** | `false / false / false / false` |
| `/dashboard/projects` | **0** | **0** | `false / false / false / false` |
| `/dashboard/projects/new` | **0** | **0** | `false / false / false / false` |
| `/dashboard/projects/[id]` | **0** | **0** | `false / false / false / false` |
| `/dashboard/projects/[id]/settings` | **0** | **0** | `false / false / false / false` |
| `/dashboard/deployments` | **0** | **0** | `false / false / false / false` |
| `/dashboard/deployments/[id]` | **0** | **0** | `false / false / false / false` |
| `/dashboard/deployments/[id]/copilot` | **0** | **0** | `false / false / false / false` |
| `/dashboard/logs` | **0** | **0** | `false / false / false / false` |
| `/dashboard/monitoring` | **0** | **0** | `false / false / false / false` |
| `/dashboard/settings` | **0** | **0** | `false / false / false / false` |
| `/dashboard/account` | **0** | **0** | `false / false / false / false` |

**Totals:** `darkViolations = 0`, `lightViolations = 0`, `consoleErrors = 0`, `pageErrors = 0`, `failedRequests = 0`.

### Improvement Progression (Before → After Light/Dark Fix)
- Initial Light-mode audit (`v1`): `darkViolations = 1` (`.cl-badge` on `/dashboard/account`), `lightViolations = 12` (all 12 routes failed contrast; `Recent Activity` and `Settings` cards stayed dark with unreadable ink).
- Pass 2 (`v2`): `darkViolations = 0`, `lightViolations = 5` (`--foreground` + status/env/destructive badges).
- Final (`v3`): **`darkViolations = 0`, `lightViolations = 0`**, confirmed via screenshot inspection of `dashboard-light-1440.png`, `projects-light-1440.png`, `project-detail-light-1440.png`, `deployments-light-1440.png`, `deployment-detail-light-1440.png`, `settings-light-1440.png`, and `account-light-1440.png`.

## 11-Viewport Responsive Matrix (5 Key Workspace Routes)

Viewports: `1920×1080`, `1600×900`, `1440×900`, `1366×768`, `1280×720`, `1024×768`, `768×1024`, `430×932`, `390×844`, `375×812`, `360×800`.

- Routes tested: `/dashboard`, `/dashboard/projects`, `/dashboard/deployments/[id]`, `/dashboard/monitoring`, `/dashboard/settings` (55 route × viewport checks).
- Result: **`0` horizontal overflow failures (`responsive11Fails = 0`)**.

## Keyboard & Interaction Audit

- `Control+K` opens command palette (`[role="dialog"]` visible: `true`).
- `Escape` closes command palette (`false` dialog count: `true`).
- `Tab` focus moves cleanly through header actions, `New Project`, and overview metric links.
- `"System"` theme preference now resolves `window.matchMedia("(prefers-color-scheme: light)")` cleanly before first paint (`layout.tsx`) and dynamically on change (`SettingsContent.tsx`).

## Limitations (Honest Scope)
- Zero `axe-core` violations verify automated rules only — they do not guarantee full WCAG compliance (manual screen-reader/NVDA/VoiceOver testing and physical iOS/Android Safari testing were not performed).
- Public hero lab timing (`2.28 s` LCP) used headless software WebGL2 (`SwiftShader`); hardware GPU field metrics will differ.
