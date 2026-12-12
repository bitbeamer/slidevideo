import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Ajv from 'ajv';
import { injectStaticHtmlDeckBridge } from '../../dist/adapters/html-deck.js';
import { exportBundle } from '../../dist/export-bundle.js';

async function loadBundleValidator() {
  const schema = JSON.parse(await readFile(resolve(process.cwd(), 'schemas/player-bundle.v1.json'), 'utf8'));
  return new Ajv({ allErrors: true }).compile(schema);
}

test('exportBundle --web exports a Reveal.js deck with bridged deck/index.html and local assets', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-reveal-web-'));
  try {
    await writeFile(join(dir, 'bg.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n', 'utf8');
    await writeFile(join(dir, 'hero-bg.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>\n', 'utf8');
    await writeFile(join(dir, 'index.html'), '<!doctype html><html><body>Other home page</body></html>\n', 'utf8');
    await writeFile(join(dir, 'custom.css'), 'body { color: #fff; background: url("/bg.svg"); }\n', 'utf8');
    await writeFile(join(dir, 'deck.html'), [
      '<!doctype html><html><head><link rel="stylesheet" href="/custom.css"></head><body>',
      '<div class="reveal"><div class="slides">',
      '<section id="intro" data-background-image="/hero-bg.svg"><h1>Hello Reveal</h1><p><a href="https://slidevideo.dev">Docs</a> <a href="index.html">Home</a></p></section>',
      '<section id="steps"><p class="fragment">Step 1</p></section>',
      '</div></div></body></html>',
    ].join('\n'), 'utf8');
    const storyPath = join(dir, 'slidevideo.yaml');
    await writeFile(storyPath, [
      'version: 1',
      'deck: ./deck.html',
      'scenes:',
      '  - id: s1',
      '    slide: intro',
      '    actions:',
      '      - { id: h1, type: hold, duration_ms: 800 }',
      '  - id: s2',
      '    slide: steps',
      '    actions:',
      '      - { id: r1, type: reveal, click: 1, duration_ms: 200 }',
      '      - { id: h2, type: hold, duration_ms: 600 }',
    ].join('\n'), 'utf8');

    const outDir = join(dir, 'dist-web');
    const result = await exportBundle({ storyboard: storyPath, format: 'web', output: outDir, cache: false });
    assert.equal(result.status, 'completed');

    const bundle = JSON.parse(await readFile(result.bundle, 'utf8'));
    const validate = await loadBundleValidator();
    assert.equal(validate(bundle), true, JSON.stringify(validate.errors));
    assert.equal(bundle.deck?.slides.length, 2);
    assert.deepEqual(bundle.deck.slides.map(s => [s.id, s.index]), [['intro', 1], ['steps', 2]]);
    assert.equal(bundle.scenes.length, 2);
    assert.equal(bundle.scenes[0].kind, 'html-deck');
    assert.equal(bundle.scenes[0].adapter, 'reveal');
    assert.equal(bundle.scenes[0].src, 'deck/index.html');
    assert.equal(bundle.chapters[0].links[0].url, 'https://slidevideo.dev');

    const deckHtml = await readFile(join(outDir, 'deck', 'index.html'), 'utf8');
    assert.match(deckHtml, /slidevideo-html-deck-step/);
    assert.match(deckHtml, /f\.style\.visibility\s*=/);
    assert.match(deckHtml, /href="\.\/custom\.css"/);
    assert.match(deckHtml, /data-background-image="\.\/hero-bg\.svg"/);
    assert.doesNotMatch(deckHtml, /Other home page/);
    const copiedCss = await readFile(join(outDir, 'deck', 'custom.css'), 'utf8');
    assert.match(copiedCss, /color: #fff/);
    assert.match(copiedCss, /url\("\.\/bg\.svg"\)/);
    const copiedBg = await readFile(join(outDir, 'deck', 'bg.svg'), 'utf8');
    assert.match(copiedBg, /<svg/);
    const copiedHeroBg = await readFile(join(outDir, 'deck', 'hero-bg.svg'), 'utf8');
    assert.match(copiedHeroBg, /<rect/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('exportBundle --web skips deck asset symlinks that resolve outside the deck root', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-reveal-symlink-'));
  try {
    const deckDir = join(dir, 'deck-src');
    await mkdir(deckDir, { recursive: true });
    const secretFile = join(dir, 'secret.txt');
    await writeFile(secretFile, 'TOP_SECRET_VALUE\n', 'utf8');
    await symlink(secretFile, join(deckDir, 'leaked.svg'));
    await writeFile(join(deckDir, 'deck.html'), [
      '<!doctype html><html><head></head><body>',
      '<div class="reveal"><div class="slides">',
      '<section id="intro"><img src="./leaked.svg" /></section>',
      '</div></div></body></html>',
    ].join('\n'), 'utf8');
    const storyPath = join(deckDir, 'slidevideo.yaml');
    await writeFile(storyPath, [
      'version: 1',
      'deck: ./deck.html',
      'scenes:',
      '  - id: s1',
      '    slide: intro',
      '    actions:',
      '      - { id: h1, type: hold, duration_ms: 400 }',
    ].join('\n'), 'utf8');

    const outDir = join(dir, 'dist-web');
    const result = await exportBundle({ storyboard: storyPath, format: 'web', output: outDir, cache: false });
    assert.equal(result.status, 'completed');
    assert.equal(existsSync(join(outDir, 'deck', 'leaked.svg')), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('exportBundle --web rejects HTML-deck slide actions targeting a nonexistent slide', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-reveal-bad-slide-'));
  try {
    await writeFile(join(dir, 'deck.html'), [
      '<!doctype html><html><head></head><body>',
      '<div class="reveal"><div class="slides">',
      '<section id="intro"><h1>Intro</h1></section>',
      '</div></div></body></html>',
    ].join('\n'), 'utf8');
    const storyPath = join(dir, 'slidevideo.yaml');
    await writeFile(storyPath, [
      'version: 1',
      'deck: ./deck.html',
      'scenes:',
      '  - id: s1',
      '    slide: intro',
      '    actions:',
      '      - { id: h1, type: hold, duration_ms: 400 }',
      '      - { id: jump, type: slide, target: missing-slide, duration_ms: 200 }',
    ].join('\n'), 'utf8');

    await assert.rejects(
      () => exportBundle({ storyboard: storyPath, format: 'web', output: join(dir, 'dist-web'), cache: false }),
      err => err?.code === 'SLIDE_REFERENCE',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('injectStaticHtmlDeckBridge injects relative diagram vendor runtimes when requested', () => {
  const html = '<!doctype html><html><head></head><body><section></section></body></html>';
  const bridged = injectStaticHtmlDeckBridge(html, 'reveal', {
    hasMermaid: true,
    mermaidIsModule: false,
    hasExcalidraw: true,
    excalidrawIsModule: true,
  });
  assert.match(bridged, /\.\.\/runtime\/vendor\/mermaid\.js/);
  assert.match(bridged, /\.\.\/runtime\/vendor\/excalidraw\.js/);
  assert.match(bridged, /\.\.\/runtime\/diagram-element\.js/);
});

test('exportBundle --web exports a standalone MP4 media scene with progressive player and hero overlay', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-media-web-'));
  try {
    const clipPath = join(dir, 'clip.mp4');
    execFileSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'color=c=0x1e293b:s=320x180:d=1.2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clipPath,
    ], { stdio: 'ignore' });

    const storyPath = join(dir, 'slidevideo.yaml');
    await writeFile(storyPath, [
      'version: 1',
      'media:',
      '  - id: demo-clip',
      '    src: ./clip.mp4',
      'scenes:',
      '  - id: clip-scene',
      '    title: Live Demo Clip',
      '    media: demo-clip',
      '    actions:',
      '      - { id: play-clip, type: play, media: demo-clip, audio: muted }',
    ].join('\n'), 'utf8');

    const outDir = join(dir, 'dist-web');
    const result = await exportBundle({ storyboard: storyPath, format: 'web', output: outDir, cache: false });
    assert.equal(result.status, 'completed');

    const bundle = JSON.parse(await readFile(result.bundle, 'utf8'));
    const validate = await loadBundleValidator();
    assert.equal(validate(bundle), true, JSON.stringify(validate.errors));
    assert.equal(bundle.scenes.length, 1);
    assert.equal(bundle.scenes[0].kind, 'media');
    assert.equal(bundle.scenes[0].media, 'demo-clip');
    assert.equal(bundle.scenes[0].src, 'media/demo-clip.mp4');

    const indexHtml = await readFile(join(outDir, 'index.html'), 'utf8');
    assert.match(indexHtml, /id="media-video"/);
    assert.match(indexHtml, /id="hero-play"/);
    assert.match(indexHtml, /id="share-btn"/);
    const playerJs = await readFile(join(outDir, 'player.js'), 'utf8');
    assert.match(playerJs, /function prefetchAround/);
    assert.match(playerJs, /function mediaPlayAt/);
    assert.doesNotMatch(playerJs, /\bactiveFrameAt\b/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
