---
theme: default
title: Making of Totality — How SlideVideo Works
name: title
canvasWidth: 1000
colorSchema: dark
clicks: 2
fonts:
  provider: none
transition: none
---

<AmbientCanvas mood="hero" />
<div class="sv-stage">
<div class="sv-top-header">
  <BrandMark size="sm" />
  <span>Making of Totality &nbsp;·&nbsp; Flagship Walkthrough</span>
</div>
<div class="title-grid">
  <div id="totality-film-card" class="tot-poster-card">
    <div class="tot-poster-top">
      <div class="tot-kicker">Inside the eclipse film</div>
      <h1 class="tot-display-title">Making of Totality</h1>
      <div class="tot-poster-sub">How Markdown slides, spoken word timing, and one YAML storyboard compile into a narrated film and interactive web player.</div>
    </div>
    <div class="tot-poster-bottom">
      <div class="tot-spec-strip">
        <span class="tot-spec-pill">examples/totality</span>
        <span class="tot-spec-pill">slides.md + slidevideo.yaml</span>
        <span class="tot-spec-pill tot-spec-pill--lime">Zero timeline editing</span>
      </div>
    </div>
  </div>
  <LayerStack variant="hero" :progressive="true" :clicks="$clicks" />
</div>
</div>

---
name: eclipse-cue
clicks: 3
---

<AmbientCanvas mood="eclipse" />
<div class="sv-stage">
<div class="sv-top-header">
  <BrandMark size="sm" />
  <span>01 + 02 &nbsp;·&nbsp; Where Speech Meets Slides</span>
</div>
<div class="chapter-shell">
  <LayerStack variant="compass" :active="[1, 2]" bridgeLabel="Speech → Slide Reveal" />
  <div class="chapter-main">
    <div class="chapter-heading">
      <h2>Layered slides move <em>on the exact spoken word.</em></h2>
      <p>The starting point is a Slidev presentation with layered images prepared by Nano Banana 3; a YAML phrase cue drives the crossing.</p>
    </div>
    <div class="cue-split">
      <TotalityEclipseStage :clicks="$clicks" />
      <div id="cue-yaml" class="yaml-card">
        <div class="tot-eclipse-bar">
          <div class="tot-dots"><span /><span /><span /></div>
          <span class="tot-bar-title">slidevideo.yaml</span>
          <span class="tot-bar-tag">word-locked</span>
        </div>
        <div class="yaml-body">
          <div id="trigger-line" class="yaml-block">
            <div><span class="yaml-key">- id:</span> eclipse</div>
            <div>&nbsp;&nbsp;<span class="yaml-key">at:</span></div>
            <div>&nbsp;&nbsp;&nbsp;&nbsp;<span class="yaml-key">segment:</span> shadow</div>
            <div>&nbsp;&nbsp;&nbsp;&nbsp;<span id="word-moon" class="yaml-hi" style="white-space:nowrap">phrase: the Moon</span></div>
          </div>
          <div id="action-line" class="yaml-block">
            <div>&nbsp;&nbsp;<span class="yaml-key">action:</span></div>
            <div>&nbsp;&nbsp;&nbsp;&nbsp;<span class="yaml-key">type:</span> reveal &nbsp;<span class="yaml-gold">click: 1</span></div>
            <div>&nbsp;&nbsp;&nbsp;&nbsp;<span class="yaml-key">duration_ms:</span> 3500</div>
          </div>
          <div class="yaml-note">Rewrite the narration sentence and the reveal shifts automatically—no keyframe dragging.</div>
        </div>
      </div>
    </div>
  </div>
</div>
</div>

---
name: choreography
clicks: 1
---

<AmbientCanvas mood="effects" />
<div class="sv-stage">
<div class="sv-top-header">
  <BrandMark size="sm" />
  <span>02 + 03 &nbsp;·&nbsp; Where Speech Meets Effects &amp; Camera</span>
</div>
<div class="chapter-shell">
  <LayerStack variant="compass" :active="[1, 2, 3]" bridgeLabel="Word Timing → Effects" />
  <div class="chapter-main">
    <div class="chapter-heading">
      <h2>Highlights, laser paths, and <em>vector camera glides.</em></h2>
      <p>Every marker, spotlight, arrow, laser trail, and zoom locks directly to aligned words in the script.</p>
    </div>
    <TotalityPathStage :clicks="$clicks" />
  </div>
</div>
</div>

---
name: audio-layer
clicks: 2
---

<AmbientCanvas mood="sound" />
<div class="sv-stage">
<div class="sv-top-header">
  <BrandMark size="sm" />
  <span>02 &nbsp;·&nbsp; Inside the Speech &amp; Sound Layer</span>
