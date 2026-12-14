# Build playable docs

Teach a reader to interpret `git diff --stat`. They can pause on the highlighted word, copy the command and open the Git reference without leaving the lesson. This walkthrough uses Slidev and Edge TTS. Edge sends your narration to an online service. For local audio, [record your own voice](./preview.md) before building.

## Install the CLI

Start with Node.js 22.22.0 or later and npm. Run setup to check Chromium and the Python environment for Edge TTS. Follow the prompts to install missing tools.

```sh
npm install --global @slidevideo/cli@latest
slidevideo --version
slidevideo setup --presentation slidev --provider edge-tts
```

If setup reports missing dependencies, see [Install and configure](./setup.md).

## Create a project

```sh
mkdir my-video
cd my-video
slidevideo init
npm install -D @slidev/cli @slidev/theme-default
slidevideo validate --storyboard slidevideo.yaml
```

The starter puts the visual in `slides.md`. Open `slidevideo.yaml` to see how `resources.snippets` supplies the copyable command and `resources.links` points to the Git reference. You can also start from a [web app](./flows.md), [diagram](./diagrams.md), [card](./storyboard.md) or [deck](./decks.md).

## Hear the first take

```sh
slidevideo dev --tts
```

Open the local URL and press **Play**. Edit the narration while keeping the phrases `green marks` and `insertions`, save the file, then press **R** in the player to reload. Stop the server with **Ctrl+C**.

## Build and play the site

```sh
slidevideo build
slidevideo play
```

The default build creates `slidevideo-web/`. The player reads `webvideo.json` to display the scene and its resources. Open the printed URL and play the video. Watch the highlight on **insertions** and copy the command from the companion panel. See [MP4 export](./video.md) for a video file with captions.

Next, [publish the player](./web.md) and link to `?scene=opening&panel=1&tab=code` to open the command directly.

## License

SlideVideo is open source under the [Apache License 2.0](https://github.com/bitbeamer/slidevideo/blob/main/LICENSE). External voice services have their own terms and pricing.
