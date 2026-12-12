# Relay Atlas

Relay Atlas is the third generation of CloudScale’s frontend. The public site follows six steps from the selected GitHub revision to an explicitly approved recovery. The authenticated workspace uses the same visual identity for release management, monitoring, logs, and evidence-grounded diagnosis.

## Direction

Three interactive studies explored distinct treatments at desktop and mobile sizes. Relay Atlas uses cold steel, a connected isometric plane, and a two-column investigation desk. Heat Treatment uses an exploded industrial stack, terracotta and cream, and a material-driven editorial composition. Surface Station uses mineral paper, a cobalt wiring map, and a light console. Relay Atlas best supports a single connected story across all six states while keeping the recorded operational data easy to scan. Public research, original concept boards, and review evidence are under D:/CloudScale-workspace/test-artifacts/third-frontend.

Research included 27 desktop and 12 phone visits, 36 first-view captures, 14 interaction captures, and 20 linked technical sources. Railway’s transition into its running project interface, Linear’s evidence hierarchy, and 14islands’ proportion between copy and sculptural art influenced the sequence. The renderer and geometry are original. Research media remains separate from the product.

## Visual system and motion

Space Grotesk remains the locally hosted display and interface font. The dark surfaces progress from #080d16 to #16263a, type from #ecf4fe to #a6bbcf, signal cyan is #9bdcff, and the incident cue is #ff9b91. The public editorial instructions use a light interlude, while the workspace stays on a dark surface hierarchy. Operational categories keep explicit text, so their meanings survive without color.

Native scroll drives brief editorial reveals where CSS scroll timelines are available. The stage rail is a group of independent labeled controls. Stage selection and pointer inspection animate only the scene, and honor reduced motion. Dialogs retain the app’s established motion and focus helpers. Error notifications and operational progress always reflect returned application state.

## WebGL scene and assets

The renderer uses WebGL2, original procedural geometry, and hand-authored material and signal shaders. Its six states highlight the repository, image assembly, runtime, telemetry, evidence, and recovery modules. A shared interpolation model allows interruption and pointer or touch inspection. Resize Observer keeps the render target tied to the canvas. The scene suspends when offscreen or hidden, recovers after context loss, lowers resolution when the frame budget is missed, and disposes its buffers, programs, and vertex arrays on unmount. Evidence and controls are HTML outside the canvas. Reduced motion, data saving, and unavailable graphics preserve the stage sequence and responsive WebP posters.

Source lives under apps/web/src/components/third. Run node scripts/render-atlas-posters.cjs with the preinstalled Studio Playwright installation to regenerate the 12 responsive images from the actual renderer. Run node scripts/prepare-atlas-showcase.cjs with the evidence directory after the private browser fixtures have produced their captures. The showcase uses actual isolated fixture screenshots with its data provenance labeled.

## Route and contract inventory

|Surface|Layout and functionality|
|---|---|
|Landing /|Stage rail, WebGL scene, workflow, responsive product tour, infrastructure and registration|
|Authentication /auth|Shared login, registration, error, email verification, and local account handling|
| /dashboard |Scoped metrics, deployment activity bins, latest incident, deployment ledger, projects, and command palette|
| /dashboard/projects and /dashboard/projects/new |Repository ledger, guided configuration and validation, existing project creation and initial deployment|
| /dashboard/projects/[id] and /dashboard/projects/[id]/settings |Project release history, runtime and env controls, GitHub installation/repository settings and disconnect confirmation|
| /dashboard/deployments |Searchable and sortable release ledger with status and log links|
| /dashboard/deployments/[id] |Project breadcrumb, evidence-based stage selector, incident summary, terminal, runtime and existing lifecycle actions|
| /dashboard/deployments/[id]/copilot |Persistent follow-up, direct observations, separate hypotheses and unknowns, collapsed evidence, actual progress and approval lane|
| /dashboard/monitoring and /dashboard/logs |Tenant metrics, selectable time bins, workload samples, trace context, filters and log paging|
| /dashboard/settings |Existing profile, security, session and account flows restyled through shared tokens|

The changes retain Next.js, Prisma, Redis, BullMQ, Docker and the existing authentication contract. Deployment status now provides owned project metadata. The existing logs endpoint also offers a bounded, redacted and owner-checked saved history response independent of Redis. Live consumers retain the SSE contract, use worker event identity to avoid duplicates, and can read saved history during reconnect. The Copilot’s confirmed Docker observation is derived from the already scoped and redacted citation material. The model’s certainty classification, tenant authorization, approval checks and worker execution remain separate.

## Design review and refinement

1. Compared all three desktop and mobile concept families and selected the strongest public-to-operator transition.
2. Verified six unique live stages and tightened camera pitch and distance after discovering a clipped chassis edge.
3. Shortened the landscape hero after an independent 1280×720 review located the stage controls below the viewport. Added reduced-motion, context-loss, keyboard and touch checks.
4. Reworked failed releases around saved history and actual pipeline events, made environment controls wrap, and moved selected evidence and approved operations into distinct Copilot panels.
5. Scoped a cross-route incident class collision and refined the shared release ledger and project flows. The final independent review led to inspectable dashboard time bins and dedicated mobile crops of the actual incident, monitoring chart, and cited Copilot diagnosis. Selecting the failed stage now shows its terminal diagnostic alongside the captured worker events.
