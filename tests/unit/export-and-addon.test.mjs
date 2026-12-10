import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';

import {
  activeCaptionAt,
  activeKeyframeAt,
  activeSceneAt,
  cursorStateAt,
  filterSlidevSchedule,
  filterTranscriptCues,
  formatPlaybackTime,
  overlayOpacityAt,
  validateBundleDrift,
} from '../../addons/slidevideo/standalone-player.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(root, 'dist/cli.js');
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function runCli(args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, SLIDEVIDEO_NO_UPDATE_CHECK: '1' },
  });
}

test('CLI export --help --json and option validation return structured envelopes', () => {
  const help = runCli(['export', '--help', '--json']);
  assert.equal(help.status, 0);
  const hJson = JSON.parse(help.stdout);
  assert.equal(hJson.command, 'export');
  assert.match(hJson.help, /public\/slidevideo/);
  assert.match(hJson.help, /--web/);

  const badFormat = runCli(['export', '--storyboard', 'a.yaml', '--format', 'pptx', '--json']);
  assert.equal(badFormat.status, 2);
  assert.equal(JSON.parse(badFormat.stdout).errors[0].code, 'OPTION');

  const conflictingWeb = runCli(['export', '--storyboard', 'a.yaml', '--web', '--format', 'slidev', '--json']);
  assert.equal(conflictingWeb.status, 2);
  assert.equal(JSON.parse(conflictingWeb.stdout).errors[0].code, 'OPTION');

  const webOnValidate = runCli(['validate', '--storyboard', 'a.yaml', '--web', '--json']);
  assert.equal(webOnValidate.status, 2);
  assert.equal(JSON.parse(webOnValidate.stdout).errors[0].code, 'OPTION');

  const missingStoryboard = runCli(['export', '--json']);
  assert.equal(missingStoryboard.status, 2);
  assert.equal(JSON.parse(missingStoryboard.stdout).errors[0].code, 'STORYBOARD_REQUIRED');
});

