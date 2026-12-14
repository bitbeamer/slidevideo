# Narrate a deck

Slidev, Reveal.js and Marp support interactive web builds. Native PowerPoint on Windows exports MP4 only.

Inspect the deck first. The output lists slide identifiers, speaker notes, reveal counts and available targets. You can use those identifiers directly in a [storyboard](./storyboard.md).

## Slidev

From the project directory, install the deck’s dependencies. For a default theme deck, run the following commands.

```sh
npm install -D @slidev/cli @slidev/theme-default
slidevideo inspect --deck slides.md --json
slidevideo init --deck slides.md
```

A unique `name` in each slide’s frontmatter keeps scene references stable if you reorder slides. Without a name, SlideVideo uses the expanded order, starting at `slide-1`. Account for imported and hidden slides.

## PowerPoint

Use an unlocked Windows desktop with PowerPoint installed. Set slides to manual advance, remove hidden slides from the presentation you want to capture and keep the slideshow visible while recording.

```powershell
slidevideo inspect --deck slides.pptx --json
slidevideo init --deck slides.pptx
```

Use the reported shape IDs for effects. The number in a PowerPoint `slide-<SlideID>` alias is the slide’s persistent ID and can differ from its position.

## Review the generated storyboard

`init --deck` writes `slidevideo.yaml` beside the deck. It turns notes into speech and gives silent slides a three-second hold. Insert `[click]` in notes where the next reveal belongs. Without markers, review the generated sequence of reveals and pauses. Use `--output draft.yaml` to keep an existing storyboard.

```sh
slidevideo validate --storyboard slidevideo.yaml
slidevideo dev
```

Stop the preview with **Ctrl+C**. For a web-capable deck, run `slidevideo build` and `slidevideo play`, then [host the directory](./web.md). With native PowerPoint, `slidevideo build` selects MP4 automatically.

## Reveal.js and Marp

For Marp Markdown, set `marp: true` in the frontmatter and install `@marp-team/marp-core` in your project. For Reveal.js HTML and Marp presentations, inspect your source with `slidevideo inspect --deck slides.html --json` or `slidevideo inspect --deck slides.md --json` and check the reported targets before authoring scenes. See [deck compatibility](./reference/decks.md) for Slidev and PowerPoint limits.
