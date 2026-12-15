# WebVideo 1.0 Specification

A WebVideo is a UTF-8 JSON document named `webvideo.json` (or `webvideo.<lang>.json` for localized variants) paired with the browser-native assets it references. A conforming manifest must satisfy the [WebVideo 1.0 JSON Schema](schemas/webvideo.v1.json) and the timing, compositing, and protocol rules below.

WebVideo defines presentations strictly in terms of the four visual primitives a web browser natively renders—**`html`**, **`svg`**, **`image`**, and **`video`**—alongside Web Audio, multi-track captions, vector camera moves, vector attention effects, chapters, cuts, and stage interactions.

## Directory layout and references

Serve the video directory over HTTP or HTTPS. Resolve every relative path in `webvideo.json` (visual `src`, `frames[].src`, `audio[].src`, `soundtrack.src`, `captions[].vtt`, `poster`, `fonts`, `locales[].src`, and `files[].path`) against the directory containing the active manifest. Asset paths must stay inside the video directory. Companion links and interaction links may point outside it.

```text
webvideo.json
webvideo.de.json        # optional localized manifest
index.html              # optional sibling player shell
assets/
  diagram.svg
  narration-01.wav
  clip.mp4
views/
  main/index.html       # isolated HTML view subfolder
```

The player page (`index.html`) is optional. A separate player page (such as `/play/?url=...`) or `@webvideo/play` can load the manifest directly. When the player and assets use different origins, the asset host must permit cross-origin reads (CORS).

The [basic example](examples/basic/webvideo.json) demonstrates a minimal two-chapter manifest with SVG visuals and a deep-link snippet.

## Document metadata and master clock

Set `version` to `1`, define the logical stage in `viewport` (even integers: `width` 640–3840, `height` 360–2160), and specify total length in `duration_ms` (`> 0`). Optional top-level metadata includes `title`, `description`, `lang` (BCP-47), `poster`, `background` (CSS hex color, default `#0b0f19`), `accent` (CSS hex color), `generated_at` (ISO-8601), `fonts` (relative path to a font manifest), and `files[]` (complete relative file inventory with optional `bytes` and `sha256` for deterministic offline/PWA precaching).

All `start_ms`, `end_ms`, and `at_ms` values share one master clock measured in milliseconds from `0`. Intervals are half-open `[start_ms, end_ms)`: an item is active when `start_ms <= t < end_ms`. Seeking to any timestamp `t` must deterministically reconstruct the visible, audio, and effect state at `t`.

## Geometry and coordinate spaces

Normalized coordinates range from `0` to `1` along each axis, measured from the top-left corner (`x: 0, y: 0`) to the bottom-right corner (`x: 1, y: 1`). Multiply `x` and `width` by `viewport.width` and `y` and `height` by `viewport.height`. Preserve the viewport aspect ratio when scaling to display size.

Every visual layer belongs to one of two coordinate spaces:

- **`space: "stage"`** *(default)*: Transforms with scheduled `camera[]` pans and zooms.
- **`space: "frame"`**: Stays pinned to the player viewport frame (used for picture-in-picture video, corner logos, and HUD overlays).

## Visual layers (`visuals[]`)

Order `visuals[]` by `start_ms`, then ascending `z`. Intervals **may overlap** across layers to compose crossfades, vector callouts over HTML views, watermarks, split screens, and circular picture-in-picture video.

```json
{
  "id": "intro",
  "kind": "svg",
  "src": "assets/intro.svg",
  "title": "Explore WebVideo",
  "start_ms": 0,
  "end_ms": 5000
}
```

### Shared layer properties

Every visual supports the same spatial, framing, and animation envelope:

| Field | Default | Meaning |
| --- | --- | --- |
| `id`, `start_ms`, `end_ms` | *(required)* | Unique layer ID and active half-open interval `[start_ms, end_ms)`. |
| `box` | `{ x: 0, y: 0, width: 1, height: 1 }` | Normalized placement box inside the viewport. |
| `z` | `0` | Stacking order within the layer's `space`. |
| `space` | `"stage"` | `"stage"` (follows camera) or `"frame"` (pinned to frame). |
| `opacity` | `1` | Layer opacity (`0..1`). |
| `fit` | `"contain"` | Media fitting mode (`"contain"` or `"cover"`). |
| `crop` | — | Normalized source crop `{ x, y, width, height }` applied before fitting. |
| `radius` | `0` | Corner radius normalized to `min(boxPxWidth, boxPxHeight)`; `0.5` produces a circle. |
| `shadow` | `false` | Drop shadow for inset or picture-in-picture boxes. |
| `background` | — | CSS hex backdrop fill behind transparent content. |
| `enter`, `exit` | — | Layer transitions (`type`: `"fade"`, `"scale"`, `"slide-up"`, `"slide-left"`; `duration_ms`). |
| `motion` | — | Keyframed layout and path animation (`interpolation`: `"linear"` or Catmull-Rom `"smooth"`, `keyframes[]` with `at_ms`, `box`, `x`, `y`, `crop`, `radius`, `opacity`, `scale`, `rotation_deg`, `easing`). |

