---
theme: ./theme
title: "The Inclined Plane: Forces, Angles & Friction"
info: "Narrated mechanics explainer on inclined-plane force decomposition, static vs. kinetic friction, and ramp kinematics."
name: the-question
layout: cover
deckLabel: "Mechanics Field Guide"
kicker: "Classical Mechanics · Force Decomposition"
section: "01 · The Problem"
transition: none
---

# Will the crate hold&#8288;—<br>or *break loose?*

A **50 kg** cargo crate rests on a **30°** steel loading ramp. Gravity pulls straight down, the surface pushes back at an angle, and friction resists motion. Let us work out whether it stays put—and how fast it moves if it slips.

::visual::

<div id="scenario-card" class="ip-hero-card">
  <div class="ip-hero-img-wrap">
    <img src="/images/hero-ramp.webp" alt="Brushed-aluminium cargo crate poised on a 30-degree steel ramp in a physics test bay" />
  </div>
  <div id="telemetry-card" class="ip-telemetry-grid">
    <div class="ip-stat-chip">
      <span class="ip-stat-label">MASS m</span>
      <span class="ip-stat-val amber">50 kg</span>
    </div>
    <div class="ip-stat-chip">
      <span class="ip-stat-label">SLOPE θ</span>
      <span class="ip-stat-val cyan">30°</span>
    </div>
    <div class="ip-stat-chip">
      <span class="ip-stat-label">STATIC μs</span>
      <span class="ip-stat-val emerald">0.40</span>
    </div>
    <div class="ip-stat-chip">
      <span class="ip-stat-label">KINETIC μk</span>
      <span class="ip-stat-val coral">0.30</span>
    </div>
  </div>
</div>

---
name: tilt-the-axes
layout: two-cols
surface: vellum
ratio: "5:7"
deckLabel: "Mechanics Field Guide"
kicker: "02 · Coordinate Choice"
heading: "Tilt the axes to match the ramp"
section: "02 · Coordinates"
---

<div class="ip-stack">
  <div id="flat-axes-trap" class="ip-step-card">
    <div class="ip-step-title">Why horizontal &amp; vertical axes get messy</div>
    <div class="ip-step-body">Sliding down a 30° incline changes horizontal and vertical position at once—coupling acceleration across two equations.</div>
  </div>
  <div v-click="1" id="tilted-rule-card" class="ip-step-card accent-cyan">
    <div class="ip-step-title">Rotate the frame by 30°</div>
    <div class="ip-step-body">Align <strong>x parallel</strong> to the slope and <strong>y perpendicular</strong> to it. Because the crate neither sinks nor lifts off, there is <strong>zero acceleration perpendicular to the ramp</strong>.</div>
  </div>
  <div v-click="2" id="split-gravity-card" class="ip-step-card accent-amber">
    <div class="ip-step-title">Only gravity needs splitting</div>
    <div class="ip-step-body">Normal force and friction already sit cleanly on the tilted axes. Only straight-down weight <strong>Fg = mg</strong> splits into two legs.</div>
  </div>
</div>

::right::

