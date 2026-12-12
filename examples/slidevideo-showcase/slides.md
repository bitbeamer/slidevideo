---
theme: default
title: "SlideVideo — Edit a Line, Not a Timeline"
name: cold-open
clicks: 2
colorSchema: dark
fonts:
  sans: Inter
  serif: Space Grotesk
  mono: JetBrains Mono
---

<AmbientCanvas mood="hero" />
<div class="sv-stage justify-center">
<div class="grid grid-cols-12 gap-6 items-center">
<div class="col-span-7">
<div id="mm-yaml" class="sv-code-window">
<div class="sv-code-window__bar"><div class="sv-code-window__dots"><span /><span /><span /></div><span class="sv-code-window__title">slidevideo.yaml</span><span class="sv-code-window__badge">local compiler -> up to 4K MP4</span></div>

````md magic-move {at:2}
```yaml
version: 1
deck: ./slides.md
narration:
  - id: intro
    text: "Compile slides, diagrams, and apps into narrated video."
scenes:
  - { id: opening, slide: cold-open }
```
```yaml
version: 1
deck: ./slides.md
flows:
  - { id: live-app, url: "http://127.0.0.1:4299" }
narration:
  - { id: intro, text: "Compile slides, diagrams, and apps into narrated video." }
scenes:
  - { id: slides,   slide: magic-move }
  - { id: diagram,  diagram: ./assets/pipeline.excalidraw }
  - { id: web-app,  flow: live-app, beat: triage }
cues:
  - at: { segment: intro, phrase: "narrated video", boundary: start }
    action: { type: reveal, click: 1 }
```
````

</div>
</div>
<div class="col-span-5 flex flex-col gap-3.5">
  <BrandMark size="md" />
  <h1 class="!text-[31px] !leading-[1.1] !font-bold tracking-tight text-[#F4F7FB]">
    Code, docs, diagrams &amp; apps.<br />
    <span class="text-[#D8FF69]">Compiled into 4K video.</span>
  </h1>
  <div class="sv-glass-card sv-glass-card--cyan !py-2.5 !px-3.5">
    <div class="text-[10px] font-mono uppercase tracking-[0.12em] text-[#38BDF8] mb-1.5">From Your Repo &amp; Localhost</div>
    <div class="flex flex-wrap gap-1.5 font-mono text-[10.5px] text-[#F4F7FB]">
      <span class="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.12]">Code &amp; Diffs</span>
      <span class="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.12]">Markdown Docs</span>
      <span class="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.12]">Diagrams</span>
      <span class="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.12]">Slide Decks</span>
      <span class="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.12]">localhost Apps</span>
    </div>
  </div>
  <div v-click="1" id="io-output-card" class="sv-glass-card sv-glass-card--lime !py-2.5 !px-3.5">
    <div class="flex items-center justify-between mb-1">
      <span class="text-[10px] font-mono uppercase tracking-[0.12em] text-[#D8FF69]">Compiled Locally from Git</span>
      <span class="text-[10px] font-mono text-[#0B1118] bg-[#D8FF69] px-2 py-0.5 rounded-full font-bold">Up to 4K</span>
    </div>
    <div class="text-[13.5px] font-semibold text-[#F4F7FB]">
      Word-synced narrated MP4 &amp; interactive web
    </div>
    <div class="text-[11px] text-[#9FB2C7] mt-0.5">
      No microphone · No timeline editor · Agent-ready
    </div>
  </div>
</div>
</div>
</div>

---
name: magic-move
clicks: 2
---

<AmbientCanvas mood="code" />
<div class="sv-stage">
<div class="mb-3.5">
  <div class="sv-kicker">Live Code Choreography</div>
  <h2 class="sv-headline">Morph real diffs. <em>Lock callouts to speech.</em></h2>
</div>
<div class="grid grid-cols-12 gap-6 items-center flex-1 pb-2">
<div class="col-span-7">
<div id="mm-ts" class="sv-code-window">
<div class="sv-code-window__bar"><div class="sv-code-window__dots"><span /><span /><span /></div><span class="sv-code-window__title">src/edge/query-pool.ts</span><span class="sv-code-window__badge">Shiki Magic Move</span></div>

````md magic-move
```ts
export async function loadTenantMetrics(ids: string[]) {
  const rows = [];
  for (const id of ids) {
    // N+1 regional round-trip on cold cache
    rows.push(await db.query('SELECT * FROM metrics WHERE id = $1', [id]));
  }
  return rows;
}
```
```ts
export async function loadTenantMetrics(ids: string[]) {
  // Single pipelined edge batch with warm replica routing
  return db.batchFetch(ids, {
    region: 'eu-frankfurt',
    edgeCache: true,
    maxStalenessMs: 50,
  });
}
```
````

