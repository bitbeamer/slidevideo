import assert from 'node:assert/strict';
import test from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { validateStoryboard } from '../../dist/storyboard.js';
import { resolveTiming } from '../../dist/timing.js';
import {
  brandingAtTime,
  computeStageLayout,
  contrastTextColor,
  paintBrandingChrome,
  paintCard,
  paintStageBackdrop,
  remapGeometryForStage,
} from '../../dist/branding-paint.js';
import { ensureStampFonts, measureStampText } from '../../dist/stamp-fonts.js';

const FAKE_STORY = '/tmp/slidevideo-branding-test/slidevideo.yaml';

function baseDeckFreeCardStory(overrides = {}) {
  return {
    version: 1,
    branding: {
      title: 'Acme Demo',
      subtitle: 'Q4 Product Tour',
      mode: 'frame',
      accent: '#38bdf8',
      background: '#0f172a',
      font: 'sans',
    },
    media: [],
    narration: [],
    scenes: [
      {
        id: 'intro',
        title: 'Intro',
        card: {
          layout: 'title',
          title: 'Welcome to Acme',
          subtitle: 'Fast declarative video production',
          badge: 'Release 2.0',
        },
        duration_ms: 1200,
        actions: [],
      },
      {
        id: 'chapter',
        title: 'Chapter 1',
        card: {
          layout: 'section',
          title: 'Core Architecture',
          subtitle: 'Deterministic canvas cards',
          badge: '01',
        },
        branding: {
          mode: 'header',
        },
        duration_ms: 1000,
        actions: [],
      },
      {
        id: 'outro',
        card: {
          layout: 'outro',
          title: 'Try It Today',
          subtitle: 'slidevideo.dev',
        },
        duration_ms: 800,
        actions: [],
      },
    ],
    cues: [],
    annotations: [],
    ...overrides,
  };
}

test('validateStoryboard accepts branding, scene overrides, and deck-free card scenes', () => {
  const story = validateStoryboard(baseDeckFreeCardStory(), FAKE_STORY);
  assert.equal(story.deck, undefined);
  assert.equal(story.branding?.mode, 'frame');
  assert.equal(story.scenes.length, 3);
  assert.equal(story.scenes[0].card?.layout, 'title');
  assert.equal(story.scenes[0].title, 'Intro');
});

test('validateStoryboard rejects invalid branding options, unknown hide_in_scenes, and unsupported glyphs', () => {
  assert.throws(
    () => validateStoryboard(baseDeckFreeCardStory({
      branding: { title: 'Acme', mode: 'header', position: 'top-left' },
    }), FAKE_STORY),
    /position is only valid when mode is corner/,
  );

  assert.throws(
    () => validateStoryboard(baseDeckFreeCardStory({
      branding: { title: 'Acme', hide_in_scenes: ['missing-scene'] },
    }), FAKE_STORY),
    /unknown scene missing-scene/,
  );

  assert.throws(
    () => validateStoryboard(baseDeckFreeCardStory({
      branding: { logo: '/abs/logo.png' },
    }), FAKE_STORY),
    /storyboard-relative PNG or SVG/,
  );

  assert.throws(
    () => validateStoryboard(baseDeckFreeCardStory({
      branding: { title: 'Hello 🚀' },
    }), FAKE_STORY),
    /not supported by the bundled sans font/,
  );
});

test('validateStoryboard enforces card scene action, target, and duration rules', () => {
  assert.throws(
    () => validateStoryboard(baseDeckFreeCardStory({
      scenes: [{ id: 'empty', card: { layout: 'title', title: 'Empty' }, actions: [] }],
    }), FAKE_STORY),
    /needs at least one action or a positive duration_ms/,
  );

  assert.throws(
    () => validateStoryboard(baseDeckFreeCardStory({
      annotations: [{
        id: 'bad-target',
        scene: 'intro',
        effect: 'highlight',
        target: { type: 'element', selector: '.hero' },
        at: 100,
        duration_ms: 400,
        appearance: { color: '#ffeb3b', opacity: 0.4, padding: { x: 0.01, y: 0.01 } },
      }],
    }), FAKE_STORY),
    /supports only normalized region, point, path, and connector targets/,
  );
});

