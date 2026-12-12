# SlideVideo marketing video

This example produces a two-minute `1920x1080` narrated overview of SlideVideo. The deck in [slides.md](slides.md) uses the [slidev-theme-slidevideo](../slidev-theme-slidevideo/README.md) theme, and [slidevideo.yaml](slidevideo.yaml) configures the ElevenLabs `George` voice ID `JBFqnCBsd6RMkjVDRZzb` at speed `0.88`.

## Slide sequence

The presentation covers eight slides and holds each slide for `2.5` to `3.0` seconds after its narration ends:

1. `what-is-slidevideo` uses the `cover` layout to introduce SlideVideo, zooming into and spotlighting the YAML storyboard window.
2. `why-no-mic` uses the `grid` layout to explain why strong material stays unrecorded when live microphones are required.
3. `easy-rerendering` uses the `two-cols` layout to contrast full re-shoots with editing one changed sentence and reusing cached speech, stamping the left live-recording card (`#card-retake`) with a rotated `OUTDATED` `stamp` (`pop` motion + `cross` symbol) before combining a smooth `zoom`, a card `spotlight`, and an inline `darken` highlight on the right card.
4. `word-sync-and-effects` uses the `demo` layout to reveal an interactive **Effects playground** on cue and demonstrate word-level `highlight` (`follow`), animated `wipe` `underline`, `fade` `spotlight`, `ease` `zoom`, and a glowing `laser` pointer sweep live on cue.
5. `ai-ready-workflow` uses the `grid` layout to cover authoring slides, running `slidevideo skill`, and translating decks with coding agents.
6. `tts-providers` uses the `two-cols` layout to compare free Edge TTS and bring-your-own-key ElevenLabs voices, opening with a target-anchored `laser` glide between the two cards.
7. `conclusion` uses the `fact` layout to summarize repeatable, zero-retake `1080p` video publishing from plain text.
8. `next-steps` uses the `default` layout (`surface: dark`) to spotlight manual CLI setup and coding-agent prompt installation sequentially and simultaneously alongside the `slidevideo.dev` CTA.

## Preview and build

Configure `ELEVENLABS_API_KEY` or save a key with `slidevideo setup`, then run these commands from the repository root:

```sh
slidevideo validate --storyboard examples/marketing/slidevideo.yaml --json
slidevideo build --storyboard examples/marketing/slidevideo.yaml --run runs/marketing-001 --cache-dir runs/marketing-speech-cache --json
```
