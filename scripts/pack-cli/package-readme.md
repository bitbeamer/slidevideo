# SlideVideo

SlideVideo turns live web apps, vector diagrams, code, media clips and slides into **interactive, web-native videos for playable docs, walkthroughs and explainers**.

The storyboard (`slidevideo.yaml`) is the source. The interactive player reads `webvideo.json` so viewers can search a transcript, jump to a chapter or pause to copy code. MP4 is one export, available up to 4K.

## Build a playable guide

Use Node.js 22.22.0 or later and npm. Set up Chromium and opt into Edge TTS for the narrated starter. Edge sends your script to an online service and needs no API key.

```sh
npm install --global @slidevideo/cli{{tag}}
slidevideo setup
mkdir my-guide && cd my-guide
slidevideo init
npm install -D @slidev/cli @slidev/theme-default
slidevideo dev --tts
```

Open the preview URL. Watch the highlight follow the narration, then pause and copy `git diff --stat` from the companion panel. Stop the preview with **Ctrl+C**.

```sh
slidevideo build
slidevideo play
```

The default build creates `slidevideo-web/` beside the storyboard. Host the whole directory together, including the [`webvideo.json` manifest](https://webvideo.dev/schemas/webvideo.v1.json). If you publish it under `/guide/`, embed it with the included script.

```html
<script type="module" src="/guide/embed.js"></script>
<webvideo-player src="/guide/webvideo.json" title="Read a Git diff"></webvideo-player>
```

To play a downloaded directory without the authoring CLI, run `npx @webvideo/play ./slidevideo-web`. See the [hosting guide](https://docs.slidevideo.dev/web) for HTTPS playback, framework examples and player updates.

## Start from a different source

In a fresh project choose one of the following commands. Add narration, chapter links and any copyable snippets to `slidevideo.yaml`.

- Live app or flow module — `slidevideo init --flow https://example.org/` or `slidevideo init --flow demo.flow.mjs`
- Vector diagram — `slidevideo init --diagram architecture.svg`
- Code walkthrough — `slidevideo init --card "Install the CLI"`
- Deck — `slidevideo init --deck slides.md`

Diagrams also support Mermaid (`.mmd`) and Excalidraw (`.excalidraw`). A web build with these sources can run without FFmpeg. Use `slidevideo setup --media` for clips and soundtracks.

## Export MP4 and captions

Run `slidevideo setup --mp4` to check FFmpeg, libx264 and ffprobe. Use `slidevideo build --mp4` or `--format mp4` for MP4 alone. Native PowerPoint decks on Windows use MP4 automatically and cannot produce a web bundle.

```sh
slidevideo build --format web,mp4 --run runs/guide --width 3840 --height 2160
```

For a 16:9 storyboard this creates `runs/guide/web/` and `runs/guide/final.mp4` with VTT and SRT captions when narrated. The storyboard `viewBox` controls layout in CSS pixels. MP4 defaults to that size at 30 fps. Use matching aspect ratios when changing output dimensions. The web layout stays the same.

## Voices and configuration

Setup prepares shared tools, checks speech providers, and checks host Chromium (for Slidev and web app recording) and native PowerPoint (on Windows). Slidev `.md` decks use `@slidev/cli` (and `@slidev/theme-default` for the default theme) from your deck project (`npm install -D @slidev/cli @slidev/theme-default`), keeping the global CLI install lightweight. Interactive setup keeps Edge TTS opt-in (`[y/N]`), and you can leave any provider for later. ElevenLabs setup accepts hidden API key input and an optional custom API base URL (such as `https://api.eu.residency.elevenlabs.io` for EU residency keys) and saves them in your per-user config for all projects. To hard-block a provider (such as `edge-tts`) across `setup`, `init`, `validate`, `tts`, and `build`, set `SLIDEVIDEO_ALLOWED_PROVIDERS=elevenlabs` or add `"allowed_providers": ["elevenlabs"]` to your per-user `config.json`. Your storyboard selects the deck format, speech provider, and voice.

For [Gemini TTS](https://ai.google.dev/gemini-api/docs/speech-generation), use `voice: { provider: gemini-tts, voice: Kore }`. Run `slidevideo setup --provider gemini-tts` to save a key as `gemini_api_key` in the mode-`600` per-user `config.json`. Alternatively, set `GEMINI_API_KEY` in the environment or a mode-`600` `.env` file in the working directory. The environment takes precedence over `.env`, then saved settings. Gemini supplies audio without timestamps. For phrase cues and `follow` annotations, install [local word alignment](https://github.com/bitbeamer/slidevideo/blob/main/docs/production.md#recorded-narration-and-local-alignment).

Add a `soundtrack` to the storyboard for background music in MP4 and web exports. The CLI caches music in the `soundtrack` subdirectory of the speech cache. Scored web exports use the bundled player with independent music volume and mute controls.

To draft or edit a storyboard with a coding agent, run `slidevideo skill --install` to link the bundled skill into `~/.agents/skills/slidevideo` and `~/.claude/skills/slidevideo` when Claude Code is detected, or ask the agent to run `slidevideo skill`. To scaffold the bundled starter Slidev deck and storyboard into an empty directory, run `slidevideo init` (pass `--output <dir>` to target another folder); to generate a starter `slidevideo.yaml` from an existing `.md`, `.pptx`, or Playwright flow (`.mjs`/`.js`) input instead, run `slidevideo init --deck <file>`. For non-interactive setup, run `slidevideo setup --install --json` and see `slidevideo setup --help`, `slidevideo init --help`, and `slidevideo skill --help` for provider and project flags. Use `slidevideo inspect --deck <file> --json` to list slide or beat names, click counts, speaker notes, media IDs, and highlight targets before creating `slidevideo.yaml`. The CLI includes the starter deck, the skill, and its storyboard, deck-compatibility, and recording references.

CLI commands check `https://slidevideo.dev/release.json` (falling back to npm) in the background at most once every 24 hours and show cached update notices on later interactive calls. Stable installations use `latest`; existing alpha installations use `alpha`. Notices include an exact-version upgrade command. If you installed with `--prefix`, add the same `--prefix` option to that command so npm updates the copy on your `PATH`. Set `SLIDEVIDEO_NO_UPDATE_CHECK=1` or `DO_NOT_TRACK=1` to disable checks and notices. CI, `--version`, `--help`, `setup --manual`, and read-only `skill` views skip both, and `--json` and `--quiet` suppress notices.

See the [documentation](https://docs.slidevideo.dev/) for host prerequisites and a first build, and the [changelog](CHANGELOG.md) for release notes. Run `slidevideo --help` for the installed command reference.

SlideVideo is open source under the [Apache License 2.0](LICENSE) (`Apache-2.0`). Read the [Imprint](https://slidevideo.dev/impressum.html) on the website for provider contact details.
