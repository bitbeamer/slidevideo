# Reference and calibration deck

This folder holds a paired three-slide presentation in Slidev and native PowerPoint for calibrating recorders, timing verification, overlays, and visual effects. Both decks use the same `960` by `540` layout grid, slide names, click counts, normalized `[0,1]` target boxes, and embedded `2000 ms` calibration video.

Every object in `slides.pptx` is a native DrawingML shape, text run, table cell, uncropped PNG, or embedded MP4. Open `slides.pptx` in desktop PowerPoint to edit text, table values, fonts, or shape positions directly.

## Validate and build

Run these commands from the repository root after completing [setup](../../README.md#configuration).

Validate the Slidev storyboard and assets without generating speech or recording:

```sh
slidevideo validate --storyboard examples/reference/slidevideo.yaml --json
```

Produce the Slidev reference video with the retained Edge TTS speech cache:

```sh
slidevideo build --storyboard examples/reference/slidevideo.yaml --run runs/ref-slidev-001 --cache-dir examples/reference/fixtures/speech --json
```

Add `--verify-timing` in a new run directory when you want six-marker capture calibration, reference-frame checks, `500 ms` and `1500 ms` video frame sampling, and decoded final-frame highlight checks.

On Windows with installed desktop PowerPoint, inspect native shape IDs, validate the PowerPoint storyboard, and build the video with the same retained speech cache:

```sh
slidevideo inspect --deck examples/reference/slides.pptx --json
slidevideo inspect --storyboard examples/reference/slidevideo-pptx.yaml --json
slidevideo validate --storyboard examples/reference/slidevideo-pptx.yaml --json
slidevideo build --storyboard examples/reference/slidevideo-pptx.yaml --run runs/ref-pptx-001 --cache-dir examples/reference/fixtures/speech --json
```

The baseline timeline resolves to `13688 ms` across three scenes, one phrase-cued slide cut, two sequential click reveals, one `2000 ms` embedded video play, one repeat visit to the first slide, four `highlight` annotations, and two frame-fixed `overlays`. Preview the Slidev storyboard interactively before rendering an MP4 with `slidevideo dev --storyboard examples/reference/slidevideo.yaml`.

## Files

| File | Description |
| --- | --- |
| [slides.md](slides.md) | Three-slide Slidev deck using `@slidev/theme-default` on a `960` by `540` canvas. |
| [style.css](style.css) | Fixed pixel coordinates that align Slidev elements with PowerPoint shape bounds. |
| [slides.pptx](slides.pptx) | Editable native OOXML PowerPoint deck at `12192000` by `6858000` EMU with matching slide names, shape IDs, click groups, presenter notes, and embedded media. |
| [slidevideo.yaml](slidevideo.yaml) | Baseline Slidev storyboard with element and region highlights, `darken` blend, `bottom_border`, phrase cues, reveals, media playback, repeat slide visit, and overlays. |
| [slidevideo-pptx.yaml](slidevideo-pptx.yaml) | Paired PowerPoint storyboard with identical narration, timing, overlays, and native shape IDs. |
| [public/av-sync.mp4](public/av-sync.mp4) | Deterministic `60`-frame, `30 fps`, `2000 ms` audio and video calibration clip. |
| [public/sharpness-grid.png](public/sharpness-grid.png) | `432` by `432` grating and micro-label chart mapped `1:1` to output pixels at `1920` by `1080`. |
| [public/overlay-badge.png](public/overlay-badge.png) | Translucent RGBA corner badge for global frame-fixed overlay checks. |
| [public/overlay-reticle.svg](public/overlay-reticle.svg) | Path-only static SVG reticle for scene-scoped fade checks. |
| [fixtures/speech/](fixtures/speech/) | Retained `edge-tts` `en-US-AriaNeural` audio and word-alignment metadata. |
| [generate-reference.mjs](generate-reference.mjs) | Deterministic generator for the calibration media and initial `slides.pptx`. |

## Slide and target map

All coordinates below use normalized `[0,1]` fractions `x, y, width, height` from the top-left slide origin.

### Slide 1: `geometry-and-nodes`

Clicks: `0`. Visited in `scene-opening` and revisited in `scene-revisit` to test stale-geometry reset.

| Slidev selector | PowerPoint shape | Normalized bounds | Calibration and effect purpose |
| --- | --- | --- | --- |
| `#overlay-zone` | `id: 2`, `overlay-zone` | `0.78, 0.03, 0.20, 0.09` | Marks the output area occupied by `corner-badge` and suppressed during `scene-av`. |
| `#origin-marker` | `id: 3`, `origin-marker` | `0.02, 0.02, 0.10, 0.06` | Checks top-left crop, scaling, and edge padding clipping. |
| `#slide-title` | `id: 4`, `slide-title` | `0.14, 0.03, 0.60, 0.08` | Supplies a wide heading target. |
| `#swatch-light` | `id: 5`, `swatch-light` | `0.05, 0.17, 0.26, 0.22` | Tests `darken` blending and `bottom_border` contrast on a light card. |
| `#swatch-dark` | `id: 6`, `swatch-dark` | `0.34, 0.17, 0.26, 0.22` | Tests `source-over` fill, outline, glow, and spotlight contrast on a dark card. |
| `#target-square` | `id: 7`, `target-square` | `0.63, 0.17, 0.12375, 0.22` | Forms an exact pixel square for undistorted circle fit. |
| `#target-wide` | `id: 8`, `target-wide` | `0.78, 0.17, 0.17, 0.22` | Forms a non-square rectangle for ellipse fit and stamp anchors. |
| `#node-ingest` | `id: 9`, `node-ingest` | `0.05, 0.50, 0.22, 0.22` | Acts as the left endpoint for arrows, connection lines, and laser paths. |
| `#node-resolve` | `id: 10`, `node-resolve` | `0.39, 0.50, 0.22, 0.22` | Acts as the center pipeline target and repeat-visit highlight target. |
| `#node-encode` | `id: 11`, `node-encode` | `0.73, 0.50, 0.22, 0.22` | Acts as the right endpoint with `0.12` wide open connector channels on each side. |
| `#ruler-bar` | `id: 12`, `ruler-bar` | `0.05, 0.81, 0.75, 0.11` | Marks horizontal fractions from `0.05` to `0.80`. |

### Slide 2: `text-reveals-detail`

Clicks: `2`. Entered mid-narration by `cue-to-reveals`.

| Slidev selector | PowerPoint shape | Normalized bounds | Visible click | Calibration and effect purpose |
| --- | --- | --- | --- | --- |
| `#slide2-title` | `id: 2`, `slide2-title` | `0.05, 0.03, 0.70, 0.08` | `0` | Heading target on the second slide. |
| `#prose-card` | `id: 3`, `prose-card` | `0.05, 0.14, 0.44, 0.32` | `0` | Editable paragraph with repeated words `every` and `word`, bold, italic wrapped across a line break, inline code, and numbers for word-following, underline, and strike-through. |
| `#reveal-item-0` | `id: 4`, `reveal-item-0` | `0.52, 0.14, 0.43, 0.10` | `0` | First row for numbered markers and multi-target brackets. |
| `#reveal-item-1` | `id: 5`, `reveal-item-1` | `0.52, 0.25, 0.43, 0.10` | `1` | Instant `Appear` step on click 1. |
| `#reveal-item-2a` | `id: 6`, `reveal-item-2a` | `0.52, 0.36, 0.29, 0.10` | `2` | `250 ms` `Fade` step on click 2 and click-gated highlight target. |
| `#reveal-item-2b` | `id: 7`, `reveal-item-2b` | `0.82, 0.36, 0.13, 0.10` | `2` | Simultaneous `withEffect` `250 ms` `Fade` badge on click 2. |
| `#code-card` | `id: 8`, `code-card` | `0.05, 0.50, 0.26, 0.40` | `0` | Monospace lines including `# legacy_mode: true` for cross-out and zoom checks. |
| `#sharpness-image` | `id: 9`, `sharpness-image` | `0.325, 0.50, 0.225, 0.40` | `0` | `1 px`, `2 px`, and `4 px` gratings plus micro-type ladder for magnifier sampling and PowerPoint `1600 px` capture-scale evaluation. |
| `#metrics-table` | `id: 10`, `metrics-table` | `0.57, 0.50, 0.38, 0.36` | `0` | Editable `3` by `4` native table for row and cell region checks. |

### Slide 3: `av-calibration`

Clicks: `0`. Entered at `scene-av`.

| Slidev selector | PowerPoint shape | Normalized bounds | Calibration and effect purpose |
| --- | --- | --- | --- |
| `#slide3-title` | `id: 2`, `slide3-title` | `0.05, 0.03, 0.70, 0.08` | Heading above the video frame. |
| `video#av-sync` | `id: 3`, `av-sync` | `0.15, 0.14, 0.70, 0.70` | Managed `16:9` embedded MP4 with byte-matched source audio. |
| `#av-caption` | `id: 4`, `av-caption` | `0.15, 0.87, 0.68, 0.08` | Caption below the player. |

## Embedded audio and video calibration clip

`public/av-sync.mp4` runs at `960` by `540` and `30 fps` for `60` frames, `2000 ms` total, with `48000 Hz` AAC audio:

- Each frame draws its zero-based frame index `F00` through `F59`, its millisecond timestamp, a `60`-cell frame matrix, and color and grayscale bars.
- A four-quadrant marker block shifts every `15` frames so `0 ms`, `500 ms` at frame `15`, and `1500 ms` at frame `45` exceed the RGB delta threshold in `src/calibration.ts`.
- Frames `15` at `500 ms` and `45` at `1500 ms` draw a white `SYNC PIP` box paired with a single-frame `1000 Hz` tone burst on an otherwise silent track.

## Regenerate assets and PowerPoint package

If you edit `slides.pptx` in PowerPoint, commit the updated `.pptx` directly and skip the generator so you keep manual edits. Run the generator only when you want to rebuild the synthetic media and reset `slides.pptx` from source coordinates:

```sh
node examples/reference/generate-reference.mjs
```
