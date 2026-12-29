# Premium experience architecture

Field Station was selected after three browser-rendered design studies (`concepts/`). Its graphite surfaces (`#151515`–`#20201e`), warm platinum typography (`#f4f0e9`), champagne controls (`#e5cfaa`), and pale exhibit band (`#e6e1d8`) harmonize with the original metallic infrastructure model. `Instrument Sans` and `IBM Plex Mono` ship locally as licensed font assets.

## Protected 3D sequence

The public landing page uses native browser scrolling coordinated with the existing WebGL2 infrastructure sequence. The core 3D files remain untouched relative to `f3646f1`:

- `apps/web/src/components/third/InfrastructureScene.tsx`
- `apps/web/src/components/third/infrastructure-renderer.ts`
- `apps/web/src/components/third/living-timeline.ts`

Geometry, shaders, camera choreography, six-stage transformations, projected anchor math, context-loss recovery, and resource disposal are preserved. Only `LivingInfrastructure.tsx` integrates the surrounding `FieldEnvironment` layer, masked hero reveal, responsive short-viewport spacing, and bottom-left `.living-index` legibility scrim.

## Reactive environment & motion hierarchy

- **Layer 1 (Primary):** Existing scroll-driven WebGL2 infrastructure scene and projected scientific leader lines.
- **Layer 2 (Secondary):** `FieldEnvironment.tsx` — a single low-resolution Canvas 2D dot matrix layered beneath the scene. It interpolates pointer locality and velocity, paints a sweeping idle shimmer and local crosshair, skips `Math.sqrt` outside the pointer radius, batches base grid dots at a single alpha (`0.10`) to reduce state churn, adds zero extra WebGL contexts, and suspends when offscreen, hidden, paused, or under reduced motion.
- **Layer 3 (Tertiary):** Masked hero headline entrance, cursor-relative radial glow + subtle damped magnetic shift on `.living-button[data-field-hover]`, animated left-origin nav and showcase tab underlines, and interruptible showcase panel transitions.

## Interactive product showcase (`ProductShowcase.tsx`)

The exhibit band (`#capabilities`) pairs two clearly labeled display modes:

1. **Interactive** (default) — client-side synthetic fixtures requiring zero live backend requests or inference:
   - `Deployments`: 6-stage pipeline scrubber with timed play/pause replay and live event detail readout.
   - `Monitoring`: `6h`/`24h` SVG CPU & memory profile with pointer/click/keyboard interval selection.
   - `Logs`: severity filter (`ALL`/`INFO`/`WARN`/`ERROR`), search input, simulated stream toggle, expandable trace rows, and copy action.
   - `Copilot`: confirmed fact with expandable `[log:14]` citation, explicit unknown note, and human-approved recovery preview (`Approve` / `Decline` / `Reset`).
2. **Capture** — refreshed Field Station `living/*.webp` screenshots generated from verified local workspace runs (`workspace-monitoring`, `workspace-logs`, real `failed-deployment`, and real enabled `copilot-evidence`), with scrollable zoom inspection.

Responsive breakpoints use a `2×2` tab grid at `<= 480px`, compact mobile toolbar labeling (`Deployments`) at `<= 650px`, and semantic `<h2>` → `<h3>` heading order + `<ol>` list structure (achieving **100/100** Lighthouse Accessibility and **0** axe violations).

## Authentication & workspace system

- **Authentication:** `AccountLayout.tsx` and `account-premium.css` provide an asymmetric split layout with local static artwork and native accessible form controls across sign-in, registration, and email verification states.
- **Design system:** `globals.css`, `workspace.css`, `operator-atlas.css`, `projects-atlas.css`, `monitoring-atlas.css`, `copilot-workspace.css`, and `lib/design-system.ts` share the graphite/platinum/champagne grammar with semantic status accents (`running` green, `failed` coral, `warning` amber). Legacy blue and olive tokens in `design-system.ts`, `settings/page.tsx`, `ConfirmDialog.tsx`, and `ToastProvider.tsx` were aligned to Field Station, and Settings toggle switches gained sliding thumb knobs.
- **Operational consistency:** Unified 24-hour (`h23`) timestamps across Deployment Details, Pipeline Timeline, Monitoring, and `CopilotActions`; intrinsic-width `Production` environment pill in Monitoring; narrowed single-bucket activity bars with relative `24h ago / 12h ago / Now` ticks on Dashboard; shared underline tabs across Showcase, Monitoring, Logs, and Settings; and a structured disabled Copilot panel with clear local-only boundaries and direct links to Deployment details, Logs, and Monitoring.
