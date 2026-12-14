# Preview and record

Run the authoring player in the folder containing `slidevideo.yaml`.

```sh
slidevideo dev
```

Open the printed local URL. Click the stage to play or pause, scrub the timeline or jump to a scene. After editing the storyboard, press **R** to reload it. Stop the server with **Ctrl+C**.

## Choose how to hear a draft

- **Browser Preview Voice** reads uncached lines for a quick listen. The final voice can have different pacing.
- **Cached speech** plays matching takes from `.slidevideo/speech`. With no matching take, the player estimates duration and phrase timing.
- **Generated speech** uses `slidevideo dev --tts` to synthesize missing segments with your configured provider. This can incur provider charges.

## Record your own voice

1. Open the player on localhost and select the narration segment.
2. Choose **Record**, allow microphone access and read the text.
3. Listen to the take. Record again or choose **Accept** to save a WAV in `recordings/` and update the storyboard.
4. Keep the transcript in sync with what you said. Check [word alignment](./narration.md#time-recorded-speech) before adding phrase effects.

To use a WAV or MP3 you already have, set `audio` on the segment. Paths are relative to the storyboard.

```yaml
narration:
  - id: summary
    text: Before reviewing changes, run git diff with the stat flag. The green marks show three insertions. The red marks show two deletions. Copy the command to try it in your own project.
    audio: ./recordings/summary.wav
```

Segments without an audio file can still use generated speech. To review a finished web export, use [slidevideo play](./web.md).
