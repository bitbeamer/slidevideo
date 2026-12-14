# Operate SlideVideo

## Recorded narration and local alignment

In local `slidevideo dev`, choose **Record** to read the selected text, listen and retake. **Accept** writes a new WAV under `recordings/` and updates the segment. Use `audio` to import WAV or MP3 directly. For local English word timing, follow the [Echogarden installation instructions](https://github.com/bitbeamer/slidevideo/blob/main/docs/production.md#install-the-optional-english-model). The adapter requires an explicit model download and works offline afterward. Review word timing around pauses. A combined MP4 and web build shares one alignment.

## Set up the host

Use the installed `slidevideo` executable in the project folder. Check host readiness without prompts or changes by running `slidevideo setup --manual --json`. In non-interactive shells, `slidevideo setup` exits `3` when prerequisites are missing unless you pass `--install`. Run `slidevideo setup --install --json` to install supported missing tools, and pass `--presentation slidev` or `--presentation powerpoint` and `--provider edge-tts` or `--provider elevenlabs` to scope checks and installation. Run `slidevideo skill --install` to link the bundled skill into `~/.agents/skills/slidevideo`, or add `--project` for project-local registration. Windows PowerShell can use `slidevideo.cmd` when execution policy blocks the generated `.ps1` launcher.

Slidev needs its browser runtime. Native PowerPoint needs installed desktop PowerPoint on Windows with an unlocked interactive desktop. Use `slidevideo setup --mp4` to check FFmpeg, libx264 and ffprobe for MP4 export. Use `slidevideo setup --media` for media clips or a soundtrack. Edge TTS uses the pinned local Python adapter. Interactive `slidevideo setup` saves an ElevenLabs API key in the mode-`600` per-user config file reported as `config_file` by `slidevideo setup --manual --json`. In non-interactive environments, set `ELEVENLABS_API_KEY` in the environment or in a mode-`600` `.env` file in the working directory, or write `"elevenlabs_api_key"` in that mode-`600` per-user `config.json`. Never print credentials or `.env` values, and never place credentials in storyboards or chat output.

Run `slidevideo setup --provider gemini-tts` to save a key as `gemini_api_key` in the mode-`600` per-user `config.json`. Alternatively, set `GEMINI_API_KEY` in the environment or a mode-`600` `.env` file in the working directory. The environment takes precedence over `.env`, then saved settings. Gemini supplies audio without timestamps. For phrase cues and `follow` annotations, install [local word alignment](production.md#recorded-narration-and-local-alignment).

To discover valid Edge TTS voice names, run `<edge-python> -m edge_tts --list-voices` using the `python` path reported in `slidevideo setup --manual --json`. To discover ElevenLabs voice IDs, copy an ID from the ElevenLabs dashboard or query `https://api.elevenlabs.io/v1/voices` with the `xi-api-key` header and read `voices[].voice_id` and `voices[].name`.

Keep the existing presentation as input. The production CLI does not require an AI agent to author intermediate files or an authoring script to recreate the deck. Narration text is authored in the storyboard, and the selected TTS service synthesizes its audio.

## Choose the operation

Use `slidevideo init --card "Install"` for a standalone chapter, `slidevideo init --flow <url>` or `slidevideo init --flow demo.flow.mjs` for a Playwright walkthrough, and `slidevideo init --diagram <file>` for SVG, Excalidraw or Mermaid. Add code and links in scene resources. A deck is optional.

Before drafting a storyboard for an existing presentation, run `slidevideo inspect --deck <file> --json` to list slide targets, click counts, speaker notes (`slides[].notes`), media IDs, and highlight targets without generating speech or recording. You can also run `slidevideo init --deck <file>` to scaffold a starter `slidevideo.yaml` directly from slide structure, speaker notes, and reveal clicks. For an authoring or explanation request, return the draft, revision, or answer without starting production. When validation is requested, use `validate`; it checks syntax, references, and capabilities without requesting speech or recording. Pending phrase alignment is checked later, during resolution.

For a visual pacing review during authoring, use `dev [path]` (or `dev --storyboard <file>`) and open the printed URL. Use `viewBox: { width: 1280, height: 800 }` in `slidevideo.yaml` for a 16:10 stage. The default stage is 1920 × 1080 CSS pixels. WebVideo stores these dimensions in `webvideo.json` as `viewport`. MP4 defaults to the stage size at 30 fps. Pass `--width` and `--height` together to change MP4 resolution while preserving the aspect ratio. `dev` automatically reads retained speech timing and synchronized cached narration audio (with a Mute/Unmute toggle) from `.slidevideo/speech` beside the storyboard; pass `--tts` to synthesize missing narration segments before starting preview, `--cache-dir <directory>` to override the cache path, `--no-cache` to ignore cached speech, or `--host 0.0.0.0` on remote hosts. Standalone MP4 scenes (`scenes[].media`) play natively in preview with `audio: source` respecting the Mute/Unmute toggle, while deck-embedded media stays muted. Uncached segments estimate duration (and can be auditioned via the opt-in Browser Preview Voice toggle). Phrase cues and `follow` annotations require matching alignment for final builds. Keep the CLI running while the creator uses the browser controls (click the stage to toggle Play/Pause), timeline scrubber, live media timestamp readout (showing active and frozen video timestamps for authoring beat-synced cues), scene selector, and **Reload** button (`R`) to pull in `slidevideo.yaml` or cached-speech edits without restarting the server.

For playable docs, walkthroughs and explainers, run `slidevideo build [path] --json`. The default web build resolves timing and speech, compiles any HTML deck and captures app keyframes and cursor movements. The result names the `output_dir`, `index` and `bundle`. Keep the whole directory together, including [`webvideo.json`](https://webvideo.dev/schemas/webvideo.v1.json), the player scripts, runtime and assets. The default destination is `slidevideo-web/` beside the storyboard. Use `--output <directory>` to change it or `--run <directory>` for `<run>/web/`.

Run `slidevideo play [path|url]` to serve the bundle locally. Readers without SlideVideo can run `npx @webvideo/play ./slidevideo-web`. Use `--public-url <https-url>` on build for absolute social preview links or `--offline` to select the local player. Load `embed.js` as a module to register `<webvideo-player>`. See the [embedding recipes](https://docs.slidevideo.dev/web).

For both outputs, run `slidevideo build --format web,mp4 --run runs/guide`. The outputs share narration and timing. Native PowerPoint decks on Windows default to MP4 and have no web export.

For a requested MP4, use `build [path] --mp4`. It validates inputs, generates or reuses matching speech, resolves timing, captures the presentation, and assembles the MP4 at the stage dimensions and `30 fps` by default, along with speech-aligned `final.vtt` and `final.srt` captions in the run directory whenever narration is present. Pass `--captions <vtt|srt|both|none>` on `build`, `assemble`, or `resolve` to select one format, write alongside an external `--output`, export during `resolve` (`timing/captions.<ext>`), or disable captions. Pass `--width` and `--height` together and optional `--fps` of `15`, `24`, `30`, or `60` to `build` or `record` to select another resolution or frame rate. `record` and `build` bind `width`, `height`, and `fps` in the run manifest. `assemble` and `build --mp4 --resume` inherit those settings and fail with `RUN_MODE_MISMATCH` when you pass conflicting values.

Use `--quality high` on an MP4 build or `assemble` when preserving fine detail matters more than file size. The final H.264 encode uses CRF 14 for `high` and CRF 18 for the default `standard`. Capture settings stay the same.

`tts` and `resolve` reject `--width`, `--height`, and `--fps` because speech cache keys and millisecond schedules are independent of pixel dimensions. Changing from `1280` by `720` to `1920` by `1080` requires a new run directory for capture and assembly while automatically reusing cached speech and alignment from `.slidevideo/speech` (or `--cache-dir`). Scaling within the same aspect ratio preserves Slidev and PowerPoint layout and frame-fixed `overlays[].box` placement, while changing aspect ratio alters letterboxing for both adapters.

Use staged commands when an intermediate result is useful to the creator. `tts` prepares audio and alignment, `resolve` calculates the schedule, `record` captures from resolved inputs, and `assemble` produces the final MP4. Begin with a new or empty run directory. Commands reject a nonempty directory without a run manifest before writing run artifacts. A requested narration review can occur after `tts` and before capture. `record` does not generate speech implicitly.

Run `slidevideo --help` for command options. To record the presentation in the current folder, run the following command (omit `--run` to create a fresh `runs/YYYYMMDD-HHmmss` directory automatically, or pass `--run <directory>` to name it; `--run` remains required for `resolve`, `record`, `assemble`, and `build --mp4 --resume`).

```sh
slidevideo build --mp4 --storyboard slidevideo.yaml --json
```

For an MP4 build with `--run`, the directory must be new or empty. A nonzero exit, failed status or missing requested completed stages is failure. A completed normal MP4 build reports `status: completed`, `run_dir`, and `timing_status: not_evaluated`, with a video artifact path.

## Produce marker highlights, underlines, and spotlights

Follow the [marker reference](storyboard.md#marker-highlights), [underline reference](storyboard.md#underline-annotations), and [spotlight reference](storyboard.md#spotlight-annotations). Use `type: text` targets for visible rendered slide text or `region` targets for normalized coordinates directly without running `inspect`. Run `slidevideo inspect --deck <file> --json` (before a storyboard exists) or `slidevideo inspect --storyboard <file> --json` (filtered to the affected slide) only when you need unknown Slidev selectors, native PowerPoint shape IDs, click counts, or media declarations. Pass `--width` and `--height` together with `inspect` to check a non-default viewport. Preserve existing decks by default, and follow [deck compatibility](decks.md) when the creator asks to create or edit slides or add target IDs.

When iterating on effects in `slidevideo dev`, edit `slidevideo.yaml` and click **Reload** (`R`) directly—`POST /reload` already validates and resolves in place, so skip separate `validate` and `build` calls. Run `slidevideo validate --storyboard <file> --json` only when `dev` is not running. When a final MP4 or web bundle is requested, run `slidevideo build` directly (it validates automatically, reuses cached speech in `.slidevideo/speech`, and composites highlights, underlines, and spotlights onto captured frames).

Inspect geometry observations, `assembly/annotations-applied.json`, and `assembly/report.json` separately from base-capture timing. Normal final-composite evidence remains `not_evaluated`. Requested timing proof checks native-resolution decoded final frames, including interior wipe samples for animated underlines and bright-aperture plus fade-midpoint checks for spotlights, and retains `assembly/annotations-evidence.json`. Unobservable strokes, apertures, or boundaries fail explicitly. [Marker limits and target types](storyboard.md#marker-highlights)

## Reuse speech and preserve revisions

Speech reuse depends on the segment text, provider, voice, options and adapter version. `tts`, `build`, and `dev` default to `.slidevideo/speech` beside the storyboard so unchanged audio and alignment are reused automatically across runs, including paid Gemini and ElevenLabs narration. Pass `--cache-dir <directory>` to use a different cache location or `--no-cache` to disable cache reading and writing.

With a [soundtrack](storyboard.md#soundtracks), the CLI also caches music under `soundtrack/` in the selected cache. A new line of narration reuses the score if the scene boundaries, accent times, total duration and generator settings stay the same. Web builds with music use the bundled player automatically.

After feedback changes the storyboard, choose a new run and reuse compatible speech through the cache. `build --mp4 --resume` is for unchanged inputs and intact completed stages. It cannot apply an edited storyboard to an old run. An occupied destination does not bind a fresh assembly attempt. Retry `assemble` with another output filename and the same retained capture. Never overwrite failed recording evidence. Follow an explicit user cleanup request separately from production.

Keep authored intent, actual alignment, resolved timing, observed execution and decoded-frame evidence separate. Do not estimate word timings from text length, edit generated alignment or stretch narration to hide drift. Capture follows timing resolved from the exact speech and media.

Retain raw captures, speech, alignment, schedules, failures and final output in the run so later review and diagnosis use the original evidence.

## Select verification proportionally

Normal production skips reference-image rehearsal, closing calibration markers and per-cue timing proof. It still performs necessary input, playback and output checks and uses opening markers to locate capture origin. There is no current CLI flag that disables all mandatory checks.

Add `--verify-timing` to `build --mp4` or `record` only when timing proof is requested. The shared analyzer applies a 100 ms acceptance bound to its checked transitions and media samples, subject to its recorded uncertainty and coverage. A failed proof remains failed. It is not permission to retry silently in normal mode.

Staged `assemble` and resumed builds inherit the run's timing mode. Changing that mode requires a new run. A successful normal build does not prove synchronized playback or continuous motion at every point.

## Diagnose the failed stage

| Diagnostic | Relevant response |
| --- | --- |
| `NEW_RUN_REQUIRED` | Preserve the existing files and choose a new or empty run directory. Use `build --mp4 --resume` only for initialized runs with unchanged inputs. |
| `SCHEMA`, `DUPLICATE_ID`, reference errors | Correct the authored fields or references against the storyboard reference. |
| `CUE_ALIGNMENT_REQUIRED`, `CUE_PHRASE_MISSING`, `CUE_AMBIGUOUS`, `CUE_BOUNDARY` | Inspect the exact paired transcript and alignment. Revise the intended phrase or action with the creator. Do not invent timings. |
| `ANNOTATION_FOLLOW`, `FOLLOW_TEXT_MISMATCH`, `FOLLOW_TEXT_MISSING`, `FOLLOW_AMBIGUOUS`, `FOLLOW_OCCURRENCE`, `ANNOTATION_DURATION`, `ANNOTATION_ORDER` | Use `target.type: text` for `mode: words`, disambiguate repeated substrings, or add `follow.tokens` when slide text differs editorially from spoken words. |
| `REVEAL_TARGET`, `REVEAL_ORDER`, `ACTION_CONFLICT`, `MEDIA_NAVIGATION`, `SCENE_DURATION` | Check the merged sequence and cues, active slide, click order and reserved durations. |
| `RUN_MISMATCH`, `RUN_MODE_MISMATCH`, `SCHEDULE_MISMATCH` | Start a new run for revised inputs, timing-verification mode, or output dimensions and frame rate. |
| `RECORD_RETRY_NEW_RUN` | Preserve the failed capture and use a new run for another attempt. |
| `MEDIA_SOURCE_MISMATCH` | Confirm the declaration matches the exact media bytes rendered by the deck. |
| Browser preparation or capture failure | Read the run's `recording/slidev.log` and check the configured native Chromium executable. |
| `POWERPOINT_PLATFORM`, `POWERPOINT_DEPENDENCY`, `POWERPOINT_CAPABILITY` | Check the Windows/Office host and documented native capabilities. Report required deck changes as separate work. |
| Native playback, capture or cleanup failure | Read the recording directory's failure, event, geometry, FFmpeg and cleanup diagnostics. Preserve foreign PowerPoint presentations. |
| `TIMING_ACCEPTANCE` | Read the retained timing report, decoded-frame locators and gaps before deciding whether a targeted correction or another capture is justified. |

Report the failed stage and the path to its diagnostics in the run directory.

## Deliver and incorporate feedback

Inspect the final CLI result. Deliver the web directory and manifest for interactive playback, the MP4 and any captions for file export, or both as requested. Report what completed, the selected voice and whether timing was evaluated. Normal production leaves viewing, listening and editorial review to the creator. Agent viewing or listening is not a delivery gate.

Use creator feedback to distinguish an authored-intent change from a runtime defect. A shorter hold belongs in the YAML. A frozen picture needs investigation of retained source, capture and output evidence. A successful CLI result alone does not dismiss an observed defect. Apply only the requested change or a supported repair, then use the minimum relevant production work already authorized.
