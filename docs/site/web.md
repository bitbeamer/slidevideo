# Host and embed a player

`slidevideo build` creates a static site in `slidevideo-web/` beside the storyboard. The player reads the scenes, timing, chapter resources and asset paths from [`webvideo.json`](https://webvideo.dev/schemas/webvideo.v1.json). See the [v1.0 format specification](https://webvideo.dev/spec) for the document structure and playback parameters.

## Play a bundle

```sh
slidevideo build
slidevideo play
```

Open the printed address. Press **T** to toggle the companion, **/** to search and **[** or **]** to change chapters. Press **Ctrl+C** in the terminal to stop the server.

Readers with Node.js can use the standalone launcher on a downloaded bundle or a deployed HTTPS manifest. Run either command.

```sh
npx @webvideo/play ./slidevideo-web
npx @webvideo/play https://webvideo.dev/examples/minimal/webvideo.json
```

## Publish the complete directory

Choose a destination URL and replace the example address before building. The public URL supplies absolute page and poster links for social previews.

```sh
slidevideo build --public-url https://docs.example.org/tour/ --output tour
```

Upload all of `tour/` at that address. Keep `index.html`, `webvideo.json`, `player.js`, `embed.js`, `runtime/`, `assets/` and any `deck/` together. Open the hosted page in a fresh browser window. Deployed bundles normally load player updates and fall back to their local copy. Use `--offline` to select the local player. Bundles with a soundtrack already use it.

For both a site and a video file, run `slidevideo build --format web,mp4 --run runs/tour-001`. Publish `runs/tour-001/web/` and use `runs/tour-001/final.mp4` for the [MP4 download](./video.md).

## Embed the player

For a bundle hosted at `/tour/`, load the module once on the parent page. The custom element opens the bundle’s `index.html` in an iframe.

```html
<script type="module" src="/tour/embed.js"></script>
<webvideo-player src="/tour/webvideo.json" title="Product tour"></webvideo-player>
```

For sites that accept HTML without scripts, embed the player page directly. The examples below use a published diagram so you can try them before hosting your own video. Replace the example URL with your own player page and adjust the aspect ratio to match the storyboard.

```html
<iframe src="https://webvideo.dev/examples/minimal/index.html?embed=1"
  title="From point to triangle" loading="lazy" allowfullscreen
  style="width:100%;aspect-ratio:16/9;border:0"></iframe>
```

Allow the video origin in the parent page’s `frame-src` policy and permit the parent site to frame the player page. A remotely hosted player page can load assets from its own origin. A separate player that fetches the manifest from another origin needs cross-origin access to the manifest and assets.

## VitePress

Copy `tour/` into `docs/public/tour/` for a site rooted at `docs/` and served at `/`. Merge the following options into `docs/.vitepress/config.mjs`.

```js
import { defineConfig } from 'vitepress'

export default defineConfig({
  head: [['script', { type: 'module', src: '/tour/embed.js' }]],
  vue: {
    template: {
      compilerOptions: { isCustomElement: tag => tag === 'webvideo-player' }
    }
  }
})
```

Paste the element into a Markdown page. For a site under a subpath, include it in both the module and manifest URLs.

```html
<webvideo-player src="/tour/webvideo.json" title="Product tour"></webvideo-player>
```

## Mintlify

Paste this into an MDX page to keep the diagram beside the instruction it illustrates.

```mdx
<iframe
  title="From point to triangle"
  src="https://webvideo.dev/examples/minimal/index.html?embed=1"
  width="100%" height="400" allowFullScreen
/>
```

## Docusaurus

Place the bundle in `static/tour/` and use this in a `.mdx` page. `useBaseUrl` includes the site’s configured base path.

```mdx
import useBaseUrl from '@docusaurus/useBaseUrl';

export const Tour = () => (
  <iframe title="Product tour" src={useBaseUrl('/tour/index.html?embed=1')}
    style={{ width: '100%', aspectRatio: '16 / 9', border: 0 }} allowFullScreen />
);

<Tour />
```

## Fumadocs

For a Next.js site served at `/`, put the bundle in `public/tour/`. Add the frame to the MDX page where readers need the walkthrough.

```mdx
<iframe
  title="Product tour"
  src="/tour/index.html?embed=1"
  style={{ width: '100%', aspectRatio: '16 / 9', border: 0 }}
  loading="lazy" allowFullScreen
/>
```

## Astro and Starlight

Copy the bundle into `public/tour/`. Save this as `src/components/Tour.astro` for a site served at `/`.

```astro
<script is:inline type="module" src="/tour/embed.js"></script>
<webvideo-player src="/tour/webvideo.json" title="Product tour"></webvideo-player>
```

In `src/content/docs/guide.mdx`, import the component and place it under a heading.

```mdx
import Tour from '../../components/Tour.astro';

## Follow the walkthrough

<Tour />
```

## GitHub Pages

Place `tour/` beside the HTML page in your published directory. Relative paths keep the repository prefix on project sites such as `https://owner.github.io/project/`.

```html
<script type="module" src="./tour/embed.js"></script>
<webvideo-player src="./tour/webvideo.json" title="Product tour"></webvideo-player>
```

If you use Jekyll, make sure the complete bundle reaches the published directory. Open `./tour/index.html` on the deployed site to check it.

## Link to a moment

[Open the triangle chapter with its code](https://webvideo.dev/examples/minimal/?scene=triangle&panel=1&tab=code). Use `scene` for a chapter ID, `t` for seconds, `panel=1` for the companion and `captions=1` for subtitles. A timestamp takes precedence over a chapter. A direct link lets a reader return to one step from a pull request or a support answer.
