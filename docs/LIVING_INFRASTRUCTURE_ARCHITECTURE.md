# Living Infrastructure architecture

The site presents the deployment as one piece of equipment. The opening view establishes the whole instrument. Six short chapters explain individual parts as the camera and light follow the work. The product tour shows actual CloudScale screens, and the page closes with self-hosting, GitHub and account entry points.

## Direction and identity

The research examined 22 desktop and nine phone visits, including the label lanes in NASA's Webb cutaway, the stable visual legend in Teenage Engineering's OP–XY, and the single-scroll timeline in Ridgeline. The source log separates rendered observations from documented techniques. The study prototypes exercised the same legacy geometry in the Carbon Aperture, Thermal Section, and Radiograph treatments. Carbon Aperture provided the calmest copy lane and the clearest relationship between a public mineral-black environment and an operator workspace. The thermal study informed metallic contrast. The bright instrument study informed thin leader lines and endpoint markers.

The public surfaces use carbon `#11120f`, paper `#dfdfd0`, ivory `#f1f0e5`, and sulfur `#dbe89c` to indicate attention or selection. The operator surface uses a shallower tonal range, with coral errors, sage success and amber in-flight states alongside text. Instrument Sans supplies display and interface type. IBM Plex Mono handles revision IDs, dates, chart annotations and logs. Both Latin WOFF2 files are self-hosted with their SIL Open Font Licenses. The public display ranges from 49 to 96 px depending on available space. The caption and side-model composition changes at narrow widths and on portrait tablets.

## Scroll storyboard

| Chapter | Scene emphasis | Technical explanation |
| --- | --- | --- |
| Connect | Establish the chassis, then approach the source assembly and trace the first incoming signal. | A chosen branch or exact Git revision establishes what the release will build. |
| Build | Move toward the image assembly as the conceptual plates separate and an active trace reaches the stack. | Docker assembles the image from instructions and build context. The illustrated plates represent a possible arrangement. |
| Deploy | Follow the assembled image to the runtime and raise the health indicator after activation. | The worker starts a container and checks that it is reachable. |
| Observe | Reframe the runtime and its outbound telemetry circuit. | Deployment events, workload samples and available trace context inform monitoring. |
| Understand | Let a restrained incident signal connect the affected build path to the evidence module. | The local Copilot uses authorized evidence, cites an observation, and marks what remains unknown. |
| Recover | Follow the approval circuit back toward the runtime and return to a wider view. | A person approves an eligible rebuild. The worker checks its resulting workload. |

The page uses native scrolling and CSS sticky positioning. Chapter reading positions supply the timeline's measured anchors. One interpolated scalar feeds the renderer, progress and atmosphere. The renderer projects a selected component point into screen coordinates using the current camera and component transform. HTML holds every chapter description, while the projected SVG line and tag duplicate the visual emphasis for sighted readers. Reduced motion, unavailable graphics and disabled JavaScript keep the same chapters and responsive illustrations.

## Rendering and motion

- `living-timeline.ts` maps native scroll position piecewise between measured chapters. The reference point is 42% down each article and aligned to the 58% desktop or 78% compact reading line. DOM dimensions are read when layout changes. Input updates target the same scalar in either direction. A 64 ms exponential time constant smooths the visual response and settles when the difference is less than 0.0006.
- `LivingInfrastructure.tsx` paints progress, switches the visible caption once per stage, and moves the spotlight using compositor transforms. The server-rendered headings remain in document order. A 240 ms caption reveal follows the keyed stage. One slow ambient light layer breathes while visible and has a persistent pause control. Pointer response is reserved for fine pointers. Touch users retain browser scrolling and can inspect the canvas horizontally.
- `InfrastructureScene.tsx` uses the existing renderer's abort, resize, context-loss and visibility lifecycle. The renderer takes fractional stage weights in the Living mode. The weighted camera position, target, lens, assembly offsets, specular response, light and signal variation are deliberate members of the same sequence. There are three draw calls and 11,784 vertices in the current specimen. No model texture fetch or postprocessing pass is required.
- `projectStage` applies the same geometry and camera transform as the draw call. The HTML tag is tethered to a projected visible component by an SVG path. Close desktop views have a masked copy lane. Mobile tags are docked above the machine during chapters, away from their caption. Invalid out-of-frame anchors fade out.
- WebGL waits for visibility and idle time. The old high- and low-quality pixel caps of 1,120,000 and 520,000 remain. Rendering pauses offscreen and in background tabs. Software checks cover context recovery and repeated disposal. A first-paint hero picture and six chapter-specific images keep the experience available if motion is reduced, data saving is requested, WebGL is unavailable, or scripts are disabled.

## Application surfaces

The sidebar, account menu, command search and layout use shared surface and focus tokens. The overview gives numerical metrics a dedicated line and keeps recent activity and actual chart bins inspectable. Project creation, configuration, GitHub connection and environment forms keep their existing action and validation paths. A release's stage line displays recorded worker evidence. The logs pane keeps saved-history, streaming and reconnection states distinct. Monitoring retains its tenant-scoped time ranges and workload samples. Copilot retains confirmed observations, expandable citations, saved questions, follow-up and explicit approval review. Sign-in, registration and account notices use the same typography and static product artwork. The authentication routes avoid the public GPU entry point.

No new runtime dependency, schema migration, queue, service or external provider is required. The legacy renderer's default path and Relay Atlas artwork remain reproducible at `444bfbb`. The new assets regenerate with `node scripts/render-living-posters.cjs`. After isolated workspace and Phase 8 screenshots exist, run `node scripts/prepare-living-showcase.cjs <evidence-directory>` to crop the genuine fixture images. The local production path can be exercised with `node scripts/test-living-public.cjs`, with `CLOUDSCALE_QA_URL` set to the loopback preview.