<div id="axes-stage" class="ip-stage">
  <div class="ip-stage-bar">
    <span>BLUEPRINT FREE-BODY · θ = 30°</span>
    <div class="ip-legend">
      <span><i class="ip-dot" style="background:#f6c453;"></i>Fg</span>
      <span><i class="ip-dot" style="background:#38bdf8;"></i>F⊥</span>
      <span><i class="ip-dot" style="background:#fb7185;"></i>F∥</span>
    </div>
  </div>
  <svg viewBox="0 0 460 248" style="width: 100%; height: auto; display: block;">
    <defs>
      <marker id="arr-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M0,1 L9,5 L0,9 z" fill="#f6c453" />
      </marker>
      <marker id="arr-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M0,1 L9,5 L0,9 z" fill="#38bdf8" />
      </marker>
      <marker id="arr-coral" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M0,1 L9,5 L0,9 z" fill="#fb7185" />
      </marker>
    </defs>
    <g opacity="0.28" stroke="#818cf8" stroke-width="1" stroke-dasharray="4 4">
      <line x1="40" y1="120" x2="410" y2="120" />
      <line x1="215" y1="14" x2="215" y2="236" />
    </g>
    <polygon points="56,232 394,37 394,232" fill="#1e295b" stroke="#6366f1" stroke-width="2" />
    <line x1="36" y1="232" x2="424" y2="232" stroke="#818cf8" stroke-width="2" />
    <path d="M 108,232 A 52,52 0 0 0 101,206" fill="none" stroke="#2dd4bf" stroke-width="2.2" />
    <text x="116" y="224" fill="#2dd4bf" style="font-size: 13px; font-weight: 700;">θ = 30°</text>
    <g transform="translate(215,114) rotate(-30)">
      <rect x="-34" y="-22" width="68" height="44" rx="5" fill="#312e81" stroke="#c7d2fe" stroke-width="2" />
      <line x1="-22" y1="-22" x2="-22" y2="22" stroke="#6366f1" stroke-width="1.5" />
      <line x1="22" y1="-22" x2="22" y2="22" stroke="#6366f1" stroke-width="1.5" />
    </g>
    <g v-click="1">
      <line x1="336" y1="44" x2="85" y2="189" stroke="#fb7185" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.85" />
      <text x="58" y="170" fill="#fda4af" style="font-size: 11px; font-weight: 600;">+x∥ (downhill)</text>
      <line x1="270" y1="209" x2="165" y2="27" stroke="#38bdf8" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.85" />
      <text x="172" y="24" fill="#7dd3fc" style="font-size: 11px; font-weight: 600;">+y⊥ (normal)</text>
    </g>
    <line x1="215" y1="114" x2="215" y2="220" stroke="#f6c453" stroke-width="3.2" marker-end="url(#arr-amber)" />
    <text x="186" y="222" fill="#f6c453" style="font-size: 13px; font-weight: 700;">Fg</text>
    <g v-click="2">
      <line x1="215" y1="114" x2="260" y2="192" stroke="#38bdf8" stroke-width="3" marker-end="url(#arr-cyan)" />
      <text x="268" y="190" fill="#38bdf8" style="font-size: 13px; font-weight: 700;">F⊥</text>
      <line x1="262" y1="195" x2="218" y2="220" stroke="#fb7185" stroke-width="2.6" stroke-dasharray="4 3" marker-end="url(#arr-coral)" />
      <line x1="215" y1="114" x2="170" y2="140" stroke="#fb7185" stroke-width="3" marker-end="url(#arr-coral)" />
      <text x="140" y="138" fill="#fb7185" style="font-size: 13px; font-weight: 700;">F∥</text>
    </g>
    <circle cx="215" cy="114" r="4.5" fill="#ffffff" stroke="#141c44" stroke-width="1.5" />
  </svg>
</div>

---
name: hidden-angle-proof
layout: two-cols
surface: vellum
ratio: "5:7"
deckLabel: "Mechanics Field Guide"
kicker: "03 · Geometry Breakdown"
heading: "Why angle θ reappears in the force triangle"
section: "03 · Angle Proof"
---

<div class="ip-stack">
  <div id="step-bottom-tri" class="ip-step-card accent-amber">
    <div class="ip-step-head">
      <span class="ip-step-title">1. Follow gravity to the floor</span>
      <span class="ip-math-pill">90° − θ</span>
    </div>
    <div class="ip-step-body">Gravity meets horizontal ground at <strong>90°</strong>, so the upper corner of that bottom triangle equals <strong>90° − θ</strong>.</div>
  </div>
  <div v-click="1" id="step-normal-right" class="ip-step-card accent-cyan">
    <div class="ip-step-head">
      <span class="ip-step-title">2. Use the 90° normal line</span>
      <span class="ip-math-pill">⊥ = 90°</span>
    </div>
    <div class="ip-step-body">By definition, the perpendicular component <strong>F⊥</strong> meets the ramp surface at a full <strong>90° right angle</strong>.</div>
  </div>
  <div v-click="2" id="step-match-theta" class="ip-step-card accent-emerald">
    <div class="ip-step-head">
      <span class="ip-step-title">3. Complement back to θ</span>
      <span class="ip-math-pill">top = θ</span>
    </div>
    <div class="ip-step-body">Since one slice of that 90° corner is already <strong>90° − θ</strong>, the angle between <strong>F⊥</strong> and <strong>Fg</strong> must equal <strong>θ</strong>.</div>
  </div>
