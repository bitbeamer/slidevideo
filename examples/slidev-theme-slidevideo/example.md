---
theme: .
title: SlideVideo theme showcase
name: opening
layout: cover
kicker: Local CLI · Windows, macOS, and Linux
section: Theme showcase
---

# Write the video.<br>*Skip the microphone.*

Turn PowerPoint or Slidev decks, notes, photos, or silent clips into 1080p narrated MP4s on your machine.

::visual::

<MonitorWindow title="slidevideo.yaml" badge="Word-aligned cue">

```yaml
narration:
  - id: curd-base
    text: "Add fifty grams of sugar."
annotations:
  - id: sugar-callout
    scene: step-2
    target: { type: element, selector: "#sugar-card" }
    effect: highlight
```

</MonitorWindow>

---
name: chapter-one
layout: section
chapter: "01"
kicker: Why live takes stall
section: 01 · Problem
surface: deep
---

# Live speech locks a video to one speaker, one room, and one take.

Replacing the microphone with written text and generated speech turns video into an editable document.

---
name: comparison
layout: two-cols
kicker: Revision workflow
heading: Edit one sentence without breaking downstream cues
section: 01 · Problem
---

<SvCard id="mic-workflow" pill="Live microphone" tone="contrast-bad" title="One changed fact forces a re-shoot">

- Room tone and mic volume never match months later
- Cutting two words shifts every downstream timestamp
- Translating into Spanish or German leaves slide text in English

</SvCard>

::right::

<SvCard id="yaml-workflow" pill="SlideVideo YAML" tone="contrast-good" title="Change 1 line and re-export">

- Cues attach to exact spoken phrases instead of fixed seconds
- Unchanged slides reuse cached speech audio
- Translate `slides.es.md` and `narration` together in one pass

</SvCard>

---
name: three-inputs
layout: grid
cols: 3
kicker: Three starting points
heading: Start from material you already have on hand
subtitle: Every card accepts an explicit id so storyboards can highlight it on the exact spoken phrase.
section: 02 · Inputs
---

<SvCard id="input-pptx" pill="Work & decks" tone="work" tag=".pptx" title="PowerPoint decks">

Keep existing corporate slides and Appear or Fade click groups on Windows without rebuilding layouts.

</SvCard>

<SvCard id="input-agent" pill="AI workflow" tone="lime" tag="slidevideo skill" title="Notes with an agent">

Hand rough notes, specs, or recipe steps to Claude Code, Codex, or Cursor to draft slides and YAML.

</SvCard>

<SvCard id="input-slidev" pill="Code & clips" tone="product" tag="slides.md" title="Slidev Markdown">

Author slides, Shiki code blocks, and silent screen captures directly in Git-friendly Markdown.

</SvCard>

---
name: demo-yaml
layout: demo
kicker: Storyboard authoring
section: 03 · Sync
windowTitle: slidevideo.yaml
windowBadge: "blend: darken"
---

# Lock highlights to spoken words.

Write plain narration first, then attach each marker highlight to the exact spoken phrase.

<div style="margin-top: 16px;">
  <SvCallout badge="Safe zone">
    Bottom-right margin stays uncluttered for clean framing.
  </SvCallout>
</div>

::visual::

```yaml
annotations:
  - id: agent-focus
    scene: three-inputs
    target: { type: element, selector: "#input-agent" }
    effect: highlight
    appearance:
      color: "#D8FF69"
      opacity: 0.55
      blend: darken
    at:
      segment: inputs
      phrase: "coding agent"
      boundary: start
    duration_ms: 1900
```

---
name: Editorial-default
layout: default
kicker: Editorial reading slide
section: 04 · Licensing
---

# Full CLI features, open source under Apache-2.0.

Individuals and companies of any size can build and share narrated pre-reads, tutorials, and review videos locally without upload quotas, watermarks, or locked features.

- **Free (`€0`):** Every CLI feature with a visible `slidevideo.dev` corner mark
- **Watermark-Free (`€4.99 / month`):** Individuals and small teams up to 10 people for own-brand and internal videos
- **Corporate & Agency (`From €29 / month`):** Companies over 10 people, client deliverables, platforms, and batch pipelines

---
name: metric-beat
layout: fact
kicker: Deterministic local build
stat: 1080p MP4
section: 05 · Output
surface: dark
---

# Speech timing resolves *before* capture begins.

Slides hold until sentences finish, phrase cues hit on the aligned word boundary, and nothing uploads to a cloud editor.

---
name: closing-cta
layout: closing
kicker: Ready in two commands
section: Get started
ctaText: Read the manual
ctaHref: https://slidevideo.dev/guide.html
command: npm install --global @slidevideo/cli@latest
---

# Write your first video *today.*

Install once, preview timing in the browser player, and export `final.mp4` on your own machine.
