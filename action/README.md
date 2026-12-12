# SlideVideo GitHub Action

Build, validate, preview, and publish narrated SlideVideo productions directly in GitHub Actions.

This composite action installs `@slidevideo/cli`, prepares Chromium and speech prerequisites via `slidevideo setup --install`, caches runtime tools and `.slidevideo/speech` across runs, detects changed storyboards in pull requests, posts a sticky PR preview and scene-diff comment, and exposes `mp4_path`, `vtt_path`, `srt_path`, `run_dir`, and `report_json` outputs for downstream publishing.

> **Codec & licensing note:** This is a composite GitHub Action that uses the runner's pre-installed or OS package-manager `ffmpeg` (`apt-get` / `brew`) rather than a Docker image or bundled `ffmpeg`/`libx264` binaries.

## Quick start: PR preview + main publish

```yaml
name: SlideVideo

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  video:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm

      # Slidev / Marp / diagram decks resolve their own project packages
      # (such as @slidev/cli and @slidev/theme-default) from node_modules.
      - name: Install deck dependencies
        run: npm ci

      - name: Build narrated video
        id: video
        uses: bitbeamer/slidevideo/action@main
        with:
          elevenlabs-api-key: ${{ secrets.ELEVENLABS_API_KEY }}

      - name: Publish on merge to main
        if: github.event_name == 'push' && steps.video.outputs.status == 'completed'
        run: |
          echo "MP4:  ${{ steps.video.outputs.mp4_path }}"
          echo "VTT:  ${{ steps.video.outputs.vtt_path }}"
          echo "SRT:  ${{ steps.video.outputs.srt_path }}"
          echo "JSON: ${{ steps.video.outputs.report_json }}"
          # Example: aws s3 cp "${{ steps.video.outputs.mp4_path }}" s3://my-bucket/videos/
```

On pull requests:
- Changed `slidevideo.yaml` storyboards (and decks/assets referenced by them) are detected automatically when `storyboard` is omitted.
- Draft builds default to `1280x720` (`pr-draft: 'true'`) for faster CI feedback.
- MP4, VTT, SRT, and `report.json` are uploaded as workflow artifacts.
- A single sticky PR comment is created or updated with validation/timing status, duration, delta vs. baseline, and a collapsible per-scene breakdown.

## Fast PR validation only

To validate storyboards and decks on every PR without rendering video:

```yaml
- uses: bitbeamer/slidevideo/action@main
  with:
    mode: validate
    storyboard: docs/demo/slidevideo.yaml
```

## Inputs

| Input | Default | Description |
| --- | --- | --- |
| `mode` | `build` | `build` or `validate`. |
| `format` | `mp4` | Output format(s) when `mode` is `build`: `mp4`, `web`, or `mp4,web`. |
| `storyboard` | `""` | Storyboard path (or comma/newline-separated list). Omit on PRs to auto-detect changed storyboards. |
| `pr-draft` | `"true"` | Build `pull_request` previews at `1280x720` when `width`/`height` are unset. |
| `width` / `height` | `""` | Even output dimensions (e.g. `1920` and `1080`). |
| `fps` | `""` | Frame rate (`15`, `24`, `30`, or `60`). |
| `captions` | `both` | Caption export: `vtt`, `srt`, `both`, or `none`. |
| `verify-timing` | `"false"` | Pass `--verify-timing` to `slidevideo build`. |
| `cache-dir` | `""` | Shared speech cache directory (defaults to `.slidevideo/speech` beside each storyboard). |
| `cache-speech` | `"true"` | Restore and save `.slidevideo/speech` and CI scene baselines via `actions/cache`. |
| `cache-tools` | `"true"` | Restore and save Chromium and Edge TTS caches via `actions/cache`. |
| `provider` | `auto` | `auto` (`elevenlabs` if key set, else `edge-tts`), `edge-tts`, or `elevenlabs`. |
| `elevenlabs-api-key` | `""` | ElevenLabs API key secret (masked; never logged or uploaded). |
| `elevenlabs-base-url` | `""` | Optional ElevenLabs API base URL (e.g. EU residency endpoint). |
| `cli-version` | `latest` | `@slidevideo/cli` npm version, or `local` for `./dist/cli.js`. |
| `slidevideo-bin` | `""` | Existing `slidevideo` executable path (skips npm install). |
| `node-version` | `"22"` | Node.js version for `actions/setup-node`. |
| `run-dir` | `runs/ci` | Base run directory. |
| `output` | `""` | Explicit output MP4 path (single-storyboard MP4 build) or web bundle directory (`format: web`). |
| `upload-artifact` | `"true"` | Upload MP4, captions, and `report.json` as a workflow artifact. |
| `artifact-name` | `slidevideo-output` | Workflow artifact name. |
| `comment-on-pr` | `"true"` | Post or update the sticky PR preview comment on `pull_request` events. |
| `github-token` | `${{ github.token }}` | Token used for PR comments (`pull-requests: write`). |
| `base-ref` | PR base SHA | Base git ref for change detection and scene diffs. |
| `working-directory` | `"."` | Working directory relative to repo root. |

## Outputs

| Output | Description |
| --- | --- |
| `mp4_path` | Path to the produced MP4 (or first MP4 when multiple storyboards are built). |
| `vtt_path` | Path to the produced `.vtt` caption file, if generated. |
| `srt_path` | Path to the produced `.srt` caption file, if generated. |
| `web_dir` | Path to the produced static web bundle directory, if generated. |
| `run_dir` | Path to the SlideVideo run directory. |
| `report_json` | Path to the aggregated JSON report (`report.json`). |
| `changed_storyboards` | JSON array of storyboard paths processed in this run. |
| `status` | Overall status: `completed`, `skipped`, or `failed`. |
