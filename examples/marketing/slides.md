---
theme: ../slidev-theme-slidevideo
title: SlideVideo overview
name: what-is-slidevideo
layout: cover
kicker: Local CLI · PowerPoint & Slidev
section: 01 · Overview
---

# Write the video.<br>*Skip the microphone.*

Turn PowerPoint or Slidev decks, rough notes, or silent clips into 1080p narrated MP4 videos on your own machine.

::visual::

<MonitorWindow id="cover-monitor" title="slidevideo.yaml" badge="1080p H.264 MP4">

```yaml
version: 1
deck: ./slides.md
voice: { provider: elevenlabs, voice: JBFqnCBsd6RMkjVDRZzb }
narration:
  - id: intro
    text: "Write plain sentences and skip the microphone."
annotations:
  - id: yaml-focus
    target: { type: element, selector: "#cover-monitor" }
    effect: spotlight
```

</MonitorWindow>

---
name: why-no-mic
layout: grid
cols: 3
kicker: 02 · The microphone problem
heading: Why great material stays trapped in silent slides
subtitle: Subject experts already hold strong slides and notes, yet live audio recording stops publication.
section: 02 · Problem
---

<SvCard id="card-nerves" pill="Human factor" tone="coral" tag="Take 07" title="Mic nerves and accents">

Capable specialists dislike hearing their own voice, hesitate over regional accents, and stumble mid-click.

</SvCard>

<SvCard id="card-noise" pill="Hardware & room" tone="work" tag="Audio" title="Headsets and room noise">

Built-in laptop mics, open offices, PC fans, and home background noise ruin live takes without studio gear.

</SvCard>

<SvCard id="card-lockin" pill="Team scale" tone="life" tag="1 voice" title="Single-speaker lock-in">

Live speech ties a presentation to one person on one day, blocking multi-author courses and clean dubbing.

</SvCard>

---
name: easy-rerendering
layout: two-cols
surface: deep
kicker: 03 · Fast revisions
heading: Update one changed fact and export a fresh cut
section: 03 · Maintenance
---

<SvCard id="card-retake" pill="Live screen recording" tone="contrast-bad" title="Small edits force a full re-shoot">

- Spliced audio shifts in tone, speed, and room acoustics
- Cutting three words breaks every downstream timestamp
- Outdated walkthroughs sit uncorrected for quarters

</SvCard>

::right::

<SvCard id="card-rebuild" pill="SlideVideo workflow" tone="contrast-good" title="Maintain video like source code">

- Edit the changed slide or sentence in `slidevideo.yaml`
- Word-bound cues adjust to the new timing automatically
- Cached unchanged segments reuse existing generated speech

</SvCard>

---
name: word-sync-and-effects
layout: demo
kicker: 04 · Word sync & visual effects
section: 04 · Capabilities
windowTitle: slidevideo.yaml · cues & effects
windowBadge: Measured timing
---

# Lock reveals and effects to *spoken words.*

Speech durations and character timestamps resolve before capture starts, firing reveals, highlights, underlines, spotlights, and zoom right on cue.

<div v-click="1" id="effects-playground" style="margin-top: 14px; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(15, 23, 42, 0.14); background: rgba(255, 255, 255, 0.85);">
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
  - id: cam-cover-yaml
    at: { segment: voice-overview, phrase: "YAML storyboard", boundary: start, offset_ms: -200 }
    action:
      type: camera
      target: { type: element, selector: "#cover-monitor" }
      fit: contain
      max_scale: 1.55
      transition_ms: 420
```

---
name: ai-ready-workflow
layout: grid
cols: 3
kicker: 05 · Agent-native authoring
heading: Convert raw notes and decks into video with AI
subtitle: Plain Markdown and YAML let coding agents inspect slides, draft scripts, and translate full videos.
section: 05 · AI workflow
---

<SvCard id="card-notes" pill="Raw inputs" tone="product" tag="slides.md" title="Notes, specs, or photos">

Hand checklists, release notes, or screenshots to Claude Code, Codex, or Cursor to author widescreen Slidev slides.

</SvCard>

<SvCard id="card-skill" pill="Bundled skill" tone="lime" tag="slidevideo skill" title="Offline storyboard skill">

Run `slidevideo skill` so your agent inspects slide targets, writes valid `slidevideo.yaml`, and checks cues.

</SvCard>

<SvCard id="card-translate" pill="Localization" tone="work" tag="EN · DE · ES" title="Synchronized translation">

Translate slide text and narration together while every scene hold and phrase cue adapts to the new voice.

</SvCard>

---
name: tts-providers
layout: two-cols
surface: deep
kicker: 06 · Speech providers
heading: Start free with Edge TTS, or bring your ElevenLabs key
section: 06 · Voices
---

<SvCard id="card-edge" pill="Zero API key" tone="work" tag="edge-tts" title="Free neural speech included">

- Ready after `slidevideo setup` with no account or credit card
- Word-boundary alignment for reveals and marker highlights
- Practical for quick drafts, internal updates, and team docs

</SvCard>

::right::

<SvCard id="card-elevenlabs" pill="Bring your own key" tone="lime" tag="elevenlabs" title="Studio voices via ElevenLabs">

- Save your own API key once in local user configuration
- Character-level timestamps with tunable speed and stability
- Pay provider rates directly with zero per-minute platform markup

</SvCard>

---
name: conclusion
layout: fact
surface: dark
stat: Zero retakes
kicker: 07 · Conclusion
section: 07 · Summary
---

# Crisp, polished video *at the speed of writing.*

Ship 1080p walkthroughs, pre-reads, and guides straight from your slides or notes—and refresh any cut in minutes whenever details change.

---
name: next-steps
layout: default
surface: dark
kicker: 08 · Next steps
section: Get started
---

<div class="sv-header-block">
  <h1>Install once and build your <em>first video.</em></h1>
</div>

<div class="sv-cols-grid sv-cols-1-1">

<MonitorWindow id="install-terminal" title="terminal" badge="Manual CLI">

```sh
$ npm install --global @slidevideo/cli@latest
$ slidevideo setup
$ slidevideo build --storyboard slidevideo.yaml --run runs/hello-001
```

<p style="margin: 10px 0 0; font-size: 14.5px; line-height: 1.4;">Checks FFmpeg, Slidev or PowerPoint, and free Edge TTS—ready to export 1080p MP4s.</p>

</MonitorWindow>

<MonitorWindow id="install-agent" title="coding agent" badge="Prompt">

```text
> Install and verify SlideVideo by following
  https://slidevideo.dev/llms.txt
```

<p style="margin: 10px 0 0; font-size: 14.5px; line-height: 1.4;">Explains each step before making changes, asks for approval, and verifies your setup.</p>

</MonitorWindow>

</div>

<div class="sv-cta-row" style="margin-top: 18px;">
  <a class="sv-btn-lime" href="https://slidevideo.dev">Visit slidevideo.dev</a>
  <span style="color: var(--sv-slate-muted); font-size: 15px;">Open source under Apache-2.0 · Zero watermarks · Runs locally</span>
</div>
