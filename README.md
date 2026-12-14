<div align="center">

<img src="assets/logo.svg" alt="SlideVideo" width="64" height="64" />

# SlideVideo

**Interactive, web-native videos for playable docs, walkthroughs and explainers.**

SlideVideo turns live web apps, vector diagrams, code, media clips and slides into videos your readers can search, explore and learn from. Export up to 4K MP4 from the same source.

[![npm version](https://img.shields.io/npm/v/@slidevideo/cli?color=4d7c0f&label=%40slidevideo%2Fcli)](https://www.npmjs.com/package/@slidevideo/cli)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.22.0-brightgreen.svg)](https://nodejs.org/)
[![Website](https://img.shields.io/badge/docs-slidevideo.dev-101820.svg)](https://slidevideo.dev)

[Website](https://slidevideo.dev) · [Examples](https://slidevideo.dev/examples.html) · [Documentation](https://docs.slidevideo.dev/) · [Changelog](CHANGELOG.md) · [llms.txt](https://slidevideo.dev/llms.txt)

<br />

[![Watch the SlideVideo product overview (2:48)](https://slidevideo.dev/media/slidevideo-overview-poster.jpg)](https://slidevideo.dev/#demo)

*Click to watch the 2:48 product overview rendered locally with SlideVideo (`1920x1080`, ElevenLabs narration, live Excalidraw camera walkthrough, word-synced effects).*

</div>

---

## Why SlideVideo?

**The storyboard is the source.** Edit `slidevideo.yaml` to change what happens, what the narrator says and when the camera moves. Keep it alongside your code and review changes in a pull request.

**The interactive player is the experience.** It reads `webvideo.json` so a reader can jump straight to a step, pause to copy a command and follow a link to the reference.

**MP4 is one export.** Render the same walkthrough for a conference screen, a social post or a video platform.

- **Share the exact step.** Link to `?scene=deploy`, search the word-synced transcript or select a word to replay a tricky passage.
- **Keep diagrams sharp.** Zoom into a vector diagram while labels and lines stay crisp. Readers can copy code from the companion panel even when the video is paused.
- **Send less data.** A short card or SVG lesson can take kilobytes. A longer MP4 can easily reach 100+ MB. Four minutes at 4 Mb/s takes about 120 MB. Audio, app captures and embedded clips add to the web bundle size.
- **Update one instruction.** Edit a sentence or a Playwright step and rebuild. SlideVideo reuses unchanged narration from the speech cache.

## What it supports

| Capability | What you can use |
| --- | --- |
| **Sources** | Live apps through Playwright, Excalidraw, Mermaid, SVG, code snippets, MP4 clips, cards, Slidev, Reveal.js, Marp and native PowerPoint on Windows |
| **Interactive web player** | A static site with `webvideo.json`, `<webvideo-player>`, searchable transcripts, chapters, deep links, copyable snippets and companion links |
| **4K MP4 and captions export** | H.264 up to 3840 × 2160 with VTT and SRT captions for narrated videos |
| **Word-locked effects** | Use aligned speech to time highlights, reveals, underlines, spotlights, camera zooms, arrows, stamps and laser pointers |
| **Voices** | Your recordings, Edge TTS, Gemini TTS or ElevenLabs |
| **Coding agents and CI** | A bundled [authoring skill](skills/slidevideo/SKILL.md) and a [GitHub Action](action/README.md) for pull request previews, speech caching and scene diffs |

## Install

Use Node.js 22.22.0 or later and npm on Linux, macOS or Windows.

```sh
npm install --global @slidevideo/cli@latest
slidevideo setup
```

Follow the prompts to set up Chromium and a voice. The starter uses Edge TTS, which sends the script to an online service and needs no API key. You can also [record your own voice](https://docs.slidevideo.dev/preview). A web build with cards, diagrams or app flows can run without FFmpeg. Use `slidevideo setup --media` for clips or soundtracks and `slidevideo setup --mp4` for MP4 export.

## 60-second quickstart

Make a playable guide to `git diff --stat`. In a new directory, generate the starter and preview it with narration.

```sh
mkdir my-guide && cd my-guide
slidevideo init
npm install -D @slidev/cli @slidev/theme-default
slidevideo dev --tts
```

Open the printed URL. Watch the camera zoom in as the narrator explains the green marks. Pause on **insertions** and copy the command from **Code**. Press **Ctrl+C** in the terminal, then build and play the static site.

```sh
slidevideo build
slidevideo play
```

### Start with your own material

Choose one command in a fresh project. Each writes `slidevideo.yaml` beside the input file or in the current directory for a URL or card.

| Starting point | Command |
| --- | --- |
| Live app | `slidevideo init --flow https://example.org/` |
| Playwright flow | `slidevideo init --flow demo.flow.mjs` |
| Architecture diagram | `slidevideo init --diagram system.excalidraw`, `--diagram system.mmd` or `--diagram system.svg` |
| Code walkthrough | `slidevideo init --card "Build the site"`, then add `resources.snippets` to the scene |
| Existing deck | `slidevideo init --deck slides.md` |

For example, save this standalone `slidevideo.yaml` and run `slidevideo build`. A reader can open `?scene=deploy&panel=1&tab=code` to copy the command.

```yaml
version: 1
scenes:
  - id: deploy
    card: { layout: title, title: Build the static site }
    duration_ms: 5000
    resources:
      snippets:
        - { label: Build locally, language: bash, code: npm run build }
      links:
        - { label: npm scripts, url: "https://docs.npmjs.com/cli/commands/npm-run" }
```

### Publish or export

Host the entire `slidevideo-web/` directory. Keep `index.html`, [`webvideo.json`](https://webvideo.dev/schemas/webvideo.v1.json), the player scripts, `assets/` and any `deck/` together. For a bundle hosted at `/guide/`, embed it with the supplied module.

```html
<script type="module" src="/guide/embed.js"></script>
<webvideo-player src="/guide/webvideo.json" title="Deployment guide"></webvideo-player>
```

Readers can also run `npx @webvideo/play ./slidevideo-web` without installing SlideVideo. See [hosting and embedding](https://docs.slidevideo.dev/web) for framework recipes, `--offline` and `--public-url`.

Use `slidevideo build --mp4` or `--format mp4` for a video file. For both outputs, run `slidevideo build --format web,mp4 --run runs/release`. Native Windows PowerPoint decks only support MP4 and select it automatically.

The storyboard’s `viewBox` controls layout in CSS pixels. It defaults to 1920 × 1080. The starter uses 1280 × 720. Export either at 4K with `slidevideo build --mp4 --width 3840 --height 2160 --quality high`. Match the stage aspect ratio to preserve the layout. [MP4 and captions](https://docs.slidevideo.dev/video) · [Soundtracks](skills/slidevideo/references/storyboard.md#soundtracks)

## Coding-agent skill

Run `slidevideo skill --install` to link the bundled skill. Try one of these prompts in Claude Code, Codex or Cursor.

- **Playable docs** — “Turn our install guide into three short chapters. Put each shell command in the Code panel and link to the corresponding reference. Build the web bundle.”
- **Live app tour** — “Use Playwright against our local demo app. Show how to filter orders, save a view and reopen it. Give me a deep link to the save step.”
- **Architecture explainer** — “Trace a request across the Excalidraw or Mermaid diagram in this repo. Zoom in on the queue as the narrator names it and link the retry policy.”
- **Deck** — “Inspect `slides.md`, turn the notes into narration and time the reveals to the spoken words. Build the interactive version and a 4K MP4.”

## Configuration

### Executable paths

Pass `--browser`, `--python`, `--ffmpeg`, or `--ffprobe` for one command, or with `slidevideo setup` to save paths across projects. Per-user config lives in `~/.config/slidevideo/config.json` (Linux/macOS, honoring `XDG_CONFIG_HOME`) or `%LOCALAPPDATA%\SlideVideo\config.json` (Windows), written with mode `600`. Managed tools install under `~/.local/share/slidevideo` (`XDG_DATA_HOME`) or `%LOCALAPPDATA%\SlideVideo`.

### Speech providers & privacy

- **Edge TTS:** Free, no API key, opt-in during `slidevideo setup`. Hard-block it across all commands via `SLIDEVIDEO_ALLOWED_PROVIDERS=elevenlabs` or `"allowed_providers": ["elevenlabs"]` in `config.json`.
- **[ElevenLabs](https://try.elevenlabs.io/prlr87xpf9if) *(affiliate link — supports SlideVideo at no extra cost to you)*:** Configure via `slidevideo setup --provider elevenlabs` or `ELEVENLABS_API_KEY` (and optional `ELEVENLABS_BASE_URL`, e.g. `https://api.eu.residency.elevenlabs.io` for EU residency). Keep `.env` files out of Git with `chmod 600 .env`.
- **Recorded narration**. Use `audio: ./recordings/intro.wav` alongside the segment transcript or choose **Record** in local `slidevideo dev`. [Mix recordings and generated voices](docs/production.md#recorded-narration-and-local-alignment).
- **[Gemini TTS](https://ai.google.dev/gemini-api/docs/speech-generation)**. Run `slidevideo setup --provider gemini-tts` to save a key as `gemini_api_key` in the mode-`600` per-user `config.json`. Alternatively, set `GEMINI_API_KEY` in the environment or a mode-`600` `.env` file in the working directory. The environment takes precedence over `.env`, then saved settings. Use `voice: { provider: gemini-tts, voice: Kore }`. Gemini supplies audio without timestamps. For phrase cues and `follow` annotations, install [local word alignment](docs/production.md#recorded-narration-and-local-alignment).
- **Update checks:** CLI commands check `https://slidevideo.dev/release.json` at most once every 24 hours in the background (never auto-updating). Disable completely with `SLIDEVIDEO_NO_UPDATE_CHECK=1` or `DO_NOT_TRACK=1`.

## Development (from source)

```sh
npm ci --ignore-scripts
npm run build
npm run test:fast
```

For Edge TTS from a source checkout:

```sh
uv venv .venv
uv pip sync --python .venv/bin/python tools/edge-tts/requirements.lock
```

Install the local checkout globally into `~/.local`:

```sh
npm install --global --prefix "$HOME/.local" "$PWD" --ignore-scripts
export PATH="$HOME/.local/bin:$PATH"
```

On Windows PowerShell, use `npm.cmd` and `.venv/Scripts/python.exe`.

## Documentation

- [Documentation](https://docs.slidevideo.dev/) — full CLI, setup, preview, export, and recording reference
- [Storyboard Contract](skills/slidevideo/references/storyboard.md) — YAML fields, cues, camera moves, annotations, flows, and overlays
- [Deck Compatibility](skills/slidevideo/references/decks.md) — Slidev and PowerPoint authoring rules
- [Production & Architecture](docs/production.md) · [Contracts](docs/contracts.md) · [Effects Framework](docs/effects-framework.md)
- [GitHub Action](action/README.md) — CI/CD video builds and PR comments
- [Examples](examples/) — complete decks, diagrams, and storyboards

### Preview the documentation

After building the CLI, run these commands from the repository root.

```sh
npm ci --prefix docs/site --ignore-scripts
npm run dev --prefix docs/site
```

Edit the guides in `docs/site/`. The site generates reference pages from CLI help and `skills/slidevideo/references/` at startup. Run `npm run build --prefix docs/site` to produce the static site in `docs/site/.vitepress/dist/`.

## License

SlideVideo is open source under the [Apache License 2.0](LICENSE) (`Apache-2.0`). All features and exports—including up to 4K MP4 and interactive web bundles—are free and watermark-free for personal, commercial, and CI/CD use. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) for contribution and security policies.
