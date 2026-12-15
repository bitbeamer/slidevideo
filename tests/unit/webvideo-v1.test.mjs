import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import Ajv from 'ajv';
import { isWebVideoManifest } from '../../dist/webvideo/contracts.js';
import { isWebVideoManifestFilename, parsePlaybackQuery, webVideoUrls } from '../../dist/webvideo/urls.js';
import {
  evaluateCamera,
  evaluateSoundtrackGain,
  evaluateVideoSegmentTime,
  evaluateVisualState,
  nextCutTimestamp,
  resolveCutIntervals,
} from '../../dist/webvideo/motion.js';

async function compileWebVideoSchema() {
  const schema = JSON.parse(await readFile('schemas/webvideo.v1.json', 'utf8'));
  assert.equal(schema.$id, 'https://webvideo.dev/schemas/webvideo.v1.json');
  return new Ajv({ allErrors: true, strict: false }).compile(schema);
}

test('schemas/webvideo.v1.json validates full WebVideo 1.0 manifest and rejects legacy draft fields', async () => {
  const validate = await compileWebVideoSchema();

  const valid = {
    version: 1,
    title: 'WebVideo 1.0 Full Feature Check',
    description: 'Exercises all four primitives and interactive features.',
    lang: 'en',
    poster: 'assets/poster.png',
    background: '#0b0f19',
    accent: '#60a5fa',
    generated_at: '2026-12-15T00:00:00Z',
    viewport: { width: 1280, height: 720 },
    duration_ms: 12000,
    visuals: [
      {
        id: 'view-1',
        kind: 'html',
        src: 'views/main/index.html',
        view: 'intro',
        steps: [{ at_ms: 2000, step: 1 }],
        media: [{ target: '#demo-vid', segments: [{ start_ms: 0, end_ms: 4000, rate: 1 }] }],
        interactive_on_pause: true,
        start_ms: 0,
        end_ms: 6000,
      },
      {
        id: 'diagram-1',
        kind: 'svg',
        src: 'assets/arch.svg',
        start_ms: 2000,
        end_ms: 8000,
        z: 5,
        space: 'stage',
        box: { x: 0.5, y: 0.1, width: 0.45, height: 0.7 },
        radius: 0.03,
        shadow: true,
        enter: { type: 'fade', duration_ms: 200 },
        exit: { type: 'slide-up', duration_ms: 180 },
      },
      {
        id: 'frames-1',
        kind: 'image',
        frames: [
          { at_ms: 6000, src: 'assets/f1.png' },
          { at_ms: 9000, src: 'assets/f2.png' },
        ],
        start_ms: 6000,
        end_ms: 12000,
      },
      {
        id: 'pip-cam',
        kind: 'video',
        src: 'assets/cam.mp4',
        muted: true,
        start_ms: 0,
        end_ms: 12000,
        z: 20,
        space: 'frame',
        box: { x: 0.8, y: 0.68, width: 0.16, height: 0.28 },
        fit: 'cover',
        radius: 0.5,
        shadow: true,
        motion: {
          interpolation: 'smooth',
          keyframes: [
            { at_ms: 0, x: 0.1, y: 0.1, radius: 0 },
            { at_ms: 4000, x: 0.45, y: 0.4, radius: 0.25 },
            { at_ms: 8000, x: 0.8, y: 0.68, radius: 0.5, easing: 'ease-in-out' },
          ],
        },
      },
    ],
    audio: [
      { id: 'sp-1', kind: 'speech', src: 'assets/sp1.wav', start_ms: 200, end_ms: 3200, duration_ms: 3000, speaker: 'Narrator' },
      { id: 'sfx-1', kind: 'sfx', src: 'assets/click.wav', start_ms: 6000, end_ms: 6300, duration_ms: 300, volume: 0.6 },
    ],
    soundtrack: {
      src: 'assets/bed.wav',
      duration_ms: 12000,
      volume: 0.4,
      fade_in_ms: 400,
      fade_out_ms: 600,
      ducking: { gain: 0.3, attack_ms: 150, release_ms: 350 },
    },
    captions: [
      { lang: 'en', label: 'English', default: true, cues: [{ index: 1, start_ms: 200, end_ms: 3200, text: 'Hello world' }] },
      { lang: 'de', label: 'Deutsch', cues: [{ index: 1, start_ms: 200, end_ms: 3200, text: 'Hallo Welt' }] },
    ],
    camera: [
      { id: 'cam-1', start_ms: 1000, end_ms: 4000, target: { box: { x: 0.2, y: 0.2, width: 0.4, height: 0.4 } }, transition_ms: 300, easing: 'ease-in-out' },
    ],
    effects: [
      { id: 'hl-1', kind: 'highlight', visual: 'view-1', start_ms: 500, end_ms: 2500, target: { selector: '.kw', box: { x: 0.1, y: 0.2, width: 0.3, height: 0.08 } }, color: '#fde047', opacity: 0.4, words: [{ index: 0, start_ms: 500, end_ms: 1200 }] },
      { id: 'ul-1', kind: 'underline', start_ms: 1000, end_ms: 3000, target: { box: { x: 0.1, y: 0.4, width: 0.4, height: 0.05 } }, color: '#38bdf8', opacity: 0.9, width: 4, style: 'dashed' },
      { id: 'sp-1', kind: 'spotlight', start_ms: 2000, end_ms: 4000, targets: [{ box: { x: 0.5, y: 0.1, width: 0.45, height: 0.7 } }], opacity: 0.65, shape: 'rounded-rect' },
      { id: 'ls-1', kind: 'laser', start_ms: 3000, end_ms: 5000, points: [{ x: 0.2, y: 0.3 }, { x: 0.5, y: 0.4 }, { x: 0.7, y: 0.3 }], color: '#f43f5e', opacity: 0.95, radius: 6, interpolation: 'smooth' },
      { id: 'ar-1', kind: 'arrow', start_ms: 4000, end_ms: 6000, from: { x: 0.2, y: 0.5 }, to: { x: 0.6, y: 0.5 }, color: '#34d399', opacity: 0.9, width: 4, curve: 0.2 },
      { id: 'st-1', kind: 'stamp', start_ms: 5000, end_ms: 7000, target: { box: { x: 0.5, y: 0.2, width: 0.2, height: 0.1 } }, icon: 'check', text: 'Verified', color: '#34d399', background: '#0f172a', motion: 'pop' },
      { id: 'cu-1', kind: 'cursor', visual: 'frames-1', start_ms: 6000, end_ms: 10000, samples: [{ at_ms: 6000, x: 0.2, y: 0.2 }, { at_ms: 8000, x: 0.7, y: 0.6 }], clicks: [{ at_ms: 8000, x: 0.7, y: 0.6, duration_ms: 400 }] },
    ],
    chapters: [
      { id: 'ch-1', index: 1, title: 'Overview', start_ms: 0, end_ms: 6000, transcript: [], snippets: [], links: [] },
      { id: 'ch-2', index: 2, title: 'Details', start_ms: 6000, end_ms: 12000, transcript: [], snippets: [], links: [] },
    ],
    cuts: [{ id: 'short', label: 'Quick Overview', chapters: ['ch-1'] }],
    interactions: [
      { id: 'hs-1', start_ms: 5500, end_ms: 6500, pause: 'start', kind: 'hotspot', label: 'Continue', target: { box: { x: 0.5, y: 0.5, width: 0.1, height: 0.1 } }, action: { type: 'resume' } },
      { id: 'ch-choice', start_ms: 10000, end_ms: 12000, pause: 'end', kind: 'choice', label: 'Next step', choices: [{ label: 'Replay', chapter: 'ch-1' }] },
    ],
    locales: [
      { lang: 'en', label: 'English', src: 'webvideo.json' },
      { lang: 'de', label: 'Deutsch', src: 'webvideo.de.json' },
    ],
    files: [{ path: 'webvideo.json', bytes: 1024 }],
  };

  assert.equal(validate(valid), true, JSON.stringify(validate.errors));
  assert.equal(isWebVideoManifest(valid), true);

  // Legacy draft fields must be rejected
  for (const legacy of [
    { ...valid, format: 'web' },
    { ...valid, scenes: [] },
    { ...valid, overlays: [] },
    { ...valid, branding: {} },
    { ...valid, schedule: {} },
  ]) {
    assert.equal(validate(legacy), false);
  }
});