### The four visual primitives

| `kind` | Payload | Behavior |
| --- | --- | --- |
| **`html`** | `src`, optional `view`, `steps: [{ at_ms, step }]`, `media: [{ target, segments }]`, `interactive_on_pause` (default `true`) | Renders an external HTML document in a pooled `<iframe>`. Give each distinct HTML app its own subfolder (e.g. `views/main/index.html`) so relative assets stay isolated. Consecutive non-overlapping layers sharing `src` reuse one kept-alive iframe; overlapping layers allocate separate pooled iframes. When paused and `interactive_on_pause` is not `false`, pointer events pass into the iframe for text selection and inspection. |
| **`svg`** | `src` | Renders a vector `.svg` graphic at display resolution. |
| **`image`** | `src` **or** `frames: [{ at_ms, src }]` | Renders a single raster image (`PNG`, `JPEG`, `WebP`, `AVIF`, `GIF`) or a timed frame sequence where seeking picks the latest frame with `at_ms <= t`. |
| **`video`** | `src`, optional `segments[]`, `muted`, `volume` | Renders an `MP4` or `WebM` video layer. Conforming players support at least 3 simultaneously active video layers. If `segments[]` is provided, each segment specifies `{ start_ms, end_ms, trim_start_ms, rate, muted, volume }`; gaps before, between, or after segments freeze-hold on the nearest video frame. |

## HTML view bridge protocol (`postMessage`)

Players communicate with `kind: "html"` iframes using framework-neutral `postMessage` events. Players **must** match `event.source === iframe.contentWindow` so concurrent HTML layers never cross-talk.

| Direction | `data.type` | Payload | Purpose |
| --- | --- | --- | --- |
| Player → HTML | `webvideo:step` | `{ view, step, seek, elapsedMs, playing, rate, muted, media }` | Activates view/step and syncs embedded `<video>` segments. |
| HTML → Player | `webvideo:applied` | `{ view, step }` | Confirms async view/step mount completed. |
| Player → HTML | `webvideo:measure` | `{ requestId, view, step, targets }` | Requests normalized bounding boxes for semantic selectors inside the view. |
| HTML → Player | `webvideo:geometry` | `{ requestId, geometry }` | Returns measured boxes (`{ box, boxes, words }`) for same- and cross-origin views. |
| HTML → Player | `webvideo:navigate` | `{ view, step }` | Aligns the player timeline when a viewer navigates a paused HTML view. |
| HTML → Player | `webvideo:key` | `{ key, code }` | Forwards player keyboard shortcuts (`Space`, `[`, `]`, `T`, `F`, `/`). |

Static HTML pages without JavaScript work automatically: the player reveals the iframe after `load` and a short fallback timeout if no `webvideo:applied` message arrives.

## Audio, soundtrack ducking, and captions

- **`audio[]`**: Discrete clips placed on the master clock (`id`, `kind: "speech" | "sfx"` defaulting to `"speech"`, `src`, `start_ms`, `end_ms`, `duration_ms`, optional `trim_start_ms`, `volume`, `speaker`, `text`).
- **`soundtrack`**: Background music track (`src`, `duration_ms`, `volume`, `fade_in_ms`, `fade_out_ms`) with optional automatic **`ducking`** (`{ gain, attack_ms, release_ms }`) that attenuates the soundtrack during active `kind: "speech"` clips.
- **`captions[]`**: Multi-language subtitle tracks (`lang`, `label`, optional `default`, `vtt`, `cues: [{ index, start_ms, end_ms, text, speaker }]`) sharing the master clock.

## Stage camera and vector effects

