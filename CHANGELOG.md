# SlideVideo changelog

## Unreleased

- Extend `slidevideo export --web` to support Reveal.js, Marp, and standalone MP4 scenes with progressive scene prefetching, a hero play overlay, and timestamped deep-link sharing, and add image overlay rendering, live `CC` captions, and keyboard shortcuts to `slidevideo play`.
- Add a docked Companion Panel (word-synced teleprompter, chapters, copyable CLI/code snippets, and clickable slide links) and segmented chapter timeline bar to `slidevideo play`, `slidevideo export --web`, `<slidevideo-player>`, and the Slidev player addon.
- Recycle the deck preview session on `Reload` (`R`) in `slidevideo play` when slides or click bounds change in the presentation deck.

## 1.0.1

- Add an opt-in `--watermark` CLI flag on `build` and `assemble` (disabled by default) to render an adaptive translucent `slidevideo.io` corner watermark.

## 1.0.0

- Initial public Apache-2.0 open-source release of `@slidevideo/cli` with zero watermarks, local H.264 MP4 rendering up to 4K with `.vtt`/`.srt` captions, interactive browser preview (`slidevideo play`), and standalone static web bundles (`slidevideo export --web`).
- Support Slidev (`.md`), Reveal.js (`.html`), Marp (`.md`), native desktop PowerPoint (`.pptx` on Windows), standalone Excalidraw/Mermaid/SVG diagrams, declarative and module Playwright live web app flows (`flows[]`), local MP4 clips, and deck-free title/section/outro cards from a single `slidevideo.yaml` storyboard.
- Support word-locked reveals, marker highlights, animated underlines, spotlights, vector-sharp `type: camera` pan and zoom, arrows, stamps, laser pointers, frame-fixed overlays, declarative branding chrome, automatic speech caching in `.slidevideo/speech`, built-in Edge TTS and bring-your-own ElevenLabs (with EU residency and provider allowlists), bundled coding-agent `SKILL.md`, and the composite GitHub Action.

