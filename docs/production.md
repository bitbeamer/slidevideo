# Production reference

SlideVideo builds playable docs, walkthroughs and explainers from `slidevideo.yaml`. Preview changes with `slidevideo dev`, build the interactive site with `slidevideo build` and open it with `slidevideo play`. Export an MP4 when you need a single video file. See the [quickstart](../README.md#60-second-quickstart).

## Authoring preview (`slidevideo dev`)

Run the marker fixture in live authoring mode from the repository root:

```sh
slidevideo dev --storyboard tests/fixtures/slidev/slidevideo-markers.yaml --cache-dir tests/fixtures/slidev/fixtures/speech
```

Open the printed loopback URL. Use the [playback controls](#playback-controls) to review a scene. Press `R` to reload the storyboard after an edit. Use `--port 3031` to keep the same URL across invocations. With `--json`, the CLI prints `status: ready`, the URL, the IDs of any estimated segments (`approximate`), and any phrase cues or annotations using approximate timing (`approximate_cues`) when the server starts. The browser reports playback errors.

Preview needs no run directory. It only requests speech synthesis when you pass `--tts`. By default it reads `.slidevideo/speech` beside the storyboard (override with `--cache-dir` or disable with `--no-cache`). When that cache contains matching speech metadata and verified audio files, the player plays synchronized narration audio with a Mute/Unmute toggle in the toolbar while keeping deck-embedded video muted. Standalone MP4 scenes (`scenes[].media`) stream directly in preview with `audio: source` respecting the Mute/Unmute toggle (including Web Audio gain above `1`) and live active/frozen media timestamp readouts beside the clock. Recorded segments play directly from their files even with `--no-cache`. Uncached TTS segments default to silence. Reuse requires the current text, provider, voice, options and adapter version. For segments without matching cache entries, the player estimates duration at 150 whitespace-delimited words per minute with a one-second minimum and derives character-proportional approximate alignment so phrase cues and `follow` annotations can be previewed and validated for missing or ambiguous phrases before synthesizing speech. Approximate segments and cues are labeled in the CLI output, `--json` payload, and preview status bar so they are never mistaken for synthesized alignment. Recorded production (`resolve` and `build`) requires native or local alignment for word cues and fails with `CUE_ALIGNMENT_REQUIRED` when it is absent.

Use `viewBox: { width: 1280, height: 800 }` in `slidevideo.yaml` for a 16:10 stage. The default stage is 1920 × 1080 CSS pixels. WebVideo stores these dimensions in `webvideo.json` as `viewport`. MP4 defaults to the stage size at 30 fps. Pass `--width` and `--height` together to change MP4 resolution while preserving the aspect ratio. On Windows, the player displays the owned native PowerPoint slideshow and paints highlights over its live image. PowerPoint requires an unlocked desktop and a supported audience-window layout. Native rendering and pause behavior still need verification on Windows. [PowerPoint runtime limits](../tools/powerpoint/README.md)

The explicit registries in `src/adapters/registry.ts` select adapters: Slidev (`.md`), Marp (`.md` with `marp: true` frontmatter, resolving `@marp-team/marp-core` from the workspace), Reveal.js (`.html`/`.htm`), PowerPoint (`.pptx`), and Playwright web app flows (`.mjs`/`.js`). Embedded `<slidevideo-diagram src="..." theme="light|dark">` Web Components work across Slidev, Reveal.js, and Marp decks, and standalone `scenes[].diagram` scenes render `.excalidraw` (via `@excalidraw/utils` `exportToSvg`), `.mmd` (via `mermaid`), and `.svg` files with vector-sharp live `type: camera` pan/zoom and full annotation support across `inspect`, `validate`, `dev`, `build` (`mp4` and `web`), and `play`.

The preview saves a microphone take only when you choose **Accept**. It creates no MP4. Playwright live web-app flow scenes (`flows[]`) play in preview via a fast headless keyframe + animated cursor replay pass (`captureKeyframes`) with best-effort DOM annotation geometry. Use preview to review pacing and placement. `slidevideo build` below produces encoded MP4 output (`--format mp4`), standalone static interactive web bundles (`--web` / `--format web`), or both together (`--format mp4,web`).

## Static interactive web bundles (`build`)

`slidevideo build` creates a playable web bundle by default. Use `--mp4` or `--format mp4` for MP4 and `--format web,mp4` or `--format mp4,web` for both. Native PowerPoint decks on Windows default to MP4. Use `slidevideo setup --mp4` to check FFmpeg, libx264 and ffprobe for MP4 export. Use `slidevideo setup --media` for clips and soundtracks. Web-only projects without these inputs can run without FFmpeg.

The starter explains `git diff --stat` with a zoom, a word highlight and a copyable command. To start from your own material, choose one of `--deck slides.md`, `--diagram map.svg` (also `.mmd` or `.excalidraw`), `--flow demo.flow.mjs`, `--flow https://example.org/` or `--card "Project overview"` with `slidevideo init`.

```sh
slidevideo build --storyboard slidevideo.yaml --output dist-web
```

Pass `--format mp4,web` (optionally with `--run <directory>`) to build both `<run>/final.mp4` and `<run>/web/` in a single command while sharing one speech synthesis pass:

```sh
slidevideo build --format mp4,web --storyboard slidevideo.yaml --run runs/release-001
```

Every static web build writes one unified directory layout regardless of whether the presentation source is Slidev, Reveal.js, Marp, Playwright `flows[]`, `card`, `diagram`, or standalone MP4 (`scenes[].media`) clips:

- `index.html`, `404.html`, `poster.jpg`, `player.js`, and `runtime/` (`init.js`, `annotation-paint.js`, `branding-paint.js`, `browser-stage.js`, `companion-ui.js`, plus `diagram-element.js` and `vendor/` when HTML decks embed `<slidevideo-diagram>`) — the self-mounting interactive web player with OpenGraph / Twitter Card social preview metadata, a `< 280 KB` JPEG `poster.jpg` thumbnail (pass `--public-url <https://...>` on `build` to emit absolute `og:image`, `og:url`, and embed URLs for WhatsApp and social unfurlers), progressive scene lookahead prefetch, hero play overlay, segmented chapter timeline, docked Companion Panel, SVG sanitization, sandboxed `#deck-frame`, and `?url=<https-bundle-url>` viewer support. Deployed bundles without music normally load `https://webvideo.dev/player/v1/player.js` so player UI improvements apply automatically and fall back to `./player.js` offline; pass `--offline` on `build` to use `./player.js` exclusively with zero external requests.
- `embed.js` — zero-dependency `<webvideo-player>` Web Component wrapper supporting query parameters (`?embed=1`, `?autoplay=1`, `?muted=1`, `?scene=<id>`, `?t=<seconds>`, `?rate=<n>`, `?volume=0.5`, `?theme=light|dark`, `?accent=adedd6`, `?captions=0|1`, `?panel=0|1`, `?tab=all|chapters|code|links`) and `postMessage` embed commands (`play`, `pause`, `restart`, `seek`, `setRate`, `setMuted`).
- `deck/` — compiled presentation deck when `slide` scenes are present: Slidev builds as a static relative SPA inside `deck/` with the bundled SlideVideo bridge addon injected, and Reveal.js / Marp bundle bridged `deck/index.html` plus discovered local assets (including cross-origin `postMessage` navigation and DOM target geometry measurement).
- [`webvideo.json`](https://webvideo.dev/schemas/webvideo.v1.json) — versioned manifest (`format: "web"`) with discriminated `scenes` (`html-deck` with `adapter: "slidev" | "reveal" | "marp"`, `webapp-keyframes`, `card`, `diagram`, `media`), `chapters`, resolved `schedule`, audio cues, structured caption cues, overlays, branding, and optional font manifest path.
- `assets/audio/`, `assets/captions.vtt`, `assets/flows/`, `assets/diagrams/`, `assets/media/`, `assets/overlays/`, `assets/branding/`, and `assets/fonts/` — copied self-contained narration, caption, keyframe, SVG diagram, MP4 clip, image, and bundled `.woff2` font assets.

Native Windows PowerPoint (`.pptx`) decks are rejected by static web builds with `EXPORT_CAPABILITY` (use `--format mp4`).

Readers can run `npx @webvideo/play ./slidevideo-web` without the authoring CLI. See the [v1.0 specification](https://webvideo.dev/spec) and [embedding recipes](https://docs.slidevideo.dev/web).

## Playback controls

The browser tab shows the presentation name followed by “· WebVideo”. The play overlay shows the name, duration and available chapter, transcript, code and link controls. The player uses the opening title card, then the branding title, then the opening scene or chapter title.

In `slidevideo dev`, `slidevideo play`, a web bundle or an embed, press `?` for keyboard shortcuts and `Esc` to return to the player. Hover over the timeline or drag it to preview a chapter and timestamp. When a slide image is unavailable, the preview shows text alone.

- Press `T` to toggle the companion. On desktop, drag the divider or focus it and use the arrow keys to resize the panel.
- Press `[` or `]` to step between chapters. Open **Chapters** to browse thumbnails, titles and start times. Select a thumbnail or title to jump to that chapter.
- Open **Transcript** to follow the narration or select a word to hear it again. Scroll independently and choose **Follow narrator** to resume automatic scrolling. Press `/` to search. Transcript searches also include commands and links.
- Choose **Settings** for cinema mode, restart, theme and accent color. On phones, the same menu holds volume and speed. Native PowerPoint preview uses its own playback speed. A presentation with a branding logo also shows it in the desktop toolbar.
- Choose **Fullscreen with companion** (`F`) or **Stage-only fullscreen** (`S`) directly on the toolbar. Embedded players need fullscreen permission from the host page. During playback, move the pointer, tap or press a key to reveal hidden controls.

When browser storage is available, the player remembers speed, volume, captions, companion visibility and appearance on the same origin. It saves the position separately for each presentation. Explicit URL parameters and embed options override saved preferences. A timestamp takes precedence over a chapter. Use `?t=0` to start at the beginning.

### Embed a looping presentation

Host the web bundle at `/demo/` and load its Web Component on your page. The component opens the video’s `index.html` in a frame. You can also import `@webvideo/player` in the host application. Allow the video origin in the host’s `frame-src` policy. A player page hosted with its assets needs no cross-origin asset access. For a manifest without a sibling page, specify a trusted player page with `player-src`. See the [WebVideo v1 specification](../scripts/pack-webvideo/SPEC.md) for deep links, including `?background=transparent`, and `webvideo:*` events.

```html
<script type="module" src="/demo/embed.js"></script>
<webvideo-player src="/demo/webvideo.json" title="Product tour"
  controls="hidden" autoplay muted loop background="transparent" captions="off">
</webvideo-player>
```

For an iframe, set `src` to `/demo/index.html?embed=1&controls=hidden&autoplay=1&muted=1&loop=1&background=transparent&captions=0` and grant autoplay permission with `allow="autoplay"`.

- `controls="hidden"` removes the toolbar, timeline and initial play overlay. The companion starts closed unless you explicitly open it. Click or tap the slides to pause or resume, focus the slides and press Space or Enter, or call `play()` and `pause()` on the component.
- `loop` restarts playback from the beginning when the presentation ends. Add `autoplay muted` to start without sound. The browser may restrict autoplay.
- `background="transparent"` shows the host page through the player background and margins. Slides and videos keep their authored backgrounds.

## Marker highlights

Use `annotations` to add rectangular `highlight` markers, standalone `underline` strokes, or `spotlight` dim masks without changing the deck, targeting normalized regions, Slidev selectors, PowerPoint shape IDs, or visible slide text (`type: text`) with either explicit `at` + `duration_ms` windows or speech-aligned `follow` timing (`mode: words` or `mode: phrase`). On highlights, optional darken blending keeps dark letters legible, and a normalized bottom border adds an accent. On underlines, `style` selects `solid` or `dashed` strokes with normalized `width`, optional `offset` and `padding_x`, and optional `motion: { type: wipe, in_ms, out_ms }`. On spotlights, `appearance` configures surrounding dim `color` and `opacity`, `rounded-rect` or `ellipse` apertures with optional `padding`, `radius`, and `softness`, and optional `motion: { type: fade, in_ms, out_ms }`, unioning simultaneous bright apertures beneath active highlights and underlines. The [marker reference](../skills/slidevideo/references/storyboard.md#marker-highlights), [underline reference](../skills/slidevideo/references/storyboard.md#underline-annotations), and [spotlight reference](../skills/slidevideo/references/storyboard.md#spotlight-annotations) define fields, units, target limitations, and interval rules. Other annotation effects are unsupported.

Discover existing targets, validate a marker storyboard, and produce its video from the repository root:

```sh
slidevideo inspect --deck tests/fixtures/slidev/slides.md --json
slidevideo inspect --storyboard tests/fixtures/slidev/slidevideo-markers.yaml --width 1280 --height 800 --json
slidevideo validate --storyboard tests/fixtures/slidev/slidevideo-markers.yaml --width 1280 --height 800 --json
slidevideo build --mp4 --storyboard tests/fixtures/slidev/slidevideo-markers.yaml --run runs/markers-001 --cache-dir tests/fixtures/slidev/fixtures/speech --width 1280 --height 800 --json
```

Each command requires exit zero and JSON `status: completed`. `inspect --deck` discovers slide targets, click counts, speaker notes (`slides[].notes`), media IDs, and annotation targets before a storyboard exists. Slidev defaults to a 1920 by 1080 viewport unless you pass `--width` and `--height` together. `inspect --storyboard` runs storyboard validation checks and accepts `--width` and `--height` together to override the default 1920 by 1080 viewport. Inspection lists existing Slidev selectors with mounted click counts and first visible click states, plus Slidev speaker notes when present. PowerPoint inspection lists slide dimensions, `Slide.Name` and `slide-<SlideID>` targets, native click-group durations, speaker notes from notes-slide body placeholders, embedded media digests, shape IDs, names, normalized text previews, and unsupported-feature diagnostics. Inspection launches the presentation runtime without recording or generating speech. Actual target availability and geometry are checked during resolved playback. Regions need no target discovery.

Use `slidevideo init --deck <file>` to scaffold a runnable `slidevideo.yaml` directly from `inspect` output (turning speaker notes into `speak` actions, splitting on `[click]` markers when present, adding fallback `hold`s for silent slides, and adding sequential `reveal` actions for click animations) without calling TTS providers. Pass `--output <file>`, `--provider`, `--voice`, and `--force` as needed.

The Slidev marker fixture reuses the ordinary deck and Edge speech, and passing `--width 1280 --height 800` exercises letterboxing. The [native marker fixture](../tests/fixtures/powerpoint/slidevideo-markers.yaml) uses existing shape ID 2 and a region with `--width 1280 --height 720`. Native discovery and production require Windows with desktop PowerPoint. The implementation builds on Linux; its new native annotation execution remains unverified until exercised on Windows.

Adapters collect geometry from actual playback. When a storyboard includes standalone MP4 scenes (`scenes[].media`), `record` captures only the compacted `slide` scenes (or skips presentation capture when no `slide` scenes exist) and `assemble` splices standalone MP4 scenes directly in FFmpeg with normalized letterboxing, `trim`, `freeze` holds, `rate`, and full-frame coordinate geometry. Assembly composites active annotation and fading-overlay frames through the pinned `@napi-rs/canvas` Skia renderer, applies constant top layers such as static logos in FFmpeg, and uses FFmpeg for encoding and the existing audio mix. Rendering speed never changes presentation timestamps. Canvas renders markers and image overlays. Its platform package installs through npm. Raw captures have no annotations. Annotation-only revisions reuse matching speech but require a new run directory.

Normal production leaves timing `not_evaluated` and final review to you. With `--verify-timing`, base-capture calibration must pass. Assembly also streams native-resolution decoded final MP4 frames around each annotation's start and removal, plus interior wipe samples for animated underlines, against the matching unannotated capture in the same output timebase. Low-contrast, sub-2-pixel, or obscured strokes and highlights fail requested proof explicitly, as do intervals that end at video end with no following frame.

Inspect `recording/annotation-geometry.json`, `recording/visual.json`, `assembly/annotations-applied.json` and `assembly/report.json` separately. Verified assembly writes `assembly/annotations-evidence.json` with encoded frame indices, timestamps, an output hash and measurements. Failed composite verification retains `assembly/failed-composite.mp4` without publishing the requested output. These checks are technical evidence, not editorial approval.

## Image overlays

Add `overlays` to the storyboard to place PNG or supported SVG graphics in the final video. Define one overlay for the whole video, or scope it to a scene. Use visibility intervals and fades to control when it appears. The graphic stays fixed in the output frame through slide changes, reveals, and embedded media. [Overlay fields and examples](../skills/slidevideo/references/storyboard.md#image-overlays)

The interactive authoring player (`slidevideo dev`) and built web bundles (`slidevideo build` / `slidevideo play`) render image overlays with their resolved visibility intervals and fades. The assembly report records the resolved overlay plan. Timing verification covers the existing marker and capture checks. It excludes pixels covered by image overlays from the marker comparison.

## Soundtracks

Set [`soundtrack` and `mix`](../skills/slidevideo/references/storyboard.md#soundtracks) in the storyboard and run the usual build. The CLI decodes a local file or generates stereo PCM at 48 kHz from the resolved schedule. MP4 assembly applies the music fades and gain, aligns music with the presentation origin, mixes it with narration and source clips, then limits the result before AAC encoding. The live authoring preview omits music.

Web exports with music use the bundled player automatically. The CLI exports one AAC music track in `assets/audio/` alongside the original narration clips. The browser follows the playhead through pauses, chapter jumps, seeks and speed changes. Select **♫** to adjust music volume or mute only the music. Narration gain and limiting in `mix` apply only to MP4.

Both builds share cached PCM under `soundtrack/` inside the selected speech cache. The score key uses the generator version, seed, duration, scene boundaries and resolved accents. The CLI also caches the encoded web track. An edit that leaves these inputs and the music filters unchanged reuses both files. Use `--no-cache` to disable reuse.

Check `assembly/report.json` for the effective mix, fades and source hash. For generated music, `soundtrack.procedural` records the seed, generator version, resolved accents and SHA-256 of the PCM before fades and gain. Use a fresh run when the track, seed, generator version or mix changes.

## Recorded narration and local alignment

Keep the spoken script in `text`. Add a WAV or MP3 path relative to the storyboard to bypass synthesis for that segment. Omit `voice` entirely when every segment has a recording. To record from scratch, start `slidevideo dev` with the scripted segments and their `speak` actions. In a microphone-capable browser on localhost, choose **Record**, select a segment, then choose **Start recording**. Stop and listen before choosing **Retake**, **Cancel** or **Accept**. Acceptance saves a new WAV under `recordings/` and replaces any segment voice override with an `audio` path. Previous takes remain on disk. Remote previews and builds never request microphone access.

```yaml
voice: { provider: gemini-tts, voice: Charon }
alignment: { provider: auto, engine: whisper, language: en }
narration:
  - id: intro
    text: Welcome to the observatory.
    audio: ./recordings/intro.wav
  - id: eclipse
    text: Watch the moon move across the sun.
```

The default `auto` uses native timestamps first and tries local alignment when they're missing. Use `echogarden` to require local estimates even for timed speech, or `none` to keep native timing alone. Without alignment, sequential playback still works in `auto` and `none`. Required phrase cues and `follow` fail with `CUE_ALIGNMENT_REQUIRED`. Check the segment transcript and language, install the packages below or switch to timed actions.

### Install the optional English model

Run these commands once in a shell or PowerShell. Replace `whisper.cpp-lib-linux-arm64-cpu` with the library for your Node platform. Use `whisper.cpp-lib-linux-x64-cpu` on Linux x64, `whisper.cpp-lib-macos-universal` on macOS, or `whisper.cpp-lib-windows-x64-cpu` or `whisper.cpp-lib-windows-arm64-cpu` on Windows.

```sh
npm install --ignore-scripts --prefix "$HOME/.slidevideo/alignment" echogarden@3.4.0
node "$HOME/.slidevideo/alignment/node_modules/echogarden/dist/cli/CLILauncher.js" install whisper.cpp-base.en whisper-tiktoken-data whisper.cpp-lib-linux-arm64-cpu
```

The second command downloads the [model and runtime packages](https://huggingface.co/echogarden/echogarden-packages/tree/main) into Echogarden's user data directory. Allow about 133 MB for the model download and 142 MiB for the unpacked weights, plus the tokenizer, platform library and npm dependencies. SlideVideo disables automatic downloads and runs the English `base.en` model locally without Python. Audio stays local during alignment. Web exports include playable narration, so check the recordings before publishing.

Run `slidevideo build --format mp4,web` to share one timeline across both outputs. The first run estimates boundaries against the supplied script. Review cues around pauses, where estimates can start early. Forced alignment cannot verify that the speaker read the script correctly. The alignment cache under the speech cache uses the recording hash, transcript, language, adapter, model and settings. Changing these settings reuses matching synthesized audio.

## Speech settings

Set a default `voice` in the storyboard. A narration segment can override it with its own `voice` object.

| Provider | Voice selection | Supported `voice.options` |
| --- | --- | --- |
| `edge-tts` | An Edge voice such as `en-US-AriaNeural`. | `rate` and `volume` as signed percentage strings, such as `+10%`; `pitch` as a signed Hz string, such as `+0Hz`. |
| `elevenlabs` | An ElevenLabs voice ID. | `model_id`, `stability`, `similarity_boost` and `speed`. |
| `gemini-tts` (also `gemini`) | A [Gemini TTS](https://ai.google.dev/gemini-api/docs/speech-generation) voice such as `Kore` or `Puck`. | `model_id` and `style`. |

Run `slidevideo setup --provider gemini-tts` to save a key as `gemini_api_key` in the mode-`600` per-user `config.json`. Alternatively, set `GEMINI_API_KEY` in the environment or a mode-`600` `.env` file in the working directory. The environment takes precedence over `.env`, then saved settings. Gemini supplies audio without timestamps. For phrase cues and `follow` annotations, install [local word alignment](#recorded-narration-and-local-alignment).

ElevenLabs defaults to `eleven_multilingual_v2`. Stability and similarity boost accept numbers from 0 to 1; speed accepts 0.7 to 1.2. Run interactive `slidevideo setup` to save one API key (and an optional custom API base URL such as `https://api.eu.residency.elevenlabs.io` for EU residency keys) in the mode-`600` per-user config for all projects, or in non-interactive environments set `ELEVENLABS_API_KEY` and optional `ELEVENLABS_BASE_URL` in the environment or a mode-`600` `.env` file, or save `"elevenlabs_api_key"` and `"elevenlabs_base_url"` in the `config.json` path reported by `slidevideo setup --manual --json`. Existing `ELEVENLABS_API_KEY` or legacy `ELEVENLABS_KEY` values override the saved key, and `ELEVENLABS_BASE_URL` overrides the saved base URL (defaulting to `https://api.elevenlabs.io`). Keep credential files outside Git and at mode `600`. Copy ElevenLabs voice IDs from the ElevenLabs dashboard or query `<base-url>/v1/voices` with the `xi-api-key` header.

Edge TTS uses the Python environment created during [configuration](../README.md#configuration) (opt-in during interactive `slidevideo setup`). To prevent narration from being sent to disallowed providers (such as `edge-tts`), set `SLIDEVIDEO_ALLOWED_PROVIDERS` (for example `elevenlabs`) in the environment or `.env`, or `"allowed_providers": ["elevenlabs"]` in per-user `config.json`. `SLIDEVIDEO_PYTHON` can select another interpreter with the pinned Edge package installed. Run `<edge-python> -m edge_tts --list-voices` using the `python` path from `slidevideo setup --manual --json` to list Edge voice names. Python is unnecessary for Gemini and ElevenLabs and for reusing matching speech already in a cache.

New cloud synthesis needs network access. Validation and timing resolution do not generate speech. The CLI stores audio together with its transcript alignment in a local content-addressed cache (`.slidevideo/speech` beside `slidevideo.yaml`, keyed by narration text, voice, provider options, adapter, version, and endpoint) during authoring, and copies finalized narration audio into `assets/audio/` inside static web bundles when running `slidevideo build` or `--format mp4,web`. Production rejects inconsistent cache metadata with `CACHE_MISMATCH`; preview excludes it from retained timing without reading audio.

`slidevideo dev [path]` accepts an optional positional local directory (default `.`) or storyboard file for live hot-reload authoring (`R`). By default `dev` reads cached audio from `.slidevideo/speech` without calling TTS providers; pass `--tts` to synthesize missing segments on demand before preview starts, or use the opt-in **Preview voice** (`window.speechSynthesis`) toggle in the browser toolbar.

`slidevideo play [path|url]` plays a built static web bundle locally (defaulting to `./slidevideo-web` or `./web` in `.`, a `<run>` directory from `--format mp4,web`, or a path to `webvideo.json`) or from a deployed `https://` web bundle URL, always serving the CLI's current player UI over the bundle's `assets/` and `deck/` content.

## Staged production

These stages apply to MP4 production. For the interactive player, use the default `slidevideo build`.

Use these stages when you want to review generated narration before recording. Run them from the directory containing your storyboard. After installation and provider configuration, begin with a new or empty run directory. Commands reject a nonempty directory without a run manifest before writing run artifacts. Initialized runs support retries with unchanged inputs.

Validate the storyboard and its references without generating speech:

```sh
slidevideo validate --storyboard slidevideo.yaml --json
```

Generate narration and save audio, measured durations and alignment:

```sh
slidevideo tts --storyboard slidevideo.yaml --run runs/video-001 --json
```

You can listen to the generated audio before continuing. Calculate the playback schedule from that exact audio, clip durations and any phrase cues:

```sh
slidevideo resolve --storyboard slidevideo.yaml --run runs/video-001 --json
```

Record the presentation. This command checks the schedule again, prepares the selected presentation adapter, captures playback and locates its origin for audio placement. During normal production, both Slidev and PowerPoint collapse settled static holds between transitions, click reveals, and video playback into shorter capture dwells and losslessly remap packet timestamps back onto the scheduled timeline; Slidev checks each hold for slide `<script>` blocks, pending page timers or async network/worker/socket sources, `v-motion`, embedded frames, canvas, potentially animated image or SVG formats, active video, DOM mutations, or Web/CSS animations and stays at `1.0x` whenever dynamic activity may be present. Add `--verify-timing` to this command to request visual timing proof with full `1.0x` live capture. It requires existing speech and never generates it implicitly:

```sh
slidevideo record --storyboard slidevideo.yaml --run runs/video-001 --json
```

Combine the recording with narration and selected clip audio:

```sh
slidevideo assemble --run runs/video-001 --json
```

Each command must exit zero and return JSON `status: completed`. Normal recording returns `timing_status: not_evaluated`. When `--verify-timing` is selected, recording requires `timing_status: accepted`. A nonzero exit or `status: failed` is a failure; retain the run's diagnostics. Watch and listen to the final video before accepting its pacing and delivery.

`build --mp4` performs all these stages in one command. Use the staged sequence instead when speech needs review before capture. If you edit inputs after generating speech, start a new run.

### Command options

| Option | Use |
| --- | --- |
| `--deck <file>` | Deck file (`.md`, `.html` or `.pptx`) for `inspect` or `init` before a storyboard exists. Cannot be combined with `--storyboard`. |
| `--flow`, `--diagram`, `--card` | Choose one source for `init`. Use an HTTP(S) URL or `.flow.mjs` module, a vector diagram (`.mmd`, `.excalidraw` or `.svg`), or a card title. |
| `setup --media`, `setup --mp4` | Check FFmpeg and ffprobe for clips or soundtracks. MP4 export also requires libx264. |
| `--provider <edge-tts\|elevenlabs\|gemini-tts>`, `--voice <id>`, `--force` | `init` options to select the default voice (defaults to `edge-tts` / `en-US-AriaNeural`, or the first allowed provider—requiring `--voice <id>` for `elevenlabs` and `gemini-tts`—when `allowed_providers` excludes `edge-tts`) or overwrite an existing `slidevideo.yaml`. |
| `--format`, `--web`, `--mp4`, `--offline` | `slidevideo build` creates a playable web bundle by default. Use `--mp4` or `--format mp4` for MP4 and `--format web,mp4` or `--format mp4,web` for both. Native PowerPoint decks on Windows default to MP4. Web bundles with a soundtrack always use the local `./player.js`. Use `--offline` to disable live player updates for other web bundles. |
| `--width <pixels>`, `--height <pixels>` | Use even dimensions from 640 to 3840 wide and 360 to 2160 high for inspection, validation or MP4 output. Use `viewBox: { width: 1280, height: 800 }` in `slidevideo.yaml` for a 16:10 stage. The default stage is 1920 × 1080 CSS pixels. WebVideo stores these dimensions in `webvideo.json` as `viewport`. MP4 defaults to the stage size at 30 fps. Pass `--width` and `--height` together to change MP4 resolution while preserving the aspect ratio. |
| `--quality <standard\|high>` | Set final H.264 encoding quality on MP4 builds and `assemble`. Standard uses CRF 18 by default. High uses CRF 14 for more detail and usually larger files. A resumed build reuses the completed MP4 only if the requested quality matches or the flag is omitted. |
| `--fps <15\|24\|30\|60>` | Select the output frame rate for `record`, `assemble`, or MP4 `build`. Defaults to `30`. Rejected on commands that do not encode video frames (including `build --web`). |
| `--run <directory>` | Web builds write `<run>/web/` when supplied. MP4 builds and `tts` default to a fresh timestamped run. Supply a run for `resolve`, `record`, `assemble` and `build --mp4 --resume`. |
| `--cache-dir <directory>` | Set the cache root for `tts`, `build`, and `dev`. It defaults to `.slidevideo/speech` beside the storyboard. Builds cache music in the `soundtrack/` subdirectory. On a speech cache miss, `tts`, `build`, and `dev --tts` generate narration. Without `--tts`, `dev` reads retained timing metadata and verified audio without calling TTS providers. |
| `--no-cache` | Disable persistent speech and soundtrack cache reads and writes. You cannot combine this option with `--cache-dir`. With `--no-cache`, `dev --tts` uses a temporary session cache and `build --format mp4,web` still shares freshly generated narration between outputs. |
| `--tts` | Synthesize missing narration segments before starting `dev`. |
| `--host <addr>` | Bind address for `dev` or `play` (default: `127.0.0.1`; use `0.0.0.0` for LAN access). |
| `--port <number>` | Select a port for `dev` or `play`. The default is an available port. |
| `--output <path>` | Choose a new MP4 destination for MP4 `build` or `assemble` (existing files are never replaced), a web bundle output directory for `build --web` (defaults to `slidevideo-web` beside the storyboard), or the destination path for `init` (requires `--force` to overwrite). Cannot be combined with `--format mp4,web` (use `--run` instead). |
| `--captions <vtt\|srt\|both\|none>` | Control speech-aligned WebVTT (`.vtt`) and SubRip (`.srt`) caption export for `resolve`, `assemble`, or an MP4 build. Defaults to `both` on `build` and `assemble` when narration is present (written to `<run>/final.vtt` and `<run>/final.srt`, shifted by `audio_origin_ms`). Passing `--captions` explicitly with an external `--output` writes beside that MP4 without replacing existing files; on `resolve`, writes `timing/captions.<ext>`. |
| `--resume` | Let an MP4 build reuse completed stages with matching inputs, intact outputs and the recorded verification mode. |
| `--verify-timing` | Opt in to decoded timing checks for an MP4 build or `record`. On `assemble`, require the run to have been recorded with this option. |
| `--export <file>` | Export the resolved schedule with `resolve` or an MP4 build. Choose a destination separate from source inputs and protected run artifacts. |
| `--timeout-minutes <minutes>` | Override the stage timeout in minutes, up to 180. By default, recording and assembly deadlines scale with the resolved playback duration and include headroom for preparation and finalization. |
| `--json` | Return a machine-readable result on standard output. |
| `--help` | Show command options. |

## Runs and recovery

Keep generated output under `runs/` or outside the presentation directory. A run binds to the storyboard, deck, rendering assets, timing-verification mode, and recorded video dimensions and frame rate. Staged `assemble` and `build --mp4 --resume` inherit both `verify_timing` and `video` when those flags are omitted. Adding `--verify-timing` cannot upgrade an unverified capture, and changing `--width`, `--height`, or `--fps` cannot rescale an existing capture; start a new run and reuse cached speech automatically from `.slidevideo/speech` (or via `--cache-dir`). Scaling within the same aspect ratio preserves Slidev and PowerPoint layout and frame-fixed `overlays[].box` placement, while changing aspect ratio alters letterboxing for both Slidev and PowerPoint captures. Older recorded runs without a mode retain their verified meaning. Changed inputs require a new run directory. Failed or incomplete recordings with retained files also require a new run, so retries preserve capture evidence.

If assembly published the MP4 before the run finished saving, retry with `build --mp4 --resume` and the same output path. SlideVideo reuses the MP4 only when the run recorded the pending publication and both the video and assembly report match their saved checksums.

Repeat the same `--captions` selection to resume an external caption export. SlideVideo reuses unchanged caption files from this run and creates missing formats. It stops with `OUTPUT_EXISTS` if a file has changed or belongs to another run.

| Diagnostic | What to do |
| --- | --- |
| `NEW_RUN_REQUIRED` | Choose a new or empty directory. Preserve files in a directory without a run manifest. Use `build --mp4 --resume` only for initialized runs with unchanged inputs. |
| `RUN_MISMATCH` | Start a new run for the changed inputs. |
| `RUN_MODE_MISMATCH` | Start a new run with the requested timing-verification mode or output dimensions and frame rate. |
| `CAPTURE_ORIGIN` | Keep the failed capture and startup diagnostics; audio placement could not be established. |
| `RECORD_RETRY_NEW_RUN` | Preserve the failed capture and start a new run. |
| `CUE_ALIGNMENT_REQUIRED` | Inspect the speech alignment and revise the narration or cue explicitly. Do not estimate word timing. |
| `BROWSER_DEPENDENCY` | Run `slidevideo setup` to configure Chromium, or pass `--browser` with its executable path. |
| Browser preparation or capture failure | Read `recording/slidev.log` in the run. On Linux, use the native Chromium executable rather than a launcher that adds browser flags. On macOS, use Chromium installed by `slidevideo setup` or a local Chromium app bundle. |
| `TIMING_ACCEPTANCE` | Inspect `recording/calibration.json` and its reference frames before deciding whether to revise or recapture. |
| `ANNOTATION_FRAME_RANGE` | The interval contains no output frame at the chosen frame rate. Increase its explicit duration or frame rate. |
| `ANNOTATION_RANGE`, `ANNOTATION_STATE`, `ANNOTATION_BOUNDS`, `ANNOTATION_MOTION`, `ANNOTATION_DURATION`, `ANNOTATION_ORDER` | Keep each positive interval inside its scene and one settled slide and reveal state, keep static region underlines within `[0, 1]` slide bounds, keep wipe/fade/ease `in_ms + out_ms` within the interval duration, and keep aligned word intervals strictly advancing in time. |
| `CAMERA_SCALE`, `CAMERA_TARGET`, `CAMERA_BOUNDS`, `CAMERA_STATE`, `CAMERA_RANGE`, `CAMERA_OVERLAP` | Keep `type: camera` `scale <= max_scale`, use supported targets for the scene source (`region`, `element`, `role`, `shape`, `text`, or `{ type: slide }` reset), keep `region` targets within `[0, 1]` bounds, start each camera transition after the slide or reveal settles without crossing a reveal, keep transitions within the active slide visit, and avoid overlapping camera transitions. |
| `ANNOTATION_FOLLOW`, `FOLLOW_TEXT_MISMATCH`, `FOLLOW_TEXT_MISSING`, `FOLLOW_AMBIGUOUS`, `FOLLOW_OCCURRENCE` | Use `target.type: text` for `mode: words`, disambiguate repeated display substrings, or supply `follow.tokens` when slide text differs editorially from the spoken phrase. |
| Annotation target or geometry failure | Inspect the annotation ID, target, actual slide visit and retained geometry. Choose an available supported target. |
| `ANNOTATION_TIMING` | Read `assembly/annotations-evidence.json` and the retained failed composite. A renderer log does not establish final-frame visibility. |
| `EXPORT_TARGET` | Choose an export destination that does not alias a protected input or run artifact. |
| `OUTPUT_EXISTS` | For an unbound run, choose a new output filename and retry assembly with the retained capture. If assembly already reserved a destination, retain that binding and start a new run for another path. |
| `OUTPUT_LOCKED` | An unbound run can retry with another destination. Otherwise check whether another assembly is using the destination. Remove an abandoned lock only after confirming its process has stopped. |
| `STAGE_TIMEOUT` | Check the reported stage, effective timeout and planned playback duration. Increase `--timeout-minutes` if a large recording or encode needs more time, or inspect the run diagnostics if a tool stalled. |

A run uses a `.lock` directory. Slidev recording stages browser downloads and streamed WebM chunks in `recording/.downloads` inside the run directory rather than OS `/tmp`, remuxes the completed stream into `recording/native.webm`, and removes `recording/.downloads` during cleanup while retaining failed captures and logs. Assembly separately reserves its destination with `<output>.lock` and encodes into a temporary directory beside the output. Abrupt termination can leave those directories behind. Confirm the owning invocation has stopped before removing abandoned locks or temporary output. Publication uses a hard link, so the destination filesystem must support hard links.

## Slidev compatibility

SlideVideo starts the deck project's `@slidev/cli` (failing with `SLIDEV_MISSING` and `npm install -D @slidev/cli @slidev/theme-default` if absent, or `SLIDEV_INCOMPATIBLE` if the programmatic API is unavailable) and adds its playback addon. The default theme (`@slidev/theme-default`) resolves from the presentation project first (falling back to the CLI's dev dependencies in a local checkout). Explicit custom themes and disabled themes retain their authored selection. It preserves the deck's theme, addons and authored visual effects. The storyboard controls slide selection, numeric click steps and declared media playback. Rendering a feature and automating its interaction are separate capabilities.

- Markdown extension matching is case-insensitive, so `.md` and `.MD` select the same adapter. Use slide frontmatter `name` for storyboard targets. `routeAlias` alone is not a storyboard target. Without a name, the adapter uses `slide-N`.
- Click actions set Slidev's native click count. Features driven by that count, including code highlighting and Magic Move, have a compatible control mechanism, but have not all received production verification. Schedule each intermediate click you want to show. Reveals must advance until the next slide action resets click progression.
- Declare reveal and transition durations in the storyboard. These reserve time; they do not change the effect's CSS duration. A hold leaves animations running.
- Inspection and playback use Slidev's loader to expand nested `src` imports and selected ranges, apply frontmatter overrides and exclude hidden or disabled slides. Names must be unique across the expanded deck. Unnamed targets use `slide-N` in that expanded order. Imported Markdown and its referenced local assets are included in run fingerprints. Loading errors retain the source filename and line.
- Managed media discovery requires literal lowercase `<video>` or `<audio>` tags with IDs. Component wrappers such as `<SlidevVideo>` are not discovered as storyboard targets. Preparation compares the browser's resolved source with the declared local file. Audio-only playback remains unverified. Verified recording requires source video-frame timing evidence; normal recording skips that evidence check.
- The storyboard cannot schedule arbitrary typing, hovering, dragging, drawing or component-button presses. Static content can render without those interactions. Monaco autorun may execute during preparation.
- Preparation visits slides to check readiness and reveal bounds. With `--verify-timing`, it also rehearses visual actions to collect reference states before recording. It resets navigation and managed media, but does not reset arbitrary component state, timers or side effects. There is no general readiness check for every asynchronous component or remote embed.
- Final audio consists of narration and explicitly scheduled source-clip audio. Arbitrary browser sound, WebAudio and iframe audio are omitted. Microphone and camera are disabled.

Native content such as layouts, images, code, math and diagrams may render normally, but the shared production example does not establish compatibility with every Slidev feature. Continuous animation or changing remote content can also prevent repeatable visual reference comparisons.

## PowerPoint compatibility

Native `.pptx` production runs locally on Windows through installed desktop PowerPoint. Linux and macOS return an unsupported-platform diagnostic. Slidev production uses the same package and does not discover or start PowerPoint. Legacy `.ppt`, PowerPoint on macOS, remote workers and conversion through other renderers are outside this adapter.

The exercised host uses Windows 11 Pro build 26300, desktop PowerPoint 16.0 build 16.0.20527.20196 and FFmpeg 9.0.2. Other Windows and PowerPoint versions have not received runtime verification. Windows PowerShell and its built-in .NET APIs supply automation; no Office automation package is installed through npm. FFmpeg must provide Windows `gdigrab` window capture.

Keep the Windows desktop logged in, unlocked and available for the native slideshow. Capture runs in real time and requires visible native rendering. Do not minimize, move or resize the slideshow during production. A Windows service or disconnected desktop session is not a supported capture environment.

The adapter opens a private deck copy. It plays the native presentation and captures a uniquely identified audience window. A solid marker measures the audience rectangle before recording; the same crop applies to capture and optional reference images. The source deck remains unchanged. Native export was evaluated on the host, but scheduled live playback supplies the observations required by the existing capture-origin contract.

The native slideshow window sizes dynamically to the available interactive monitor bounds (`rcWork` in windowed mode, or borderless fullscreen on `record` when windowed chrome would exceed the desktop work area) so the measured audience area matches the requested content resolution whenever the host display permits, and uniformly scales with centered letterboxing when the requested `--width` and `--height` differ from the deck aspect ratio or exceed the display. `recording/geometry.json` records the window mode, source audience geometry, scaled output content rectangle, and scale factors.

Use authored PowerPoint slide names as storyboard targets. Name a managed video shape with the storyboard media ID. The actual embedded video bytes must match the declared source file, because that file supplies audio during assembly. The [PowerPoint authoring helper](../tests/fixtures/powerpoint/author.ps1) shows those names and embeds the tracked fixture clip.

The native capability set covers slide cuts and finite native slide transitions, finite `MainSequence` animations (including `Appear`, `Fade`, `Wipe`, `Split`, `Fly In`, emphasis, exit, motion paths, and automatic pre-click slide-entry effects), static `.svg` media parts, stationary cropped pictures and grouped shapes, and local embedded video at rate 1 with optional storyboard `trim_start_ms` and `trim_end_ms`. Storyboard `slide` and `reveal` durations must accommodate the authored native transition, slide-entry, and click-group durations; the adapter does not rewrite native animations to make them fit. Timed `AdvanceOnTime`, hidden slides, interactive trigger sequences, unbounded repeats, playback rates other than `1`, native video trims, autoplay or looping media, video rotation or flipping, linked or online media, animated GIF/3D model assets, ActiveX, and OLE content fail explicitly. Static content uses PowerPoint's renderer, subject to installed fonts and native media codecs.

Capture contains muted presentation visuals. The shared assembler mixes existing narration and the storyboard's selected source audio and volume. Microphone and system audio are not part of native capture. Normal delivery returns timing `not_evaluated`; it does not imply accepted synchronization. Optional `--verify-timing` uses the same marker, decoded-cue, uncertainty and acceptance rules as Slidev. A failed proof remains failed and retains its evidence.

Cleanup closes the run's own slideshow, deck copy and recorder. PowerPoint can share a process with user documents, so COM activation alone does not authorize killing its process. The adapter preserves foreign presentations and reports uncertain cleanup instead of terminating them. Failed captures, event observations, geometry and other available diagnostics stay in the run. Use a new run directory for another capture attempt.

## Playwright live web app flows

Record a live web application either purely in `slidevideo.yaml` using inline declarative `flows[]` entries, or via a `.mjs`/`.js` flow module escape hatch (`flows: [{ id, src }]`), standalone or interleaved with Slidev/PowerPoint slides and standalone MP4 scenes via `{ id, flow, beat, actions }`:

- **Declarative YAML flows (`flows[]` with `url` and `beats`):** Declare `url`, optional `locale`, `cursor` (`true` by default, `false` to hide, or `{ color }` for click ripples), `storage_state` (mode-`600` cookies/localStorage JSON relative to the storyboard), `server` (`{ command, cwd?, ready_url?, timeout_ms?, inputs? }` for managed local dev servers, where `inputs` lists source files or directories relative to `cwd` to include in the run fingerprint for `--resume` invalidation), `setup` (pre-recording ops), and `beats[]` (`{ id, notes?, duration_ms?, ops?, steps?: [{ id?, duration_ms?, ops }] }`). Supported ops are `navigate`, `click` (smooth cursor glide + ripple), `hover` (smooth cursor glide), `fill`, `type`, `press`, `scroll`, `select`, `wait_for`, and `wait`, with `selector`, `role` (+ optional `name`), or `text` (+ optional 1-based `occurrence`) locators, `optional: true` (suppressing timeouts only for conditional UI such as cookie banners), and `env` on `fill`/`type` to read credentials from `.env`/environment without placing secrets in YAML.
- **Module escape hatch (`.flow.mjs` / `.js`):** Export a default object with `url`, optional `locale`, `cursor`, `storage_state`, `server`, `setup({ page, context, env, baseUrl, click, hover })`, and `beats` (`{ id, notes?, duration_ms?, run?, steps? }`) when custom JavaScript logic or API seeding is needed.
- Each beat `id` maps to a storyboard `slide` target (or `beat` on a `flow` scene), each `steps[]` entry maps to a 1-based `reveal` click step, and `notes` feed `slidevideo inspect` and `slidevideo init`.
- When `flows` are mixed with `deck` slides or `scenes[].media`, `record` captures the deck and each declared flow independently, and `assemble` splices all scenes in order with remapped DOM annotation geometry before compositing and mixing narration audio.
- Recording uses Chromium's CDP `Page.startScreencast` piped into SlideVideo's configured system `ffmpeg` (avoiding Playwright's bundled `ffmpeg` download), survives full-page navigations and cross-origin redirects, starts right at calibration after `setup` and the initial beat finish, clamps capture time during slow async beat/step overruns so narration stays synchronized, supports an optional managed local dev server (`server: { command, cwd?, ready_url?, timeout_ms?, inputs? }`) that rejects already-occupied `ready_url` ports before spawning and guarantees process-tree teardown in `cleanup()`, and emits opening calibration markers for `estimateOrigin` audio alignment.
- Annotations (`highlight`, `underline`, `spotlight`, `laser`, `stamp`, `arrow`) and stateful `type: camera` actions support `region`, `point`, `path`, `connector`, live CSS `element`, ARIA `role` (`{ type: role, role, name?, exact?, occurrence? }`), visible DOM `text` targets measured directly during playback, and `{ type: slide }` camera resets.
- Read login credentials from `env` (loaded from `.env` or the shell) or use a mode-`600` `storage_state` file outside Git; never hardcode secrets in `slidevideo.yaml` or flow modules. `--verify-timing` is not yet supported for web app flows.

## Timing evidence

Normal production delivers the MP4 for user review without claiming verified synchronization. It keeps input validation, matching speech and alignment, schedule resolution, asset readiness, playback failures, encoding and output-property checks. It skips reference rehearsal, per-cue decoded matching, successful evidence PNGs, a separate full raw/final decoding pass and automatic agent viewing or listening.

A short opening marker sequence still establishes an estimated capture origin for trimming and narration placement. Only the startup interval is analyzed. This does not prove drift or cue accuracy and does not receive a 100 ms acceptance claim. The result is `not_evaluated`, not a failed or accepted calibration.

`--verify-timing` enables six-marker calibration, reference rehearsal, every scheduled content check and final full decoding. A failed verified run remains failed; it never falls back to normal success. Transitions need distinguishable states and must settle within their declared duration plus 100 ms. The analyzer measures onset separately from settling and retains uncertainty and coverage gaps. These checks concern the native capture, not every output frame or audible phrase boundary.

Slidev preparation shares identical reference PNGs through content-addressed files. PowerPoint retains its native reference readbacks and scaled images. The analyzer caches decoded references and merges overlapping cue windows without dropping cue checks. Successful checks point to the retained raw capture through `evidence`, `capture_ms` and `frame_index`; they do not create separate evidence PNGs. Keep the raw capture with the JSON report to inspect those frames. Partial calibration reports retain completed checks and pending IDs if analysis stops.

Useful artifacts include `manifest.json`, `recording/events.json`, `recording/calibration.json`, `recording/visual.json` and `assembly/report.json`. Verified runs additionally retain `recording/references.json` and shared reference images. Failed attempts and their available diagnostics remain in their run. User review follows delivery in either mode.

## GitHub Actions CI

The [GitHub Action](../action/README.md) builds a web preview by default and exposes `web_dir` and `webvideo_json`. Select `format: web,mp4` to include an MP4 and captions for narrated videos.
