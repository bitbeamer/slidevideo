# SlideVideo user manual

SlideVideo turns a PowerPoint (`.pptx`) or Slidev (`slides.md`) deck and a `slidevideo.yaml` storyboard into a narrated 1080p MP4. You do not need to hand-write YAML: run `slidevideo init --deck <file>` to scaffold a runnable `slidevideo.yaml` directly from your slides, speaker notes, and reveal clicks, or install the bundled coding-agent skill once and let your agent inspect the deck, author `slidevideo.yaml`, and iterate with you. You can also edit the YAML directly at any time.

## Prerequisites

Install Node.js 22.22.0 or later and npm for the CLI. To export an MP4, install FFmpeg with the `libx264` encoder and ffprobe.

### Presentation format

- **Slidev on Linux, macOS, or Windows.** Install Chromium to record Markdown slides, and install `@slidev/cli` (and `@slidev/theme-default` for the default theme) in your deck project.
- **PowerPoint on Windows.** Use desktop PowerPoint and Windows PowerShell 5.1. Keep the desktop signed in and unlocked. FFmpeg needs the `gdigrab` input to capture the slideshow.

### Speech provider

Connect to the internet to generate new narration. Choose the provider in each project's storyboard. You can prepare both providers during setup.

- **Edge TTS.** Use Python with `venv` or let `uv` create the Python environment. Setup installs the speech packages.
- **ElevenLabs.** Enter an API key during setup. It is saved once for all projects. Python is unnecessary.

## Install

```sh
{{installCommand}}
```

