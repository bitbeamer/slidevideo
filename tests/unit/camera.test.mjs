import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeViewTransform,
  cameraEffects,
  effectDirtyBounds,
  effectNeedsBaseFrames,
  geometryRequests,
  highlightPaint,
  inverseTransformRect,
} from '../../dist/annotation-paint.js';
import { annotationApplications } from '../../dist/annotations.js';

const viewport = { width: 1920, height: 1080 };
const content = { x: 0, y: 0, width: 1920, height: 1080 };

function obs(key, target, start_ms, end_ms, fragments) {
  return {
    key,
    target,
    scene: 's1',
    slide: 'diagram',
    visit: 's1:slide',
    click: 0,
    start_ms,
    end_ms,
    observed_start_ms: start_ms,
    observed_end_ms: end_ms,
    viewport,
    content,
    fragments,
    samples: 2,
  };
}

test('cameraEffects glides smoothly across off-screen oversized canvas targets and returns to slide', () => {
  const targetA = { type: 'element', selector: '#node-a' };
  const targetB = { type: 'element', selector: '#node-b' };
  const cameras = [
    {
      id: 'c1', scene: 's1', slide: 'diagram', visit: 's1:slide', click: 0,
      start_ms: 0, transition_ms: 0, end_ms: 2000, target: targetA, padding: { x: 0, y: 0 },
    },
    {
      id: 'c2', scene: 's1', slide: 'diagram', visit: 's1:slide', click: 0,
      start_ms: 2000, transition_ms: 1000, end_ms: 5000, target: targetB, padding: { x: 0, y: 0 }, easing: 'linear',
    },
    {
      id: 'c3', scene: 's1', slide: 'diagram', visit: 's1:slide', click: 0,
      start_ms: 5000, transition_ms: 500, end_ms: 7000, target: { type: 'slide' }, easing: 'linear',
    },
  ];
  const observations = [
    obs('element:#node-a', targetA, 0, 2000, [{ x: 0.1, y: 0.1, width: 0.25, height: 0.25 }]),
    // Oversized off-screen node beyond 1.0 normalized slide width/height
    obs('element:#node-b', targetB, 2000, 5000, [{ x: 1.5, y: 1.2, width: 0.5, height: 0.5 }]),
    obs('slide', { type: 'slide' }, 5000, 7000, []),
  ];

  const effects = cameraEffects(cameras, observations, { capturedInBrowser: true });
  assert.equal(effects.length, 3);

  const atHoldA = activeViewTransform(effects, 500);
  assert.ok(atHoldA);
  assert.equal(atHoldA.captured_in_browser, true);
  assert.ok(Math.abs(atHoldA.scale - 4) < 0.01);

  // Mid-glide from A -> B should interpolate smoothly without bouncing back to 1x
  const midGlide = activeViewTransform(effects, 2500);
  assert.ok(midGlide);
  assert.ok(midGlide.source.x > atHoldA.source.x);
  assert.ok(midGlide.scale > 1.5 && midGlide.scale < 4);

  // Settled on off-screen node B (unclamped outside [0, 1])
  const atHoldB = activeViewTransform(effects, 3500);
  assert.ok(atHoldB);
  assert.ok(Math.abs(atHoldB.scale - 2) < 0.01);
  assert.ok(atHoldB.source.x > 1920);
  assert.ok(atHoldB.source.y > 1080);

  // Inverse rect mapping recovers exact resting screen coordinates
  const screenRect = { x: 0, y: 0, width: 1920, height: 1080 };
  const resting = inverseTransformRect(atHoldB, screenRect);
  assert.ok(Math.abs(resting.x - 1.5 * 1920) < 1);
  assert.ok(Math.abs(resting.y - 1.2 * 1080) < 1);
  assert.ok(Math.abs(resting.width - 0.5 * 1920) < 1);
  assert.ok(Math.abs(resting.height - 0.5 * 1080) < 1);

  // Settled back on slide overview -> identity (undefined)
  assert.equal(activeViewTransform(effects, 6000), undefined);
});

