# Uno tabletop theme for Slidev

This local Slidev theme provides rulebook layouts, a four-suit progress header, and custom geometric card components for the [Uno rules deck](../slides.md). All card faces use plain geometric shapes rather than commercial card trade dress.

## Layouts

- **Cover.** Use `layout: cover` for the dark felt title slide with `players`, `deckSize`, and `goal` frontmatter fields plus a `::visual::` slot.
- **Split.** Use `layout: split` for two-column rulebook pages with text in the default slot and diagrams or illustrations after `::visual::`. Set `surface: felt` for a dark tabletop background.
- **Cards.** Use `layout: cards` for full-width card showcases with a `::grid::` slot and an optional `::callout::` footer.
- **Versus.** Use `layout: versus` for side-by-side comparisons with `::left::`, `::right::`, and optional `::callout::` slots. Set `surface: linen` to switch from dark felt to cream paper.
- **Default.** Use `layout: default` for single-column rulebook pages.

## Components

- `<PlayCard>` renders a geometric playing card with `color`, `value`, `size`, `tilt`, `dim`, `highlight`, and `tag` props.
- `<RuleCallout>` highlights frequently missed rules with `tone` and `label` props.
