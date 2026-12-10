# Mau-Mau card game rules (German & English)

This example pairs two localized `1920x1080` narrated Slidev presentations explaining the classic card game Mau-Mau for players aged 4 and up, sharing custom CSS playing cards (`style.css`) and six storybook illustrations (`public/images/`):

- **German (`slides.md` + `slidevideo.yaml`):** Original deck authored and iterated in the [hands-on walkthrough](../hands-on/README.md) with German ElevenLabs narration (`3:17`).
- **English (`slides-en.md` + `slidevideo-en.yaml`):** Full localization created from the German deck in a single prompt with a warm British female storyteller ElevenLabs voice (`Lily`, `2:39`), reusing all six illustrations and re-aligning visual cues automatically.

## Validate and build

Configure `ELEVENLABS_API_KEY` or save a key with `slidevideo setup`, then run from the repository root:

```sh
# German version
slidevideo validate --storyboard examples/mau-mau/slidevideo.yaml --json
slidevideo build --storyboard examples/mau-mau/slidevideo.yaml --run runs/mau-mau-de-001 --json

# English (UK) version
slidevideo validate --storyboard examples/mau-mau/slidevideo-en.yaml --json
slidevideo build --storyboard examples/mau-mau/slidevideo-en.yaml --run runs/mau-mau-en-001 --json
```
