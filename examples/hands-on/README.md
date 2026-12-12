# SlideVideo hands-on walkthrough

This example produces a narrated `1920x1080` hands-on walkthrough. Using the [slidev-theme-slidevideo](../slidev-theme-slidevideo/README.md) theme and the same ElevenLabs `George` voice (`JBFqnCBsd6RMkjVDRZzb`, speed `0.88`) as [examples/marketing](../marketing/README.md), it simulates a real coding-agent terminal session from installation through iteration and localization, then plays excerpts from the actual German and British English MP4 outputs.

## Slide sequence

1. `hands-on-cover` (`cover`, dark) introduces the four-prompt journey from clean machine to localized 1080p videos.
2. `install-and-verify` (`demo`, paper) simulates the interactive terminal install via `https://slidevideo.dev/llms.txt` using phrase-locked `v-click` reveals and a `READY` check stamp.
3. `first-video-prompt` (`demo`, deep) walks through the single brief that created the illustrated German Mau-Mau deck and first 1080p MP4.
4. `iterate-like-code` (`two-cols`, paper) steps through four real review prompts alongside cached-speech reuse and Git diffability cards.
5. `result-german` (`demo`, dark, `flush: true`) embeds and plays the opening clip (`public/maumau-de-clip.mp4`) with original German ElevenLabs audio.
6. `localize-one-prompt` (`demo`, deep) simulates the single-prompt English localization while reusing all six illustrations.
7. `result-english` (`demo`, dark, `flush: true`) embeds and plays the localized British English opening clip (`public/maumau-en-clip.mp4`) with original audio.
8. `commit-to-git` (`demo`, deep) simulates committing the plain-text slides, storyboards, styles, and artwork to Git while keeping build runs and speech caches ignored, ready for pull-request review.
9. `takeaways-for-teams` (`grid`, paper) summarizes how to treat walkthrough videos like living docs—iterating, localizing, and starting with one prompt.

## Validate and build

Configure `ELEVENLABS_API_KEY` or save a key with `slidevideo setup`, then run from the repository root:

```sh
slidevideo inspect --storyboard examples/hands-on/slidevideo.yaml --json
slidevideo validate --storyboard examples/hands-on/slidevideo.yaml --json
slidevideo build --storyboard examples/hands-on/slidevideo.yaml --run runs/hands-on-001 --json
```

To preview the storyboard interactively in a browser without rendering an MP4:

```sh
slidevideo play --storyboard examples/hands-on/slidevideo.yaml
```
