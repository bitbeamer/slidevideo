# WebVideo 1.0

A WebVideo consists of a UTF-8 JSON document named `webvideo.json` and the files it references. A conforming manifest must satisfy the [v1 schema](schemas/webvideo.v1.json) and the timing and reference rules below.

## Directory and references

Serve the directory over HTTP or HTTPS. Resolve asset paths against the directory containing `webvideo.json`, including images in keyframe flows. Resolve font files relative to their font manifest. Asset paths must stay inside the video directory. Companion links may point outside it.

The [basic example](examples/basic/webvideo.json) contains two silent cards. The manifest references no media files. Its sibling player page loads the runtime from the host.

```text
webvideo.json
index.html
```

The player page (`index.html`) is optional. A separate player can load the manifest. The command-line player supplies its own page. When the player and assets use different origins, the asset host must allow cross-origin reads.

A typical directory uses `assets/` for media and `deck/index.html` for an HTML deck. Resolve visual assets, audio, captions, overlays, branding and font manifests relative to `webvideo.json`.

## Document and clock

Use one viewport and one clock for all scenes, actions, audio, captions, overlays and chapters. Set `version` to `1` and `format` to `"web"`. Record the generation time in `generated_at`. The root `duration_ms` defines the length of the presentation. All `start_ms` and `end_ms` values use milliseconds from the start of the presentation, including times inside chapters.

An interval includes its start and excludes its end. At 5000 ms the first card below ends and the `link` card begins. Seeking must reconstruct the visible state at the target time.

```json
{
  "id": "intro",
  "kind": "card",
  "start_ms": 0,
  "end_ms": 5000,
  "card": {
    "layout": "title",
    "title": "Explore WebVideo",
    "subtitle": "Press ] for the next chapter"
  }
}
```

## Geometry

`viewport` defines the logical stage. Use even integers for `width` (640–3840) and `height` (360–2160). Preserve its aspect ratio when scaling. An SVG can express this coordinate space with `viewBox="0 0 1280 720"` for a 1280 × 720 stage.

Normalized coordinates range from 0 to 1. Measure x from the left and y from the top. Multiply horizontal values by the reference width and vertical values by its height. On that stage, the point (0.25, 0.5) maps to (320, 360) before display scaling.

## Scenes

Order `scenes` by time. Give each scene a unique `id`, a `kind` and a time interval. The kind determines the stage content.

| Kind | Required content |
| --- | --- |
| `card` | A `card` object containing the layout and text. |
| `diagram` | A `diagram` identifier and an `svg` path. |
| `media` | A `media` identifier and a `src` path. |
| `html-deck` | An `adapter`, a deck `src` and a `slide` identifier. |
| `webapp-keyframes` | A `flow`, a `beat` and a `manifest` conforming to the [keyframe flow schema](schemas/keyframe-flow.v1.json). |

## Schedule and layers

Set `schedule.version` to `1` and `schedule.duration_ms` to the document duration. Supply `actions`, `media` and `annotations`, even when empty. Actions refer to scenes by ID. A `speak` action identifies its audio segment by name. Use `camera` for scheduled camera movements. Supply the root `overlays` array for timed content drawn over the stage.

## Audio and captions

Each entry in `audio` identifies a `segment`, its `src`, its `text`, its `duration_ms` and its interval on the clock. A recording may finish before the scene changes. Use `soundtrack` for optional background audio.

Each entry in `captions.cues` contains an `index`, `text` and a time interval. For a silent presentation without captions, use `"audio": []` and `"captions": { "cues": [] }`.

## Chapters and companion content

Optional `chapters` provide navigation. Each chapter specifies `id`, `index`, `kind`, `title`, its interval and three arrays. Use empty arrays for absent content.

- `transcript` groups text by segment. Timed words let a viewer jump to a word.
- `snippets` contain copyable examples. A code example includes `kind: "code"`, `language` and `code`.
- `links` contain a viewer-facing `label` and a destination `url`.

## Playback URLs

Append query parameters to the player page. For example, `index.html?scene=link&panel=1&tab=code` opens the chapter named `link` with its code panel visible.

| Parameter | Meaning |
| --- | --- |
| `scene` | Select a chapter by ID, or a scene if chapters are absent. |
| `t` | Seek in **seconds**. Time takes precedence. If the time falls in the same whole second as the chapter start, playback cannot begin before that start. |
| `panel` | Open (`1`) or close (`0`) the companion. |
| `tab` | Choose `all` for the transcript, or `chapters`, `code` or `links`. |
| `captions` | Show (`1`) or hide (`0`) captions. |
| `autoplay`, `muted`, `loop` | Set to `1` to request automatic playback, start muted or repeat. Browser playback policies apply. |
| `theme`, `background` | Choose `light` or `dark`. Set `background=transparent` to clear the player background. |

Press `[` or `]` to step between chapters, `/` to search and `T` to toggle the companion. Select a transcript word to seek.

## Web Component

Import `@webvideo/player` or load `embed.js` as a module. Set `src` to a directory, `index.html` or `webvideo.json`. The component opens the video’s own player page in an iframe. The embedding site must allow the frame, and the video host must permit embedding. When the page and video share an origin, the video assets require no cross-origin reads.

For a manifest without a sibling page, set `player-src` to a trusted player page such as `/player/index.html`. The component passes the manifest URL in the page’s `url` parameter. A player on a different origin requires CORS and removes embedded HTML from remote SVGs. Use `aspect-ratio="4 / 3"` to size the frame and stage before the manifest loads.

```html
<webvideo-player src="./webvideo.json" panel="open" scene="link"></webvideo-player>
```

Use the `start` attribute for seconds. The element accepts `play()`, `pause()`, `restart()`, `seek(ms)`, `setRate(rate)` and `setMuted(boolean)`. Listen for bubbling, composed CustomEvents on the element.

- `webvideo:ready` signals the first playable state. `webvideo:state` reports status, elapsedMs, durationMs, sceneId, playbackRate and muted in `event.detail`.
- `webvideo:ended` and `webvideo:error` signal completion and failure.
- `webvideo:chapter` reports the active chapter’s sceneId, index, title and startMs.
- `webvideo:copy` and `webvideo:link` report companion interactions.
