# Host and embed a player

Export a static site and open it locally.

```sh
slidevideo build --web
slidevideo play
```

The bundle lives in `slidevideo-web/` beside the storyboard. Check the chapters and transcript in the companion panel. Press **T** to toggle it or **/** to search. Stop the local player with **Ctrl+C**.

For both formats in one pass, run the following command. It writes `final.mp4` and `web/` in the same run directory.

```sh
slidevideo build --format mp4,web --run runs/tour-001
```

## Publish the complete directory

Set the final HTTPS URL so social previews use the correct poster and page links. Replace the sample address with your own.

```sh
slidevideo build --web --public-url https://example.com/demo/ --output demo
```

Upload **all** of `demo/` to that location. Keep the relative paths for the deck, runtime, manifest and audio. Open the hosted page in a fresh browser window. By default, eligible bundles check for player updates and fall back to the local player. Pass `--offline` to always use the local player. Music bundles already do this.

## Embed the player

For a bundle hosted under `/demo/` on the same site, add this HTML to your page.

```html
<script type="module" src="/demo/embed.js"></script>
<slidevideo-player src="/demo/index.html" title="Product tour"></slidevideo-player>
```

The [web player](https://slidevideo.dev/play) also generates iframe snippets and share links. To use it with another host, allow cross-origin reads from `https://slidevideo.dev` for the manifest and assets and allow the launcher to frame HTML decks. Otherwise share the bundle page directly.

## Link to a moment

[Open Making of Totality at 18 seconds](https://slidevideo.dev/play/making-of-totality?t=18&panel=1&tab=chapters). Use `scene` for a chapter ID, `t` for seconds, `panel=1` for the companion and `captions=1` for subtitles. A timestamp takes precedence over a chapter. Only share public URLs.
