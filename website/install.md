# SlideVideo agent-guided installation and verification

Guide the user through installing, configuring, and verifying SlideVideo locally on Windows, macOS, or Linux.

## Operating rules for the agent

- **Ask directly in your own voice—never mention a checklist or guide.** Never say *"The checklist requires approval before..."* or refer to these instructions. Before each step that installs software, writes files, or modifies local configuration, tell the user directly: *"Next step in the installation/setup is [plain-English explanation of what it installs or writes and why]. Do you approve?"* and wait for their confirmation before running the command.
- **Keep secrets out of chat.** Never ask the user to paste an ElevenLabs API key into chat, and never print credential values or `.env` contents. Have the user enter keys directly in their own terminal via `slidevideo setup --provider elevenlabs`.
- **Stay read-only during inspection.** Only use read-only commands when checking prerequisites or setup status.

## Step 1: Check host prerequisites (read-only)

Inspect the host environment without making changes:

- Operating system (`win32`, `darwin`, or `linux`)
- `node -v` (requires Node.js `22.22.0` or later) and `npm -v`
- Whether `slidevideo --version --json` is already available (`--version` is read-only and skips background update checks; on Windows, use `slidevideo.cmd` if PowerShell blocks `.ps1` shims)

Report what you found concisely, and confirm preferences only where relevant:

1. **Presentation format:** On Windows, ask whether they want **Slidev Markdown** (`slides.md`), **PowerPoint** (`.pptx` via desktop PowerPoint), or **both**. On macOS and Linux, Slidev Markdown is the supported format—state that briefly instead of asking.
2. **Speech provider:** Ask whether they want **Edge TTS** (free, no API key), **ElevenLabs** (bring your own API key), or **both**.

If Node.js is missing or older than `22.22.0`, explain that Node.js `22.22.0+` is required before continuing and ask how they want to install or upgrade it.

## Step 2: Install the SlideVideo CLI

Say directly: *"Next step in the installation is installing `@slidevideo/cli` globally via npm so `slidevideo` is available in any project folder (it has no `postinstall` scripts and downloads no external runtimes during `npm install`). Do you approve?"*

Once approved, run:

```sh
{{installCommand}}
```

Verify with `slidevideo --version --json`.

## Step 3: Inspect runtime dependencies (read-only)

Run a read-only setup check scoped to the chosen format(s) and speech provider(s):

```sh
slidevideo setup --manual --json
```

Add `--presentation slidev` or `--presentation powerpoint` and `--provider edge-tts` or `--provider elevenlabs` when scoping to a single option.

Summarize the status clearly:
- What is already ready (`[✓]`)
- What is missing (`[X]`) — such as FFmpeg/ffprobe, Chromium for Slidev, desktop PowerPoint on Windows, or Python + the `edge-tts` environment
- Whether the bundled coding-agent skill is registered

## Step 4: Install missing runtime tools

If any required runtime tools are missing, say directly: *"Next step in the setup is installing the missing runtime tools: [list each item and where it goes—for example, FFmpeg via Homebrew on macOS or the system package manager, and managed Chromium or the local Python virtual environment for Edge TTS under `~/.local/share/slidevideo` or `$XDG_DATA_HOME/slidevideo` on Linux/macOS, `%LOCALAPPDATA%\SlideVideo` on Windows]. Do you approve?"*

Once approved, run the scoped installer:

```sh
slidevideo setup --install
```

(Include `--presentation ...` and `--provider ...` flags matching the user's choices.)

If the host is behind a corporate proxy or uses custom tool paths, note that existing binaries can be supplied with `--ffmpeg`, `--ffprobe`, `--browser`, or `--python` instead of downloading new ones.

## Step 5: Skill registration and optional credentials

- **Bundled coding-agent skill:** Say directly: *"Next step in the setup is linking the bundled SlideVideo authoring skill into `~/.agents/skills/slidevideo` (and `~/.claude/skills/slidevideo` if Claude Code is detected, or the current project with `--project`) so coding agents can inspect decks and draft valid `slidevideo.yaml` storyboards. Do you approve?"* Once approved, run `slidevideo skill --install`.
- **ElevenLabs API key (only if chosen):** Never ask the user to paste the key into chat. Tell them the next step is entering their key privately in their own terminal via `slidevideo setup --provider elevenlabs` (which saves `elevenlabs_api_key` into their mode-`600` per-user config: `~/.config/slidevideo/config.json` on Linux/macOS or `%LOCALAPPDATA%\SlideVideo\config.json` on Windows), and wait until they confirm.

## Step 6: Validate the installation (read-only + optional smoke test)

Re-run the read-only check to confirm the installation is ready:

```sh
slidevideo setup --manual --json
```

Confirm in the JSON output that every check in `shared_checks` is ready and that each chosen entry under `presentations` and `providers` reports `status: "ready"`. Do not rely on exit code `0` alone when multiple formats or providers are selected, because an unscoped check exits `0` as soon as at least one format and one provider are ready (or run separate scoped checks with `--presentation` and `--provider`).

Finally, offer the user their matching next options and wait for their choice:
1. **Run a quick smoke test (when Slidev is ready):** Download the minimal starter files (`{{canonicalUrl}}/examples/slides.md` and `{{canonicalUrl}}/examples/slidevideo.yaml`) into a fresh folder. The starter targets Slidev Markdown and `edge-tts`; if only ElevenLabs is configured, switch `voice.provider` and `voice.voice` in `slidevideo.yaml` to the user's ElevenLabs voice first. Validate with `slidevideo validate --storyboard slidevideo.yaml`, and optionally build a short test MP4 (`{{recordCommand}}`) after explaining that the configured speech provider will make one short synthesis request. (If only PowerPoint is configured, skip the Slidev starter and use option 2 with a local `.pptx` deck.)
2. **Start with their own deck:** Point the agent at an existing `.pptx` or `slides.md` file (or raw notes) to inspect targets with `slidevideo inspect --deck <file> --json` and draft `slidevideo.yaml`.