test('webVideoUrls supports directories, index.html, webvideo.json, and localized webvideo.<lang>.json', () => {
  assert.equal(isWebVideoManifestFilename('webvideo.json'), true);
  assert.equal(isWebVideoManifestFilename('webvideo.de.json'), true);
  assert.equal(isWebVideoManifestFilename('webvideo.zh-Hans.json'), true);
  assert.equal(isWebVideoManifestFilename('other.json'), false);

  const fromDir = webVideoUrls(new URL('https://webvideo.dev/examples/localization'));
  assert.equal(fromDir.page.href, 'https://webvideo.dev/examples/localization/index.html');
  assert.equal(fromDir.manifest.href, 'https://webvideo.dev/examples/localization/webvideo.json');

  const fromLocale = webVideoUrls(new URL('https://webvideo.dev/examples/localization/webvideo.de.json?chapter=intro'));
  assert.equal(fromLocale.page.href, 'https://webvideo.dev/examples/localization/index.html');
  assert.equal(fromLocale.manifest.href, 'https://webvideo.dev/examples/localization/webvideo.de.json');

  const q = parsePlaybackQuery('?chapter=details&t=4.5&lang=de&cut=overview&panel=1&tab=code&captions=1');
  assert.deepEqual(q, {
    chapter: 'details',
    startSec: 4.5,
    lang: 'de',
    cut: 'overview',
    panel: 'open',
    tab: 'code',
    captions: true,
  });
});

