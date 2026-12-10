# Native PowerPoint fixture

This deck uses native PowerPoint shapes, a click-triggered Fade reveal and an embedded MP4. Its storyboard uses the same schema and speech as the Slidev fixture. The clip bytes match `../slidev/public/clip.mp4`, which supplies source audio for final assembly.

## Produce the video

Run from the repository root on Windows with desktop PowerPoint, FFmpeg, ffprobe and SlideVideo installed. Keep the desktop unlocked and available for the native slideshow. Use `slidevideo.cmd` in PowerShell if execution policy blocks the generated `.ps1` launcher.

```sh
slidevideo validate --storyboard tests/fixtures/powerpoint/slidevideo.yaml --json
slidevideo build --storyboard tests/fixtures/powerpoint/slidevideo.yaml --run runs/powerpoint-001 --cache-dir tests/fixtures/slidev/fixtures/speech --json
```

Both commands must exit zero with `status: completed`. The build reuses matching retained Edge speech. Normal production returns `timing_status: not_evaluated` and saves `runs/powerpoint-001/final.mp4` for your review. Use a fresh run directory after changing inputs. Staged production and resume use the existing CLI and retain the run's verification mode.

The slides are named `overview`, `details` and `clip`. The second slide has one native Fade reveal. The embedded video shape is named `demo-clip`. Narration continues across the phrase-triggered slide change, then the reveal and clip run at resolved times.

Read [PowerPoint compatibility](../../../docs/production.md#powerpoint-compatibility) for supported effects, media controls, desktop requirements and fidelity limits. `--verify-timing` explicitly requests decoded proof in a new run; normal delivery does not imply accepted synchronization.

## Regenerate the authored deck

The [marker storyboard](slidevideo-markers.yaml) uses the existing PPTX, a whole-shape highlight on `overview` shape ID 2, and a later explicit region. It needs no deck changes or helper script. On Windows, inspect native identities before production:

```sh
slidevideo inspect --deck tests/fixtures/powerpoint/slides.pptx --json
slidevideo inspect --storyboard tests/fixtures/powerpoint/slidevideo-markers.yaml --width 1280 --height 720 --json
slidevideo build --storyboard tests/fixtures/powerpoint/slidevideo-markers.yaml --run runs/powerpoint-markers-001 --cache-dir tests/fixtures/slidev/fixtures/speech --width 1280 --height 720 --json
```

Require exit zero and JSON `status: completed`. Review shape and region placement, two-second duration and removal, then repeat at another matching 16:9 output size in a fresh run. Check `recording/geometry.json` and `recording/annotation-geometry.json`. Native annotation execution and the Canvas native package on Windows remain unverified by Linux checks. Add `--verify-timing` in a new run only when decoded proof is wanted. Cancellation must close only the run's own presentation and recorder.

The tracked `slides.pptx` is the input. Its authoring helper is optional and needs Windows PowerPoint:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/fixtures/powerpoint/author.ps1
```

This command recreates only this fixture's PPTX. It reports three authored slides. It embeds the tracked Slidev fixture clip and creates native PowerPoint objects rather than exporting slide images. Regeneration changes the deck fingerprint, so use a new production run afterward.