</div>

::right::

<div id="angle-stage" class="ip-stage">
  <div class="ip-stage-bar">
    <span>SIMILAR RIGHT TRIANGLES</span>
    <span style="color:#2dd4bf;">(90° − θ) + θ = 90°</span>
  </div>
  <svg viewBox="0 0 460 248" style="width: 100%; height: auto; display: block;">
    <polygon points="52,232 216,232 216,137" fill="rgba(246, 196, 83, 0.12)" />
    <line x1="52" y1="232" x2="398" y2="32" stroke="#a5b4fc" stroke-width="2.5" />
    <line x1="36" y1="232" x2="420" y2="232" stroke="#818cf8" stroke-width="2" />
    <polyline points="202,232 202,218 216,218" fill="none" stroke="#f6c453" stroke-width="1.8" />
    <path d="M 106,232 A 54,54 0 0 0 99,205" fill="none" stroke="#38bdf8" stroke-width="2.4" />
    <text x="114" y="224" fill="#38bdf8" style="font-size: 13.5px; font-weight: 700;">θ</text>
    <line x1="216" y1="137" x2="216" y2="232" stroke="#f6c453" stroke-width="3" />
    <polygon points="216,232 211,221 221,221" fill="#f6c453" />
    <text x="176" y="225" fill="#f6c453" style="font-size: 13px; font-weight: 700;">Fg</text>
    <path d="M 185,155 A 36,36 0 0 0 216,173" fill="none" stroke="#f6c453" stroke-width="2.2" />
    <text x="150" y="182" fill="#fde68a" style="font-size: 12px; font-weight: 700;">90°−θ</text>
    <g v-click="1">
      <line x1="216" y1="137" x2="257" y2="208" stroke="#38bdf8" stroke-width="3" />
      <polygon points="257,208 247,201 255,196" fill="#38bdf8" />
      <text x="265" y="204" fill="#38bdf8" style="font-size: 13px; font-weight: 700;">F⊥</text>
      <polyline points="204,144 211,156 223,149" fill="none" stroke="#38bdf8" stroke-width="1.8" />
    </g>
    <g v-click="2">
      <polygon points="216,137 257,208 216,232" fill="rgba(45, 212, 191, 0.18)" />
      <line x1="257" y1="208" x2="216" y2="232" stroke="#fb7185" stroke-width="3" />
      <text x="246" y="229" fill="#fb7185" style="font-size: 12.5px; font-weight: 700;">F∥ (opp)</text>
      <polyline points="250.5,196.7 239.2,203.2 245.7,214.5" fill="none" stroke="#e0e7ff" stroke-width="1.6" />
      <path d="M 216,185 A 48,48 0 0 0 240,178.6" fill="none" stroke="#2dd4bf" stroke-width="3" />
      <text x="223" y="198" fill="#2dd4bf" style="font-size: 14px; font-weight: 800;">θ</text>
    </g>
    <circle cx="216" cy="137" r="4.5" fill="#ffffff" />
  </svg>
</div>

---
name: sine-vs-cosine
layout: two-cols
surface: vellum
ratio: "1:1"
deckLabel: "Mechanics Field Guide"
kicker: "04 · Trigonometry & Sanity Check"
heading: "Lock in sin θ vs. cos θ—and verify at 0°"
section: "04 · Sine & Cosine"
---

<div class="ip-stack">
  <div id="card-parallel" class="ip-step-card accent-coral">
    <div class="ip-step-head">
      <span class="ip-step-title">Opposite leg → Downhill pull</span>
      <span class="ip-math-pill" style="color:#be123c; background:#ffe4e6;">sin θ</span>
    </div>
    <div class="ip-step-body"><strong>F∥</strong> sits directly across from top angle <strong>θ</strong>, with <strong>Fg</strong> as hypotenuse:</div>
    <div style="font-family: var(--ob-mono); font-size: 15.5px; font-weight: 700; color: #be123c; margin-top: 2px;">F∥ = m · g · sin θ</div>
  </div>
  <div v-click="1" id="card-perp" class="ip-step-card accent-cyan">
    <div class="ip-step-head">
      <span class="ip-step-title">Adjacent leg → Surface press</span>
      <span class="ip-math-pill" style="color:#0369a1; background:#e0f2fe;">cos θ</span>
    </div>
    <div class="ip-step-body"><strong>F⊥</strong> runs alongside angle <strong>θ</strong>, balanced by upward normal force <strong>FN</strong>:</div>
    <div style="font-family: var(--ob-mono); font-size: 15.5px; font-weight: 700; color: #0369a1; margin-top: 2px;">FN = F⊥ = m · g · cos θ</div>
  </div>
