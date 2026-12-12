---
theme: ../slidev-theme-slidevideo
title: SlideVideo overview
name: what-is-slidevideo
layout: cover
kicker: Local-First CLI · Video as Code
section: 01 · Overview
---

# Write the video.<br>*Skip the microphone.*

Turn Slidev, PowerPoint, Reveal.js, Marp, Excalidraw diagrams, or live Playwright web apps into 1080p or 4K narrated videos—on your own machine.

::visual::

<MonitorWindow id="cover-monitor" title="slidevideo.yaml" badge="1080p MP4 · Web">

```yaml
version: 1
deck: ./slides.md
voice: { provider: elevenlabs, voice: JBFqnCBsd6RMkjVDRZzb }
narration:
  - id: intro
    text: "Write plain sentences and skip the microphone."
scenes:
  - id: pipeline
    diagram: ./assets/slidevideo-pipeline.excalidraw
    actions:
      - id: zoom-inputs
        type: camera
        target: { type: element, selector: "#zone-inputs" }
```

</MonitorWindow>

---
name: why-no-mic
layout: grid
cols: 3
kicker: 02 · The microphone problem
heading: Why great material stays trapped in silent slides
subtitle: Subject experts already hold strong decks, diagrams, and demos—live audio recording stops publication.
section: 02 · Problem
---

<SvCard v-click="1" id="card-nerves" pill="Human factor" tone="coral" tag="Take 07" title="Mic nerves and accents">

Capable specialists dislike hearing their own voice, hesitate over phrasing, and stumble mid-click.

</SvCard>

<SvCard v-click="2" id="card-noise" pill="Hardware & room" tone="work" tag="Audio" title="Headsets and room noise">

Built-in laptop mics, open offices, PC fans, and home background noise ruin live takes without studio gear.

</SvCard>

<SvCard v-click="3" id="card-lockin" pill="Team scale" tone="life" tag="1 voice" title="Single-speaker lock-in">

Live speech ties a presentation to one person on one day, blocking multi-author updates and clean dubbing.

</SvCard>

---
name: easy-rerendering
layout: two-cols
surface: deep
kicker: 03 · Fast revisions
heading: Edit a line, not a timeline
section: 03 · Maintenance
---

<SvCard id="card-retake" pill="Live screen recording" tone="contrast-bad" title="Small edits force a full re-shoot">

- Spliced audio shifts in tone, speed, and room acoustics
- Cutting three words breaks every downstream timestamp
- Outdated walkthroughs sit uncorrected for quarters

</SvCard>

::right::

<SvCard v-click="1" id="card-rebuild" pill="SlideVideo workflow" tone="contrast-good" title="Maintain video like source code">

- Edit the changed slide, diagram, or sentence in `slidevideo.yaml`
- Word-bound cues and reveals adjust automatically
- Cached speech in `.slidevideo/speech` rebuilds in seconds

</SvCard>

---
name: word-sync-and-effects
layout: demo
kicker: 05 · Word sync & visual effects
section: 05 · Capabilities
windowTitle: slidevideo.yaml · cues & effects
windowBadge: Measured timing
---

# Lock reveals and effects to *spoken words.*

Speech durations and character timestamps resolve before capture starts—firing reveals, highlights, spotlights, and vector camera pans right on cue.

<div v-click="1" id="effects-playground" style="margin-top: 14px; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(15, 23, 42, 0.14); background: rgba(255, 255, 255, 0.88);">
  <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.65; margin-bottom: 8px;">Effects playground</div>
  <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
    <div id="pg-highlight" style="padding: 8px 10px; border-radius: 8px; background: rgba(15, 23, 42, 0.04); border: 1px solid rgba(15, 23, 42, 0.08);">
      <div style="font-size: 11px; font-weight: 700; opacity: 0.6;">Highlight</div>
      <div style="font-size: 13.5px; font-weight: 600; margin-top: 2px;">Word-level marker</div>
    </div>
    <div id="pg-underline" style="padding: 8px 10px; border-radius: 8px; background: rgba(15, 23, 42, 0.04); border: 1px solid rgba(15, 23, 42, 0.08);">
      <div style="font-size: 11px; font-weight: 700; opacity: 0.6;">Underline</div>
      <div style="font-size: 13.5px; font-weight: 600; margin-top: 2px;">Animated wipe stroke</div>
    </div>
    <div id="pg-spotlight" style="padding: 8px 10px; border-radius: 8px; background: rgba(15, 23, 42, 0.04); border: 1px solid rgba(15, 23, 42, 0.08);">
      <div style="font-size: 11px; font-weight: 700; opacity: 0.6;">Spotlight</div>
      <div style="font-size: 13.5px; font-weight: 600; margin-top: 2px;">Focused aperture</div>
    </div>
    <div id="pg-zoom" style="padding: 8px 10px; border-radius: 8px; background: rgba(15, 23, 42, 0.04); border: 1px solid rgba(15, 23, 42, 0.08);">
      <div style="font-size: 11px; font-weight: 700; opacity: 0.6;">Zoom &amp; pan</div>
      <div style="font-size: 13.5px; font-weight: 600; margin-top: 2px;">Smooth camera focus</div>
    </div>
  </div>
