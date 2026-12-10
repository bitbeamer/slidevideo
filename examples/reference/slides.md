---
theme: default
title: SlideVideo Technical Reference & Calibration Deck
name: geometry-and-nodes
clicks: 0
canvasWidth: 960
aspectRatio: 16/9
fonts:
  sans: Aptos
  mono: Consolas
  provider: none
transition: none
record: true
---

<div class="ref-canvas">
  <div id="origin-marker" class="ref-box ref-origin">(0.02, 0.02)</div>
  <div id="slide-title" class="ref-box ref-title">01 · Geometry, Contrast &amp; Node Targets</div>
  <div id="overlay-zone" class="ref-box ref-overlay-zone">OVERLAY SAFE ZONE<br/>[0.78, 0.03, 0.20, 0.09]</div>

  <div id="swatch-light" class="ref-box ref-swatch-light">
    <p class="ref-card-label">Light Swatch</p>
    <p class="ref-card-sub">Darken blend keeps dark text readable.</p>
  </div>

  <div id="swatch-dark" class="ref-box ref-swatch-dark">
    <p class="ref-card-label">Dark Swatch</p>
    <p class="ref-card-sub">Source-over, outline, and spotlight target.</p>
  </div>

  <div id="target-square" class="ref-box ref-target-square">
    <p class="ref-card-label">1:1 Square</p>
    <p class="ref-card-sub">Circle fit</p>
  </div>

  <div id="target-wide" class="ref-box ref-target-wide">
    <p class="ref-card-label">Wide Box</p>
    <p class="ref-card-sub">Ellipse &amp; stamp</p>
  </div>

  <div id="node-ingest" class="ref-box ref-node ref-node-a">
    <p class="ref-card-label">Node A · Ingest</p>
    <p class="ref-card-sub">x=0.05 y=0.50 w=0.22 h=0.22</p>
  </div>

  <div id="node-resolve" class="ref-box ref-node ref-node-b">
    <p class="ref-card-label">Node B · Resolve</p>
    <p class="ref-card-sub">x=0.39 y=0.50 w=0.22 h=0.22</p>
  </div>

  <div id="node-encode" class="ref-box ref-node ref-node-c">
    <p class="ref-card-label">Node C · Encode</p>
    <p class="ref-card-sub">x=0.73 y=0.50 w=0.22 h=0.22</p>
  </div>

  <div id="ruler-bar" class="ref-box ref-ruler">
    <p class="ref-card-sub">X RULER · 0.05 ─── 0.20 ─── 0.35 ─── 0.50 ─── 0.65 ─── 0.80  |  WATERMARK CLEAR &gt; 0.82</p>
  </div>
</div>

<!--
Technical calibration slide 1. Tests normalized [0,1] bounds, letterboxing, contrast swatches, circle versus ellipse targets, connector lanes between ungrouped nodes, and frame-fixed overlay safe zones.
-->

---
name: text-reveals-detail
clicks: 2
---

<div class="ref-canvas">
  <div id="slide2-title" class="ref-box ref-title-wide">02 · Prose Fragments, Click Reveals &amp; Fine Detail</div>

  <div id="prose-card" class="ref-box ref-prose">
    <p>Calibration checks <strong>every word boundary</strong> and every word gap in sequence. A <em>wrapped multi-line target phrase crosses the line break</em> cleanly while <code>inline_code</code> and 100 ms bounds stay sharp.</p>
  </div>

  <div id="reveal-item-0" class="ref-box ref-reveal-row ref-reveal-0">1. Base item visible at click 0</div>
  <div id="reveal-item-1" v-click="1" class="ref-box ref-reveal-row ref-reveal-1">2. Click 1 · Instant Appear step</div>
  <div id="reveal-item-2a" v-click="2" class="ref-box ref-reveal-row ref-reveal-2a">3. Click 2 · 250 ms Fade</div>
  <div id="reveal-item-2b" v-click="2" class="ref-box ref-reveal-row ref-reveal-2b">SYNC BADGE</div>

  <div id="code-card" class="ref-box ref-code">version: 1
fps: 30
# legacy_mode: true
target_ms: 100
blend: darken
verify_timing: true</div>

  <img id="sharpness-image" class="ref-sharpness" src="/sharpness-grid.png" alt="1 px, 2 px, and 4 px calibration grating" />

  <div class="ref-table-wrap">
    <table id="metrics-table" class="ref-table">
      <thead>
        <tr><th>Check</th><th>Target</th><th>Bound</th></tr>
      </thead>
      <tbody>
        <tr id="row-origin"><td>Origin</td><td>Markers</td><td>100 ms</td></tr>
        <tr id="row-reveal"><td>Reveal</td><td>Click 2</td><td>250 ms</td></tr>
        <tr id="row-av"><td>AV Sync</td><td>Pip 15/45</td><td>33.3 ms</td></tr>
      </tbody>
    </table>
  </div>
</div>

<!--
Technical calibration slide 2. Tests editable prose with repeated words and wrapped phrases, Appear and Fade click groups, fine monospace text, 1:1 pixel grating sharpness, and editable table cells.
-->

---
name: av-calibration
clicks: 0
---

<div class="ref-canvas">
  <div id="slide3-title" class="ref-box ref-title-wide">03 · Embedded A/V Sync &amp; Frame-Stepper Calibration</div>

  <video id="av-sync" class="ref-video" src="/av-sync.mp4" preload="auto" muted playsinline />

  <div id="av-caption" class="ref-box ref-caption">
    <p class="ref-card-sub">60 frames · 2000 ms · White sync flash + 1 kHz audio pip at Frame 15 (500 ms) and Frame 45 (1500 ms).</p>
  </div>
</div>

<!--
Technical calibration slide 3. Tests embedded MP4 playback, 500 ms and 1500 ms frame-sample calibration, source audio lip-sync pips, and byte-hash verification.
-->
