# WebVideo

WebVideo is an open format for interactive video. A [webvideo.json manifest](examples/basic/webvideo.json) places native browser visuals (`html`, `svg`, `image`, `video`), audio, captions, and vector effects on one timeline. Viewers can search a transcript, jump to a chapter, copy code, or follow links while watching.

## Play a video

With Node.js 22 or later, run the launcher against the included example or a hosted manifest. Open the address it prints.

```sh
npx @webvideo/play ./examples/basic
npx @webvideo/play https://example.org/video/webvideo.json
```

## Embed a video

Import `@webvideo/player` in your browser application. Point the element at a video with a player page beside its manifest.

```html
<webvideo-player src="/video/webvideo.json" panel="open"></webvideo-player>
```

To try the static examples, serve the repository root over HTTP and open [the player](examples/basic/index.html) or [the embed](examples/basic/embed.html).

## Reference

- [WebVideo 1.0 specification](SPEC.md)
- [Manifest JSON Schema](schemas/webvideo.v1.json)
- [Player installation](packages/player/README.md) and [launcher options](packages/play/README.md)

This repository contains generated distributions from [the canonical source](https://github.com/bitbeamer/slidevideo). Submit changes there. WebVideo uses the [Apache License 2.0](LICENSE).
