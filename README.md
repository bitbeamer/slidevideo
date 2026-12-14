<div align="center">

<img src="assets/logo.svg" alt="SlideVideo" width="64" height="64" />

# SlideVideo

**Turn slides, diagrams, and live web apps into word-synced narrated videos — locally.**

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

Recording walkthroughs into a microphone is slow and goes out of date the moment a UI or number changes. SlideVideo treats video like source code:

- **Edit a line, not a timeline** — change one sentence, slide, diagram, or UI step in plain text and rebuild in seconds with automatic speech caching (`.slidevideo/speech`).
- **Narration synced to content** — reveals, marker highlights, underlines, spotlights, arrows, stamps, laser pointers, and vector-sharp camera pans lock to exact spoken words.
- **Agent ready** — ships with [`SKILL.md`](skills/slidevideo/SKILL.md), [`llms.txt`](https://slidevideo.dev/llms.txt), JSON Schema, and `slidevideo validate` so Claude Code, Codex, and Cursor produce frame-accurate videos on the first pass.
- **100% local & Apache-2.0** — zero cloud uploads, zero watermarks, zero account wall. Internal `.pptx` decks and `localhost` or VPN web apps never leave your machine.

## What it supports

| Category | Supported |
| --- | --- |
| **Presentations** | Slidev (`.md`), Reveal.js (`.html`), Marp (`.md`), native PowerPoint (`.pptx` on Windows desktop) |
| **Diagrams & Apps** | Standalone Excalidraw (`.excalidraw`), Mermaid (`.mmd`), SVG (`.svg`), live Playwright web apps (`flows[]` / `.flow.mjs`), local MP4 clips, deck-free title/section/outro cards |
| **Outputs** | H.264 MP4 up to **4K** (`--width`, `--height`, `--fps`, optional `--watermark`) + synced `.vtt`/`.srt` captions, live authoring server (`slidevideo dev`), standalone static web bundles (`slidevideo build`, or `--format mp4,web` for both in one pass), local & remote bundle playback (`slidevideo play`) |
| **Visual Effects** | Word-locked reveals, marker `highlight`, animated `underline`, `spotlight`, vector-sharp `camera` pan & zoom, `arrow`, `stamp`, `laser`, frame-fixed `overlays`, and declarative `branding` |
| **Voices** | Built-in **Edge TTS** (free, zero API key), **Gemini TTS** or bring-your-own [**ElevenLabs**](https://try.elevenlabs.io/prlr87xpf9if) API key *(affiliate link)* (including EU data residency endpoints and `SLIDEVIDEO_ALLOWED_PROVIDERS` allowlists) |
| **CI / Automation** | Official composite [GitHub Action](action/README.md) with PR draft builds, speech caching, and sticky scene-diff PR comments |

## Install

Requires **Node.js 22.22.0+** and `npm` (Linux, macOS, or Windows):

```sh
npm install --global @slidevideo/cli@latest
slidevideo setup
```

`slidevideo setup` checks Chromium (for Slidev, diagrams, and web apps), desktop PowerPoint (Windows), speech providers (Edge TTS is opt-in; Gemini and ElevenLabs store keys in mode-`600` per-user config), and offers to install missing tools and register the bundled coding-agent skill.

> **Using a coding agent?** Paste this into Claude Code, Codex, or Cursor:
> ```text
> Install and verify SlideVideo by following https://slidevideo.dev/llms.txt
> ```

## 60-second quickstart

Scaffold the bundled starter Slidev deck and storyboard into an empty folder, preview in your browser, and build a playable web video without an API key.

```sh
mkdir my-video && cd my-video
slidevideo init
npm install -D @slidev/cli @slidev/theme-default
slidevideo validate --storyboard slidevideo.yaml
slidevideo dev
slidevideo build
slidevideo play
```

The starter explains `git diff --stat` with a zoom, a word highlight and a copyable command. To start from your own material, choose one of `--deck slides.md`, `--diagram map.svg` (also `.mmd` or `.excalidraw`), `--flow demo.flow.mjs`, `--flow https://example.org/` or `--card "Project overview"` with `slidevideo init`.

`slidevideo build` creates a playable web bundle by default. Use `--mp4` or `--format mp4` for MP4 and `--format web,mp4` or `--format mp4,web` for both. Native PowerPoint decks on Windows default to MP4. Use `slidevideo setup --mp4` to check FFmpeg, libx264 and ffprobe for MP4 export. Use `slidevideo setup --media` for media clips.

Use `viewBox: { width: 1280, height: 800 }` in `slidevideo.yaml` for a 16:10 stage. The default stage is 1920 × 1080 CSS pixels. WebVideo stores these dimensions in `webvideo.json` as `viewport`. MP4 defaults to the stage size at 30 fps. Pass `--width` and `--height` together to change MP4 resolution while preserving the aspect ratio.

Use `slidevideo build --mp4 --quality high` to preserve more fine detail in the final MP4. High quality uses H.264 CRF 14 and typically produces larger files. The default `standard` uses CRF 18.

Add [a local soundtrack or generated score](skills/slidevideo/references/storyboard.md#soundtracks) to MP4 and web builds. The CLI caches music separately from narration under `.slidevideo/speech/soundtrack`. Use `--cache-dir` to change the cache root or `--no-cache` to disable reuse. Scored bundles use the bundled player so viewers can adjust or mute the music independently.

Use `slidevideo dev [path]` while authoring (supports `R` hot-reload, `--tts` to synthesize missing segments on demand, and the Browser Preview Voice toggle for instant zero-key speech preview).

Deployed web bundles without music load player updates from `webvideo.dev/player/v1/` and fall back to `./player.js`. Pass `--offline` to always use the local player, and `--public-url <https://...>` when deploying to a public URL so `index.html` emits absolute OpenGraph and Twitter Card URLs alongside the generated `poster.jpg` thumbnail for WhatsApp, Slack, and social link previews.

Web builds write a [WebVideo v1 manifest](schemas/webvideo.v1.json) at the root of the output directory. Keep `webvideo.json`, `assets/` and any `deck/` together. Play a local directory or a deployed manifest, or [embed the player](docs/production.md#embed-a-looping-presentation).

```sh
slidevideo build
slidevideo play
slidevideo build --format mp4,web --run runs/release
slidevideo play https://org.github.io/my-video/webvideo.json
```

### Example `slidevideo.yaml`

```yaml
version: 1
deck: ./slides.md
voice:
  provider: edge-tts
  voice: en-US-AriaNeural
narration:
  - id: intro
    text: "Welcome to SlideVideo. Edit a sentence in YAML and rebuild in seconds."
scenes:
  - id: opening
    slide: welcome
    actions:
      - { id: say-intro, type: speak, segment: intro }
      - { id: pause-end, type: hold, duration_ms: 800 }
annotations:
  - id: highlight-yaml
    scene: opening
    target: { type: text, text: "slidevideo.yaml" }
    effect: highlight
    follow: { segment: intro, phrase: "YAML", mode: phrase }
```

## Coding-agent skill

Link the bundled authoring skill once so Claude Code, Codex, or Cursor can inspect your deck (`slidevideo inspect --deck slides.md --json`) and draft schema-valid storyboards automatically:

```sh
slidevideo skill --install
```

Then ask your agent:

> *"Inspect `slides.md` and draft `slidevideo.yaml` with calm English narration, phrase-locked highlights, and a 1-second hold after each slide."*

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