</div>
<div class="chapter-shell">
  <LayerStack variant="compass" :active="[2]" bridgeLabel="Voices + Ambient Score" />
  <div class="chapter-main">
    <div class="chapter-heading">
      <h2>Swap voices freely. <em>Score the film in YAML.</em></h2>
      <p>Synthesize or record narration with local word alignment, paired with a procedural ambient soundtrack.</p>
    </div>
    <div class="sound-split">
      <div class="yaml-card" style="padding: 13px; gap: 10px; justify-content: space-between;">
        <div id="voice-grid" class="voice-cards">
          <div class="voice-tile voice-tile--active">
            <div class="voice-tile__head"><span>gemini-tts</span><span class="yaml-gold">Totality + Here</span></div>
            <div class="voice-tile__title">Gemini Voices</div>
            <div class="voice-tile__desc">Achernar in Totality, Charon here—steered with natural style prompts.</div>
          </div>
          <div class="voice-tile">
            <div class="voice-tile__head"><span>elevenlabs</span><span>Cloud</span></div>
            <div class="voice-tile__title">ElevenLabs</div>
            <div class="voice-tile__desc">Expressive multilingual studio voices with cached SHA-256 reuse.</div>
          </div>
          <div class="voice-tile">
            <div class="voice-tile__head"><span>edge-tts</span><span>Zero Key</span></div>
            <div class="voice-tile__title">Free Edge TTS</div>
            <div class="voice-tile__desc">Instant zero-credential neural speech for fast local drafts.</div>
          </div>
          <div class="voice-tile">
            <div class="voice-tile__head"><span>audio: *.wav</span><span>Whisper</span></div>
            <div class="voice-tile__title">Your Microphone</div>
            <div class="voice-tile__desc">Record in slidevideo dev and align every word offline.</div>
          </div>
        </div>
        <div id="voice-choice-line" class="voice-summary-bar">Choose <strong>Gemini, ElevenLabs, Edge, or your own voice</strong> without changing a single cue.</div>
      </div>
      <div id="soundtrack-window" class="yaml-card">
        <div class="tot-eclipse-bar">
          <div class="tot-dots"><span /><span /><span /></div>
          <span class="tot-bar-title">totality/slidevideo.yaml</span>
          <span class="tot-bar-tag">ambient score</span>
        </div>
        <div class="yaml-body">
          <div class="yaml-block">
            <div><span class="yaml-key">soundtrack:</span></div>
            <div>&nbsp;&nbsp;<span class="yaml-key">procedural:</span></div>
            <div>&nbsp;&nbsp;&nbsp;&nbsp;<span class="yaml-key">preset:</span> <span class="yaml-str">ambient</span> &nbsp;<span class="yaml-key">seed:</span> <span class="yaml-hi">73</span></div>
            <div v-click="1">&nbsp;&nbsp;&nbsp;&nbsp;<span class="yaml-key">accents:</span></div>
            <div v-click="1">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;- { <span class="yaml-key">cue:</span> <span class="yaml-gold">halo</span>, <span class="yaml-key">sound:</span> bell }</div>
            <div>&nbsp;&nbsp;<span class="yaml-key">volume_db:</span> -21 &nbsp;<span class="yaml-key">fade_out_ms:</span> 2200</div>
            <div><span class="yaml-key">mix:</span> { <span class="yaml-key">narration_db:</span> 3, <span class="yaml-key">limiter:</span> 0.82 }</div>
          </div>
          <div v-click="2" class="score-timeline">
            <span>♫ Scene-locked chord shifts</span>
            <span>·</span>
            <span class="yaml-gold">Bell on cue: halo</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
</div>

---
name: publish
clicks: 3
---

<AmbientCanvas mood="hero" />
<div class="sv-stage reel">
<header>
  <BrandMark size="sm" />
  <span>slidevideo.dev &nbsp;·&nbsp; Open Source CLI</span>
</header>
<div class="delivery">
  <LayerStack variant="hero" />
  <div>
    <h1>One storyboard.<br /><em>Two outputs.</em></h1>
    <div id="build-cmd" class="cmd">slidevideo build --format mp4,web --quality high</div>
    <div class="steps">
      <div :class="{ lit: $clicks >= 1 }">01 &nbsp; High-bitrate MP4 with captions &amp; score</div>
      <div :class="{ lit: $clicks >= 2 }">02 &nbsp; Interactive web player</div>
      <div v-click="3" class="lit lit-accent">↖ &nbsp; Explore examples/totality · Copy any cue</div>
    </div>
  </div>
</div>
</div>

---
name: close
clicks: 0
---

<div class="tot-close-film">
  <TotalityCloseSolar />
  <div class="tot-close-brand"><img src="/logo.svg" alt="" />SlideVideo</div>
  <div class="tot-close-address"><a href="https://slidevideo.dev/" target="_blank" rel="noopener noreferrer">slidevideo.dev</a></div>
</div>
