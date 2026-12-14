# SlideVideo

SlideVideo turns a slide deck into a narrated video. It reads a `slidevideo.yaml` storyboard that specifies narration and when to advance slides, reveal content or play clips.

Install Node.js 22.22.0 or later, then run:

```sh
npm install --global @slidevideo/cli{{tag}}
slidevideo setup
```

Setup prepares shared tools, checks speech providers, and checks host Chromium (for Slidev and web app recording) and native PowerPoint (on Windows). Slidev `.md` decks use `@slidev/cli` (and `@slidev/theme-default` for the default theme) from your deck project (`npm install -D @slidev/cli @slidev/theme-default`), keeping the global CLI install lightweight. Interactive setup keeps Edge TTS opt-in (`[y/N]`), and you can leave any provider for later. ElevenLabs setup accepts hidden API key input and an optional custom API base URL (such as `https://api.eu.residency.elevenlabs.io` for EU residency keys) and saves them in your per-user config for all projects. To hard-block a provider (such as `edge-tts`) across `setup`, `init`, `validate`, `tts`, and `build`, set `SLIDEVIDEO_ALLOWED_PROVIDERS=elevenlabs` or add `"allowed_providers": ["elevenlabs"]` to your per-user `config.json`. Your storyboard selects the deck format, speech provider, and voice.

For [Gemini TTS](https://ai.google.dev/gemini-api/docs/speech-generation), use `voice: { provider: gemini-tts, voice: Kore }`. Run `slidevideo setup --provider gemini-tts` to save a key as `gemini_api_key` in the mode-`600` per-user `config.json`. Alternatively, set `GEMINI_API_KEY` in the environment or a mode-`600` `.env` file in the working directory. The environment takes precedence over `.env`, then saved settings. Gemini supplies audio without timestamps. For phrase cues and `follow` annotations, install [local word alignment](https://github.com/bitbeamer/slidevideo/blob/main/docs/production.md#recorded-narration-and-local-alignment).

To build your first interactive video from an empty folder using the bundled starter deck and free Edge TTS (no API key required), run:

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

Add a `soundtrack` to the storyboard for background music in MP4 and web exports. The CLI caches music in the `soundtrack` subdirectory of the speech cache. Scored web exports use the bundled player with independent music volume and mute controls.

To build an interactive WebVideo bundle with a root `webvideo.json` manifest and `<webvideo-player>` embed, run `slidevideo build` (pass `--output <dir>` to override `./slidevideo-web`, `--public-url <https://...>` to emit absolute OpenGraph / WhatsApp social preview URLs for the generated `poster.jpg`, `--offline` to disable live player updates from `webvideo.dev`, or `--format mp4,web` to produce both `final.mp4` and `<run>/web` in one pass), and play any local or deployed `https://` web bundle with `slidevideo play [path|url]`.

`slidevideo dev [path]` opens the interactive live authoring player for a directory (default `.`) or storyboard file (pass `--tts` to synthesize missing narration on demand, `--port <port>`, or `--host <address>`, default `127.0.0.1`, for remote/LAN preview). Use `slidevideo build --mp4 --quality high` for more detail in the final MP4 at the cost of a larger file (CRF 14, default `standard` CRF 18). A completed MP4 build writes `final.mp4` (plus `final.vtt` and `final.srt` captions for narrated decks) inside a fresh `runs/<timestamp>` directory (or the path passed to `--run`) and caches generated speech in `.slidevideo/speech` (override with `--cache-dir` or disable with `--no-cache`). Pass `--width` and `--height` together and optional `--fps` to select another resolution or frame rate, `--captions <vtt|srt|both|none>` to control subtitle export, and `--watermark` to add an optional subtle `slidevideo.dev` corner watermark (disabled by default).

To draft or edit a storyboard with a coding agent, run `slidevideo skill --install` to link the bundled skill into `~/.agents/skills/slidevideo` and `~/.claude/skills/slidevideo` when Claude Code is detected, or ask the agent to run `slidevideo skill`. To scaffold the bundled starter Slidev deck and storyboard into an empty directory, run `slidevideo init` (pass `--output <dir>` to target another folder); to generate a starter `slidevideo.yaml` from an existing `.md`, `.pptx`, or Playwright flow (`.mjs`/`.js`) input instead, run `slidevideo init --deck <file>`. For non-interactive setup, run `slidevideo setup --install --json` and see `slidevideo setup --help`, `slidevideo init --help`, and `slidevideo skill --help` for provider and project flags. Use `slidevideo inspect --deck <file> --json` to list slide or beat names, click counts, speaker notes, media IDs, and highlight targets before creating `slidevideo.yaml`. The CLI includes the starter deck, the skill, and its storyboard, deck-compatibility, and recording references.

CLI commands check `https://slidevideo.dev/release.json` (falling back to npm) in the background at most once every 24 hours and show cached update notices on later interactive calls. Stable installations use `latest`; existing alpha installations use `alpha`. Notices include an exact-version upgrade command. If you installed with `--prefix`, add the same `--prefix` option to that command so npm updates the copy on your `PATH`. Set `SLIDEVIDEO_NO_UPDATE_CHECK=1` or `DO_NOT_TRACK=1` to disable checks and notices. CI, `--version`, `--help`, `setup --manual`, and read-only `skill` views skip both, and `--json` and `--quiet` suppress notices.

See the [documentation](https://docs.slidevideo.dev/) for host prerequisites and a first build, and the [changelog](CHANGELOG.md) for release notes. Run `slidevideo --help` for the installed command reference.

SlideVideo is open source under the [Apache License 2.0](LICENSE) (`Apache-2.0`). Read the [Imprint](https://slidevideo.dev/impressum.html) on the website for provider contact details.
