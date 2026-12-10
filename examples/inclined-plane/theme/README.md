# Observatory Blueprint theme for Slidev

This local Slidev theme gives the [Inclined Plane physics presentation](../slides.md) an observatory-and-blueprint visual identity built around two widescreen illustrated image backgrounds (`assets/bg-observatory.webp` and `assets/bg-vellum.webp`), Prussian indigo blueprint stages, frosted vellum cards, and a burnished-gold, crimson-rose, cobalt, and viridian-mint vector color system.

## Surfaces and layouts

- **`cover` (`surface: observatory`):** Full-bleed midnight indigo observatory image background with split headline copy and a right-hand `::visual::` slot.
- **`two-cols` (`surface: vellum` or `observatory`):** Architectural drafting-vellum (or dark observatory) background with `kicker`, `heading`, `ratio` (`"1:1"`, `"5:7"`, `"7:5"`), default left slot, and `::right::` slot.
- **`grid` (`surface: observatory` or `vellum`):** Multi-column card stage (`cols: 2` or `cols: 3`) with `kicker`, `heading`, and `subtitle`.
- **`default` (`surface: vellum` or `observatory`):** Single-column editorial layout.

## Components

- **`<LabChrome>`:** Top spectrum progress bar, incline compass emblem, deck title, chapter badge, and `NN / NN` slide counter.
- **`<HabitCard>`:** Numbered summary card with `step`, `pill`, `tag`, `title`, and `tone` (`cobalt`, `gold`, `rose`, `mint`) props.
