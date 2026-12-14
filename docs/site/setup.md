# Install and configure

Install Node.js 22.22.0 or later with npm. Use the same command to install SlideVideo or update to the latest release.

```sh
npm install --global @slidevideo/cli@latest
slidevideo --version
slidevideo setup
```

Setup checks your machine and offers supported installations. Choose the tools for your project. You can defer other providers and the coding-agent skill.

| Workflow | Requirements |
| --- | --- |
| Interactive web video | Chromium and the dependencies for your chosen sources |
| Clips or a soundtrack | FFmpeg and ffprobe |
| MP4 export | FFmpeg with libx264 and ffprobe |
| Slidev | Chromium, plus `@slidev/cli` and your theme in the project |
| Native PowerPoint | Windows, desktop PowerPoint, Windows PowerShell 5.1, an unlocked desktop and FFmpeg with gdigrab |
| Browser walkthrough | Chromium and access to the app |
| Generated speech | [A configured provider](./narration.md) |

## Check readiness

```sh
slidevideo setup --manual
slidevideo setup --manual --json
```

These checks make no installations or speech requests. A check mark means ready, an X means missing or deferred and a dash means unavailable on this host. Setup reports `ready` when shared tools, one presentation format and one speech provider are ready. Exit code 3 means missing dependencies. A configured key can still fail when you first generate audio.

Use `slidevideo setup --mp4` to check FFmpeg, libx264 and ffprobe for MP4 export. Use `slidevideo setup --media` for media clips or soundtracks. Use `--presentation slidev` or `--presentation powerpoint` to narrow the checks. Pass `--install` for supported unattended installations. See [setup options](./reference/cli.md#setup).

## Set paths and credentials

Pass `--browser`, `--python`, `--ffmpeg` or `--ffprobe` with an executable path to setup to save it. Pass a path to an individual build to override it for that run.

Setup stores settings in `~/.config/slidevideo/config.json` on Linux and macOS (or under `XDG_CONFIG_HOME`) and `%LOCALAPPDATA%\SlideVideo\config.json` on Windows. Environment variables override the working directory’s `.env` file, which overrides saved credentials. Keep credential files private with mode `600` and out of Git.

To restrict speech generation, set `SLIDEVIDEO_ALLOWED_PROVIDERS` to a provider such as `elevenlabs`, or set `"allowed_providers": ["elevenlabs"]` in the configuration file.
