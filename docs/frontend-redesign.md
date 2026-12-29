# CloudScale frontend redesign

## Checkpoint and scope

The redesign started from commit `ae85fcb` in `D:/CloudScale-project`. Release Press was the initial redesign. Release Record evolved that design in the same working tree. Existing changes to `null` and `opencode.json` are outside this work. Browser evidence, test logs and build outputs use the D: workspace.

CloudScale serves developers who deploy GitHub repositories as Docker workloads on infrastructure they manage. Public visitors need to understand what runs on their host and how to start. Signed-in users need source and project configuration, clear deployment status, access to logs, lifecycle controls and monitoring. The existing Next.js app, authentication, API routes, PostgreSQL schema, Redis queue, Docker worker and GitHub integration are the contracts. The redesign keeps those contracts.

## Release Press baseline

Before the first redesign, the production landing page and sign-in were captured at 1440 and 390 px. Three early directions were rendered: Release Press, Circuit Archive and Ground Control. Release Press paired oversized Space Grotesk with ink, paper and signal orange and used an on-demand Canvas diagram to explain a deployment. Circuit Archive favored a paper-first index. Ground Control explored a telemetry-heavy orbital composition. Release Press offered a direct connection between the public story and the deployment workspace with less runtime and reading overhead.

Search of the original Creative Studio catalog covered all 12 categories. Sixteen sites were attempted in clean browser contexts and 14 returned HTTP 200. Codrops and Locomotive returned HTTP 403. Recorded references include Awwwards, Lusion, Active Theory, Railway, Render, Fly.io, Unkey, Linear, Raycast, Resend, Stripe, Nothing, Base UI and shadcn/ui. Earlier observations linked source and runtime storytelling to deployment products, operational density to Linear and Raycast, and keyboard dialogue behavior to Base UI. Evidence is in `D:/CloudScale-workspace/test-artifacts/redesign`, including `research-live.json`, `concept-studies.png`, before screenshots and the final Release Press rollout.

Four baseline refinement passes established the shared visual identity, restored the full Canvas diagram after an initial timing defect, improved mobile navigation and account verification feedback, and aligned project and settings states. Follow-up responsive axe review repaired names, semantics, focusable log output, and clipped deployment controls. The baseline passed the native production build, 95 unit tests, 19 public browser checks, Phase 4 Full, Phase 5 Browser and Phase 7 Browser. Ten authenticated routes at two widths had zero automated axe findings. Baseline mobile Lighthouse recorded 97 performance, 100 accessibility, 0.9 s LCP, 190 ms total blocking time and 0.016 CLS. File references include `verified-build.log`, `verified-unit.log`, `regression-full.log`, `regression-phase5.log`, `fixture-final-layout.log` and `verified-lighthouse-mobile.json` in the baseline evidence directory.

## Release Record research and concepts

Follow-up evidence lives in `D:/CloudScale-workspace/test-artifacts/creative-ultimate`. Before further edits, the Release Press production preview returned HTTP 200 and fit 390, 768, 1024 and 1440 px in both Edge and Firefox. The captures and results are in `baseline/`. The Git base identifies the pre-redesign tracked source. The evidence records the Release Press visuals and behavior.

The follow-up used the existing Studio installation in `D:/Codex-Creative-Studio`. The Director instructions, Studio README and verification audit, specialist roles and 276-entry catalog informed the work. The research extension records 16 additional rendered reference reviews, 10 technical sources and the rendered capture indexes. Some studio pages remained at their loader or failed to resolve, with the limits recorded against their URLs. Capture and observation files are in `research/`. The application uses original or licensed artwork, not assets copied from the reference sites.

