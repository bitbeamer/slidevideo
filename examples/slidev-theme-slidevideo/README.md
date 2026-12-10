# SlideVideo theme for Slidev

`slidev-theme-slidevideo` implements the SlideVideo brand system for `16:9` Slidev presentations (`980x552` logical canvas, exported at `1920x1080`). It bundles SIL Open Font License `.woff2` subsets (`Plus Jakarta Sans`, `Instrument Serif`, and `JetBrains Mono`) locally so Slidev and headless SlideVideo builds never request external font CDNs.

## Use the theme in a presentation

Point `theme` in your deck's headmatter to this folder using a path relative to your `slides.md` file:

```yaml
---
theme: ../slidev-theme-slidevideo
layout: cover
name: opening
kicker: Release briefing
section: v0.2
---
```

Preview the included 8-slide showcase deck from the repository root:

```sh
npx --no-install slidev examples/slidev-theme-slidevideo/example.md
```

Inspect and validate the paired storyboard with the SlideVideo CLI:

```sh
node dist/cli.js inspect --storyboard examples/slidev-theme-slidevideo/slidevideo.yaml --json
node dist/cli.js validate --storyboard examples/slidev-theme-slidevideo/slidevideo.yaml --json
```

## Layouts

Every layout accepts `kicker`, `section`, `brand` (`true` by default), and `deckLabel` (shown in the header when `brand: false`), and keeps clean lower-right margin clearance.

| Layout | Surface | Purpose and slots |
| --- | --- | --- |
| `cover` | `dark` | Title stage with optional `::visual::` right-hand column. Wrap one short accent clause in `*italic*` to render `Instrument Serif Italic` in `#D8FF69`. |
| `section` | `deep` (or `paper`, `dark`) | Chapter divider with large monospace `chapter` number (`"01"`), `kicker`, and `h1`. |
| `default` | `paper` (or `deep`, `dark`) | Single-column editorial slide for prose, lists, or custom blocks. |
| `two-cols` | `paper` (or `deep`, `dark`) | Side-by-side comparison using default slot (left) and `::right::` slot. Supports `heading` and `ratio` (`"1:1"`, `"5:7"`, `"7:5"`). |
| `grid` | `paper` (or `deep`, `dark`) | Structured 2-column or 3-column card row (`cols: 2` or `cols: 3`) with `heading` and `subtitle` props. |
| `demo` | `paper` (or `deep`, `dark`) | `0.85fr 1.15fr` walkthrough split. Automatically wraps `::visual::` in `<MonitorWindow>` (`windowTitle`, `windowBadge`, `flush`, or `bareVisual: true`). |
| `fact` | `dark` (or `paper`, `deep`) | High-contrast metric or single-thesis beat with `stat` prop (`"1080p MP4"`). |
| `closing` | `dark` | End card with large headline, optional `ctaText` / `ctaHref` button, and optional `command` pill. |

## Components

Slidev auto-imports the components in `components/`:

- `<BrandHeader :dark="false" :brand="true" deck-label="" section="" />`: Renders the surface-adaptive `SlideVideo` lockup (`Slide` `#F4F7FA` + `Video` `#D8FF69` on dark stages; solid `#101820` `SlideVideo` on light stages) and optional top-right section pill.
- `<MonitorWindow title="slidevideo.yaml" badge="v1" :flush="false">`: Dark `#15212D` broadcast frame with `#0B1118` header bar for YAML, terminal snippets, screenshots, or full-bleed `<video>` elements (`:flush="true"`).
- `<SvCard id="step-2" pill="Work & software" tone="work" tag=".pptx" title="...">`: Structured card on `#FFFFFF` (or `#15212D` on dark slides). Pass a unique `id` to target the card from `slidevideo.yaml` `annotations`. Supported `tone` values: `work`, `product`, `life`, `lime`, `coral`, `contrast-bad`, `contrast-good`, `neutral`.
- `<SvCallout badge="Note">`: Compact banner callout for caveats or key rules.

## Marker highlight presets

On `paper` or `deep` slides, pair `#D8FF69` with `blend: darken` and a `#6B8B12` bottom border so `#141C24` text remains sharp:

```yaml
appearance:
  color: "#D8FF69"
  opacity: 0.55
  blend: darken
  bottom_border: { color: "#6B8B12", opacity: 1, height: 0.004 }
  padding: { x: 0.008, y: 0.006 }
```

On `dark` slides or inside `<MonitorWindow>`, omit `blend: darken` (`source-over` default) and lower fill opacity to `0.22` with a `#D8FF69` bottom border at `0.85` opacity.
