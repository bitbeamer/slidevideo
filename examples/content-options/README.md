# SlideVideo Content Options — Mix & Match Showcase

This example demonstrates **every content source** supported by SlideVideo combined inside a single [slidevideo.yaml](slidevideo.yaml) storyboard with subtle `mode: split` branding (logo top-left, chapter badge top-right, full-bleed stage) and ElevenLabs narration (`Alice`):

1. **Deck-free branded cards (`scenes[].card`)**: `title` intro, `section` chapter divider, and `outro` closing card rendered directly from YAML branding tokens and bundled OFL fonts.
2. **Reveal.js HTML deck (`deck: ./deck.html`)**: Zero-dependency HTML slides with `.fragment` click reveals and spotlight annotations.
3. **Embedded `<slidevideo-diagram>` Web Component**: Live Mermaid flowchart ([pipeline.mmd](pipeline.mmd)) rendered directly inside a Reveal.js slide with live vector `type: camera` zoom.
4. **Standalone Excalidraw diagram (`scenes[].diagram`)**: Native [mix-and-match.excalidraw](mix-and-match.excalidraw) whiteboard rendered via `@excalidraw/utils` (100% Excalidraw parity) with 3-zone camera pan/zoom and spotlights.
5. **Declarative Playwright live web app flow (`flows[]`)**: Interactive [demo-app.html](demo-app.html) served via a managed local `server`, clicking real ARIA `role="tab"` and `role="button"` controls with an animated cursor and live DOM `stamp` callout.
6. **Standalone MP4 clip (`scenes[].media`)**: [clip.mp4](clip.mp4) spliced directly in FFmpeg with video-anchored narration cues and normalized stamp badges.

## Setup, validate, and build

Install `@excalidraw/utils` once in this directory, configure `ELEVENLABS_API_KEY`, then run from the repository root:

```sh
npm --prefix examples/content-options install
slidevideo inspect --storyboard examples/content-options/slidevideo.yaml --json
slidevideo validate --storyboard examples/content-options/slidevideo.yaml --json
slidevideo build --storyboard examples/content-options/slidevideo.yaml --run runs/content-options-001 --json
```
