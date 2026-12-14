# @webvideo/player

Register the Web Component in your browser application.

```js
import '@webvideo/player'
```

```html
<webvideo-player src="/video/webvideo.json" panel="open"></webvideo-player>
```

For static sites, load `embed.js` as a module. The component opens the video’s own `index.html` in a frame. It accepts a video directory, `index.html` or `webvideo.json`. Your application bundle needs only the component. The video host supplies the player and assets. Allow that host in your page’s `frame-src` policy.

For a manifest without a player page, serve this package’s `index.html` and `player.js` together. Set `player-src="/player/index.html"` on the component. Host that page on the video origin to preserve HTML labels in diagrams. A separate player origin requires CORS on the manifest and assets.

See the [specification](https://github.com/webvideo-dev/webvideo/blob/main/SPEC.md) for events and playback links.
