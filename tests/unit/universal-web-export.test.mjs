import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import Ajv from 'ajv';
import { injectStaticHtmlDeckBridge } from '../../dist/adapters/html-deck.js';
import { buildWebBundle } from '../../dist/export-bundle.js';
import { narrationTime } from '../../dist/playback.js';
import { resolveScopedBundleUrl } from '../../dist/web-export-assets.js';

async function loadBundleValidator() {
  const schema = JSON.parse(await readFile(resolve(process.cwd(), 'schemas/player-bundle.v1.json'), 'utf8'));
  return new Ajv({ allErrors: true }).compile(schema);
}

test('buildWebBundle builds a Reveal.js deck with bridged deck/index.html and local assets', async () => {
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
    const result = await buildWebBundle({ storyboard: storyPath, output: outDir, cache: false });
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

test('buildWebBundle skips deck asset symlinks that resolve outside the deck root', async () => {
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
    const result = await buildWebBundle({ storyboard: storyPath, output: outDir, cache: false });
    assert.equal(result.status, 'completed');
    assert.equal(existsSync(join(outDir, 'deck', 'leaked.svg')), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildWebBundle rejects HTML-deck slide actions targeting a nonexistent slide', async () => {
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
      () => buildWebBundle({ storyboard: storyPath, output: join(dir, 'dist-web'), cache: false }),
      err => err?.code === 'SLIDE_REFERENCE',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('injectStaticHtmlDeckBridge injects shared browser-stage geometry and relative diagram vendor runtimes', () => {
  const html = '<!doctype html><html><head></head><body><section></section></body></html>';
  const bridged = injectStaticHtmlDeckBridge(html, 'reveal', {
    hasMermaid: true,
    mermaidIsModule: false,
    hasExcalidraw: true,
    excalidrawIsModule: true,
  });
  assert.match(bridged, /import \{ measureHtmlDeckRequests \} from '\.\.\/runtime\/browser-stage\.js'/);
  assert.match(bridged, /slidevideo-diagram:ready/);
  assert.match(bridged, /function syncDeckAnimations/);
  assert.match(bridged, /function reconstructDeckAnimations/);
  assert.match(bridged, /document\.getAnimations/);
  assert.match(bridged, /slidevideo-html-deck-key/);
  assert.match(bridged, /\.\.\/runtime\/vendor\/mermaid\.js/);
  assert.match(bridged, /\.\.\/runtime\/vendor\/excalidraw\.js/);
  assert.match(bridged, /\.\.\/runtime\/diagram-element\.js/);
});

test('buildWebBundle builds a standalone MP4 media scene with progressive player and hero overlay', async () => {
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
    const result = await buildWebBundle({ storyboard: storyPath, output: outDir, cache: false });
    assert.equal(result.status, 'completed');

    const bundle = JSON.parse(await readFile(result.bundle, 'utf8'));
    const validate = await loadBundleValidator();
    assert.equal(validate(bundle), true, JSON.stringify(validate.errors));
    assert.equal(bundle.scenes.length, 1);
    assert.equal(bundle.scenes[0].kind, 'media');
    assert.equal(bundle.scenes[0].media, 'demo-clip');
    assert.equal(bundle.scenes[0].src, 'media/demo-clip.mp4');

    const indexHtml = await readFile(join(outDir, 'index.html'), 'utf8');
    assert.match(indexHtml, /id="slidevideo-root"/);
    assert.match(indexHtml, /https:\/\/slidevideo\.dev\/player\/v1\/player\.js/);
    assert.match(indexHtml, /\.catch\(\(\) => import\('\.\/player\.js'\)\)/);
    const playerJs = await readFile(join(outDir, 'player.js'), 'utf8');
    assert.match(playerJs, /id="media-video"/);
    assert.match(playerJs, /id="hero-play"/);
    assert.match(playerJs, /id="share-btn"/);
    assert.match(playerJs, /id="deck-frame" tabindex="-1"/);
    assert.match(playerJs, /sandbox="allow-scripts allow-same-origin"/);
    assert.match(playerJs, /slidevideo-html-deck-key/);
    assert.match(playerJs, /function sanitizeSvgElement/);
    assert.match(playerJs, /node.localName.toLowerCase\(\) === 'foreignobject'/);
    assert.match(playerJs, /event.origin !== new URL\(rootBase\).origin/);
    assert.match(playerJs, /if \(remoteFetchFailed\) offerDirectPlayback\(\)/);
    assert.doesNotMatch(playerJs, /const forbiddenTags = '[^']*foreignObject/);
    assert.match(playerJs, /function resolveBundleEndpoints/);
    assert.match(playerJs, /function resolveScopedBundleUrl/);
    assert.match(playerJs, /function deckSceneUrl/);
    assert.match(playerJs, /function deckMediaStatesAt/);
    assert.doesNotMatch(playerJs, /const media = deckMediaStatesAt\(elapsedMs\);\s*if \(!media\.length\) return;/);
    assert.match(playerJs, /slidevideo-html-deck-media/);
    assert.match(playerJs, /elapsedSinceVisualMs/);
    assert.match(playerJs, /measureHtmlDeckRequests/);
    assert.match(playerJs, /function invalidateRemoteDeckGeometry/);
    assert.match(playerJs, /function prefetchAround/);
    assert.match(playerJs, /function mediaPlayAt/);
    assert.doesNotMatch(playerJs, /\bactiveFrameAt\b/);

    const offlineDir = join(dir, 'dist-web-offline');
    await buildWebBundle({ storyboard: storyPath, output: offlineDir, cache: false, offline: true });
    const offlineHtml = await readFile(join(offlineDir, 'index.html'), 'utf8');
    assert.match(offlineHtml, /<script type="module" src="\.\/player\.js"><\/script>/);
    assert.doesNotMatch(offlineHtml, /slidevideo\.dev/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('resolveScopedBundleUrl accepts scoped relative assets and rejects executable, cross-origin, and escaping URLs', () => {
  const rootBase = 'https://cdn.example.com/demos/bundle/';
  const bundleBase = 'https://cdn.example.com/demos/bundle/slidevideo/';

  assert.equal(resolveScopedBundleUrl('deck/index.html', rootBase), 'https://cdn.example.com/demos/bundle/deck/index.html');
  assert.equal(resolveScopedBundleUrl('/deck/index.html', rootBase), 'https://cdn.example.com/demos/bundle/deck/index.html');
  assert.equal(resolveScopedBundleUrl('audio/seg-1.mp3', bundleBase), 'https://cdn.example.com/demos/bundle/slidevideo/audio/seg-1.mp3');

  for (const unsafe of [
    'javascript:parent.document.body.innerHTML=""',
    '  java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'blob:https://cdn.example.com/uuid',
    'about:blank',
    '//evil.example.org/deck/index.html',
    '\\\\evil.example.org\\deck\\index.html',
    'https://slidevideo.dev/play/index.html',
    'https://cdn.example.com/other/deck/index.html',
    '../other/deck/index.html',
    '%2e%2e/other/deck/index.html',
    '',
  ]) {
    assert.throws(() => resolveScopedBundleUrl(unsafe, rootBase), `Expected unsafe path to throw: ${unsafe}`);
  }
});

async function snapshotTree(rootDir) {
  const result = new Map();
  const walk = async cur => {
    const entries = (await readdir(cur)).sort();
    for (const name of entries) {
      const full = join(cur, name);
      const rel = relative(rootDir, full).split(/[/\\]/).join('/');
      const st = await lstat(full);
      if (st.isSymbolicLink()) {
        result.set(rel, 'symlink');
      } else if (st.isDirectory()) {
        result.set(`${rel}/`, 'dir');
        await walk(full);
      } else if (st.isFile()) {
        result.set(rel, (await readFile(full)).toString('hex'));
      }
    }
  };
  await walk(rootDir);
  return Object.fromEntries([...result.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

test('buildWebBundle refuses source ancestors, unrelated directories, and existing files before TTS while allowing re-export over a known bundle', async () => {
  const outerRoot = await mkdtemp(join(tmpdir(), 'sv-web-output-safety-'));
  const prevPython = process.env.SLIDEVIDEO_PYTHON;
  try {
    const projectDir = join(outerRoot, 'project');
    await mkdir(projectDir, { recursive: true });
    await writeFile(join(outerRoot, 'outer-sentinel.bin'), Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x01]));
    await writeFile(join(projectDir, 'project-sentinel.bin'), Buffer.from('preserve-every-project-byte\n', 'utf8'));

    const narratedStoryPath = join(projectDir, 'narrated.yaml');
    await writeFile(narratedStoryPath, [
      'version: 1',
      'voice:',
      '  provider: edge-tts',
      '  voice: en-US-AriaNeural',
      'narration:',
      '  - id: seg1',
      '    text: "Should never reach synthesis when output destination is rejected."',
      'scenes:',
      '  - id: intro',
      '    card:',
      '      layout: title',
      '      title: Safety Check',
      '    actions:',
      '      - { id: s1, type: speak, segment: seg1 }',
    ].join('\n'), 'utf8');

    const unrelatedDir = join(outerRoot, 'unrelated-nonempty');
    await mkdir(unrelatedDir, { recursive: true });
    await writeFile(join(unrelatedDir, 'sentinel.txt'), 'important unrelated data', 'utf8');

    const defaultWebDir = join(projectDir, 'slidevideo-web');
    await mkdir(defaultWebDir, { recursive: true });
    await writeFile(join(defaultWebDir, 'preexisting.txt'), 'preexisting user file in slidevideo-web', 'utf8');

    const existingFile = join(outerRoot, 'existing-regular-file.txt');
    await writeFile(existingFile, 'regular file bytes 12345', 'utf8');

    const projectLink = join(outerRoot, 'project-alias');
    await symlink(projectDir, projectLink, 'dir');

    process.env.SLIDEVIDEO_PYTHON = '/nonexistent/slidevideo-python-must-not-be-called';
    const beforeRefusals = await snapshotTree(outerRoot);

    // 1. Source directory, ancestor directory, and canonical symlink alias
    await assert.rejects(
      () => buildWebBundle({ storyboard: narratedStoryPath, output: projectDir, cache: false }),
      err => err.code === 'OUTPUT_PROTECTED',
    );
    await assert.rejects(
      () => buildWebBundle({ storyboard: narratedStoryPath, output: outerRoot, cache: false }),
      err => err.code === 'OUTPUT_PROTECTED',
    );
    await assert.rejects(
      () => buildWebBundle({ storyboard: narratedStoryPath, output: projectLink, cache: false }),
      err => err.code === 'OUTPUT_PROTECTED',
    );

    // 2. Unrelated nonempty directory and preexisting default slidevideo-web directory
    await assert.rejects(
      () => buildWebBundle({ storyboard: narratedStoryPath, output: unrelatedDir, cache: false }),
      err => err.code === 'OUTPUT_EXISTS',
    );
    await assert.rejects(
      () => buildWebBundle({ storyboard: narratedStoryPath, cache: false }),
      err => err.code === 'OUTPUT_EXISTS',
    );

    // 3. Existing regular file and child path beneath an existing regular file
    await assert.rejects(
      () => buildWebBundle({ storyboard: narratedStoryPath, output: existingFile, cache: false }),
      err => err.code === 'OUTPUT_INVALID',
    );
    await assert.rejects(
      () => buildWebBundle({ storyboard: narratedStoryPath, output: join(existingFile, 'nested'), cache: false }),
      err => err.code === 'OUTPUT_INVALID',
    );

    const afterRefusals = await snapshotTree(outerRoot);
    assert.deepEqual(afterRefusals, beforeRefusals, 'Refused operations must preserve every original byte');

    // 4. Empty directory -> first export -> second export over known bundle -> refusal if unrelated file added
    const silentStoryPath = join(projectDir, 'silent.yaml');
    const writeSilentStory = title => writeFile(silentStoryPath, [
      'version: 1',
      'scenes:',
      '  - id: intro',
      `    title: ${title}`,
      '    card:',
      '      layout: title',
      `      title: ${title}`,
      '    actions:',
      '      - { id: h1, type: hold, duration_ms: 400 }',
    ].join('\n'), 'utf8');

    const bundleOutDir = join(outerRoot, 'bundle-out');
    await mkdir(bundleOutDir, { recursive: true });
    await writeSilentStory('First Export');
    const first = await buildWebBundle({ storyboard: silentStoryPath, output: bundleOutDir, cache: false });
    assert.equal(first.status, 'completed');
    const firstInventory = JSON.parse(await readFile(join(bundleOutDir, 'slidevideo', 'inventory.json'), 'utf8'));
    assert.equal(firstInventory.version, 1);
    assert.ok(firstInventory.files.includes('slidevideo/inventory.json'));
    assert.ok(firstInventory.files.includes('slidevideo/bundle.json'));

    await writeSilentStory('Second Export');
    const second = await buildWebBundle({ storyboard: silentStoryPath, output: bundleOutDir, cache: false });
    assert.equal(second.status, 'completed');
    const secondBundle = JSON.parse(await readFile(second.bundle, 'utf8'));
    assert.equal(secondBundle.scenes[0].card.title, 'Second Export');

    // Adding an unrelated sentinel file inside a known bundle prevents overwrite and preserves every byte
    await writeFile(join(bundleOutDir, 'user-added-note.txt'), 'keep me safe', 'utf8');
    const beforeTainted = await snapshotTree(bundleOutDir);
    await assert.rejects(
      () => buildWebBundle({ storyboard: narratedStoryPath, output: bundleOutDir, cache: false }),
      err => err.code === 'OUTPUT_EXISTS',
    );
    const afterTainted = await snapshotTree(bundleOutDir);
    assert.deepEqual(afterTainted, beforeTainted);
  } finally {
    if (prevPython === undefined) delete process.env.SLIDEVIDEO_PYTHON;
    else process.env.SLIDEVIDEO_PYTHON = prevPython;
    await rm(outerRoot, { recursive: true, force: true });
  }
});

test('web narration follows actual playback through startup, stalls and cue boundaries', () => {
  const cue = { start_ms: 500, end_ms: 2500 };
  const time = (elapsed, currentTime, flags = {}) => narrationTime(elapsed, cue, { currentTime, ...flags });
  assert.equal(time(500, 0), 500);
  assert.equal(time(500, 0.25), 750);
  assert.equal(time(750, 0.25), 750);
  assert.equal(time(750, 0.23), 750);
  assert.equal(time(800, 1.94, { seeking: true }), 800);
  assert.equal(time(2250, 1.99), 2490);
  assert.equal(time(2490, 1.99, { ended: true }), 2500);
  assert.equal(time(2490, 2.01), 2500);
});

test('web music is separate from narration and cached by score timing', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-score-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const storyboard = join(dir, 'story.yaml');
  const cache = join(dir, 'cache');
  const output = join(dir, 'web');
  const build = async (title, duration, seed = 73) => {
    await writeFile(storyboard, `version: 1
soundtrack:
  procedural: { preset: ambient, seed: ${seed} }
  volume_db: -20
scenes:
  - id: first
    card: { layout: title, title: ${title} }
    duration_ms: ${duration}
  - id: second
    card: { layout: outro, title: End }
    duration_ms: 450
`);
    const result = await buildWebBundle({ storyboard, cache, output });
    return JSON.parse(await readFile(result.bundle, 'utf8'));
  };
  const first = await build('Opening', 350);
  const validate = await loadBundleValidator();
  assert.ok(validate(first), JSON.stringify(validate.errors));
  assert.deepEqual(first.audio, []);
  assert.equal(first.soundtrack.duration_ms, 800);
  assert.equal(first.soundtrack.volume, 0.1);
  assert.match(first.soundtrack.src, /^audio\/music-[a-f0-9]+\.m4a$/);
  assert.ok(existsSync(join(output, 'slidevideo', first.soundtrack.src)));
  const cached = await readdir(join(cache, 'soundtrack'));
  const changedText = await build('Welcome', 350);
  assert.deepEqual(changedText.soundtrack, first.soundtrack);
  assert.deepEqual(await readdir(join(cache, 'soundtrack')), cached);
  const retimed = await build('Welcome', 550);
  assert.equal(retimed.soundtrack.duration_ms, 1000);
  assert.notEqual(retimed.soundtrack.src, first.soundtrack.src);
  assert.notEqual((await build('Welcome', 550, 74)).soundtrack.src, retimed.soundtrack.src);
});
