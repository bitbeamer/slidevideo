# Make your first video

Create a one-slide presentation, hear its narration and export a captioned MP4. This walkthrough uses Slidev and Edge TTS. Edge sends your narration to an online service. For local audio, [record your own voice](./preview.md) before building.

## Install the CLI

Start with Node.js 22.22.0 or later and npm. Run setup to check Chromium, FFmpeg, ffprobe and the Python environment for Edge TTS. Follow the prompts to install missing tools.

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

Open `slides.md` to see the slide titled **Welcome**. Open `slidevideo.yaml` to find the sentence the narrator will read and the one-second pause that follows it.

## Hear the first take

```sh
slidevideo dev --tts
```

Open the local URL and press **Play**. Change the sentence under `narration`, save the file, then press **R** in the player to reload. Stop the server with **Ctrl+C**.

## Export and review

```sh
slidevideo build
```

Open `final.mp4` in the printed run directory. Check the last word and the pause before the video ends. The same directory contains VTT and SRT captions.

Next, [add a second slide](./storyboard.md) or [publish a web player](./web.md).

## License

SlideVideo is open source under the [Apache License 2.0](https://github.com/bitbeamer/slidevideo/blob/main/LICENSE). External voice services have their own terms and pricing.
