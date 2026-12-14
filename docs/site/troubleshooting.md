# Troubleshooting

## Setup exits with code 3

Run `slidevideo setup --manual --json` and check the missing shared tools, presentation format and speech provider. Run [setup](./setup.md) for the desired combination. For a tool outside your PATH, pass its executable path to setup.

## The slide or click cannot be found

Run `slidevideo inspect --storyboard slidevideo.yaml --json`. Compare the returned names and click counts with the scene’s `slide` and `reveal` actions. Check imported slides and skipped slides. Correct the references and rerun `slidevideo validate --storyboard slidevideo.yaml`.

## The preview is silent

Check the mute control. If no matching speech is cached, enable **Browser Preview Voice**, [record a take](./preview.md) or start `slidevideo dev --tts`. Reload with **R** after edits.

## CUE_ALIGNMENT_REQUIRED

The effect needs word timestamps. For English recordings and Gemini, [configure local alignment](./narration.md#time-recorded-speech). Check that the transcript matches the spoken words. If timing by word is unnecessary, use a numeric `at` with `duration_ms` or sequential actions.

## The run directory is already in use

Omit `--run` to create a fresh directory after changing inputs. To continue an interrupted MP4 build with unchanged inputs and options, run `slidevideo build --mp4 --resume --run runs/demo-001` with the original directory. Keep the failed run for diagnosis.

## A published player loads without slides

Open the hosted `index.html` directly. Check that `webvideo.json` loads from the same directory and that the upload includes `assets/`, `runtime/` and `deck/` for videos with slides. If only the embed or external launcher fails, check [cross-origin access and framing](./web.md#embed-the-player).