</div>

::right::

<div class="ip-stack">
  <div v-click="2" id="swap-trap" class="ip-trap-card">
    <div class="ip-step-head">
      <span class="ip-step-title" style="color:#9f1239;">Exam trap: swapping sin &amp; cos</span>
      <span class="ip-math-pill" style="background:#ffe4e6; color:#9f1239;">mg cos θ ?</span>
    </div>
    <div class="ip-step-body" style="color:#881337;">If downhill pull used <strong>cos θ</strong>, setting <strong>θ = 0°</strong> on a flat floor would give <strong>F∥ = mg</strong>—claiming boxes shoot sideways across level ground!</div>
  </div>
  <div v-click="2" id="sanity-card" class="ip-good-card">
    <div class="ip-step-title" style="color:#115e59;">The 2-second flat-floor test (θ = 0°)</div>
    <div class="ip-step-body" style="color:#134e4a;">Flatten the ramp in your head before trusting any equation:</div>
    <div id="zero-check-formula" style="font-family: var(--ob-mono); font-size: 12.2px; font-weight: 700; color: #0f766e; padding-top: 2px; white-space: nowrap;">sin 0° = 0 (F∥ = 0) · cos 0° = 1 (FN = mg)</div>
  </div>
</div>

---
name: friction-gatekeeper
layout: two-cols
surface: observatory
ratio: "5:7"
deckLabel: "Mechanics Field Guide"
kicker: "05 · Surface Physics"
heading: "Friction is a ceiling—and mass cancels out"
section: "05 · Friction"
---

<div class="ip-stack">
  <div id="static-rule" class="ip-step-card accent-emerald">
    <div class="ip-step-head">
      <span class="ip-step-title">Static grip adapts up to a ceiling</span>
      <span class="ip-math-pill">Ff ≤ μs FN</span>
    </div>
    <div class="ip-step-body">Microscopic surface ridges interlock under normal load <strong>FN</strong>. Static friction matches <strong>F∥</strong> Newton-for-Newton up to <strong>Ff,max = μs mg cos θ</strong>.</div>
  </div>
  <div v-click="1" id="critical-angle-box" class="ip-step-card accent-amber">
    <div class="ip-step-head">
      <span class="ip-step-title">At slip threshold, mass vanishes</span>
      <span class="ip-math-pill" style="color:#fde68a;">tan θc = μs</span>
    </div>
    <div class="ip-step-body">Set downhill pull equal to maximum static grip: <strong>mg sin θc = μs mg cos θc</strong>. Divide by <strong>mg cos θc</strong> and <span id="cancel-phrase"><strong>mass cancels out completely</strong></span>.</div>
  </div>
</div>

::right::

<div class="ip-hero-card">
  <div class="ip-hero-img-wrap" style="height: 192px;">
    <img src="/images/friction-micro.webp" alt="Microscopic interlocking surface asperities between steel crate and ramp" />
  </div>
  <div id="cancel-equation" class="ip-formula-banner">
    <span><s style="color:#94a3b8;">m·g</s> sin θc = μs <s style="color:#94a3b8;">m·g</s> cos θc</span>
    <span style="color:#f6c453;">θc = arctan(μs)</span>
  </div>
</div>

---
name: stick-or-slip
layout: two-cols
surface: vellum
ratio: "1:1"
deckLabel: "Mechanics Field Guide"
kicker: "06 · Worked Solution — Part 1"
heading: "Plug in the numbers: does 50 kg hold at 30°?"
section: "06 · Stick or Slip"
---

