# Deck compatibility and authoring

SlideVideo drives Slidev Markdown `.md` decks through Chromium and native `.pptx` decks through desktop PowerPoint on Windows. This reference defines what `slides.md` and `.pptx` files must provide so `slidevideo inspect`, `validate`, `play`, `record`, and `build` resolve targets cleanly and capture frames without clipping or layout drift.

Preserve existing supplied decks by default. Create or edit a deck only when the creator asks for slide authoring or edits, or approves adding slide names or element IDs required by requested storyboard actions or `annotations`. Run `slidevideo inspect --deck <file> --json` before writing `slidevideo.yaml` to list actual slide names, click counts, media IDs, highlight targets, and capability diagnostics.

## Slide addressing

Every storyboard `scene.slide` and `slide.target` value must match `^[a-zA-Z][a-zA-Z0-9_-]*$`.

### Slidev

- Set a unique frontmatter `name` on every slide across the expanded deck.
- Do not rely on `routeAlias`. SlideVideo ignores `routeAlias` when resolving storyboard targets.
- Slides without `name` fall back to `slide-<N>` using the one-based expanded slide order after Slidev expands `src` imports, applies range selections, and excludes `hide` or `disabled` slides. Adding, reordering, or importing slides shifts unnamed `slide-N` targets, so author explicit `name` values whenever you create or adapt a Slidev deck.

### PowerPoint

- Set a unique native `Slide.Name` matching `^[a-zA-Z][a-zA-Z0-9_-]*$`, or use the unambiguous `slide-<SlideID>` alias returned by `slidevideo inspect --deck <file> --json`. `SlideID` is PowerPoint's internal identifier, not the one-based slide index.
- Every slide must use manual advancement and visible slides, with either cut transitions or finite native slide transitions. Timed `AdvanceOnTime` settings, hidden slides, and interactive trigger sequences fail `POWERPOINT_CAPABILITY`. Explicit `slide` actions must reserve at least `transition_duration_ms + entry_duration_ms` as reported by `slidevideo inspect --deck <file> --json`.

## Click reveals

### Slidev

- Use Slidev click directives such as `v-click`, `v-clicks`, clicked code-block line highlights, or Magic Move steps driven by Slidev's click counter.
- `reveal.click` sets the target integer click step on the active slide rather than adding a relative delta. Reveals must advance in strictly increasing order until a `slide` action resets clicks to `0`.
- Set `reveal.duration_ms` to cover the full CSS transition or reveal animation duration. SlideVideo reserves that settling window in the schedule and does not rewrite CSS transition timings.

### PowerPoint

- Use finite `MainSequence` animations (automatic pre-click `WithPrevious`/`AfterPrevious` entry effects and sequential click groups across entrance, emphasis, exit, and motion presets).
- Unbounded repeats (`Until Next Click` / `Until End of Slide`), interactive triggers, speed transforms, and animations on embedded video shapes fail `POWERPOINT_CAPABILITY`.
- Set `reveal.duration_ms` to at least the native click-group duration reported in `slides[].click_durations_ms` by `slidevideo inspect --deck <file> --json`. Each `reveal` must execute the next consecutive click step `1..N` on the active slide.

## Managed media

### Slidev

- Declare controllable media embedded in a slide with literal lowercase `<video id="...">` or `<audio id="...">` HTML tags in `slides.md`. Component wrappers such as `<SlidevVideo>` are not discovered as storyboard media targets. For standalone MP4 scenes (`scenes[].media`, such as intro/outro branding bumpers or deck-free screen recordings), omit the `<video>` tag from `slides.md` altogether—FFmpeg splices those clips directly from `media[].src`.
- Place local clip files in `public/` next to `slides.md`, reference `src="/clip.mp4"` on the `<video>` element with `preload="auto" muted playsinline`, and declare the same file under `media` in `slidevideo.yaml` as `src: ./public/clip.mp4`. To use an MP4 as a full-bleed background behind Slidev content, position the `<video>` with `class="absolute inset-0 w-full h-full object-cover -z-10 pointer-events-none"` (omitting `autoplay` and `loop`) and wrap foreground slide content in `<div class="relative z-10">`.
- During preparation, SlideVideo fetches the browser's resolved media URL and verifies that its SHA-256 digest matches `media[].src`. A re-encoded copy fails with `MEDIA_SOURCE_MISMATCH`.
- Browser audio, WebAudio, and iframe audio are muted during capture. Exported audio comes only from synthesized narration and scheduled `play` actions with `audio: source`.