</div>

::visual::

```yaml
cues:
  - id: cam-zoom
    at: { segment: voice-effects, phrase: "camera zoom", boundary: start }
    action:
      type: camera
      target: { type: element, selector: "#pg-zoom" }
      scale: 1.75
      transition_ms: 700
      easing: ease-in-out
```

---
name: ai-ready-workflow
layout: grid
cols: 3
kicker: 06 · Agent-native authoring
heading: Built for Claude Code, Codex, and Cursor
subtitle: Plain Markdown, YAML, JSON Schema, and bundled skills let coding agents draft, validate, and localize full videos.
section: 06 · AI workflow
---

<SvCard v-click="1" id="card-notes" pill="Raw inputs" tone="product" tag="decks + flows" title="Notes, diagrams, or live apps">

Hand specs, Excalidraw canvases, or app URLs to your coding agent to author slides, flows, and narration together.

</SvCard>

<SvCard v-click="2" id="card-skill" pill="Bundled skill" tone="lime" tag="slidevideo skill" title="Offline storyboard skill">

Run `slidevideo skill` so your agent inspects real targets, writes schema-valid YAML, and previews in `slidevideo play`.

</SvCard>

<SvCard v-click="3" id="card-translate" pill="Localization" tone="work" tag="EN · DE · ES" title="Synchronized translation">

Translate slide copy and narration together while every reveal, highlight, and camera glide re-syncs to the new voice.

</SvCard>

---
name: tts-providers
layout: two-cols
surface: deep
kicker: 07 · Speech providers & privacy
heading: 100% local rendering—choose your speech engine
section: 07 · Voices
---

<SvCard id="card-edge" pill="Zero API key" tone="work" tag="edge-tts" title="Free neural speech included">

- Opt-in during `slidevideo setup` with zero account wall
- Word-boundary alignment for reveals and marker highlights
- Practical for quick drafts, internal updates, and team docs

</SvCard>

::right::

<SvCard id="card-elevenlabs" pill="Bring your own key" tone="lime" tag="elevenlabs" title="Studio voices via ElevenLabs">

- Supports custom EU residency endpoints in local user config
- Character-level timestamps with tunable speed and stability
- Pay provider rates directly with zero per-minute platform markup

</SvCard>

---
name: conclusion
layout: fact
surface: dark
stat: Zero retakes
kicker: 08 · Conclusion
section: 08 · Summary
---

# Crisp, polished video *at the speed of writing.*

Ship crisp MP4s up to 4K, synced captions, or interactive web players straight from your content—and refresh any cut in minutes whenever details change.

---
name: next-steps
layout: two-cols
surface: dark
kicker: 09 · Get started
heading: Install once and ship your first video
section: 09 · Get started
---

<MonitorWindow id="install-terminal" title="terminal" badge="Local CLI">

```sh
$ npm install --global @slidevideo/cli@latest
$ slidevideo setup
$ slidevideo play --storyboard slidevideo.yaml
$ slidevideo build --storyboard slidevideo.yaml
$ slidevideo export --web --storyboard slidevideo.yaml
```

<p style="margin: 10px 0 0; font-size: 14.5px; line-height: 1.4;">Preview live in your browser, render 720p, 1080p, or 4K MP4 + VTT/SRT captions, or export a zero-MP4 interactive web bundle.</p>

</MonitorWindow>

::right::

<MonitorWindow id="install-agent" title="coding agent" badge="Prompt">

```text
> Install and verify SlideVideo by following
  https://slidevideo.dev/llms.txt
```

<p style="margin: 10px 0 0; font-size: 14.5px; line-height: 1.4;">Explains each step before making changes, asks for approval, and verifies your setup.</p>

</MonitorWindow>

<div class="sv-cta-row" style="position: absolute; right: 48px; bottom: 32px; margin-top: 0; justify-content: flex-end;">
  <span style="color: var(--sv-slate-muted); font-size: 14px;">Open source under Apache-2.0 · Zero watermarks</span>
  <a class="sv-btn-lime" href="https://slidevideo.dev">Visit slidevideo.dev</a>
</div>
