import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadStoryboard } from '../../dist/storyboard.js';
import { resolveTiming } from '../../dist/timing.js';
import { diagramKind, buildDiagramHostHtml } from '../../dist/diagram-renderer.js';
import { parseRevealSlides } from '../../dist/adapters/reveal.js';
import { isMarpDeck, parseMarpSlides } from '../../dist/adapters/marp.js';
import { discoverDeckAssetFiles, injectDiagramRuntime, validateHtmlDeck } from '../../dist/adapters/html-deck.js';
import { validateDiagramFile } from '../../dist/adapters/diagram.js';
import { presentationAdapter } from '../../dist/adapters/registry.js';
import { hasDiagramScenes, needsSplicedAssembly } from '../../dist/standalone-media.js';
import { annotationApplications } from '../../dist/annotations.js';

test('scenes[].diagram validates extensions, actions, and resolves timing', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-diagram-unit-'));
  try {
    const svgPath = join(dir, 'arch.svg');
    await writeFile(svgPath, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 400"><g id="api"><rect x="10" y="10" width="100" height="50"/><text x="20" y="40">API</text></g></svg>', 'utf8');

    const storyPath = join(dir, 'slidevideo.yaml');
    await writeFile(storyPath, `version: 1
media: []
narration: []
cues: []
annotations: []
scenes:
  - id: arch
    diagram: ./arch.svg
    theme: dark
    duration_ms: 4000
    actions:
      - id: hold-intro
        type: hold
        duration_ms: 500
      - id: focus-api
        type: camera
        target:
          type: element
          selector: "#api"
        transition_ms: 600
      - id: hold-api
        type: hold
        duration_ms: 2000
`, 'utf8');

    const story = await loadStoryboard(storyPath);
    assert.equal(hasDiagramScenes(story), true);
    assert.equal(story.scenes[0].diagram, svgPath);
    assert.equal(story.scenes[0].theme, 'dark');

    const schedule = await resolveTiming(story, { version: 1, assets: [] });
    assert.equal(schedule.duration_ms, 4000);
    assert.equal(schedule.scenes?.length, 1);
    assert.equal(schedule.scenes?.[0].kind, 'diagram');
    assert.equal(needsSplicedAssembly(schedule), true);
    assert.equal(schedule.camera?.length, 1);
    assert.equal(schedule.camera?.[0].scene, 'arch');
    assert.equal(schedule.camera?.[0].slide, 'arch');
    assert.equal(schedule.camera?.[0].visit, 'arch:diagram');

    // Invalid extension is rejected
    const badExtPath = join(dir, 'bad-ext.yaml');
    await writeFile(badExtPath, `version: 1
media: []
narration: []
cues: []
annotations: []
scenes:
  - id: bad
    diagram: ./arch.png
    duration_ms: 2000
    actions: []
`, 'utf8');
    await assert.rejects(() => loadStoryboard(badExtPath), /\.excalidraw, \.mmd, or \.svg/);

    // Disallowed reveal action on diagram scene
    const badActionPath = join(dir, 'bad-action.yaml');
    await writeFile(badActionPath, `version: 1
media: []
narration: []
cues: []
annotations: []
scenes:
  - id: bad
    diagram: ./arch.svg
    actions:
      - id: bad-reveal
        type: reveal
        click: 1
        duration_ms: 300
`, 'utf8');
    await assert.rejects(() => loadStoryboard(badActionPath), { code: 'SCHEMA' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('diagramKind and buildDiagramHostHtml support excalidraw, mermaid, and svg', () => {
  assert.equal(diagramKind('arch.excalidraw'), 'excalidraw');
  assert.equal(diagramKind('flow.mmd'), 'mermaid');
  assert.equal(diagramKind('diagram.svg'), 'svg');
  assert.throws(() => diagramKind('photo.png'), /Unsupported diagram format/);

  const html = buildDiagramHostHtml({
    kind: 'excalidraw',
    sourceUrl: '/diagram/source',
    theme: 'dark',
    diagramElementScriptUrl: '/runtime/diagram-element.js',
    excalidrawScriptUrl: '/vendor/excalidraw.js',
  });
  assert.match(html, /<slidevideo-diagram[^>]+kind="excalidraw"[^>]+theme="dark"/);
  assert.match(html, /\/vendor\/excalidraw\.js/);
  assert.match(html, /\/runtime\/diagram-element\.js/);
});

test('parseRevealSlides extracts leaf sections, vertical stacks, ids, and fragments', () => {
  const html = `<!doctype html>
<html><body>
<div class="reveal"><div class="slides">
  <section id="intro">
    <h1>Intro</h1>
    <p class="fragment">First</p>
    <p class="fragment">Second</p>
  </section>
  <section>
    <section data-name="stack-top"><h2>Top</h2></section>
    <section data-name="stack-bottom"><h2>Bottom</h2><div class="fragment">Detail</div></section>
  </section>
  <section><h2>Outro</h2></section>
</div></div>
</body></html>`;

  const slides = parseRevealSlides(html);
  assert.equal(slides.length, 4);
  assert.deepEqual(slides.map(s => s.id), ['intro', 'stack-top', 'stack-bottom', 'slide-4']);
  assert.deepEqual(slides.map(s => [s.index, s.clicks]), [
    [1, 2],
    [2, 0],
    [3, 1],
    [4, 0],
  ]);
});

test('isMarpDeck, parseMarpSlides, and presentationAdapter route Reveal.js, Marp, and Slidev cleanly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-decks-unit-'));
  try {
    const revealPath = join(dir, 'deck.html');
    await writeFile(revealPath, '<div class="reveal"><div class="slides"><section><h1>Hi</h1></section></div></div>', 'utf8');
    assert.equal(presentationAdapter(revealPath).id, 'reveal');

    const marpPath = join(dir, 'marp.md');
    const marpMd = `---
marp: true
theme: default
---

# First Slide

---

<!-- _id: architecture -->
# Second Slide

<slidevideo-diagram src="./arch.svg"></slidevideo-diagram>
`;
    await writeFile(marpPath, marpMd, 'utf8');
    assert.equal(isMarpDeck(marpPath), true);
    assert.equal(presentationAdapter(marpPath).id, 'marp');

    const marpSlides = parseMarpSlides(marpMd);
    assert.equal(marpSlides.length, 2);
    assert.equal(marpSlides[0].id, 'slide-1');
    assert.equal(marpSlides[1].id, 'architecture');

    const slidevPath = join(dir, 'slidev.md');
    await writeFile(slidevPath, `---
theme: default
---

# Slidev Deck
`, 'utf8');
    assert.equal(isMarpDeck(slidevPath), false);
    assert.equal(presentationAdapter(slidevPath).id, 'slidev');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('injectDiagramRuntime injects <slidevideo-diagram> runtime into HTML decks', () => {
  const html = '<!doctype html><html><head><title>Deck</title></head><body><section><slidevideo-diagram src="./a.svg"></slidevideo-diagram></section></body></html>';
  const injected = injectDiagramRuntime(html, { hasMermaid: true, hasExcalidraw: false });
  assert.match(injected, /\/__slidevideo\/vendor\/mermaid\.js/);
  assert.match(injected, /\/__slidevideo\/diagram-element\.js/);
  assert.doesNotMatch(injected, /excalidraw/);
});

test('annotationApplications marks diagram scene cameras as captured_in_browser so they are not applied twice', () => {
  const video = { width: 1920, height: 1080, fps: 30 };
  const schedule = {
    version: 1,
    duration_ms: 3000,
    scenes: [{ id: 'arch', kind: 'diagram', diagram: 'arch.svg', start_ms: 0, end_ms: 3000 }],
    actions: [{ id: 'h1', scene: 'arch', start_ms: 0, end_ms: 3000, action: { type: 'hold', duration_ms: 3000 } }],
    media: [],
    annotations: [],
    camera: [{
      id: 'cam-api',
      scene: 'arch',
      slide: 'arch',
      visit: 'arch:diagram',
      click: 0,
      start_ms: 500,
      end_ms: 2500,
      target: { type: 'element', selector: '#api' },
      fit: 'contain',
      padding: 0.08,
      transition_ms: 400,
      easing: 'ease-in-out',
    }],
  };
  const visual = {
    version: 1,
    file: 'spliced.mp4',
    properties: { width: 1920, height: 1080, duration_ms: 3000, fps: 30, has_audio: false },
    events: [],
    timing: { version: 1, status: 'not_evaluated', target_ms: 100, uncertainty_ms: 0, mapping: { offset_ms: 0, rate: 1, trim_start_ms: 0, trim_end_ms: 3000 }, checks: [], coverage: [], gaps: [] },
    provenance: { adapter: 'standalone-media', version: '1' },
    annotation_geometry: [{
      key: 'element:#api',
      target: { type: 'element', selector: '#api' },
      scene: 'arch',
      slide: 'arch',
      visit: 'arch:diagram',
      click: 0,
      start_ms: 500,
      end_ms: 2500,
      observed_start_ms: 500,
      observed_end_ms: 2500,
      viewport: { width: 1920, height: 1080 },
      content: { x: 0, y: 0, width: 1920, height: 1080 },
      fragments: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.2 }],
      samples: 2,
    }],
  };
  const applied = annotationApplications(video, schedule, visual, 0);
  assert.equal(applied.length, 1);
  assert.equal(applied[0].effect, 'camera');
  assert.equal(applied[0].captured_in_browser, true);
});

test('discoverDeckAssetFiles reports local stylesheets, scripts, images, and diagrams for fingerprinting', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-assets-unit-'));
  try {
    const deckPath = join(dir, 'deck.html');
    const cssPath = join(dir, 'theme.css');
    const svgPath = join(dir, 'arch.svg');
    const pngPath = join(dir, 'logo.png');
    await writeFile(cssPath, 'body {}', 'utf8');
    await writeFile(svgPath, '<svg/>', 'utf8');
    await writeFile(pngPath, 'png', 'utf8');
    const html = `<!doctype html><html><head>
      <link rel="stylesheet" href="./theme.css?v=1">
      <link rel="stylesheet" href="https://cdn.example.com/reveal.css">
    </head><body>
      <img src="./logo.png">
      <slidevideo-diagram src="./arch.svg"></slidevideo-diagram>
      <img src="./missing.png">
    </body></html>`;
    await writeFile(deckPath, html, 'utf8');

    const files = discoverDeckAssetFiles(deckPath, html);
    assert.deepEqual(files, [deckPath, svgPath, pngPath, cssPath]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('parseMarpSlides ignores --- inside fenced code blocks and validateDiagramFile rejects external SVG resources', async () => {
  const md = `---
marp: true
---

# Slide 1

\`\`\`yaml
a: 1
---
b: 2
\`\`\`

---

<!-- _id: conclusion -->
# Slide 2
`;
  const slides = parseMarpSlides(md);
  assert.equal(slides.length, 2);
  assert.deepEqual(slides.map(s => [s.id, s.index]), [['slide-1', 1], ['conclusion', 2]]);

  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-svg-ref-unit-'));
  try {
    const extSvg = join(dir, 'ext.svg');
    await writeFile(extSvg, '<svg xmlns="http://www.w3.org/2000/svg"><image href="./logo.png" width="10" height="10"/></svg>', 'utf8');
    await assert.rejects(() => validateDiagramFile(extSvg), { code: 'DIAGRAM_SVG_RESOURCE' });

    const dataSvg = join(dir, 'data.svg');
    await writeFile(dataSvg, '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,iVBORw0KGgo=" width="10" height="10"/></svg>', 'utf8');
    await validateDiagramFile(dataSvg);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validateHtmlDeck scopes slide checks to slide scenes when mixed with flow beats', () => {
  const inspection = {
    slides: [{ id: 'overview', index: 1, clicks: 0, clicks_known: true }],
    media_ids: [],
    files: ['deck.html'],
    capabilities: ['deck:reveal'],
  };
  const story = {
    version: 1,
    deck: 'deck.html',
    media: [],
    narration: [],
    cues: [],
    annotations: [],
    scenes: [
      { id: 's-deck', slide: 'overview', actions: [{ id: 'h1', type: 'hold', duration_ms: 1000 }] },
      { id: 's-flow', flow: 'demo', beat: 'launch', actions: [{ id: 'h2', type: 'hold', duration_ms: 1000 }] },
    ],
  };
  const schedule = {
    version: 1,
    duration_ms: 2000,
    scenes: [
      { id: 's-deck', kind: 'slide', slide: 'overview', start_ms: 0, end_ms: 1000 },
      { id: 's-flow', kind: 'flow', flow: 'demo', beat: 'launch', start_ms: 1000, end_ms: 2000 },
    ],
    actions: [
      { id: 's-deck:slide', scene: 's-deck', start_ms: 0, end_ms: 0, action: { type: 'slide', target: 'overview', duration_ms: 0 } },
      { id: 's-flow:slide', scene: 's-flow', start_ms: 1000, end_ms: 1000, action: { type: 'slide', target: 'launch', duration_ms: 0 } },
    ],
    media: [],
    annotations: [],
  };
  assert.doesNotThrow(() => validateHtmlDeck('RevealAdapter', story, inspection, { schedule }));
});