test('resolveTiming resolves branding defaults, card visibility, overrides, and scene titles', async () => {
  const story = validateStoryboard(baseDeckFreeCardStory(), FAKE_STORY);
  const schedule = await resolveTiming(story, { version: 1, assets: [] });
  assert.equal(schedule.duration_ms, 3000);
  assert.equal(schedule.scenes?.length, 3);
  assert.equal(schedule.scenes?.[0].kind, 'card');
  assert.equal(schedule.scenes?.[0].title, 'Intro');
  assert.ok(schedule.branding);
  assert.equal(schedule.branding.scenes.length, 3);
  // Card scenes default to visible: false (full-bleed branded card without double chrome)
  assert.equal(schedule.branding.scenes[0].visible, false);
  // Explicit object override enables branding chrome on card scene
  assert.equal(schedule.branding.scenes[1].visible, true);
  assert.equal(schedule.branding.scenes[1].mode, 'header');
  assert.equal(schedule.branding.scenes[1].scene_title, 'Chapter 1');
  assert.equal(schedule.branding.scenes[2].visible, false);
  assert.equal(brandingAtTime(schedule.branding, 1500)?.scene, 'chapter');
});

test('branding-paint computes inset frame layout, geometry remapping, contrast, and deterministic canvas output', () => {
  ensureStampFonts();
  assert.equal(contrastTextColor('#0f172a'), '#f8fafc');
  assert.equal(contrastTextColor('#f8fafc'), '#0f172a');

  const viewport = { width: 1280, height: 720 };
  const frameScene = {
    scene: 'demo',
    start_ms: 0,
    end_ms: 2000,
    visible: true,
    mode: 'frame',
    position: 'top-left',
    title: 'Acme Demo',
    scene_title: 'Dashboard',
    accent: '#38bdf8',
    background: '#0f172a',
    text: '#f8fafc',
    font: 'sans',
    opacity: 1,
    frame_radius: 0.016,
    frame_padding: 0.045,
  };
  const layout = computeStageLayout(viewport, frameScene);
  assert.equal(layout.framed, true);
  assert.ok(layout.content.x > 0 && layout.content.y > 0);
  assert.ok(layout.content.width < viewport.width && layout.content.height < viewport.height);
  assert.ok(layout.chromeBar && layout.chromeBar.y + layout.chromeBar.height <= layout.content.y);

  const remapped = remapGeometryForStage(
    {
      key: 'region:0.1,0.2,0.3,0.4',
      target: { type: 'region', x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
      scene: 'demo',
      slide: 'demo',
      visit: 'demo:slide',
      click: 0,
      start_ms: 0,
      end_ms: 1000,
      observed_start_ms: 0,
      observed_end_ms: 1000,
      viewport,
      content: { x: 0, y: 0, width: viewport.width, height: viewport.height },
      fragments: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.4 }],
      samples: 2,
    },
    viewport,
    layout.content,
  );
  assert.deepEqual(remapped.content, layout.content);

  // Paint all 3 card layouts and all 4 branding chrome modes without error
  for (const layoutKind of ['title', 'section', 'outro']) {
    const canvas = createCanvas(viewport.width, viewport.height);
    paintCard(
      canvas.getContext('2d'),
      viewport,
      { layout: layoutKind, title: 'SlideVideo Card', subtitle: 'Deterministic text', badge: 'NEW' },
      undefined,
      undefined,
      measureStampText,
    );
    assert.ok(canvas.toBuffer('image/png').length > 500);
  }
  for (const mode of ['corner', 'header', 'footer', 'frame']) {
    const canvas = createCanvas(viewport.width, viewport.height);
    const ctx = canvas.getContext('2d');
    const scene = { ...frameScene, mode };
    const stageLayout = computeStageLayout(viewport, scene);
    if (stageLayout.framed) paintStageBackdrop(ctx, viewport, stageLayout, scene);
    paintBrandingChrome(ctx, viewport, scene, undefined, measureStampText);
    assert.ok(canvas.toBuffer('image/png').length > 200);
  }
});
