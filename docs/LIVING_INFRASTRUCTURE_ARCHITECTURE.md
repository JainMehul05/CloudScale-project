# Living Infrastructure architecture

The site presents the deployment as one piece of equipment. The opening view establishes the whole instrument. Six short chapters explain individual parts as the camera and light follow the work. The product tour shows actual CloudScale screens, and the page closes with self-hosting, GitHub and account entry points.

## Direction and identity

The research examined 22 desktop and nine phone visits, including the label lanes in NASA's Webb cutaway, the stable visual legend in Teenage Engineering's OP–XY, and the single-scroll timeline in Ridgeline. The source log separates rendered observations from documented techniques. The study prototypes exercised the same legacy geometry in the Carbon Aperture, Thermal Section, and Radiograph treatments. Carbon Aperture provided the calmest copy lane and the clearest relationship between a public mineral-black environment and an operator workspace. The thermal study informed metallic contrast. The bright instrument study informed thin leader lines and endpoint markers.

The public surfaces use carbon `#11120f`, paper `#dfdfd0`, ivory `#f1f0e5`, and sulfur `#dbe89c` to indicate attention or selection. The operator surface uses a shallower tonal range, with coral errors, sage success and amber in-flight states alongside text. Instrument Sans supplies display and interface type. IBM Plex Mono handles revision IDs, dates, chart annotations and logs. Both Latin WOFF2 files are self-hosted with their SIL Open Font Licenses. On narrow portrait screens the camera moves closer to the active assembly and the annotation docks above or below it.

## Scroll storyboard

| Chapter | Scene emphasis | Technical explanation |
| --- | --- | --- |
| Connect | Establish the chassis, then approach the source assembly and trace the first incoming signal. | A chosen branch or exact Git revision establishes what the release will build. |
| Build | Move toward the image assembly as the conceptual plates separate and an active trace reaches the stack. | Docker assembles the image from instructions and build context. The illustrated plates represent a possible arrangement. |
| Deploy | Follow the assembled image to the runtime and raise the health indicator after activation. | The worker starts a container and checks that it is reachable. |
| Observe | Reframe the runtime and its outbound telemetry circuit. | Deployment events, workload samples and available trace context inform monitoring. |
| Understand | Let a restrained incident signal connect the affected build path to the evidence module. | The local Copilot uses authorized evidence, cites an observation, and marks what remains unknown. |
| Recover | Follow the approval circuit back toward the runtime and return to a wider view. | A person approves an eligible rebuild. The worker checks its resulting workload. |

The page uses native scrolling and one viewport-sized sticky scene. Chapter reading positions supply the measured anchors. Scroll progress and the opening camera approach drive the same renderer in both directions. The renderer projects a selected component surface into screen coordinates using the current camera and assembly transform. The visible annotation gives the component and its function. The server-rendered HTML includes all six descriptions in document order.

## Rendering and motion

- `living-timeline.ts` maps native scroll position piecewise between measured chapters. The reference point is 42% down each article and aligned to the 58% desktop or 78% compact reading line. Layout is measured on changes. A 48 ms exponential time constant smooths forward and reverse input.
- `infrastructure-renderer.ts` blends camera targets and motion coefficients for the six existing vertex groups. Source plates lift, build plates separate and reseat, runtime columns spread and extend, meter bars rise, and the evidence and approval parts move out of their sockets. The geometry, material identity and chassis arrangement come from the original renderer. Signal position and meter movement use scroll time, so they rewind with the structure. Each painted frame uses three draw calls and the original 11,784 vertices.
- `projectStage` uses the assembly coefficients and optical-center shift used by the vertex shader. The SVG polyline begins at the projected surface in viewport pixels, with a constant-size dot. Its stroke draws outward as the phase enters. One label occupies a responsive dock, with inactive or out-of-frame targets hidden.
- `InfrastructureScene.tsx` requests WebGL when the canvas is visible. It retries a transient initialization failure twice and can restore a lost context. The page retains the same canvas and GPU resources between visits to the narrative within a page load. It stops drawing when idle, offscreen or in a background tab and releases the renderer on unmount. Buffer caps are 1,120,000 and 520,000 pixels. The ambient light has a pause action. Fine-pointer response remains subtle and native touch gestures scroll the page.
- The picture at first paint and six static plates remain available for reduced motion, data saving, absent WebGL, context loss or disabled JavaScript. When the browser requests reduced motion, a homepage control lets the visitor explicitly enable the scroll-driven scene in that tab and restore the static version. The tab remembers the choice on reload. Ambient motion and pointer effects stay off under that browser preference. The lifecycle reports its state as `data-mode` and `data-scene-status` so normal graphics, initialization and the fallback conditions can be distinguished in QA.

## Application surfaces

The sidebar, account menu, command search and layout use shared surface and focus tokens. The overview gives numerical metrics a dedicated line and keeps recent activity and actual chart bins inspectable. Project creation, configuration, GitHub connection and environment forms keep their existing action and validation paths. A release's stage line displays recorded worker evidence. The logs pane keeps saved-history, streaming and reconnection states distinct. Monitoring retains its tenant-scoped time ranges and workload samples. Copilot retains confirmed observations, expandable citations, saved questions, follow-up and explicit approval review. Sign-in, registration and account notices use the same typography and static product artwork. The authentication routes avoid the public GPU entry point.

No new runtime dependency, schema migration, queue, service or external provider is required. The legacy renderer's default path and Relay Atlas artwork remain reproducible at `444bfbb`. The new assets regenerate with `node scripts/render-living-posters.cjs`. After isolated workspace and Phase 8 screenshots exist, run `node scripts/prepare-living-showcase.cjs <evidence-directory>` to crop the genuine fixture images. The local production path can be exercised with `node scripts/test-living-public.cjs`, with `CLOUDSCALE_QA_URL` set to the loopback preview.