test('motion.ts evaluates smooth Catmull-Rom paths, transitions, camera, video segments, ducking, and cuts', () => {
  const layer = {
    id: 'pip',
    start_ms: 0,
    end_ms: 4000,
    box: { x: 0, y: 0, width: 1, height: 1 },
    enter: { type: 'fade', duration_ms: 400 },
    exit: { type: 'fade', duration_ms: 400 },
    motion: {
      interpolation: 'smooth',
      keyframes: [
        { at_ms: 0, x: 0, y: 0, radius: 0 },
        { at_ms: 2000, x: 0.4, y: 0.2, radius: 0.25 },
        { at_ms: 4000, x: 0.8, y: 0.6, radius: 0.5 },
      ],
    },
  };
  const mid = evaluateVisualState(layer, 2000);
  assert.ok(Math.abs(mid.box.x - 0.4) < 1e-6);
  assert.ok(Math.abs(mid.radius - 0.25) < 1e-6);
  assert.equal(mid.opacity, 1);
  const entering = evaluateVisualState(layer, 200);
  assert.ok(entering.opacity > 0 && entering.opacity < 1);

  const cam = evaluateCamera(
    [{ id: 'c1', start_ms: 1000, end_ms: 3000, transition_ms: 200, target: { box: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } } }],
    2000,
    m => m.target.box,
  );
  assert.ok(cam.scale > 1.5);

  const segHold = evaluateVideoSegmentTime(
    [{ start_ms: 1000, end_ms: 3000, trim_start_ms: 500, rate: 2 }],
    0,
    3500,
    true,
    1,
    false,
    1,
  );
  assert.equal(segHold.active, false);
  assert.equal(segHold.playing, false);
  assert.equal(segHold.timeSec, 4.5);

  const ducked = evaluateSoundtrackGain(
    { src: 'bed.wav', duration_ms: 10000, volume: 1, ducking: { gain: 0.3, attack_ms: 100, release_ms: 200 } },
    [{ id: 's1', kind: 'speech', src: 's1.wav', start_ms: 1000, end_ms: 2000, duration_ms: 1000 }],
    1500,
    10000,
  );
  assert.ok(Math.abs(ducked - 0.3) < 1e-6);

  const intervals = resolveCutIntervals(
    [
      { id: 'a', index: 1, title: 'A', start_ms: 0, end_ms: 2000, transcript: [], snippets: [], links: [] },
      { id: 'b', index: 2, title: 'B', start_ms: 2000, end_ms: 5000, transcript: [], snippets: [], links: [] },
      { id: 'c', index: 3, title: 'C', start_ms: 5000, end_ms: 8000, transcript: [], snippets: [], links: [] },
    ],
    { id: 'short', label: 'Short', chapters: ['a', 'c'] },
  );
  assert.deepEqual(nextCutTimestamp(intervals, 2500), { timeMs: 5000, ended: false });
  assert.deepEqual(nextCutTimestamp(intervals, 8500), { timeMs: 8000, ended: true });
});

test('strict isolation boundary: src/webvideo/**, schemas/webvideo.v1.json, and scripts/pack-webvideo/** have zero SlideVideo imports or vocabulary', async () => {
  const srcFiles = (await readdir('src/webvideo', { recursive: true }))
    .filter(f => f.endsWith('.ts'))
    .map(f => join('src/webvideo', f));

  const forbiddenImportRe = /from\s+['"]\.\.\//;
  const forbiddenVocabRe = /\b(slidev|reveal\.js|marp|html-deck|webapp-keyframes|slidevideo-html-deck|slidevideo-embed|sceneId)\b|\?scene=/i;

  for (const file of srcFiles) {
    const text = await readFile(file, 'utf8');
    assert.doesNotMatch(text, forbiddenImportRe, `${file} must not import outside src/webvideo/`);
    assert.doesNotMatch(text, forbiddenVocabRe, `${file} contains forbidden SlideVideo/legacy vocabulary`);
  }

  const schemaText = await readFile('schemas/webvideo.v1.json', 'utf8');
  assert.doesNotMatch(schemaText, forbiddenVocabRe, 'schemas/webvideo.v1.json contains forbidden vocabulary');
  assert.doesNotMatch(schemaText, /\bslidevideo\b/i, 'schemas/webvideo.v1.json must not reference slidevideo');

  const specText = await readFile('scripts/pack-webvideo/SPEC.md', 'utf8');
  assert.doesNotMatch(specText, forbiddenVocabRe, 'scripts/pack-webvideo/SPEC.md contains forbidden vocabulary');
  assert.doesNotMatch(specText, /\bslidevideo\b/i, 'scripts/pack-webvideo/SPEC.md must not reference slidevideo');
  assert.doesNotMatch(specText, /keyframe-flow/i, 'scripts/pack-webvideo/SPEC.md must not reference keyframe-flow');

  for (const script of ['scripts/pack-webvideo/pack.mjs', 'scripts/pack-webvideo/play.mjs']) {
    const text = await readFile(script, 'utf8');
    assert.doesNotMatch(text, /dist\/(web-export-assets|play-target|playback|contracts|export-bundle)\.js/, `${script} must import only dist/webvideo/`);
    assert.doesNotMatch(text, /keyframe-flow/, `${script} must not distribute keyframe-flow schema`);
  }
});
