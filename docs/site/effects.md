# Time visual effects

Try this on the [starter storyboard](./storyboard.md). Add a second item to the existing `annotations` list in `slidevideo.yaml` to highlight the heading when the narrator says “Before reviewing changes”.

```yaml
  - id: heading-marker
    scene: opening
    target: { type: element, selector: h1 }
    effect: highlight
    appearance: { color: '#D8FF69', opacity: 0.45 }
    at: { segment: summary, phrase: Before reviewing changes, boundary: start }
    duration_ms: 1200
```

Run `slidevideo dev --tts` and replay the opening. The marker appears when the narration starts and stays for 1.2 seconds. Change `duration_ms` to adjust the hold.

## Match the length of a phrase

Replace both `at` and `duration_ms` with the following field inside the annotation. The marker now lasts as long as the spoken phrase.

```yaml
    follow: { segment: summary, phrase: Before reviewing changes, mode: phrase }
```

Both forms need [word timing](./narration.md). For a fixed offset without timestamps, use `at: 500` with `duration_ms: 1200` to begin half a second into the scene.

## Choose the target

Use `slidevideo inspect --storyboard slidevideo.yaml --json` to find available targets. Select visible text for a [word-by-word highlight](./reference/storyboard.md#marker-highlights), a shape for a [spotlight](./reference/storyboard.md#spotlight-annotations) or a path for a [laser pointer](./reference/storyboard.md#laser-pointer).

For a large diagram, use a [camera action](./reference/storyboard.md#camera-navigation-zoom-and-pan) to pan and zoom. A fixed [image overlay](./reference/storyboard.md#image-overlays) keeps a logo in the same corner while the camera moves.