test('captured_in_browser camera skips base frame readback and transforms annotation dirty bounds', () => {
  const targetB = { type: 'element', selector: '#node-b' };
  const camGeom = obs('element:#node-b', targetB, 0, 3000, [{ x: 1.5, y: 1.2, width: 0.5, height: 0.5 }]);
  const camEffects = cameraEffects(
    [{
      id: 'c1', scene: 's1', slide: 'diagram', visit: 's1:slide', click: 0,
      start_ms: 0, transition_ms: 0, end_ms: 3000, target: targetB, padding: { x: 0, y: 0 },
    }],
    [camGeom],
    { capturedInBrowser: true },
  );

  // Camera alone with browser capture requires no Skia base frame readback or dirty rect
  assert.equal(effectNeedsBaseFrames(camEffects, 1000), false);
  assert.equal(effectDirtyBounds(camEffects, 1000, [], viewport), undefined);

  // Adding a highlight on the off-screen node under camera maps dirty bounds into viewport
  const hl = highlightPaint(
    {
      appearance: { color: '#ffeb3b', opacity: 0.5, padding: { x: 0, y: 0 } },
      start_ms: 500,
      end_ms: 2500,
    },
    camGeom,
    { allowOffscreen: true },
  );
  const combined = [...camEffects, hl];
  assert.equal(effectNeedsBaseFrames(combined, 1000), false);
  const dirty = effectDirtyBounds(combined, 1000, [], viewport);
  assert.ok(dirty);
  assert.ok(dirty.x >= 0 && dirty.y >= 0 && dirty.width > 0 && dirty.height > 0);
  assert.ok(dirty.x + dirty.width <= viewport.width && dirty.y + dirty.height <= viewport.height);
});

test('geometryRequests sets allow_offscreen and allow_rotated per consumer rules', () => {
  const schedule = {
    camera: [{
      id: 'c1', scene: 's1', slide: 'diagram', visit: 's1:slide', click: 0,
      start_ms: 0, transition_ms: 400, end_ms: 4000,
      target: { type: 'element', selector: '#box' },
    }],
    annotations: [
      {
        id: 'h1', scene: 's1', slide: 'diagram', visit: 's1:slide', click: 0,
        start_ms: 500, end_ms: 2000, effect: 'highlight',
        target: { type: 'element', selector: '#box' },
        appearance: { color: '#ffeb3b', opacity: 0.5, padding: { x: 0, y: 0 } },
      },
      {
        id: 'sp1', scene: 's1', slide: 'diagram', visit: 's1:slide', click: 0,
        start_ms: 500, end_ms: 2000, effect: 'spotlight',
        target: { type: 'element', selector: '#rotated-box' },
        appearance: { opacity: 0.6 },
      },
    ],
  };

  const requests = geometryRequests(schedule);
  const boxReq = requests.find(r => r.key === 'element:#box');
  const rotReq = requests.find(r => r.key === 'element:#rotated-box');
  assert.ok(boxReq);
  assert.equal(boxReq.allow_offscreen, true);
  // Shared with highlight -> must NOT allow rotated
  assert.equal(boxReq.allow_rotated, undefined);
  assert.ok(rotReq);
  assert.equal(rotReq.allow_offscreen, true);
  assert.equal(rotReq.allow_rotated, true);
});

test('annotationApplications scopes browser camera_mode to deck slide scenes in spliced productions', () => {
  const slideTarget = { type: 'element', selector: '#node-a' };
  const mediaTarget = { type: 'region', x: 0.2, y: 0.2, width: 0.4, height: 0.4 };
  const schedule = {
    version: 1,
    duration_ms: 4000,
    scenes: [
      { id: 's1', kind: 'slide', slide: 'diagram', start_ms: 0, end_ms: 2000 },
      { id: 'm1', kind: 'media', media: 'clip1', start_ms: 2000, end_ms: 4000 },
    ],
    actions: [],
    media: [],
    annotations: [],
    camera: [
      {
        id: 'cam-slide', scene: 's1', slide: 'diagram', visit: 's1:slide', click: 0,
        start_ms: 0, transition_ms: 0, end_ms: 2000, target: slideTarget,
      },
      {
        id: 'cam-media', scene: 'm1', slide: 'clip1', visit: 'm1:media', click: 0,
        start_ms: 2000, transition_ms: 0, end_ms: 4000, target: mediaTarget,
      },
    ],
  };
  const visual = {
    version: 1,
    file: 'base.mp4',
    camera_mode: 'browser',
    properties: { width: 1920, height: 1080, duration_ms: 4000, fps: 30, has_audio: false },
    events: [],
    timing: { version: 1, status: 'not_evaluated', target_ms: 100, uncertainty_ms: 0, mapping: { offset_ms: 0, rate: 1, trim_start_ms: 0, trim_end_ms: 4000 }, checks: [], coverage: [], gaps: [] },
    provenance: { adapter: 'slidev', version: '1' },
    annotation_geometry: [
      obs('element:#node-a', slideTarget, 0, 2000, [{ x: 0.1, y: 0.1, width: 0.3, height: 0.3 }]),
      {
        ...obs('region:0.2,0.2,0.4,0.4', mediaTarget, 2000, 4000, [{ x: 0.2, y: 0.2, width: 0.4, height: 0.4 }]),
        scene: 'm1',
        slide: 'clip1',
        visit: 'm1:media',
      },
    ],
  };

  const apps = annotationApplications({ width: 1920, height: 1080, fps: 30 }, schedule, visual, 0);
  const slideCam = apps.find(a => a.id === 'cam-slide');
  const mediaCam = apps.find(a => a.id === 'cam-media');
  assert.equal(slideCam?.captured_in_browser, true);
  assert.equal(mediaCam?.captured_in_browser, undefined);

  const stage = { width: 1280, height: 720 };
  const observed = visual.annotation_geometry[0];
  observed.viewport = stage;
  observed.content = { x: 160, y: 0, width: 960, height: 720 };
  const output = { ...viewport, fps: 30 };
  const scaled = annotationApplications(output, schedule, visual, 0, stage);
  const mapped = scaled.find(a => a.id === 'cam-slide').geometry;
  assert.deepEqual(mapped.viewport, viewport);
  assert.deepEqual(mapped.content, { x: 240, y: 0, width: 1440, height: 1080 });
  assert.deepEqual(mapped.fragments, observed.fragments);
  assert.deepEqual(observed.viewport, stage);
  assert.deepEqual(scaled.find(a => a.id === 'cam-media').geometry.content, content);
  assert.throws(() => annotationApplications(output, schedule, visual, 0), { code: 'ANNOTATION_GEOMETRY' });
});