test('slidevideo export writes a schema-valid Slidev playback bundle from retained speech', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-export-test-'));
  const outDir = join(dir, 'public', 'slidevideo');
  try {
    const res = runCli([
      'export',
      '--storyboard', join(root, 'tests/fixtures/slidev/slidevideo.yaml'),
      '--cache-dir', join(root, 'tests/fixtures/slidev/fixtures/speech'),
      '--output', outDir,
      '--json',
      '--quiet',
    ]);
    assert.equal(res.status, 0, `export failed:\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
    const report = JSON.parse(res.stdout);
    assert.equal(report.version, 1);
    assert.equal(report.command, 'export');
    assert.equal(report.status, 'completed');
    assert.equal(report.format, 'slidev');
    assert.equal(report.output_dir, outDir);
    assert.ok(report.scenes > 0);
    assert.ok(report.audio_cues > 0);
    assert.ok(report.caption_cues > 0);

    const bundle = JSON.parse(await readFile(join(outDir, 'bundle.json'), 'utf8'));
    const schema = JSON.parse(await readFile(join(root, 'schemas/player-bundle.v1.json'), 'utf8'));
    const ajv = new Ajv({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    assert.equal(validate(bundle), true, `Schema validation failed: ${JSON.stringify(validate.errors)}`);

    assert.equal(bundle.format, 'slidev');
    assert.ok(bundle.scenes.every(scene => scene.kind === 'slidev'));
    assert.ok(bundle.deck.slides.length > 0);
    assert.equal(bundle.captions.vtt, 'captions.vtt');
    await access(join(outDir, 'captions.vtt'));
    for (const cue of bundle.audio) {
      await access(join(outDir, cue.src));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('pack:addon builds a self-contained slidev-addon-slidevideo tarball', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-addon-pack-'));
  const outDir = join(dir, 'out');
  try {
    const stdout = execFileSync(
      npmBin,
      ['run', '--silent', 'pack:addon', '--', '0.0.1', outDir],
      { cwd: root, encoding: 'utf8' },
    );
    const report = JSON.parse(stdout);
    assert.equal(report.name, 'slidev-addon-slidevideo');
    assert.equal(report.version, '0.0.1');
    const paths = new Set(report.files.map(f => f.path));
    for (const required of [
      'IMPRESSUM.md',
      'LICENSE',
      'PlayerBar.vue',
      'README.md',
      'geometry.ts',
      'global-top.vue',
      'package.json',
      'playback-entries.ts',
      'preview.ts',
      'runtime/annotation-paint.js',
      'runtime/branding-paint.js',
      'runtime/contracts.js',
      'standalone-player.ts',
    ]) {
      assert.ok(paths.has(required), `Missing required addon file: ${required}`);
    }
    assert.equal(paths.has('LICENSE-TERMS.md'), false, 'LICENSE-TERMS.md must not be packaged');
    const savedReport = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf8'));
    assert.equal(savedReport.filename, 'slidev-addon-slidevideo-0.0.1.tgz');
    const addonManifest = JSON.parse(await readFile(join(root, 'addons/slidevideo/package.json'), 'utf8'));
    assert.equal(addonManifest.license, 'Apache-2.0');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('standalone player drift validation, caption/scene lookup, and overlay opacity', () => {
  const bundle = {
    version: 1,
    format: 'slidev',
    generated_at: '2026-12-05T00:00:00.000Z',
    viewport: { width: 1920, height: 1080 },
    duration_ms: 10000,
    deck: {
      file: 'slides.md',
      slides: [
        { id: 'intro', index: 1, clicks: 2, clicks_known: true },
        { id: 'details', index: 2, clicks: 1, clicks_known: true },
      ],
    },
    scenes: [
      { id: 'intro', kind: 'slidev', slide: 'intro', start_ms: 0, end_ms: 5000 },
      { id: 'details', kind: 'slidev', slide: 'details', start_ms: 5000, end_ms: 10000 },
    ],
    schedule: {
      version: 1,
      duration_ms: 10000,
      actions: [
        { id: 'intro:slide', scene: 'intro', start_ms: 0, end_ms: 0, action: { type: 'slide', target: 'intro', duration_ms: 0 } },
        { id: 'intro:r1', scene: 'intro', start_ms: 1500, end_ms: 1500, action: { type: 'reveal', click: 2, duration_ms: 0 } },
        { id: 'details:slide', scene: 'details', start_ms: 5000, end_ms: 5000, action: { type: 'slide', target: 'details', duration_ms: 0 } },
      ],
      media: [],
      annotations: [],
    },
    audio: [],
    captions: {
      vtt: 'captions.vtt',
      cues: [
        { index: 1, start_ms: 0, end_ms: 4000, text: 'Welcome to SlideVideo.' },
        { index: 2, start_ms: 5000, end_ms: 9500, text: 'Here are the Slidev details.' },
      ],
    },
    overlays: [],
  };

  assert.equal(validateBundleDrift(bundle, [{ id: 'intro', clicks: 2 }, { id: 'details', clicks: 1 }]).ok, true);

  const drifted = validateBundleDrift(bundle, [{ id: 'intro', clicks: 1 }]);
  assert.equal(drifted.ok, false);
  assert.deepEqual(drifted.missingSlides, ['details']);
  assert.deepEqual(drifted.clickMismatches, [{ slide: 'intro', required: 2, available: 1 }]);

  assert.equal(activeCaptionAt(bundle, 2500)?.index, 1);
  assert.equal(activeCaptionAt(bundle, 4500), undefined);
  assert.equal(activeSceneAt(bundle, 6200)?.id, 'details');
  assert.equal(filterTranscriptCues(bundle.captions.cues, 'slidev').length, 2);
  assert.equal(filterTranscriptCues(bundle.captions.cues, 'details').length, 1);
  assert.equal(formatPlaybackTime(65_000), '1:05');

  const overlay = {
    id: 'logo',
    src: 'overlays/logo.png',
    box: { x: 0.8, y: 0.05, width: 0.15, height: 0.1 },
    opacity: 0.8,
    visible: [{ start_ms: 1000, end_ms: 5000, fade_in_ms: 1000, fade_out_ms: 1000 }],
    hidden: [{ start_ms: 2500, end_ms: 3000 }],
  };
  assert.equal(overlayOpacityAt(overlay, 500), 0);
  assert.ok(Math.abs(overlayOpacityAt(overlay, 1500) - 0.4) < 0.001);
  assert.ok(Math.abs(overlayOpacityAt(overlay, 2200) - 0.8) < 0.001);
  assert.equal(overlayOpacityAt(overlay, 2700), 0);
  assert.ok(Math.abs(overlayOpacityAt(overlay, 4500) - 0.4) < 0.001);
});

test('keyframe flow replay: manifest schema, frame selection, cursor glide/ripple, and mixed schedule filtering', async () => {
  const manifest = {
    version: 1,
    flow: 'demo-app',
    viewport: { width: 1920, height: 1080 },
    cursor_color: '#785cbe',
    frames: [
      { at_ms: 2000, src: 'flows/demo-app/frames/a.jpg', sha256: 'aaa', beat: 'login', click: 0 },
      { at_ms: 4200, src: 'flows/demo-app/frames/b.jpg', sha256: 'bbb', beat: 'login', click: 1 },
      { at_ms: 6000, src: 'flows/demo-app/frames/c.jpg', sha256: 'ccc', beat: 'context', click: 0 },
    ],
    cursor: [
      { at_ms: 3000, x: 0.2, y: 0.3, kind: 'move' },
      { at_ms: 4100, x: 0.6, y: 0.7, kind: 'click' },
    ],
    annotation_geometry: [],
  };

  const schema = JSON.parse(await readFile(join(root, 'schemas/keyframe-flow.v1.json'), 'utf8'));
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);
  assert.equal(validate(manifest), true, `Keyframe manifest schema failed: ${JSON.stringify(validate.errors)}`);

  assert.equal(activeKeyframeAt(manifest, 1500)?.src, 'flows/demo-app/frames/a.jpg');
  assert.equal(activeKeyframeAt(manifest, 3500)?.src, 'flows/demo-app/frames/a.jpg');
  assert.equal(activeKeyframeAt(manifest, 4200)?.src, 'flows/demo-app/frames/b.jpg');
  assert.equal(activeKeyframeAt(manifest, 7000)?.src, 'flows/demo-app/frames/c.jpg');

  const midGlide = cursorStateAt(manifest, 3960);
  assert.ok(midGlide);
  assert.ok(midGlide.x > 0.2 && midGlide.x < 0.6);
  assert.ok(midGlide.y > 0.3 && midGlide.y < 0.7);
  assert.equal(midGlide.clicking, false);

  const atClick = cursorStateAt(manifest, 4150);
  assert.ok(atClick);
  assert.equal(atClick.x, 0.6);
  assert.equal(atClick.clicking, true);
  assert.ok(atClick.rippleProgress > 0 && atClick.rippleProgress < 1);

  const afterRipple = cursorStateAt(manifest, 4700);
  assert.ok(afterRipple);
  assert.equal(afterRipple.clicking, false);
  assert.equal(afterRipple.rippleProgress, 0);

  const mixedBundle = {
    version: 1,
    format: 'slidev',
    generated_at: '2026-12-05T00:00:00.000Z',
    viewport: { width: 1920, height: 1080 },
    duration_ms: 9000,
    deck: { file: 'slides.md', slides: [{ id: 'title', index: 1, clicks: 0, clicks_known: true }, { id: 'outro', index: 2, clicks: 0, clicks_known: true }] },
    scenes: [
      { id: 'scene-title', kind: 'slidev', slide: 'title', start_ms: 0, end_ms: 2000 },
      { id: 'scene-login', kind: 'webapp-keyframes', flow: 'demo-app', beat: 'login', manifest: 'flows/demo-app/manifest.json', start_ms: 2000, end_ms: 7000 },
      { id: 'scene-outro', kind: 'slidev', slide: 'outro', start_ms: 7000, end_ms: 9000 },
    ],
    schedule: {
      version: 1,
      duration_ms: 9000,
      actions: [
        { id: 'scene-title:slide', scene: 'scene-title', start_ms: 0, end_ms: 0, action: { type: 'slide', target: 'title', duration_ms: 0 } },
        { id: 'scene-login:slide', scene: 'scene-login', start_ms: 2000, end_ms: 2800, action: { type: 'slide', target: 'login', duration_ms: 800 } },
        { id: 'scene-outro:slide', scene: 'scene-outro', start_ms: 7000, end_ms: 7000, action: { type: 'slide', target: 'outro', duration_ms: 0 } },
      ],
      media: [],
      annotations: [],
    },
    audio: [],
    captions: { cues: [] },
    overlays: [],
  };

  assert.equal(validateBundleDrift(mixedBundle, [{ id: 'title', clicks: 0 }, { id: 'outro', clicks: 0 }]).ok, true);
  const slidevOnly = filterSlidevSchedule(mixedBundle);
  assert.equal(slidevOnly.duration_ms, 9000);
  assert.deepEqual(slidevOnly.actions.map(a => a.scene), ['scene-title', 'scene-outro']);
});

test('slidevideo export --web builds a standalone static Slidev web app with embed.js and schema-valid bundle', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-web-export-test-'));
  const outDir = join(dir, 'web-out');
  try {
    const res = runCli([
      'export',
      '--web',
      '--storyboard', join(root, 'tests/fixtures/slidev/slidevideo.yaml'),
      '--cache-dir', join(root, 'tests/fixtures/slidev/fixtures/speech'),
      '--output', outDir,
      '--json',
      '--quiet',
    ]);
    assert.equal(res.status, 0, `web export failed:\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
    const report = JSON.parse(res.stdout);
    assert.equal(report.version, 1);
    assert.equal(report.command, 'export');
    assert.equal(report.status, 'completed');
    assert.equal(report.format, 'web');
    assert.equal(report.output_dir, outDir);
    assert.equal(report.index, join(outDir, 'index.html'));
    assert.equal(report.embed_script, join(outDir, 'embed.js'));
    assert.equal(report.bundle, join(outDir, 'slidevideo', 'bundle.json'));
    assert.match(report.embed.iframe, /<iframe/);
    assert.match(report.embed.iframe, /\?embed=1/);
    assert.match(report.embed.web_component, /<slidevideo-player/);
    assert.match(report.embed.web_component, /embed\.js/);

    await access(join(outDir, 'index.html'));
    await access(join(outDir, '404.html'));
    const embedJs = await readFile(join(outDir, 'embed.js'), 'utf8');
    assert.match(embedJs, /customElements\.define\('slidevideo-player'/);
    assert.match(embedJs, /slidevideo-embed-command/);
    assert.match(embedJs, /slidevideo-embed-state/);

    const bundle = JSON.parse(await readFile(join(outDir, 'slidevideo', 'bundle.json'), 'utf8'));
    const schema = JSON.parse(await readFile(join(root, 'schemas/player-bundle.v1.json'), 'utf8'));
    const ajv = new Ajv({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    assert.equal(validate(bundle), true, `Schema validation failed: ${JSON.stringify(validate.errors)}`);
    assert.equal(bundle.format, 'web');
    assert.equal(bundle.captions.vtt, 'captions.vtt');
    await access(join(outDir, 'slidevideo', 'captions.vtt'));
    for (const cue of bundle.audio) {
      await access(join(outDir, 'slidevideo', cue.src));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
