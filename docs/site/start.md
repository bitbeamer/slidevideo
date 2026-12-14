# Make your first video

Create a one-slide presentation, hear its narration and export an interactive web video. This walkthrough uses Slidev and Edge TTS. Edge sends your narration to an online service. For local audio, [record your own voice](./preview.md) before building.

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

The starter explains `git diff --stat` with a zoom, a word highlight and a copyable command. To start from your own material, choose one of `--deck slides.md`, `--diagram map.svg` (also `.mmd` or `.excalidraw`), `--flow demo.flow.mjs`, `--flow https://example.org/` or `--card "Project overview"` with `slidevideo init`.

## Hear the first take

```sh
slidevideo dev --tts
```

Open the local URL and press **Play**. Edit the narration while keeping the phrases `green marks` and `insertions`, save the file, then press **R** in the player to reload. Stop the server with **Ctrl+C**.

## Export and review

```sh
slidevideo build
slidevideo play
```

Open the printed URL and play the video. Watch the highlight on **insertions** and copy the command from the companion panel. See [MP4 export](./video.md) for a video file with captions.

Next, [add a second slide](./storyboard.md) or [publish a web player](./web.md).

## License

SlideVideo is open source under the [Apache License 2.0](https://github.com/bitbeamer/slidevideo/blob/main/LICENSE). External voice services have their own terms and pricing.