test('cameraEffects holds active camera transform across a positive-duration reveal gap', () => {
  const targetA = { type: 'element', selector: '#node-a' };
  const cameras = [
    {
      id: 'c1', scene: 's1', slide: 'diagram', visit: 's1:slide', click: 0,
      start_ms: 0, transition_ms: 0, end_ms: 1000, target: targetA, padding: { x: 0, y: 0 },
    },
    {
      id: 'c1:r1', scene: 's1', slide: 'diagram', visit: 's1:slide', click: 1,
      start_ms: 1400, transition_ms: 0, end_ms: 3000, target: targetA, padding: { x: 0, y: 0 },
    },
  ];
  const observations = [
    obs('element:#node-a', targetA, 0, 1000, [{ x: 0.1, y: 0.1, width: 0.25, height: 0.25 }]),
  ];
  // Even before click-1 geometry is observed, camera holds smoothly during reveal gap [1000, 1400)
  const effects = cameraEffects(cameras, observations, { capturedInBrowser: true });
  const duringReveal = activeViewTransform(effects, 1200);
  assert.ok(duringReveal);
  assert.ok(Math.abs(duringReveal.scale - 4) < 0.01);
});

test('highlightPaint caps horizontal padding on text targets relative to fragment height so adjacent words do not overlap', () => {
  const content = { x: 0, y: 0, width: 1920, height: 1080 };
  // "Outer" [200..298], 9px space [298..307], "atmosphere" [307..495], fragment height = 45px (~36px font)
  const outerRightPx = 298;
  const atmoLeftPx = 307;
  const textHeightNorm = 45 / 1080;
  const textGeom = {
    viewport,
    content,
    target: { type: 'text', text: 'Outer atmosphere', slice: { start: 6, end: 16 } },
    fragments: [{ x: atmoLeftPx / 1920, y: 500 / 1080, width: 188 / 1920, height: textHeightNorm }],
  };
  const textPainted = highlightPaint(
    {
      target: textGeom.target,
      appearance: { color: '#ffb444', opacity: 0.36, padding: { x: 0.006, y: 0.003 } },
      start_ms: 0,
      end_ms: 500,
    },
    textGeom,
  );
  const textRect = textPainted.fragments[0].fill.rectangle;
  // Left edge must stay strictly to the right of "Outer" (298px) with clear space remaining
  assert.ok(textRect.x >= outerRightPx + 5, `expected clear gap after "Outer" (298px), got x=${textRect.x}`);
  assert.ok(textRect.x < atmoLeftPx, `expected slight horizontal padding before "atmosphere" (307px), got x=${textRect.x}`);

  // Non-text element targets keep literal full-stage normalized horizontal padding (0.006 * 1920 = 11.52px)
  const elementGeom = {
    viewport,
    content,
    target: { type: 'element', selector: '#badge' },
    fragments: [{ x: atmoLeftPx / 1920, y: 500 / 1080, width: 188 / 1920, height: textHeightNorm }],
  };
  const elemPainted = highlightPaint(
    {
      target: elementGeom.target,
      appearance: { color: '#ffb444', opacity: 0.36, padding: { x: 0.006, y: 0.003 } },
      start_ms: 0,
      end_ms: 500,
    },
    elementGeom,
  );
  assert.equal(elemPainted.fragments[0].fill.rectangle.x, Math.floor(atmoLeftPx - 0.006 * 1920));
});
