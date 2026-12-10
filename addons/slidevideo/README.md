# SlideVideo addon

This Slidev addon executes the slide, reveal and media actions resolved by the SlideVideo CLI for recording and local browser preview.

## Use with a deck

The SlideVideo CLI loads its bundled addon automatically during capture and storyboard preview. The [Slidev fixture](../../tests/fixtures/slidev/slides.md) shows its slide, reveal, and media controls. The package name is `slidev-addon-slidevideo`.

To ship narrated interactive playback directly inside `slidev` or `slidev build` (without recording an MP4):

1. Export the static narration bundle into `public/slidevideo/` beside your `slides.md`:
   ```sh
   slidevideo export --storyboard slidevideo.yaml
   ```
2. Add `addons: ['slidevideo']` to your `slides.md` frontmatter (with `slidev-addon-slidevideo` installed in the deck project, or packed via `npm run pack:addon -- <version> <out-dir>`). If you export to a custom directory under `public/` (e.g. `--output public/narration`), also set `slidevideo: { bundle: 'narration/bundle.json' }` in the top frontmatter.

When `slidevideo/bundle.json` is present, the addon displays an opt-in **Narrate** launcher in the bottom-right corner while keeping normal Slidev browsing, text selection, copyable code blocks, and links intact. Clicking **Narrate** opens the synced player bar (Play/Pause, timeline scrubber with scene ticks, scene picker, playback speed, live captions, searchable clickable transcript, Canvas 2D annotations, image overlays, video-free keyframe + animated cursor replay for Playwright web-app flow scenes, and deck/bundle drift diagnostics). If no bundle is present, the addon stays completely inert.

Use slide frontmatter `name` values for storyboard targets. Give each declared video a matching HTML element ID. Ordinary `v-click` reveals use Slidev click indices. Custom effects and media targets require support from the presentation adapter.

Run the existing `slidevideo` commands from the [repository README](../../README.md). The CLI prepares the deck, operates the recorder and starts automated playback. Normal presentations without an exported bundle do not activate the addon's controls.

## Implementation

`global-top.vue` contains navigation, per-element media monitors and the calibration overlay. Playback uses the resolved schedule and a monotonic clock. It mutes presentation audio because assembly mixes narration and selected source audio separately.

`geometry.ts` discovers existing selectors and measures requested `region`, `element`, and `text` targets only in the active audience slide during `inspect --deck`, `inspect --storyboard`, preview, and capture. For `type: text` targets, it normalizes visible slide or container text across block boundaries and inline elements, resolves exact occurrences and optional UTF-16 `slice` ranges into a DOM `Range`, and merges `Range.getClientRects()` boxes on the same visual line while keeping wrapped lines as separate `fragments`. It keys each observation by target `key`, `scene`, `slide`, `visit`, `click`, and merged active window, reporting the slide-content rectangle and normalized `fragments` bounds. Geometry is sampled at each merged interval boundary and each animation frame while active. Unsupported or moving targets fail with affected annotation IDs and target context. Preparation, reset, and teardown stop the collector. During production, shared assembly composites annotations after capture. Calibration markers cover the full captured viewport, including letterboxing, without intercepting recording controls.

`preview.ts` uses the same resolved actions, preparation, navigation, and annotation geometry without starting the recorder, calibration markers, or reference-image rehearsal. Its live `<canvas>` overlay planes draw active annotations at each frame's `timeMs` through the shared Canvas 2D painter in `annotation-paint.ts`. It renders highlight fills, bottom borders, solid or dashed underlines, left-to-right wipe motion, padding, clipping, opacity, and `source-over` or `darken` blend modes, and reports fully clipped underlines as playback errors. Preview keeps embedded media muted while the outer player handles cached narration audio. Seek reconstructs the active slide, reveal click, embedded video position, and active annotations at the target timestamp. Pause suspends the schedule clock, active media, and browser animation timelines. Play resumes them. Restart prepares the original schedule again. Direct slide navigation is disabled while the player owns playback.

The preview iframe accepts `slidevideo-preview` messages with `hello`, `play`, `pause`, `restart`, or `seek` actions from its configured parent origin and window. It reports `slidevideo-preview-state` messages with status, elapsed milliseconds and duration, plus an error message on failure. This is an interactive review path, not recorded timing evidence.

The Slidev adapter owns browser control, target validation and capture cleanup. Its child server uses Slidev 53.1.0's exported server APIs to add the bundled addon to the resolved roots while preserving the deck's theme and other addons. It serves the original deck and recognizes existing addon registrations by canonical directory. During capture, the browser streams one-second `MediaRecorder` WebM chunks through the child server into `recording/.downloads` inside the run directory, and FFmpeg remuxes the stream into `recording/native.webm` without buffering the whole recording in tab memory or OS `/tmp`. The addon imports the compiled contracts and preview paint module from `dist/`. Normal production decodes a short opening sequence only to estimate the capture origin. `--verify-timing` additionally rehearses reference states, checks decoded cue timing and retains raw-frame evidence. The user reviews the delivered MP4 in either mode.