| Reference | Observed technique and application |
| --- | --- |
| [CSS Design Awards](https://www.cssdesignawards.com/) and [Build in Amsterdam](https://www.buildinamsterdam.com/) | Use one recognizable material-led object and a distinct reading order. CloudScale frames the assembly with short stage information. |
| [Vercel deployment documentation](https://vercel.com/docs/deployments#using-the-dashboard) | Explain deployment status separately from environment and link users directly to log context. |
| [Grafana Play](https://play.grafana.org/dashboards) | Scannable inventory rows carry identity, metadata and actions. The workspace ledger brings the equivalent release data above the project cards. |
| [Docker Learn](https://docs.docker.com/get-started/docker-concepts/building-images/understanding-image-layers/) | Explain image layers through a visible simulation boundary and meaningful output at each stage. |
| [WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices), [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html), [React Three Fiber](https://github.com/pmndrs/react-three-fiber) and [responsive images](https://web.dev/learn/images/descriptive) | Compare a browser renderer with authored images that have stable dimensions and an early, sized download. |

| Concept | Form and interaction | Decision |
| --- | --- | --- |
| Release Record | Three warm-metal assembly states with a sample artifact and worker action. Ruled rows expose real deployment records in the workspace. | Selected. It keeps Release Press recognizable and increases the amount of useful information in the signature visual and first workspace viewport. |
| Change Ledger | Paper-first editorial handbook with a serif heading, inspection index and hierarchical change history. | Strong reading experience with less distinctive hero imagery. |
| Runtime Cutaway | Cooler spatial network boundaries and detailed runtime inspection. | Strong image and potential for interactive topology. Accurate live boundaries and a larger browser surface would require more device and data-model work. |

The concept specialist rendered all three at desktop and phone widths. Boards and the decision are in `concepts/`. The research, feasibility, concept, critic and testing roles contributed separate artifacts or findings.

## Final frontend and design system

The public visual is authored as actual 3D geometry in `scripts/render-release-record.py`. Blender renders a raised revision plate, an exploded Docker image stack and an installed workload. The browser swaps between these three renders using semantic stage buttons and a caption with the artifact and worker action. The example is explicitly labeled. The browser downloads the selected initial WebP and requests the alternate images on selection. Sharp produced 600 and 1200 px variants with a combined total of 141,196 bytes. The initial Build image is 14,956 bytes at 600 px and 32,208 bytes at 1200 px. CSS reserves the media area. Reduced motion suppresses the transition. The static illustration and workflow remain usable if JavaScript or the images are unavailable. The selected rendering path uses browser-native images, CSS and controls.

The dashboard puts actual recent deployments and status before the project cards. Rows show identity, source or revision, real status and creation time. They lead to deployment details, filtered logs and a live workload when available. Refreshing keeps completed data in view. Release-fetch errors expose a retry. The command palette uses an accessible Base UI dialog and real workspace destinations. It supports one result per arrow press and restores focus to the invoking Search control. The existing detail routes retain lifecycle controls. The project, auth, GitHub, monitoring, logs and settings work remains in the same UI architecture.

| System area | Repository source and convention |
| --- | --- |
| Identity and typography | The CSS wordmark and orange favicon share the three-layer mark. Space Grotesk ships locally with its OFL. System and mono fallbacks support metadata, logs and longer identifiers. |
| Color and surfaces | `globals.css` defines the brand and semantic surface tokens. `workspace.css` applies graphite panels and warm borders. `release.css` uses paper for the explanatory band. Orange represents action or selection, while status labels pair text with semantic colors in `lib/design-system.ts`. |
| Layout and components | Shared shell, dialog, status badge, navigation, account layout and record table use consistent control and focus styles. Breakpoints reflow the navigation, hero and ledger at their content limits. |
| Interaction and motion | Stage images crossfade only after loading. View-timeline reveals progressively enhance scrolling. Dialog, links and status interactions stay operable by keyboard. The reduced-motion preference disables the visual transition. |
| Media | The Blender script is the authoring source and the checked-in WebPs are the delivered images. Reference screenshots remain research evidence outside the application. |

## Refinement passes

1. The first Blender build established the material and camera position. All three stages were visually distinguishable from the previous Canvas drawing and paired with explicit worker metadata. The independent first preview passed 18 check groups in Edge and Firefox. Captures live in `independent-tests/`.
2. The visual critic and tester reproduced a blank transition on slow requests, browser-generated broken-image chrome, controls below the tablet fold, and small competing phone captions. The final drawing holds during a request and ignores a late response after the selection changes. Image failure reports status and retains the previous frame or CSS fallback. The full-width tablet scene now keeps its stage controls above the fold. Phone captions put the explanation first. The capability band gained its own row layout and destinations. See `critique/visual-review.md` and `independent-recheck/`.
3. Signed-in deployment actions were brought into a compact ledger. A first integration run exposed the command palette restoring focus to the wrong element after a header-triggered open. The header now passes its own trigger, while the keyboard shortcut remembers the currently focused element. The final fixture confirmed focus restoration, one-step keyboard navigation and the deployment links. The independent critic reviewed the final desktop, tablet and phone screenshots.

## Verified outcomes

| Check | Result | Evidence in `creative-ultimate/` |
| --- | --- | --- |
| Production build and type checking | Next.js compiled and completed TypeScript checking. ESLint reported 0 errors and 41 warnings. Build traces include existing optional dependency warnings. | `final-build.log`, `final-lint.log` |
| Unit tests | 74 web and 21 worker tests passed. | `final-unit.log` |
| Public browser matrix | Edge and Firefox passed five widths from 320 to 1440 px. Checks covered keyboard and pointer stage selection, anchors, navigation, responsive art requests, reduced motion and the animation-free fallback. Normal paths recorded zero unexpected failed requests and page errors. | `final/checks.json` and screenshots |
| Independent recheck | 12 targeted checks passed across delayed, out-of-order and failed artwork, phone and tablet layout, keyboard and accessibility. Final Edge and Firefox checks covered the new workspace links and preserved sign-in destinations. | `independent-recheck/checks-3488-initial.json`, `independent-recheck/checks-final-3489.json` |
| Phase 4 Full | Passed migration replay and recovery, worker interruption, registration, authorization, lifecycle, SSE reconnect and browser operations. | `Full.log` |
| Phase 5 Browser | Passed the local GitHub fixture, exact revision, preview lifecycle, retry, installation selection and disconnect. | `Phase5Browser.log` |
| Phase 7 Browser | Passed the deployment-detail and filtered-log links, command keyboard and focus restoration, monitoring, filtering and sign-out. Axe found zero automated violations on 10 authenticated routes at two widths and on the open search dialog. | `Phase7Browser-refined.log`, `workspace-final/workspace-qa.json`, `workspace-final/workspace-command-axe.json` |
| Lighthouse mobile | 100 for performance, accessibility, best practices and SEO. LCP 1.4 s, TBT 90 ms, CLS 0. | `lighthouse-mobile.json` |
| Lighthouse desktop | 100 for performance, accessibility, best practices and SEO. LCP 0.3 s, TBT 0 ms, CLS 0.001. | `lighthouse-desktop.json` |

Lighthouse results are local lab measurements. Compared with the recorded baseline run, mobile LCP rose from 0.9 s to 1.4 s, TBT fell from 190 ms to 90 ms, and CLS fell from 0.016 to 0. The mobile and desktop public browser matrix included Edge and Firefox. Authenticated fixture coverage used Chromium. Manual screen-reader and physical-device checks, field Core Web Vitals and exhaustive verification of every application state remain outside the evidence. The suite tested GitHub through a local fixture.

Before-and-after public screenshots are in `baseline/` and `final/`. The workspace captures are in `workspace-final/`. `release-record-stages.mp4` records 7.6 seconds of the actual production preview switching states. The five principal evidence groups are the rendered concept board, public screenshots, workspace captures, independent reviews and functional/build logs.

## Master-prompt audit

The delivered implementation and saved tests substantiate the core redesign, original assets, responsive working frontend, design-system conventions, browser review, research, three follow-up refinement passes and final verification deliverables. Shader effects, free camera movement, WebGPU rendering, and shipped interactive mesh optimization were conditional design choices in the brief. Release Record uses Blender-authored imagery and native interaction.

Two limits matter for a literal completion claim. The audit found the pre-redesign Git commit and before screenshots, but did not find a separate restorable source snapshot of the uncommitted Release Press checkpoint. The verification is representative. It did not establish full WCAG 2.2 AA conformance or independently exercise every transient UI state and every motion technique. The high visual quality goal was reviewed against screenshots and independent critique.

During the follow-up audit, this untracked Markdown file was found to contain 20,019 null bytes. This record was restored from the earlier work and the original screenshots, browser reports and suite logs. A copy of the corrupted bytes remains in the D: evidence folder. The working tree contains the review candidate and the audit leaves application code as found.

## Third generation — Relay Atlas

Relay Atlas turns the release story into a live six-stage WebGL2 infrastructure atlas. The workspace follows the same release sequence through a project ledger, evidence-linked pipeline, saved and live logs, monitoring, and a dedicated Copilot investigation desk. The original Release Record assets, designs, and checkpoints remain available for comparison.

The [architecture and design record](ULTIMATE_FRONTEND_ARCHITECTURE.md) covers the three concepts, shader and asset sources, application routes, and five refinement passes. The [release audit](ULTIMATE_FRONTEND_FINAL_AUDIT.md) indexes the rendered before-and-after evidence, regression runs, and release limits.

## Fourth generation — Living Infrastructure

Carbon Aperture recasts the original WebGL2 instrument in carbon, neutral metal and a restrained sulfur signal. Native scrolling moves the camera and assemblies through one reversible lifecycle, with a leader line to each active component. Instrument Sans and IBM Plex Mono unify the public experience and the calmer operator workspace. The previous art, renderer mode, checkpoint and evidence remain available.

The [Living Infrastructure architecture](LIVING_INFRASTRUCTURE_ARCHITECTURE.md) explains the selected study, animation ownership and fallback strategy. The [release audit](LIVING_INFRASTRUCTURE_FINAL_AUDIT.md) records the before-and-after evidence and test outcomes.


## Field Station — Premium Experience transformation (`f3646f1` → final)

Building on the approved Relay Atlas / Living Infrastructure scroll-driven WebGL2 scene (verified 0 diff in `InfrastructureScene.tsx`, `infrastructure-renderer.ts`, and `living-timeline.ts`), the surrounding website, authentication screens, and operator workspace were transformed under the **Field Station** direction (obsidian/graphite surfaces, warm platinum typography, champagne `#e5cfaa` controls, pale exhibit band, local `Instrument Sans` + `IBM Plex Mono`).

- **Architecture & progress:** [PREMIUM_EXPERIENCE_ARCHITECTURE.md](PREMIUM_EXPERIENCE_ARCHITECTURE.md) and [PREMIUM_EXPERIENCE_PROGRESS.md](PREMIUM_EXPERIENCE_PROGRESS.md).
- **Final audit & requirement matrix:** [PREMIUM_EXPERIENCE_FINAL_AUDIT.md](PREMIUM_EXPERIENCE_FINAL_AUDIT.md).
- **Evidence root:** `D:/CloudScale-workspace/test-artifacts/premium-experience/`.
- **Verified highlights:** Canvas 2D reactive `FieldEnvironment`, interactive synthetic `ProductShowcase` + refreshed Field Station `Capture` mode (including real failed-deployment & enabled-Copilot captures), fixed landscape/compact hero bounds, unified `h23` timestamps, legacy blue/olive token cleanup across Settings/dialogs/toasts, independent `studio-critic` review with all P1–P3 fixes resolved, **0 failures** in Edge + Firefox `test-living-public.cjs`, **100/100/100/100 Desktop** and **99/100/100/100 Mobile** Lighthouse lab scores, and isolated regression (`Core`, `Phase5`, `Phase7Browser`, `Test-Phase8Database`, real-model `Phase8 -CopilotBrowserOnly`, and offline Terraform `validate` + 8/8 `test`).
