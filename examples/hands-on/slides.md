---
theme: ../slidev-theme-slidevideo
title: SlideVideo hands-on walkthrough
name: hands-on-cover
layout: cover
kicker: Hands-on walkthrough
section: 01 · Hands-on
---

# From zero to narrated video<br>*in a few simple prompts.*

Watch a real coding-agent session install SlideVideo, generate a custom 1080p video, iterate on feedback, and localize to a second language—without a microphone.

::visual::

<MonitorWindow id="session-overview" title="coding agent · real session" badge="4 prompts">

<div style="font-family: var(--sv-font-mono, monospace); font-size: 12.5px; line-height: 1.55; color: #E2E8F0; display: flex; flex-direction: column; gap: 10px;">
  <div>
    <span style="color: #D8FF69; font-weight: 700;">01 · Install</span>
    <div style="color: #CBD5E1; margin-top: 2px;">&gt; Install and verify SlideVideo via llms.txt</div>
  </div>
  <div>
    <span style="color: #D8FF69; font-weight: 700;">02 · First cut</span>
    <div style="color: #CBD5E1; margin-top: 2px;">&gt; Create a Mau-Mau rules video in German</div>
  </div>
  <div>
    <span style="color: #D8FF69; font-weight: 700;">03 · Review loop</span>
    <div style="color: #CBD5E1; margin-top: 2px;">&gt; Fix card layout, add artwork, clarify rules</div>
  </div>
  <div>
    <span style="color: #D8FF69; font-weight: 700;">04 · Localize</span>
    <div style="color: #CBD5E1; margin-top: 2px;">&gt; Prepare a full English version with UK voice</div>
  </div>
</div>

</MonitorWindow>

---
name: install-and-verify
layout: demo
kicker: 02 · Step 1 — Install & verify
section: 02 · Setup
windowTitle: coding agent · terminal
windowBadge: Interactive
---

# One prompt installs and verifies *your local setup.*

Point your coding agent at `slidevideo.dev/llms.txt`. It inspects your environment, asks for your speech provider, requests approval before installing the CLI, and verifies every dependency.

<SvCallout badge="Safe by design" style="margin-top: 14px;">
  The agent explains each command and asks for explicit approval before making changes.
</SvCallout>

::visual::

<div style="font-family: var(--sv-font-mono, monospace); font-size: 12px; line-height: 1.5; color: #E2E8F0; display: flex; flex-direction: column; gap: 9px;">
  <div id="term-install-prompt" style="padding: 6px 8px; border-radius: 6px; background: rgba(216, 255, 105, 0.08); border-left: 3px solid #D8FF69;">
    <span style="color: #D8FF69; font-weight: 700;">&gt;</span> Install and verify SlideVideo by following https://slidevideo.dev/llms.txt
  </div>

  <div v-click="1" id="term-install-probe" style="display: flex; flex-direction: column; gap: 3px;">
    <div style="color: #94A3B8;">agent · inspected Linux x86_64 · Node v26 · FFmpeg n9.1</div>
    <div style="color: #CBD5E1;">Deck format: Slidev Markdown. Which speech provider?</div>
    <div><span style="color: #D8FF69; font-weight: 700;">&gt;</span> ElevenLabs</div>
  </div>

  <div v-click="2" id="term-install-approve" style="display: flex; flex-direction: column; gap: 3px;">
    <div style="color: #CBD5E1;">Approve installing <span style="color: #93C5FD;">@slidevideo/cli@latest</span> globally?</div>
    <div><span style="color: #D8FF69; font-weight: 700;">&gt;</span> y <span style="color: #94A3B8;">&nbsp;&nbsp;# installs CLI + links bundled storyboard skill</span></div>
  </div>

  <div v-click="3" id="term-install-ready" style="padding: 7px 9px; border-radius: 6px; background: rgba(74, 222, 128, 0.1); border: 1px solid rgba(74, 222, 128, 0.35); color: #DCFCE7;">
    <div><span style="color: #4ADE80; font-weight: 700;">[✓]</span> CLI v0.3.1 &nbsp; <span style="color: #4ADE80; font-weight: 700;">[✓]</span> FFmpeg &amp; ffprobe n9.1</div>
    <div><span style="color: #4ADE80; font-weight: 700;">[✓]</span> Chromium &nbsp;&nbsp;&nbsp; <span style="color: #4ADE80; font-weight: 700;">[✓]</span> ElevenLabs key verified</div>
  </div>
</div>

---
name: first-video-prompt
layout: demo
surface: deep
kicker: 03 · Step 2 — First production
section: 03 · Authoring
windowTitle: coding agent · first cut
windowBadge: 1 prompt → MP4
---

# Describe the topic, audience, and *voice.*

Instead of hand-building slides and recording takes, hand your agent a plain brief. In this session, one prompt produced a custom illustrated German rules deck, a 20-segment storyboard, and a finished 1080p MP4.

::visual::

