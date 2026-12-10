# SlideVideo Content Options & Architecture (Standalone Excalidraw Canvas)

This deck-free example demonstrates a vector-sharp `type: camera` walkthrough directly over a standalone `2880×1620` Excalidraw whiteboard ([architecture.excalidraw](architecture.excalidraw)) via `scenes[].diagram` — with zero `slides.md` or Slidev deck required. It combines deck-free `scenes[].card` intro/outro cards, SlideVideo `mode: frame` branding (`slidevideo-logo.svg`), `spotlight` focus, `laser` path traces, word-level `highlight`/`underline` annotations, `stamp` badges, and the British female ElevenLabs voice `Alice` (`Xb7hH8MSUJpSbSDYk0k2`).

## Editing the Excalidraw drawing

Open [architecture.excalidraw](architecture.excalidraw) directly in [excalidraw.com](https://excalidraw.com) or the VS Code Excalidraw extension to edit the 6 zones, cards, and arrows. SlideVideo renders the `.excalidraw` file directly through `@excalidraw/utils` `exportToSvg` (100% Excalidraw parity) and exposes element IDs (`#zone-...`, `#card-...`), Excalidraw Frames (`[data-frame="..."]`), groups (`[data-group="..."]`), and SVG `<text>` nodes as live targets.

Because `scenes[].diagram` runs `type: camera` live inside Chromium, diving 3×–4× into each zone of the whiteboard re-rasterizes every Excalidraw stroke and label cleanly without pixel upscaling.

## Zones covered on the whiteboard

1. **Content Options** (`#zone-content-sources`): Slidev decks, native PowerPoint, Playwright web app flows, standalone MP4 clips, and deck-free title cards.
2. **Storyboard Contract** (`#zone-storyboard`): Declarative `slidevideo.yaml` schemas, cues, effects, camera actions, and branding.
3. **Speech & Timing** (`#zone-speech-timing`): Edge TTS and ElevenLabs adapters, content-addressed speech cache, word/character alignment, and pre-capture `resolveTiming`.
4. **Presentation Adapters** (`#zone-adapters`): Shared `browser-stage.ts` runtime, Slidev server + addon, Playwright CDP capture, and PowerPoint COM.
5. **Compositor & Assembly** (`#zone-compositor`): `@napi-rs/canvas` sparse compositing, shared `annotation-paint.ts` and `branding-paint.ts`, FFmpeg splicing, and optional `--verify-timing`.
6. **Delivery Outputs** (`#zone-outputs`): Narrated MP4, live browser preview (`play`), static Slidev bundle (`export`), and standalone interactive web app (`export --web`).

## Setup, validate, preview, and build

Install `@excalidraw/utils` in this example directory once, configure `ELEVENLABS_API_KEY` (via `slidevideo setup --provider elevenlabs` or `.env`), then run from the repository root:

```sh
npm --prefix examples/architecture-canvas install
slidevideo inspect --storyboard examples/architecture-canvas/slidevideo.yaml --json
slidevideo validate --storyboard examples/architecture-canvas/slidevideo.yaml --json
slidevideo play --storyboard examples/architecture-canvas/slidevideo.yaml
slidevideo build --storyboard examples/architecture-canvas/slidevideo.yaml --run runs/architecture-canvas-excalidraw --json
slidevideo export --web --storyboard examples/architecture-canvas/slidevideo.yaml --output runs/architecture-canvas-web --json
```
