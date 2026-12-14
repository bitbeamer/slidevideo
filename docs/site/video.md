# Export MP4 and captions

Use `viewBox: { width: 1280, height: 800 }` in `slidevideo.yaml` for a 16:10 stage. The default stage is 1920 × 1080 CSS pixels. WebVideo stores these dimensions in `webvideo.json` as `viewport`. MP4 defaults to the stage size at 30 fps. Pass `--width` and `--height` together to change MP4 resolution while preserving the aspect ratio.

From your project directory, validate the inputs and build a video.

```sh
slidevideo validate --storyboard slidevideo.yaml
slidevideo build --mp4 --run runs/demo-001
```

Open `runs/demo-001/final.mp4`. Narrated builds also produce `final.vtt` and `final.srt`. Use `--captions vtt`, `srt`, `both` or `none` to change the selection.

## Choose a quality setting

The default is 1920 × 1080 at 30 fps. For small text or detailed diagrams, try this higher-quality export.

```sh
slidevideo build --mp4 --width 3840 --height 2160 --fps 30 --quality high
```

Set both dimensions to even numbers. Supported frame rates are 15, 24, 30 and 60. High quality uses H.264 CRF 14 and typically produces larger files than standard quality at CRF 18. Add `--watermark` for a SlideVideo corner mark.

## Rebuild after edits

Omit `--run` for a fresh timestamped folder under `runs/`. Matching takes in `.slidevideo/speech` are reused across builds. Set `--cache-dir` to share a cache or `--no-cache` to bypass it.

Use [soundtracks](./reference/storyboard.md#soundtracks) to add background music. Review the mix, the first and last words, slide changes and captions in the exported video. Normal builds leave timing proof unevaluated. For both video and interactive output, [export both formats together](./web.md).