</div>
</div>
<div class="col-span-5 flex flex-col gap-3">
  <div class="sv-glass-card sv-glass-card--coral">
    <div class="sv-glass-card__meta">
      <span class="sv-glass-card__eyebrow"><span class="sv-glass-card__dot" />Before Refactor</span>
      <span class="sv-glass-card__tag">N+1 Queries</span>
    </div>
    <div class="text-[28px] font-bold text-[#9FB2C7] line-through decoration-[#FF6B4A]/80">184.0 ms <span class="text-[13px] font-mono font-normal">p99</span></div>
  </div>
  <div v-click="2" id="bench-after" class="sv-glass-card sv-glass-card--lime">
    <div class="sv-glass-card__meta">
      <span class="sv-glass-card__eyebrow"><span class="sv-glass-card__dot" />Pipelined Edge Batch</span>
      <span class="sv-glass-card__tag">16x Faster</span>
    </div>
    <div class="text-[40px] font-extrabold tracking-tight text-[#F4F7FB] leading-none mt-1">
      11.4 ms
    </div>
    <div class="mt-3 h-2 rounded-full bg-white/[0.07] overflow-hidden">
      <div class="h-full w-[14%] bg-[#D8FF69] rounded-full" />
    </div>
    <div class="text-[11.5px] font-mono text-[#D8FF69] mt-2">-93.8% tail latency · word-locked reveal</div>
  </div>
</div>
</div>
</div>

---
name: git-diff
clicks: 2
---

<AmbientCanvas mood="agents" />
<div class="sv-stage">
<div class="mb-3.5">
  <div class="sv-kicker">Git-Native · AI-Agent Ready</div>
  <h2 class="sv-headline">One <em>git diff</em>. Two-second cached rebuild.</h2>
</div>
<div class="grid grid-cols-12 gap-6 items-center flex-1 pb-2">
<div class="col-span-7">
  <div id="diff-window" class="sv-code-window">
    <div class="sv-code-window__bar"><div class="sv-code-window__dots"><span /><span /><span /></div><span class="sv-code-window__title">git diff slidevideo.yaml</span><span class="sv-code-window__badge">SKILL.md + JSON Schema</span></div>
    <pre><code> narration:
   - id: n-bench
<span class="sv-diff-del">-    text: "Tail latency dropped to 14.9 milliseconds."</span><span class="sv-diff-add">+    text: "Tail latency dropped to 11.4 milliseconds."</span>
 annotations:
<span class="sv-diff-add">+  - id: spot-p99</span><span class="sv-diff-add">+    scene: browser-demo</span><span class="sv-diff-add">+    effect: spotlight</span><span class="sv-diff-add">+    target: { type: element, selector: "#p99-card" }</span>
 $ slidevideo build --storyboard slidevideo.yaml
   [tts]     5/6 segments CACHED · 1 segment synthesized
   [build]   1080p MP4 + 200 KB Web Player ready</code></pre>
  </div>
</div>
<div class="col-span-5 flex flex-col gap-3">
  <div v-click="1" id="agent-card" class="sv-glass-card sv-glass-card--cyan">
    <div class="sv-glass-card__meta">
      <span class="sv-glass-card__eyebrow"><span class="sv-glass-card__dot" />Claude Code · Codex · Cursor</span>
      <span class="sv-glass-card__tag">SKILL.md</span>
    </div>
    <div class="sv-glass-card__title">Agents ship the heavy lifting</div>
    <div class="sv-glass-card__body">
      Draft decks from PRs, wire DOM &amp; diagram cues, validate geometry via CLI, and localise into any language.
    </div>
  </div>
  <div v-click="2" id="rebuild-card" class="sv-glass-card sv-glass-card--lime">
    <div class="sv-glass-card__meta">
      <span class="sv-glass-card__eyebrow"><span class="sv-glass-card__dot" />Incremental Rebuild</span>
      <span class="sv-glass-card__tag">SHA-256 Cache</span>
    </div>
    <div class="flex items-baseline justify-between mt-1">
      <span class="text-[40px] font-extrabold tracking-tight text-[#D8FF69] leading-none">2.3 s</span>
      <span class="font-mono text-[11.5px] text-[#F4F7FB]">MP4 + Static Web</span>
    </div>
    <div class="text-[12px] text-[#9FB2C7] mt-2">
      Unchanged narration never re-synthesizes. Zero timeline surgery.
    </div>
  </div>
</div>
</div>
</div>

---
name: finale
clicks: 1
---

<AmbientCanvas mood="closing" />
<div class="sv-stage items-center justify-center text-center">
  <div class="flex flex-col items-center gap-8">
    <BrandMark size="lg" />
    <h1 class="!m-0 !text-[56px] !leading-[1.04] !font-bold tracking-tight">
      Edit a line.<br />
      <span class="text-[#D8FF69]">Not a timeline.</span>
    </h1>
    <div v-click="1" id="finale-cta" class="!m-0 flex items-center gap-4">
      <div class="px-6 py-3 rounded-full bg-[#101A24] border border-[#D8FF69]/50 font-mono text-[15px] text-[#F4F7FB] shadow-[0_14px_40px_rgba(0,0,0,0.5)]">
        <span class="text-[#D8FF69]">$</span> npx @slidevideo/cli init
      </div>
      <div class="px-6 py-3 rounded-full bg-[#D8FF69] text-[#0B1118] font-bold text-[15px] tracking-tight shadow-[0_12px_36px_rgba(216,255,105,0.28)]">
        slidevideo.dev
      </div>
    </div>
  </div>
</div>
