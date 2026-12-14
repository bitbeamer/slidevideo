# WebVideo 1.0

A WebVideo is a directory containing [webvideo.json](examples/basic/webvideo.json) and the files it references. Serve it over HTTP or HTTPS. The player can run on a different origin if the asset host permits cross-origin reads.

## Manifest

Validate the root document against [webvideo.v1.json](schemas/webvideo.v1.json). Set `version` to `1` and `format` to `"web"`. Use the same viewport and millisecond clock for the ordered scenes, schedule, narration, captions, overlays and optional chapters. Intervals include their start and exclude their end. Each chapter can carry timed transcript words, code snippets and links.

Scene kinds are `card`, `diagram`, `html-deck`, `media` and `webapp-keyframes`. The last kind references a [keyframe flow](schemas/keyframe-flow.v1.json). Resolve visual assets, keyframe images, audio, captions, overlays, branding and font manifests relative to the directory containing `webvideo.json`. Font filenames resolve beside their font manifest. Keep assets under the video root. A typical layout uses `assets/` for media and `deck/index.html` for an HTML deck. The player supplies its own shell when launched from the command line.

## Playback links

Append these parameters to the player page, for example `index.html?scene=link&panel=1&tab=code`.

| Parameter | Behavior |
| --- | --- |
| `scene=<id>` | Start at the matching chapter, or scene when chapters are absent. |
| `t=<seconds>` | Seek in seconds. Time takes precedence over the chapter. In the chapter’s first second the player starts no earlier than the chapter boundary. |
| `panel=1` or `panel=0` | Open or close the companion. Choose `tab=all` for the transcript, or `chapters`, `code` or `links`. |
| `autoplay=1` | Request playback. Use `muted=1` where the browser blocks audible autoplay. |
| `captions=1` or `captions=0` | Show or hide timed captions. |
| `theme=light` or `theme=dark` | Choose the player theme. |
| `background=transparent` | Make the player background transparent. Scene content retains its own background. |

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