Run `slidevideo --version` to check the installation. See the [release notes for {{version}}](/changelog.html#version-{{version}}). Starter files and schemas match {{version}}; Unreleased notes describe changes pending a later release. CLI commands check `{{canonicalUrl}}/release.json` at most once every 24 hours for newer versions (set `SLIDEVIDEO_NO_UPDATE_CHECK=1` or `DO_NOT_TRACK=1` to disable). On Windows, use `slidevideo.cmd` if PowerShell blocks the launcher.

### Agent-guided installation

You can also ask your coding agent to install and verify SlideVideo interactively:

```text
Install and verify SlideVideo by following {{canonicalUrl}}/llms.txt
```

The agent follows [{{canonicalUrl}}/install.md]({{canonicalUrl}}/install.md), explains each step before making changes, asks if you approve, and verifies readiness with `slidevideo setup --manual --json`.

### Hands-on walkthrough video

Watch a complete 3:19 walkthrough of an agent-guided installation, first video build, review-loop iteration with cached speech, single-prompt localization, and committing to Git: [Watch in the guide](/guide.html#hands-on) · [Download MP4](/media/slidevideo-hands-on.mp4) · [See more examples](/examples.html).

## Setup

```sh
slidevideo setup
```

The checklist shows shared tools, host browser readiness for Slidev and web app recording, native PowerPoint readiness on Windows, both speech providers, and coding-agent skill status before any questions. Setup offers supported missing-tool installations and offers to register the bundled coding-agent skill; Slidev `.md` decks also require `@slidev/cli` (and `@slidev/theme-default` for the default theme) installed in the deck project (`npm install -D @slidev/cli @slidev/theme-default`). You can leave either provider for later. Linux and macOS report native PowerPoint as unavailable. Windows can support both formats in one installation.

`[✓]` means ready, `[X]` means missing or not configured, and `[-]` means unavailable on this host. A deferred provider keeps `[X]` and its missing prerequisites, with a "setup deferred" note. Agent skill status appears in both the initial and updated checklists and does not block setup readiness.

For [ElevenLabs](https://try.elevenlabs.io/prlr87xpf9if) (affiliate link — supports SlideVideo at no extra cost to you), enter your API key at the hidden prompt and optionally set a custom API base URL (such as `https://api.eu.residency.elevenlabs.io` for EU data residency keys; defaults to `https://api.elevenlabs.io`). Setup saves `elevenlabs_api_key` and optional `elevenlabs_base_url` in your mode-`600` per-user config for all projects. The default path is `~/.config/slidevideo/config.json` on Linux and macOS, or `%LOCALAPPDATA%\SlideVideo\config.json` on Windows. Linux and macOS honor `XDG_CONFIG_HOME` when set. In non-interactive environments, set `ELEVENLABS_API_KEY` and optional `ELEVENLABS_BASE_URL` in the environment or a mode-`600` `.env` file, or write `"elevenlabs_api_key"` and `"elevenlabs_base_url"` in that `config.json` file. Interactive setup treats Edge TTS as opt-in (`[y/N]`); to hard-block Edge TTS across `setup`, `init`, `validate`, `tts`, and `build`, set `SLIDEVIDEO_ALLOWED_PROVIDERS=elevenlabs` or add `"allowed_providers": ["elevenlabs"]` to `config.json`. On macOS, setup can install FFmpeg with Homebrew when `brew` is available. Leave the entry blank to defer setup. Existing environment or `.env` credentials remain optional overrides.

To show status and next steps without questions or installation, run:

```sh
slidevideo setup --manual
```

Add `--json` for detailed checks and tool paths. Pass `--install` to run supported missing-tool installers, including in non-interactive shells, and use `--presentation slidev` or `--presentation powerpoint` and `--provider edge-tts` or `--provider elevenlabs` to scope checks and installation. Setup makes no speech-service calls and records no video. It checks API key presence, not service access or voice validity. To list Edge TTS voice names, run `<edge-python> -m edge_tts --list-voices` with the `python` path from `slidevideo setup --manual --json`. For ElevenLabs, copy a voice ID from your ElevenLabs dashboard or query `<base-url>/v1/voices` (default `https://api.elevenlabs.io/v1/voices`) with the `xi-api-key` header.

Setup exits zero with `ready` when shared tools, at least one presentation format, and at least one provider are ready. Otherwise it exits 3 with `missing_dependencies`. An unavailable format, unregistered agent skill, or missing optional provider does not block a ready alternative.

For a custom executable, pass `--browser`, `--python`, `--ffmpeg` or `--ffprobe` and its path to setup. Setup preserves existing paths and credentials.

## Storyboard

Most users either scaffold the bundled starter project with `slidevideo init`, generate a storyboard from an existing deck with `slidevideo init --deck <file>`, or let their coding agent create and update `slidevideo.yaml` rather than writing schema fields by hand.

### First build from an empty folder

To try SlideVideo in under a minute without external assets or paid API keys, scaffold the bundled starter Slidev deck and storyboard (using free Edge TTS):

```sh
mkdir my-video && cd my-video
slidevideo init
npm install -D @slidev/cli @slidev/theme-default
slidevideo validate --storyboard slidevideo.yaml
slidevideo play --storyboard slidevideo.yaml
slidevideo build --storyboard slidevideo.yaml
```

Pass `--output <directory>` to scaffold into another folder, `--provider` and `--voice` to select another voice, or `--force` to overwrite existing starter files.

### Scaffold from an existing deck

If you already have a PowerPoint (`.pptx`) or Slidev (`.md`) deck and want to try SlideVideo without a coding agent or hand-editing YAML, run:

```sh
slidevideo init --deck slides.pptx
```

`init` inspects the deck offline (without calling TTS) and writes a validated `slidevideo.yaml` beside the deck:

- Slides with speaker notes become `speak` actions—`play` estimates their duration and `build` times each slide to the exact synthesized speech.
- Slides without speaker notes get a `3000 ms` hold so every slide stays visible.
- Slides with reveal clicks (`clicks > 0`) interleave `speak` and `reveal` actions when notes contain `[click]` markers, or emit sequential `reveal` actions with brief pauses otherwise.

Pass `--output <file>` to write elsewhere, `--provider` and `--voice` to override the default `edge-tts` / `en-US-AriaNeural` voice (when `allowed_providers` excludes `edge-tts`, omitting `--provider` defaults to the first allowed provider such as `elevenlabs` and requires `--voice <id>`), or `--force` to overwrite an existing file.

### Agent skill

With a coding agent, the agent inspects your deck (`slidevideo inspect --deck slides.md --json` or `slides.pptx`) to discover real slide names, click counts, speaker notes, media IDs, and highlight targets, drafts valid YAML, and validates it before you preview or render.

Run `slidevideo skill --install` to link the bundled skill into `~/.agents/skills/slidevideo`, plus `~/.claude/skills/slidevideo` when Claude Code is detected (add `--project` to link it in the current project folder instead). Then open your presentation folder in your coding agent and ask in plain language, for example:

- "Inspect `slides.pptx` and draft `slidevideo.yaml` with calm English narration and a 2-second hold after each slide."
- "Use `slidevideo skill decks` to build a widescreen Slidev deck from these notes, then draft `slidevideo.yaml`."
- "On slide 4, spotlight the metrics card when the narrator says 'zero-copy' and zoom into the chart for 3 seconds."

### Effects you can ask for

Ask your agent to attach any of these effects to exact spoken words (or scene timestamps) without hand-editing coordinates:

- **Reveals and phrase cues:** Trigger Slidev `v-click` steps, PowerPoint click animations, slide changes, or local video clips on exact spoken phrases.
- **Video-anchored narration and beat-synced demos:** Anchor narration (including phrase-to-frame alignment), reveals, and annotations to specific timestamps of a local MP4 clip or screen recording, with `continuous`, `freeze` (hold on the beat frame until speech finishes), or bounded `fit_video` rate pacing.
- **Standalone MP4 scenes and branding bumpers:** Splice local MP4 clips directly into `scenes[]` (`media:` instead of `slide:`) for intro/outro branding bumpers with audio stings or mid-deck/deck-free screen recordings without embedding videos into `slides.md` or `.pptx`.
- **Playwright live web app flows:** Drive real web applications via declarative `flows[]` or `.mjs`/`.js` flow modules (`flows: [{ id, src }]` + `scenes[].flow` / `beat`)—either standalone or interleaved with Slidev/PowerPoint slides—with automatic cursor/click-ripple visualization, static-hold fast recording, `locale` and `storage_state`/`.env` auth support, and live DOM `element`/`text`/`role` annotations.
- **Marker highlights and underlines:** Paint translucent marker highlights or solid/dashed animated wipe underlines over visible slide text, Slidev elements, PowerPoint shapes, or normalized regions.
- **Spotlights:** Dim the surrounding slide while keeping one or more rounded-rectangle or elliptical areas bright.
- **Camera pan and zoom (vector diagram walkthroughs):** Glide smoothly across slide targets or oversized inline SVG, Mermaid, and Excalidraw diagrams (`type: camera` actions) with vector-sharp browser rendering while keeping attached annotations locked to slide content and image overlays frame-fixed.
- **Laser pointers:** Sweep a glowing pointer with a decaying trail across slide targets or custom waypoints.
- **Stamps and badges:** Place text and vector icons (`check`, `cross`, `warning`, `star`, `info`, `arrow-right`) with optional borders, rotation, and fade or pop motion.
- **Word-following and image overlays:** Highlight visible slide text word-by-word as the narrator speaks (`follow`), or pin fixed PNG/SVG logos and badges onto the exported frame.

For example, you can prompt your agent:

```text
On slide 4, swiftly circle the YAML box with a red laser pointer when the narrator says "YAML storyboard".
```

The agent adds the matching annotation to `slidevideo.yaml` for you:

```yaml
annotations:
  - id: circle-yaml-box
    scene: scene-effects
    target:
      type: path
      points:
        - { x: 0.73, y: 0.29 }
        - { x: 0.85, y: 0.49 }
        - { x: 0.73, y: 0.69 }
        - { x: 0.61, y: 0.49 }
        - { x: 0.73, y: 0.29 }
    effect: laser
    appearance:
      color: "#FF2D2D"
      opacity: 0.95
      radius: 0.008
      glow: 0.024
      trail_ms: 220
      interpolation: smooth
    motion: { type: fade, in_ms: 80, out_ms: 140 }
    follow: { segment: voice-effects, phrase: "YAML storyboard", mode: phrase, linger_ms: 180 }
```

See the [storyboard reference](/references/storyboard.md) and [storyboard schema](/schemas/storyboard.v1.json) if you prefer to edit YAML fields directly.

### Starter storyboard

To try a minimal project manually, save [slidevideo.yaml](/examples/slidevideo.yaml) and its matching [Slidev deck](/examples/slides.md) in the same folder. Paths in the storyboard are relative to the storyboard file, and the deck extension selects Slidev (`.md`), native PowerPoint (`.pptx`), or a Playwright live web app flow (`.mjs`/`.js`).

```yaml
{{storyboard}}
```

## Live web app flows

Record real web applications directly with Playwright—purely in `slidevideo.yaml` via declarative `flows[]` (`url`, optional `locale`, `cursor`, `storage_state` with `chmod 600`, `setup`, and `beats[]` / `steps[]` ops), or by dropping down to a `.flow.mjs` module (`flows: [{ id, src }]`) when you need custom JavaScript logic.

Supported declarative ops: `navigate`, `click` (smooth cursor glide + click ripple), `hover` (smooth cursor glide), `fill`, `type`, `press`, `scroll`, `select`, `wait_for`, and `wait`. Locators accept `selector`, `role` (+ optional `name`), or `text` (+ optional 1-based `occurrence`). Use `optional: true` on `click`/`wait_for` for conditional UI such as cookie banners, and `env: VAR_NAME` on `fill`/`type` to read credentials from `.env` or environment variables without putting secrets in YAML:

```yaml
deck: ./slides.md
flows:
  - id: app
    url: https://app.example.com
    locale: en-US
    cursor: { color: "#2563eb" }
    storage_state: ./auth.json
    setup:
      - { op: click, selector: 'button[aria-label="Reject all"]', optional: true, timeout_ms: 5000 }
      - { op: wait_for, selector: 'button[aria-label="Filter"]' }
    beats:
      - id: dashboard
        notes: Open the dashboard and filter active items
        steps:
          - id: open-filter
            duration_ms: 800
            ops:
              - { op: click, selector: 'button[aria-label="Filter"]' }
scenes:
  - id: intro
    slide: title
    actions:
      - { id: s-intro, type: speak, segment: n-intro }
  - id: live-demo
    flow: app
    beat: dashboard
    actions:
      - { id: s-demo, type: speak, segment: n-demo }
      - { id: r-filter, type: reveal, click: 1, duration_ms: 800 }
```

Reference live DOM targets with CSS `element` selectors, ARIA `role` targets (`{ type: role, role: button, name: "Filter" }`), or visible `text` targets in `annotations[]`. For local apps in CI, add `server: { command: "npm run dev", ready_url: "http://127.0.0.1:3000" }` to start the app automatically and tear it down on exit. For custom JS setup, API seeding, or complex branching, pass `{ id: app, src: ./app.flow.mjs }` in `flows:` instead.

- **Cursor and click ripples:** Enabled by default. Use the `click(target)` helper provided to `run({ page, click })` to smoothly glide the cursor to an element, animate a click ripple, and click it.
- **Fast recording:** Static narration holds on settled pages are automatically compressed during capture and expanded back to exact schedule timing during assembly.
- **Review:** Run `slidevideo play` to preview Playwright flow scenes via fast video-free keyframe + cursor replay, or `slidevideo build` for a full MP4 recording.

## Preview

Review pacing, reveals, Playwright web-app flows, and live annotations in your browser before rendering an MP4:

```sh
slidevideo play --storyboard slidevideo.yaml
```

`slidevideo play` opens a local player with Play/Pause (including clicking directly on the video stage), timeline scrubbing, live active/frozen media timestamp readouts for beat-synced clips, scene jumping, and a **Reload** button (`R`) to apply `slidevideo.yaml` or cached-speech edits without restarting the server. Pass `--port <port>` or `--host <address>` (default `127.0.0.1`; e.g., `--host 0.0.0.0` for LAN/remote preview) to configure the bind address. It automatically loads matching speech timing and cached narration audio (with a Mute/Unmute toggle) from `.slidevideo/speech` beside the storyboard. For uncached segments, preview estimates durations and approximates phrase cues so you can review structure before generating speech.

## Export for Slidev

Ship narrated interactive playback directly inside `slidev` or `slidev build` without encoding an MP4:

```sh
slidevideo export --storyboard slidevideo.yaml
```

`slidevideo export` validates the Slidev deck (and any Playwright `flows[]`), reuses or synthesizes cached speech from `.slidevideo/speech` (override with `--cache-dir` or disable with `--no-cache`), resolves timing, captures deduplicated keyframe screenshots and cursor waypoints for web-app flows, and writes a self-contained static bundle (`bundle.json`, `audio/`, `flows/`, `captions.vtt`, `overlays/`, and optional stamp `fonts/`) into `public/slidevideo/` beside `slides.md` (override with `--output <directory>`, `--width`/`--height`).

Add `addons: ['slidevideo']` to your `slides.md` frontmatter with `slidev-addon-slidevideo` installed. When `public/slidevideo/bundle.json` is present, Slidev displays an opt-in **Narrate** launcher in the corner with Play/Pause, timeline scrubber, scene picker, playback speed, live captions, searchable clickable transcript, Canvas 2D annotations, image overlays, and deck-drift diagnostics while keeping normal Slidev browsing intact.

To export a standalone, ready-to-host static web bundle with an embeddable `<slidevideo-player>` Web Component (`embed.js`) and `<iframe>` snippets in one command, pass `--web` (or `--format web`):

```sh
slidevideo export --web --storyboard slidevideo.yaml --output dist-web
```

## Record

Run these commands in the folder containing your deck and storyboard.

```sh
slidevideo validate --storyboard slidevideo.yaml
{{recordCommand}}
```

Open the printed `final.mp4` path (for example `runs/hello-001/final.mp4`) to review the recording. When `--run` is omitted on `build` or `tts`, SlideVideo creates a fresh `runs/YYYYMMDD-HHmmss` directory automatically; `resolve`, `record`, `assemble`, and `build --resume` require `--run`. `build` exports `1920` by `1080` at `30 fps` by default and automatically caches generated speech in `.slidevideo/speech` beside the storyboard for reuse across runs (override with `--cache-dir` or disable with `--no-cache`). Pass `--width` and `--height` together and optional `--fps` of `15`, `24`, `30`, or `60` to export another resolution or frame rate, such as `--width 1280 --height 720`. Narrated builds also write `final.vtt` and `final.srt` captions in the run directory by default (use `--captions <vtt|srt|both|none>` to change or disable). Pass `--watermark` on `build` or `assemble` to opt in to a subtle `slidevideo.dev` corner watermark (disabled by default). After changing slides, narration, or effects, run `build` again into a fresh run directory; unchanged narration segments reuse cached speech automatically.

## Compatibility

- **Slidev (`.md`):** Supports timed slide changes, `v-click` reveals, local video clips (including full-bleed `<video>` backgrounds behind slide content) with optional trims, playback rates, video-anchored cues, and `continuous` / `freeze` / `fit_video` beat pacing, plus element, visible-text, or normalized-region targets.
- **PowerPoint (`.pptx` on Windows):** Supports finite native slide transitions, click-triggered `MainSequence` animations (including Appear, Fade, Wipe, Split, Fly In, emphasis, exit, motion paths, and automatic pre-click entry), embedded video with optional trims (`trim_start_ms` / `trim_end_ms`), and shape-ID, visible-text, or normalized-region targets. Keep the PowerPoint slideshow visible while recording.
- **Playwright web app flows (`flows[]` / `.mjs` / `.js`):** Runs cross-platform in Chromium, either standalone or mixed with Slidev/PowerPoint slides (`flows: [{ id, src }]` or inline declarative `flows[]` + `scenes[].flow` / `beat`). Supports beat navigation, `reveal` step callbacks, smooth `click()` cursor and ripple overlays, static-hold fast recording, `locale` and `storage_state` (`chmod 600`) / `.env` auth, and live DOM `element`, `role`, visible-`text`, or normalized-region annotation targets.

See the [deck compatibility reference](/references/decks.md) for adapter rules and the [storyboard schema](/schemas/storyboard.v1.json) for the full `version: 1` contract (`annotations: []` is required when no effects are used).

## License

SlideVideo is open source under the Apache License 2.0 (`Apache-2.0`). All features and exports—including up to 4K MP4 and interactive web bundles—are free and watermark-free for personal, commercial, and CI/CD use.