- **`camera[]`**: Scheduled pans and zooms (`id`, `start_ms`, `end_ms`, optional `visual`, `target`, `padding`, `transition_ms`, `easing`) applied to all `space: "stage"` layers.
- **`effects[]`**: Time-resolved vector attention overlays supporting seven kinds: `highlight` (with optional `words[]` reveal), `underline` (with optional `words[]` + wipe), `spotlight`, `laser`, `arrow`, `stamp`, and `cursor` (`samples[]` + `clicks[]`).
  - When `visual` is set, coordinates and selectors are local (`0..1`) to that visual's `box`, and the effect composites directly above that visual, inheriting its `z`, `space`, and motion transform.
  - When `visual` is omitted, coordinates are stage-wide (`0..1`) in `space: "stage"`, above stage visuals and below `space: "frame"` layers.
  - `EffectTarget` accepts semantic `selector` / `text` alongside fallback `box` / `boxes` so live HTML views can re-measure dynamically while static/cross-origin layers fall back cleanly.

## Chapters, cuts, interactions, and localization

- **`chapters[]`**: Navigation entries (`id`, `index`, `title`, `start_ms`, `end_ms`, `transcript[]` with timed `words[]`, copyable `snippets[]` of kind `"code"` or `"terminal"`, and `links[]`).
- **`cuts[]`**: Named chapter subsets (`id`, `label`, `chapters[]`) played on the same manifest by skipping excluded chapter intervals.
- **`interactions[]`**: Timed stage overlays (`id`, `start_ms`, `end_ms`, `kind: "cta" | "hotspot" | "choice"`, optional `visual`, `pause: "start" | "end"`, `label`, `target`, `action`, `choices[]`).
- **`locales[]`**: Alternate localized manifests (`lang`, `label`, `src`, such as sibling `webvideo.de.json`) sharing neutral `assets/` while keeping each language's own word-locked timing. Switching languages preserves the active `chapterId`.

## Playback URLs

Append query parameters to the player page. For example, `index.html?chapter=link&panel=1&tab=code` opens the chapter named `link` with its code tab visible.

| Parameter | Meaning |
| --- | --- |
| `chapter` | Jump to a chapter by ID (or a visual layer ID if chapters are absent). |
| `t` | Seek in **seconds**. Time takes precedence; if it falls in the same whole second as the selected chapter start, playback begins at or after the chapter start. |
| `lang` | Select a localized manifest matching `locales[].lang`. |
| `cut` | Select a named cut from `cuts[].id`. |
| `panel` | Open (`1`) or close (`0`) the companion panel. |
| `tab` | Choose `all` (transcript), `chapters`, `code`, or `links`. |
| `captions` | Show (`1`) or hide (`0`) captions. |
| `autoplay`, `muted`, `loop` | Set to `1` to request autoplay, start muted, or loop. |
| `rate`, `volume` | Initial playback multiplier and volume (`0..1`). |
| `theme`, `accent`, `background`, `controls` | `dark` or `light` theme, hex accent, `transparent` background, or `controls=hidden`. |

## Web Component (`<webvideo-player>`)

Import `@webvideo/player` or load `embed.js` as an ES module. Set `src` to a directory, `index.html`, `webvideo.json`, or a localized `webvideo.<lang>.json`. Use `player-src` for manifests hosted without a sibling player page.

```html
<webvideo-player src="./webvideo.json" panel="open" chapter="link"></webvideo-player>
```

Supported attributes include `src`, `player-src`, `title`, `aspect-ratio`, `chapter`, `start`, `lang`, `cut`, `autoplay`, `muted`, `loop`, `rate`, `volume`, `captions`, `panel`, `tab`, `transcript`, `theme`, `accent`, `background`, and `controls`.

Methods: `play()`, `pause()`, `restart()`, `seek(ms)`, `setRate(rate)`, `setMuted(boolean)`, `setVolume(n)`, `setChapter(id)`, `setCut(id)`, and `setLang(lang)`.

Bubbling, composed `CustomEvent` events dispatched on the element:

- `webvideo:ready` — First playable state is ready.
- `webvideo:state` — Playback state update (`status`, `elapsedMs`, `durationMs`, `chapterId`, `cutId`, `lang`, `playbackRate`, `muted`).
- `webvideo:chapter` — Active chapter changed (`chapterId`, `index`, `title`, `startMs`).
- `webvideo:copy` / `webvideo:link` — Companion snippet copied or link followed.
- `webvideo:interaction` — Stage CTA, hotspot, or choice activated.
- `webvideo:ended` / `webvideo:error` — Playback completed or failed.
