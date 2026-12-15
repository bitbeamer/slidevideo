# SlideVideo changelog

## Unreleased

## 1.3.0

- Ship the browser-native WebVideo 1.0 specification, JSON Schema, and isolated `@webvideo/player` and `@webvideo/play` packages supporting composable `html`, `svg`, `image`, and `video` layers, path motion, vector effects, soundtrack ducking, cuts, interactions, and localization.
- Label the web player sidebar toggle `Companion` on wide viewports instead of `Copy code · Links`.

## 1.2.0

- Build interactive web videos by default and choose MP4 resolution independently of the storyboard layout.
- Start from a diagram, a web flow, a URL or a title card with `slidevideo init`.
- Keep exported page titles and social previews free of player branding.
- Preload diagram SVGs and decode remote diagram images before swapping scenes to eliminate blank flashes between diagram chapters on first playback.

- Publish interactive guides as WebVideo v1 and embed them with `<webvideo-player src="webvideo.json">`.
- Re-sync embedded HTML decks after async framework mount so deep-linked `?scene=` / `?t=` URLs and early seeks land on the target slide instead of slide 1.
- Add a Share button and popover in the web player bar to copy links with optional timestamp, companion panel and tab state, and captions state.
- Keep web presentations paused on the opening or deep-linked frame with the stage Play overlay visible when a browser blocks unmuted `?autoplay=1` audio.

## 1.1.3

- Generate a `poster.jpg` thumbnail and OpenGraph social preview metadata in web builds, with `--public-url` for absolute share-card links.
- Keep word-by-word and text marker highlights clear of neighboring spaces and words by scaling horizontal padding cap to the text height.

## 1.1.2

- Interactive playback preloads slides during opening clips and follows the video clock to avoid skipping speech.
- Enter either fullscreen mode in one click and watch Slidev presentations without the extra Slidev toolbar.

## 1.1.1

- Get specific errors for unsupported soundtrack presets, accent sounds and preset options before rendering.

## 1.1.0

- Add local or generated music to MP4 and interactive exports, with separate music controls in the web player.
- Keep slides aligned with narration when a recording skips frames near the opening trim.

- Identify the presentation by name in browser tabs and the play overlay.

- Browse slide thumbnails in Chapters and follow narration in a dedicated Transcript view.

- Embed looping presentations with hidden controls and a transparent player background.

- Resume presentations with shared playback controls, chapter previews and a resizable companion across preview, web playback and embeds.

- Record or import narration and align English recordings and untimed speech locally for word cues, captions and web playback.

- Reduce pauses on Slidev canvas slides when an animation starts or moves to another area of the slide.
- Use `--quality high` with MP4 builds or `assemble` to retain more detail in the final video.
- Keep HTML and diagram transitions aligned with capture time when encoding slows down.
- Stop FFmpeg when browser recording fails to start.
- Keep shared speech audio and metadata consistent across concurrent builds.
- Resume external caption exports without replacing edited files.
- Keep local diagram paths out of published web bundles.
- Preserve the active preview when a replacement diagram fails to render.
- Recover a published MP4 after an interrupted assembly when its saved checksums match.
- Isolate external diagrams and offer direct or local playback when a remote host blocks the web player.

- Narrate slides with Gemini TTS using your own API key, voice and delivery style.
- Split authoring preview and bundle playback into `slidevideo dev [path]` (live hot-reload authoring on `slidevideo.yaml` with `--tts` and an opt-in Browser Preview Voice toggle) and `slidevideo play [path|url]` (playing built local web bundles or deployed `https://` web bundle URLs with the CLI's current player).
- Unify static web output and merge `export` into `slidevideo build [path] [--web | --format mp4|web|mp4,web] [--offline]` so every deck source (including Slidev inside `deck/`) emits one consistent web bundle structure with live `slidevideo.dev` player updates (plus automatic local `./player.js` fallback), cross-origin `?url=` viewer support, and single-pass MP4 + web builds.
- Extend static web bundles (`slidevideo build --web`) to support Reveal.js, Marp, and standalone MP4 scenes alongside Slidev, diagrams, cards, and Playwright flows, with progressive scene prefetching, a hero play overlay, and timestamped deep-link sharing, and add image overlay rendering, live `CC` captions, and keyboard shortcuts to `slidevideo dev`.
- Add a docked Companion Panel (word-synced teleprompter, chapters, copyable CLI/code snippets, and clickable slide links) and segmented chapter timeline bar to `slidevideo dev`, built web bundles (`slidevideo play`), and `<slidevideo-player>`.
- Recycle the deck preview session on `Reload` (`R`) in `slidevideo dev` when slides or click bounds change in the presentation deck.
- Keep web playback in sync with narration without skipping words when audio starts late.

## 1.0.1

- Add an opt-in `--watermark` CLI flag on `build` and `assemble` (disabled by default) to render an adaptive translucent `slidevideo.io` corner watermark.

## 1.0.0

- Initial public Apache-2.0 open-source release of `@slidevideo/cli` with zero watermarks, local H.264 MP4 rendering up to 4K with `.vtt`/`.srt` captions, interactive browser preview (`slidevideo play`), and standalone static web bundles (`slidevideo export --web`).
- Support Slidev (`.md`), Reveal.js (`.html`), Marp (`.md`), native desktop PowerPoint (`.pptx` on Windows), standalone Excalidraw/Mermaid/SVG diagrams, declarative and module Playwright live web app flows (`flows[]`), local MP4 clips, and deck-free title/section/outro cards from a single `slidevideo.yaml` storyboard.
- Support word-locked reveals, marker highlights, animated underlines, spotlights, vector-sharp `type: camera` pan and zoom, arrows, stamps, laser pointers, frame-fixed overlays, declarative branding chrome, automatic speech caching in `.slidevideo/speech`, built-in Edge TTS and bring-your-own ElevenLabs (with EU residency and provider allowlists), bundled coding-agent `SKILL.md`, and the composite GitHub Action.

