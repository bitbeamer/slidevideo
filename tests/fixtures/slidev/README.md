# Narrated Slidev example

This example produces a narrated video from three slides and a storyboard. A phrase changes slides while narration continues, a third-click reveal fades in, and a local clip plays with source audio during a narration gap.

The example includes its reusable inputs and critical production checks. Generated videos, speech, schedules, captures, and diagnostics belong under the repository's ignored `runs/` directory.

Slidev's `v-click` defines the reveal animation. The storyboard schedules its click step.

## Run

Complete the repository [installation](../../../README.md#install), then run these commands from the repository root.

Build with the saved Edge TTS speech and alignment:

```sh
slidevideo build --storyboard tests/fixtures/slidev/slidevideo.yaml --run runs/demo-001 --cache-dir tests/fixtures/slidev/fixtures/speech --json
```

Choose a fresh run directory for each production. Success requires exit zero and JSON `status: completed`. Normal production leaves timing `not_evaluated`; add `--verify-timing` to a new run when timing proof is required. The result names the final MP4. Watch the complete video and listen before accepting its editorial quality. Matching fixtures avoid a live TTS request.

## Files

The [marker storyboard](slidevideo-markers.yaml) uses the same deck and retained speech. It highlights the existing title element, then an explicit region, with a letterboxed 1280 by 800 output selected on the CLI. From the repository root:

```sh
slidevideo inspect --deck tests/fixtures/slidev/slides.md --json
slidevideo inspect --storyboard tests/fixtures/slidev/slidevideo-markers.yaml --width 1280 --height 800 --json
slidevideo build --storyboard tests/fixtures/slidev/slidevideo-markers.yaml --run runs/demo-markers-001 --cache-dir tests/fixtures/slidev/fixtures/speech --width 1280 --height 800 --json
```

Require exit zero and JSON `status: completed`. Review the two-second highlights, their removal and placement inside the slide content. Normal timing remains `not_evaluated`. A new run with `--verify-timing` also checks decoded final annotation boundaries. See [marker contracts](../../../skills/slidevideo/references/storyboard.md#marker-highlights).

| Path | Purpose |
| --- | --- |
| [brief.md](brief.md) | Authored purpose and narration instructions. |
| [slides.md](slides.md) | Slidev deck, reveal, and embedded video element. |
| [slidevideo.yaml](slidevideo.yaml) | Narration, phrase cue, and actions. |
| [public/clip.mp4](public/clip.mp4) | Three-second fixture with a visible timestamp and an 880 Hz tone. |
| [fixtures/speech/](fixtures/speech/) | Paired Edge speech audio and word-alignment metadata. |
| [tests/production.test.mjs](tests/production.test.mjs) | Production, missing-alignment and imported-slide regression checks. |
| [slides-imported.md](slides-imported.md), [imports/sections.md](imports/sections.md) | Nested imports, range selection, frontmatter overrides and filtered-slide regression inputs. |
| [package.json](package.json) | Private example package and ES module scope. |
| [vite.config.ts](vite.config.ts) | Watch exclusions for generated output and local working directories. |

The tracked clip and paired speech fixtures provide stable inputs for routine production checks, which reuse the saved Edge audio and alignment.

## Checks

The existing scenarios cover verified production, imported slides and a required phrase cue without alignment. The calibrated production scenarios explicitly pass `--verify-timing`. Run only the scenario relevant to a change, following [the verification policy](../../../AGENTS.md#verification). For successful production:

```sh
node --test --test-name-pattern='^complete production delivers calibrated visuals and scheduled narration with source audio$' tests/fixtures/slidev/tests/production.test.mjs
```

The imported-slide regression reuses the same Edge fixtures and clip. It copies the inputs into a generated project, records the nested imports, targets the unnamed second slide as `slide-2`, checks imported reveal/media evidence, and confirms that changing an imported file prevents resume. Run it for changes to imported-slide handling:

```sh
node --test --test-name-pattern='^imported slides produce named and fallback targets and retain input fingerprints$' tests/fixtures/slidev/tests/production.test.mjs
```

A nonzero exit, a failed scenario, or zero matching scenarios is failure. Results remain under `runs/tests-*/`. Tests use only Edge TTS fixtures unless another provider is explicitly requested.

## Regenerate fixtures deliberately

The clip is generated media. Changing it changes the example's rendering inputs and may affect timing evidence. The former generator script was only a wrapper around this FFmpeg recipe.

To generate a candidate clip without replacing the tracked fixture, use FFmpeg with `drawtext`, H.264, AAC, and fontconfig support. `font=Sans` selects the system sans-serif font:

```sh
mkdir -p runs
ffmpeg -v error -n \
  -f lavfi -i 'color=c=0x152f40:s=960x540:r=30:d=3' \
  -f lavfi -i 'sine=frequency=880:duration=3:sample_rate=48000' \
  -vf 'drawtext=font=Sans:text=LOCAL DEMO  %{pts\\:hms}:fontsize=38:fontcolor=white:x=40:y=40,drawtext=font=Sans:text=SOURCE AUDIO  880 Hz:fontsize=32:fontcolor=0x33d6a6:x=40:y=250' \
  -c:v libx264 -preset fast -pix_fmt yuv420p -c:a aac -shortest \
  runs/demo-clip.mp4
```

The command refuses an existing destination. A nonzero exit or missing clip is failure. Review the candidate before deliberately replacing `public/clip.mp4`. Equivalent FFmpeg versions can produce different encoded bytes.

The speech fixtures were generated live with Edge TTS 7.3.1, adapter `7.3.1-adapter-1`, and `en-US-AriaNeural`. Their metadata retains generation time, text, decoded duration, SHA-256 audio hash, and actual word boundaries. Cache paths are relative, so fixtures work after cloning. Changing narration, voice, provider options, or adapter version prevents a cache match.

To generate candidate replacement speech through Edge TTS, use new run and cache directories:

```sh
slidevideo tts --storyboard tests/fixtures/slidev/slidevideo.yaml --run runs/new-speech --cache-dir runs/new-cache --json
```

This command calls the online Edge service. Review the speech before copying matched audio and metadata into `fixtures/speech/`. Keep alignment paired with its original audio generation.

## Disposable output

Slidev creates `node_modules/.slidev/` inside the example. It is an ignored cache and can be removed when the preview or capture has stopped. Slidev recreates it automatically. Keep production runs outside the example and retain failed runs while their diagnostics are needed.