<div class="ip-stack">
  <div id="calc-pull" class="ip-step-card accent-coral">
    <div class="ip-step-head">
      <span class="ip-step-title">1. Downhill pull (Fg = 490 N)</span>
      <span class="ip-math-pill" style="color:#be123c; background:#ffe4e6;">245.0 N</span>
    </div>
    <div class="ip-step-body"><strong>F∥ = 490 N × sin 30° = 490 × 0.50 = 245.0 N</strong> down the slope.</div>
  </div>
  <div v-click="1" id="calc-normal" class="ip-step-card accent-cyan">
    <div class="ip-step-head">
      <span class="ip-step-title">2. Normal clamping force</span>
      <span class="ip-math-pill" style="color:#0369a1; background:#e0f2fe;">424.4 N</span>
    </div>
    <div class="ip-step-body"><strong>FN = 490 N × cos 30° = 490 × 0.866 = 424.4 N</strong> into steel.</div>
  </div>
  <div v-click="2" id="calc-grip" class="ip-step-card accent-emerald">
    <div class="ip-step-head">
      <span class="ip-step-title">3. Max static grip (μs = 0.40)</span>
      <span class="ip-math-pill" style="color:#0f766e; background:#ccfbf1;">169.7 N</span>
    </div>
    <div class="ip-step-body"><strong>Ff,max = 0.40 × 424.4 N = 169.7 N</strong> uphill ceiling.</div>
  </div>
</div>

::right::

<div id="verdict-panel" class="ip-meter-box">
  <div class="ip-stage-bar">
    <span>FORCE TUG-OF-WAR · θ = 30°</span>
    <span style="color:#f6c453;">θc = arctan(0.40) = 21.8°</span>
  </div>
  <div class="ip-bar-group">
    <div class="ip-bar-meta">
      <span style="color:#fda4af;">Downhill pull F∥</span>
      <span style="color:#fb7185;">245.0 N</span>
    </div>
    <div class="ip-bar-track">
      <div class="ip-bar-fill" style="width: 92%; background: linear-gradient(90deg, #e11d48, #fb7185);"></div>
    </div>
  </div>
  <div v-click="2" class="ip-bar-group">
    <div class="ip-bar-meta">
      <span style="color:#5eead4;">Max static grip Ff,max</span>
      <span style="color:#2dd4bf;">169.7 N</span>
    </div>
    <div class="ip-bar-track">
      <div class="ip-bar-fill" style="width: 63.7%; background: linear-gradient(90deg, #0d9488, #2dd4bf);"></div>
    </div>
  </div>
  <div v-click="3" id="verdict-summary" style="padding: 10px 12px; border-radius: 9px; background: rgba(244, 63, 94, 0.16); border: 1px solid rgba(251, 113, 133, 0.45); font-size: 13.5px; line-height: 1.38;">
    <div style="font-family: var(--ob-mono); font-weight: 700; color: #fda4af; margin-bottom: 2px;">245.0 N &gt; 169.7 N → Unbalanced by 75.3 N</div>
    <div style="color: #e0e7ff;">30° exceeds the <strong>21.8°</strong> critical angle. Static grip breaks immediately and the crate accelerates downhill.</div>
  </div>
</div>

---
name: acceleration-and-speed
layout: two-cols
surface: vellum
ratio: "5:7"
deckLabel: "Mechanics Field Guide"
kicker: "07 · Worked Solution — Part 2"
heading: "Once sliding starts, use kinetic friction"
section: "07 · Kinematics"
---