### PowerPoint

- Embed the local video file directly on the slide as an ungrouped shape and set `Shape.Name` to the storyboard `media[].id`. Linked or online video fails capability validation.
- Point `media[].src` in `slidevideo.yaml` at the exact file embedded into the `.pptx` package so its SHA-256 digest and duration match.
- Disable autoplay, loop, rewind, native trims, fullscreen playback, rotation, flipping, 3D transforms, and shape animations on the video shape. Static cropping and borders or shadows are allowed. PowerPoint `play` actions run at `rate: 1` with `overflow: continuous` and support optional storyboard `trim_start_ms` and `trim_end_ms`.

## Annotation targets and canvas bounds

### Slidev

- Slidev renders `#slide-container > #slide-content` at the deck's configured logical canvas, `980` by `552` at `16:9` by default unless headmatter or a theme overrides `canvasWidth` or `aspectRatio`, and scales that canvas to the output dimensions, defaulting to `1920` by `1080` and letterboxing when `--width` and `--height` use another aspect ratio.
- Element annotations (`highlight`, `underline`, and `spotlight`) use `target: { type: element, selector: "#card-id" }` and must match one visible, stationary, axis-aligned element inside the active audience slide.
- Text-range and word-following annotations use `target: { type: text, text: "...", container?: { type: element, selector: "#card-id" }, occurrence?: 1 }` against ordinary slide Markdown or HTML text (including across inline `<em>`, `<strong>`, or `<code>` nodes). Do not wrap individual words in `<span id="...">` tags; add a container `id` only when needed to scope repeated text.
- Keep annotated elements, text ranges, highlight padding, and underline `offset` strokes wholly inside the deck's rendered `#slide-content` rectangle. Elements or text ranges that overflow `#slide-content`, sit inside an ancestor whose `overflow` clips their bounds, use CSS `clip-path`, `mask-image`, rotation, skew, or negative scale, or sit inside an SVG `<g>` group fail geometry collection during playback.
- Add stable `id` attributes to cards, callouts, rows, or code containers when authoring or adapting `slides.md` so whole-element `annotations` or `text` containers do not depend on fragile tag-order selectors.

### PowerPoint

- Shape annotations (`highlight`, `underline`, and `spotlight`) use `target: { type: shape, id: <number> }` with the integer shape ID reported by `slidevideo inspect --deck <file> --json`. Shape names are descriptive only and are not valid target identifiers.
- Text-range and word-following annotations use `target: { type: text, text: "...", container?: { type: shape, id: <number> }, occurrence?: 1 }`. PowerPoint `text` targets require visible shapes with horizontal, unwarped text frames (`Orientation == msoTextOrientationHorizontal` and no WordArt warp); rotated or warped text frames report `text-range unsupported` in inspection and fail `ANNOTATION_TARGET`.
- `--width` and `--height` scale the native slide uniformly and letterbox when the output aspect ratio differs from the slide size. The native slideshow window sizes dynamically to the monitor bounds (using borderless capture during recording when windowed chrome would exceed the work area) to preserve full native resolution when the display permits.
- Static `.svg` media parts, unrotated cropped pictures, and stationary groups or group members are supported. Rotated, flipped, or 3D shapes, paragraph-level text animations, and shapes exited or hidden after animation fail `ANNOTATION_TARGET`. Any animation on the target shape must finish settling before the annotation interval starts.
- Both Slidev and PowerPoint also accept `target: { type: region, x, y, width, height }` in `[0, 1]` slide coordinates without modifying the deck.

### Contrast presets

