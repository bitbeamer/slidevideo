# Write a storyboard

The storyboard is the editable source for every scene. A scene can show a card, a [live app walkthrough](./flows.md), a [diagram](./diagrams.md), a media clip or a slide. Give each scene a stable ID so links survive later edits.

## Teach a command without a deck

Run `slidevideo init --card "Review a change"` in a new directory. Replace the generated `scenes` list in `slidevideo.yaml` with this one.

```yaml
scenes:
  - id: summary
    card: { layout: title, title: Review a change }
    duration_ms: 5000
    resources:
      snippets:
        - label: Show changed files
          language: bash
          code: git diff --stat
      links:
        - label: Read the Git reference
          url: https://git-scm.com/docs/git-diff
```

Run `slidevideo build` and `slidevideo play`. Add `?scene=summary&panel=1&tab=code` to the player address to open the command. The chapter resources stay available after playback ends.

## Match the slide to its scene

For the [narrated starter](./start.md), `slides.md` gives the slide a stable name.

<<< ../../starter/slides.md{3}

`slidevideo.yaml` uses that name in `slide`. The `speak` action selects a narration segment by ID. The next action holds the slide for one second after the audio ends.

<<< ../../starter/slidevideo.yaml

## Add a second slide

Append the following block to `slides.md` after a blank line.

```md
---
name: results
---

# Results

We cut review time in half.
```

Append a second item inside the existing `narration` list, aligned with `- id: summary`.

```yaml
  - id: result-voice
    text: "We cut review time in half."
```

Append the following item to `scenes`, aligned with `- id: opening`.

```yaml
  - id: outcome
    slide: results
    actions:
      - { id: say-summary, type: speak, segment: result-voice }
      - { id: end, type: hold, duration_ms: 1500 }
```

Run `slidevideo validate --storyboard slidevideo.yaml` and open `slidevideo dev`. Check that the player switches to **Results** after the opening pause.

## Choose a different visual

A scene can also show a [web app](./flows.md), a diagram, a title card or a local MP4. For a screen recording, use [video-anchored cues](./reference/storyboard.md#video-anchored-cues) to line up the voice with the moment a result appears. For an intro without a deck, see [title cards](./reference/storyboard.md#branding-and-deck-free-title-cards).

Use the [YAML reference](./reference/storyboard.md) for fields and the [JSON schema](https://slidevideo.dev/schemas/storyboard.v1.json) for editor completion.