<div style="font-family: var(--sv-font-mono, monospace); font-size: 12px; line-height: 1.5; color: #E2E8F0; display: flex; flex-direction: column; gap: 10px;">
  <div id="term-create-prompt" style="padding: 7px 9px; border-radius: 6px; background: rgba(216, 255, 105, 0.08); border-left: 3px solid #D8FF69;">
    <span style="color: #D8FF69; font-weight: 700;">&gt;</span> create a new slidev deck explaining the card game mau-mau for kids 4–7 with illustrations and a fun elevenlabs german voice.
  </div>

  <div v-click="1" id="term-create-files" style="display: flex; flex-direction: column; gap: 4px; color: #CBD5E1;">
    <div style="color: #94A3B8;">agent · authoring deck &amp; storyboard...</div>
    <div>&nbsp; + <span style="color: #93C5FD;">slides.md</span> + <span style="color: #93C5FD;">style.css</span> &nbsp;(8 custom card slides)</div>
    <div>&nbsp; + <span style="color: #93C5FD;">public/images/*.png</span> &nbsp;(custom storybook art)</div>
    <div>&nbsp; + <span style="color: #93C5FD;">slidevideo.yaml</span> &nbsp;(20 ElevenLabs segments + cues)</div>
  </div>

  <div v-click="2" id="term-create-build" style="padding: 7px 9px; border-radius: 6px; background: rgba(148, 163, 184, 0.1); border: 1px solid rgba(148, 163, 184, 0.25);">
    <div style="color: #94A3B8;">$ slidevideo validate &amp;&amp; slidevideo build</div>
    <div style="color: #4ADE80; margin-top: 3px;">[✓] Delivered mau-mau-regeln.mp4 · 1920x1080 · 30 fps · 3:02</div>
  </div>
</div>

---
name: iterate-like-code
layout: two-cols
ratio: 7:5
kicker: 04 · Step 3 — Fast review loop
heading: Review the cut and iterate in plain language
section: 04 · Iteration
---

<MonitorWindow id="term-review-loop" title="coding agent · review prompts" badge="v1 → v6">

<div style="font-family: var(--sv-font-mono, monospace); font-size: 11.5px; line-height: 1.48; color: #E2E8F0; display: flex; flex-direction: column; gap: 8px;">
  <div id="review-1">
    <div><span style="color: #D8FF69; font-weight: 700;">&gt;</span> heart 7 at 1:15 has the lower index outside the card...</div>
    <div style="color: #94A3B8;">agent · fixed card CSS · reused 20/20 cached speech clips</div>
  </div>

  <div v-click="1" id="review-2">
    <div><span style="color: #D8FF69; font-weight: 700;">&gt;</span> title slide: say starting at age 4, mention 2–5 players</div>
    <div style="color: #94A3B8;">agent · updated Slide 1 · reused 20/20 cached clips</div>
  </div>

  <div v-click="2" id="review-3">
    <div><span style="color: #D8FF69; font-weight: 700;">&gt;</span> add a draw-card image at 1:03; say Spieler, not Kinder</div>
    <div style="color: #94A3B8;">agent · generated draw-card.png · rebuilt changed lines only</div>
  </div>

  <div v-click="3" id="review-4">
    <div><span style="color: #D8FF69; font-weight: 700;">&gt;</span> is it clear turns go clockwise and who starts first?</div>
    <div style="color: #4ADE80;">[✓] updated Slide 2 + narration → mau-mau-regeln-v6.mp4</div>
  </div>
</div>

</MonitorWindow>

::right::

<div style="display: flex; flex-direction: column; gap: 14px; height: 100%; justify-content: center;">

<SvCard id="card-cache" pill="Speed & cost" tone="lime" tag="Cached TTS" title="Untouched narration stays cached">

Layout fixes and slide edits rebuild the MP4 without paying for or waiting on unchanged voice segments.

</SvCard>

<SvCard id="card-git" pill="Governance" tone="work" tag="Git diff" title="Maintain video like source code">

Every slide, illustration, and script revision lives in version control—easy for your whole team to review.

</SvCard>

</div>

---
name: result-german
layout: demo
surface: dark
flush: true
kicker: 05 · Produced output (DE)
section: 05 · German cut
windowTitle: mau-mau-regeln-v6.mp4 · German
windowBadge: 1080p · Audio
---

# The finished German cut, *straight from the session.*

Custom playing cards, generated storybook illustrations, word-synced highlights, and natural German ElevenLabs narration—rendered locally at 1080p.

::visual::

<video id="maumau-de-video" src="/maumau-de-clip.mp4" preload="auto" muted playsinline style="width: 100%; height: 100%; display: block; object-fit: contain; background: #0B1118;" />

---
name: localize-one-prompt
layout: demo
surface: deep
kicker: 06 · Step 4 — Localization
section: 06 · Localization
windowTitle: coding agent · localize
windowBadge: 5 min
---

# Translate slides and voice in a *single prompt.*

Because slides and narration are plain text, localizing a finished video does not mean re-shooting. One prompt translates every slide, swaps to a UK narrator, and re-aligns every cue automatically.

::visual::

<div style="font-family: var(--sv-font-mono, monospace); font-size: 12px; line-height: 1.5; color: #E2E8F0; display: flex; flex-direction: column; gap: 10px;">
  <div id="term-en-prompt" style="padding: 7px 9px; border-radius: 6px; background: rgba(216, 255, 105, 0.08); border-left: 3px solid #D8FF69;">
    <span style="color: #D8FF69; font-weight: 700;">&gt;</span> can you now prepare a full version in english? slides and uk narrator
  </div>

  <div v-click="1" id="term-en-files" style="display: flex; flex-direction: column; gap: 4px; color: #CBD5E1;">
    <div style="color: #94A3B8;">agent · translating deck &amp; storyboard...</div>
    <div>&nbsp; + <span style="color: #93C5FD;">slides-en.md</span> &nbsp;(Ages 4+ · Hearts, Diamonds, Spades, Clubs)</div>
    <div>&nbsp; = <span style="color: #CBD5E1;">public/images/*.png</span> &nbsp;(all 6 illustrations reused)</div>
    <div>&nbsp; + <span style="color: #93C5FD;">slidevideo-en.yaml</span> &nbsp;(British English ElevenLabs voice)</div>
  </div>

  <div v-click="2" id="term-en-build" style="padding: 7px 9px; border-radius: 6px; background: rgba(74, 222, 128, 0.1); border: 1px solid rgba(74, 222, 128, 0.35); color: #DCFCE7;">
    <div style="color: #4ADE80; font-weight: 700;">[✓] Delivered mau-mau-rules-en.mp4 · 1920x1080 · 2:32</div>
  </div>
</div>

---
name: result-english
layout: demo
surface: dark
flush: true
kicker: 07 · Produced output (EN-GB)
section: 07 · English cut
windowTitle: mau-mau-rules-en.mp4 · UK English
windowBadge: 1080p · Audio
---

# Same visual craft, *UK English narrator.*

Every illustration and card layout carries over unchanged while translated text, captions, and phrase-bound highlights lock cleanly to the new voice.

::visual::

<video id="maumau-en-video" src="/maumau-en-clip.mp4" preload="auto" muted playsinline style="width: 100%; height: 100%; display: block; object-fit: contain; background: #0B1118;" />

---
name: commit-to-git
layout: demo
surface: deep
kicker: 08 · Step 5 — Version control
section: 08 · Git
windowTitle: terminal · git
windowBadge: Plain text
---

# Commit your video *alongside your code.*

Slides, storyboards, and assets are plain files under version control while build runs and speech caches stay ignored. Review narration edits in pull requests and rebuild from any commit.

::visual::

<div style="font-family: var(--sv-font-mono, monospace); font-size: 11.8px; line-height: 1.48; color: #E2E8F0; display: flex; flex-direction: column; gap: 9px;">
  <div id="term-git-status" style="display: flex; flex-direction: column; gap: 2px;">
    <div><span style="color: #D8FF69; font-weight: 700;">$</span> git status --short</div>
    <div style="color: #93C5FD;">?? slides.md &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; ?? slides-en.md</div>
    <div style="color: #93C5FD;">?? slidevideo.yaml &nbsp; ?? slidevideo-en.yaml</div>
    <div style="color: #93C5FD;">?? style.css &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; ?? public/images/</div>
    <div style="color: #94A3B8;"># runs/ and .slidevideo/ stay in .gitignore</div>
  </div>

  <div v-click="1" id="term-git-commit" style="display: flex; flex-direction: column; gap: 2px;">
    <div><span style="color: #D8FF69; font-weight: 700;">$</span> git add slides*.md slidevideo*.yaml style.css public/</div>
    <div><span style="color: #D8FF69; font-weight: 700;">$</span> git commit -m "Add DE &amp; EN Mau-Mau video decks"</div>
    <div style="color: #CBD5E1;">[feat/mau-mau 4f8a2c1] 11 files changed, 942 insertions(+)</div>
  </div>

  <div v-click="2" id="term-git-push" style="padding: 6px 8px; border-radius: 6px; background: rgba(74, 222, 128, 0.1); border: 1px solid rgba(74, 222, 128, 0.35); color: #DCFCE7;">
    <div><span style="color: #D8FF69; font-weight: 700;">$</span> git push origin feat/mau-mau</div>
    <div style="color: #4ADE80; font-weight: 700;">[✓] Ready for PR review — text diffs, reproducible builds</div>
  </div>
</div>

---
name: takeaways-for-teams
layout: grid
cols: 3
kicker: 09 · Next steps
heading: Treat your walkthrough videos like living docs
subtitle: Start from one prompt today—and keep every guide current as details change.
section: 09 · Next steps
---

<SvCard id="card-guides" pill="Walkthroughs" tone="work" tag="Docs · Guides" title="Explain anything clearly">

Turn notes, decks, and step-by-step guides into crisp narrated videos stored right next to your files.

</SvCard>

<SvCard id="card-localize" pill="Multilingual" tone="product" tag="EN · DE · ES" title="Update & localize fast">

Iterate on feedback with cached speech and translate slides and narration together in minutes.

</SvCard>

<SvCard id="card-start" pill="Get started" tone="lime" tag="llms.txt" title="Try the first prompt">

Paste `Install and verify SlideVideo by following https://slidevideo.dev/llms.txt` into your coding agent and build your first deck free.

</SvCard>
