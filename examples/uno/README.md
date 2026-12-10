# Uno rules presentation

This folder holds the English Uno rules presentation in both Slidev ([slides.md](slides.md)) and PowerPoint ([slides.pptx](slides.pptx)), plus its narrated video storyboard ([slidevideo.yaml](slidevideo.yaml)).

- **Predictable section order.** The nine slides (`overview`, `components`, `setup`, `turn-overview`, `action-cards`, `draw-stacking`, `wild-draw-four`, `calling-uno`, and `scoring`) cover goal, deck breakdown, setup, turn actions, action cards, Draw-card stacking, Wild Draw Four challenges, calling "UNO!", and scoring.
- **Second-person commands.** Slide text, presenter notes, and narration address the player as "you" with direct imperatives.
- **Custom graphics.** Card faces in [theme/](theme/README.md) and the three tabletop illustrations in [assets/](assets/) use plain geometric shapes with no commercial logos or card trade dress.
- **1:1 PowerPoint deck.** [slides.pptx](slides.pptx) preserves all nine named slides (`<p:cSld name="...">`), presenter notes, `1920x1080` (`16:9`) visuals, and all nineteen click-triggered `Fade` (`260 ms`) entrance animations.

## Preview the Slidev deck

From the repository root:

```sh
npx --no-install slidev examples/uno/slides.md --remote --bind 127.0.0.1 --port 3030
```