<div class="ip-stack">
  <div id="step-kinetic" class="ip-step-card accent-amber">
    <div class="ip-step-head">
      <span class="ip-step-title">1. Kinetic drag drops (μk = 0.30)</span>
      <span class="ip-math-pill">127.3 N</span>
    </div>
    <div class="ip-step-body">Sliding peaks skim past each other: <strong>Ff,k = 0.30 × 424.4 N = 127.3 N</strong> uphill.</div>
  </div>
  <div v-click="1" id="step-newton" class="ip-step-card accent-coral">
    <div class="ip-step-head">
      <span class="ip-step-title">2. Net force &amp; acceleration</span>
      <span class="ip-math-pill" style="color:#be123c; background:#ffe4e6;">2.35 m/s²</span>
    </div>
    <div class="ip-step-body"><strong>Fnet = 245.0 − 127.3 = 117.7 N</strong>. Divide by <strong>50 kg</strong>: <strong>a = 2.35 m/s²</strong>.</div>
  </div>
  <div v-click="2" id="step-velocity" class="ip-step-card accent-emerald">
    <div class="ip-step-head">
      <span class="ip-step-title">3. State after t = 2.0 seconds</span>
      <span class="ip-math-pill" style="color:#0f766e; background:#ccfbf1;">~17 km/h</span>
    </div>
    <div id="final-speed-pill" style="font-family: var(--ob-mono); font-size: 13.2px; font-weight: 700; color: #0f766e; margin-top: 2px; white-space: nowrap;">v = a·t = 4.70 m/s · s = ½a·t² = 4.70 m</div>
  </div>
</div>

::right::

<div id="motion-stage" class="ip-stage">
  <div class="ip-stage-bar">
    <span>STROBOSCOPIC MOTION · Δt = 1.0 s</span>
    <span style="color:#fb7185;">a = 2.35 m/s² constant</span>
  </div>
  <svg viewBox="0 0 460 248" style="width: 100%; height: auto; display: block;">
    <polygon points="48,46 420,232 48,232" fill="#1e295b" stroke="#6366f1" stroke-width="2" />
    <line x1="34" y1="232" x2="434" y2="232" stroke="#818cf8" stroke-width="2" />
    <g id="strobe-t0" transform="translate(96,55) rotate(26.6)">
      <rect x="-24" y="-15" width="48" height="30" rx="4" fill="#312e81" stroke="#c7d2fe" stroke-width="1.8" />
    </g>
    <text x="64" y="28" fill="#e0e7ff" style="font-size: 11px; font-weight: 700;">t = 0 s · 0.0 m/s</text>
    <g v-click="2">
      <g transform="translate(168,91) rotate(26.6)" opacity="0.88">
        <rect x="-24" y="-15" width="48" height="30" rx="4" fill="#1e3a8a" stroke="#38bdf8" stroke-width="1.8" />
      </g>
      <text x="156" y="66" fill="#7dd3fc" style="font-size: 11px; font-weight: 700;">t = 1 s · 2.35 m/s (1.18 m)</text>
      <g transform="translate(352,183) rotate(26.6)">
        <rect x="-25" y="-16" width="50" height="32" rx="4" fill="#881337" stroke="#fb7185" stroke-width="2.2" />
      </g>
      <text x="252" y="138" fill="#fda4af" style="font-size: 11.5px; font-weight: 700;">t = 2 s · 4.70 m/s (4.70 m)</text>
      <line x1="122" y1="68" x2="322" y2="168" stroke="#fb7185" stroke-width="2.4" stroke-dasharray="6 4" />
    </g>
  </svg>
</div>

---
name: mental-checklist
layout: grid
cols: 3
surface: observatory
deckLabel: "Mechanics Field Guide"
kicker: "08 · Mental Blueprint"
heading: "Three habits that make every ramp problem routine"
subtitle: "Replace formula memorization with three fast physical checks you can reconstruct on a blank sheet."
section: "08 · Summary"
---

<HabitCard id="habit-axes" step="1" pill="Geometry" tone="cobalt" tag="x∥ , y⊥" title="Tilt the axes first">

Lock **x** along the slope and **y** perpendicular to it. Normal force and friction stay whole; only gravity splits by **θ**.

</HabitCard>

<HabitCard id="habit-zero" step="2" pill="Sanity test" tone="gold" tag="θ → 0°" title="Flatten the ramp in your head">

Set **θ = 0°** to verify trigonometry in two seconds: **sin 0° = 0** kills downhill pull, while **cos 0° = 1** gives full **mg** normal load.

</HabitCard>

<HabitCard id="habit-regime" step="3" pill="Two regimes" tone="rose" tag="μs → μk" title="Test static before kinetic">

Check whether **mg sin θ** beats **μs mg cos θ** (or **tan θ > μs**). Only switch to kinetic **μk** once slip begins.

</HabitCard>