On light slide backgrounds, use `blend: darken` with a darker `bottom_border` so dark body text stays crisp inside the highlight:

```yaml
appearance:
  color: "#D8FF69"
  opacity: 0.55
  blend: darken
  bottom_border:
    color: "#6B8B12"
    opacity: 1
    height: 0.004
  padding:
    x: 0.008
    y: 0.006
```

On dark slide backgrounds or dark code frames, keep the default `source-over` blend mode with lower fill opacity:

```yaml
appearance:
  color: "#D8FF69"
  opacity: 0.22
  bottom_border:
    color: "#D8FF69"
    opacity: 0.85
    height: 0.004
  padding:
    x: 0.008
    y: 0.006
```

## Watermark safe zone and Vite watch hygiene

- Bundle local `.woff2` fonts or set `fonts.provider: none` in Slidev headmatter when you want offline builds without external font requests. Avoid continuous CSS keyframe motion on annotated elements because target movement above `0.5` output pixels during an annotation interval fails `ANNOTATION_GEOMETRY`.
- When you store build runs under `runs/` inside a Slidev project that includes `vite.config.ts`, ignore generated directories so Vite does not watch run artifacts:

```ts
export default {
  server: {
    watch: { ignored: ['**/.agents/**', '**/runs/**', '**/dist/**'] },
  },
};
```

## Multi-feature Slidev and storyboard example

Place a silent or audio-bearing MP4 at `public/demo.mp4`, save `slides.md`, and pair it with `slidevideo.yaml`:

```md
---
theme: default
title: Deployment walkthrough
name: overview
fonts:
  provider: none
transition: none
---

# Ship deterministic releases

<div id="canary-card" style="padding: 16px; border: 1px solid #cbd5e1; border-radius: 8px;">
  Verify canary health before promoting production traffic.
</div>

<div v-click="1" style="margin-top: 16px;">
  Automated rollback stays armed throughout the rollout window.
</div>

---
name: rollout-clip
---

# Live rollout capture

<video id="rollout-video" src="/demo.mp4" preload="auto" muted playsinline style="width: 80%;" />
```

```yaml
version: 1
deck: ./slides.md
voice:
  provider: edge-tts
  voice: en-US-AriaNeural
media:
  - id: rollout-video
    src: ./public/demo.mp4
narration:
  - id: overview-narration
    text: "Check canary health first, then arm automated rollback before shifting traffic."
  - id: clip-narration
    text: "Here is the recorded rollout sequence from staging."
scenes:
  - id: intro
    slide: overview
    actions:
      - id: speak-overview
        type: speak
        segment: overview-narration
      - id: hold-overview
        type: hold
        duration_ms: 600
  - id: demo
    slide: rollout-clip
    actions:
      - id: speak-clip
        type: speak
        segment: clip-narration
      - id: play-rollout
        type: play
        media: rollout-video
        audio: muted
        volume: 0
      - id: hold-end
        type: hold
        duration_ms: 500
cues:
  - id: reveal-rollback
    at:
      segment: overview-narration
      phrase: "arm automated rollback"
      boundary: start
      offset_ms: 0
    action:
      type: reveal
      click: 1
      duration_ms: 300
annotations:
  - id: highlight-canary
    scene: intro
    target:
      type: element
      selector: "#canary-card"
    effect: highlight
    appearance:
      color: "#D8FF69"
      opacity: 0.55
      blend: darken
      bottom_border:
        color: "#6B8B12"
        opacity: 1
        height: 0.004
      padding:
        x: 0.008
        y: 0.006
    at:
      segment: overview-narration
      phrase: "canary health"
      boundary: start
      offset_ms: 0
    duration_ms: 1600
```

In the SlideVideo repository, `examples/slidev-theme-slidevideo/` provides a complete `16:9` Slidev theme with `<MonitorWindow>`, `<SvCard id="...">`, and local `.woff2` fonts. Bundling a cleared starter deck and storyboard directly inside the published `@slidevideo/cli` npm package is tracked in https://github.com/bitbeamer/slidevideo/issues/53.
