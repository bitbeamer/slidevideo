# Export MP4 and captions

Choose MP4 when the destination needs one video file. For searchable transcripts, companion links and copyable code, [publish the interactive player](./web.md). Use `--format web,mp4` to deliver both.

Check FFmpeg, libx264 and ffprobe, then export. The `--mp4` flag is shorthand for `--format mp4`.

```sh
slidevideo setup --mp4
slidevideo build --mp4 --run runs/demo-001
```

Open `runs/demo-001/final.mp4`. Narrated builds also produce `final.vtt` and `final.srt`. Use `--captions vtt`, `srt`, `both` or `none` to change the selection.

## Choose a quality setting

The storyboard `viewBox` defines the logical stage in CSS pixels. It defaults to 1920 × 1080. MP4 uses the stage dimensions at 30 fps unless you specify another size or rate. For a 16:9 stage, this 4K export increases pixel density while preserving the size of text within the layout.

```sh
slidevideo build --mp4 --width 3840 --height 2160 --fps 30 --quality high
```

Set both dimensions to even numbers with the same aspect ratio as the stage. For example, a 1280 × 800 stage can export at 2560 × 1600. Supported frame rates are 15, 24, 30 and 60. High quality uses H.264 CRF 14 and typically produces larger files than standard quality at CRF 18. Add `--watermark` for a SlideVideo corner mark.

## Rebuild after edits

Omit `--run` for a fresh timestamped folder under `runs/`. Matching takes in `.slidevideo/speech` are reused across builds. Set `--cache-dir` to share a cache or `--no-cache` to bypass it.

Use [soundtracks](./reference/storyboard.md#soundtracks) to add background music. Review the mix, the first and last words, slide changes and captions in the exported video. Normal builds leave timing proof unevaluated. For both video and interactive output, [export both formats together](./web.md).
