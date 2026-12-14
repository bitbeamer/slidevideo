import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneEffectsAt, targetKey } from '../../dist/annotation-paint.js';
import { activeAt, activeKeyframeAt, advanceTime, createPlayback, cursorStateAt, sceneAt, presentationTitles, startPosition } from '../../dist/playback.js';

test('a late frame stops at the next narration cue and respects the end of playback', () => {
  const cues = [{ start_ms: 500, end_ms: 1200, src: 'first' }, { start_ms: 1500, end_ms: 1700, src: 'second' }];
  assert.equal(advanceTime(400, 900, cues, 2000), 500);
  assert.equal(advanceTime(1200, 600, cues, 2000), 1500);
  assert.equal(advanceTime(1700, 600, cues, 2000), 2000);
  assert.equal(advanceTime(1600, -20, cues, 2000), 1600);
});

test('both players switch at scene boundaries and hold only the last picture after speech', () => {
  const items = [{ start_ms: 0, end_ms: 500 }, { start_ms: 500, end_ms: 950 }];
  assert.equal(sceneAt(items, 500), items[1]);
  assert.equal(activeAt(items, 500), items[1]);
  assert.equal(sceneAt(items, 950), items[1]);
  assert.equal(activeAt(items, 950), undefined);
  assert.equal(sceneAt([], 0), undefined);
});

test('seeking in a flow restores its keyframe, cursor glide and click ripple', () => {
  const flow = {
    frames: [{ at_ms: 0 }, { at_ms: 900 }],
    cursor: [{ at_ms: 100, x: 0, y: 1 }, { at_ms: 900, x: 1, y: 0, kind: 'click' }],
  };
  assert.equal(activeKeyframeAt(flow, 900), flow.frames[1]);
  assert.equal(activeKeyframeAt(flow, 950), flow.frames[1]);
  assert.equal(cursorStateAt(flow, 950).clicking, true);
  assert.equal(cursorStateAt(flow, 950).rippleProgress, 50 / 420);
  assert.equal(activeKeyframeAt(flow, 760), flow.frames[0]);
  assert.deepEqual(cursorStateAt(flow, 760), { x: 0.5, y: 0.5, clicking: false, rippleProgress: 0 });
});

test('measured pointers wait for the slide and every anchor, then use the inset content box', () => {
  const viewport = { width: 1000, height: 600 };
  const content = { x: 100, y: 50, width: 800, height: 500 };
  const visit = { scene: 'demo', slide: 'one', visit: 'first', click: 1, start_ms: 0, end_ms: 1000 };
  const region = { type: 'region', x: 0.1, y: 0.1, width: 0.2, height: 0.2 };
  const element = { type: 'element', selector: '#end' };
  const from = { target: region, anchor: 'center' };
  const to = { target: element, anchor: 'center' };
  const annotations = [
    { ...visit, effect: 'laser', target: { type: 'path', points: [from, to] } },
    { ...visit, effect: 'arrow', target: { from, to } },
  ];
  const record = (target, fragments) => ({ ...visit, content, viewport, key: targetKey(target), fragments });
  const slide = record({ type: 'slide' }, [{ x: 0, y: 0, width: 1, height: 1 }]);
  const start = record(region, [region]);
  const end = record(element, [{ x: 0.6, y: 0.6, width: 0.2, height: 0.2 }]);
  const render = observations => sceneEffectsAt('demo', 500, viewport, annotations, [], () => 0, observations);
  for (const observations of [undefined, [], [start, end], [slide, end], [slide, start],
    [slide, start, { ...end, fragments: [] }], [slide, start, { ...end, click: 0 }]]) {
    assert.deepEqual(render(observations), []);
  }
  const [laser, arrow] = render([slide, start, end]);
  assert.deepEqual(laser.slide_bounds, content);
  assert.equal(laser.waypoints[0].x, 260);
  assert.equal(arrow.start_x, 260);
  assert.equal(arrow.end_x, 660);
});

test('missing slide geometry skips only dependent effects and standalone regions still work', () => {
  const viewport = { width: 800, height: 450 };
  const visit = { scene: 'card', slide: 'one', visit: 'first', click: 0, start_ms: 0, end_ms: 1000 };
  const from = { x: 0.2, y: 0.3 };
  const to = { x: 0.8, y: 0.4 };
  const region = { type: 'region', x: 0.5, y: 0.5, width: 0.1, height: 0.1 };
  const annotations = [
    { ...visit, effect: 'laser', target: { type: 'path', points: [from, to] } },
    { ...visit, effect: 'arrow', target: { from, to: { target: region, anchor: 'center' } } },
  ];
  const render = observations => sceneEffectsAt('card', 200, viewport, annotations, [], () => 0, observations);
  assert.deepEqual(render([]), []);
  const slide = { ...visit, viewport, content: { x: 0, y: 0, ...viewport }, key: 'slide', fragments: [] };
  assert.deepEqual(render([slide]).map(item => item.effect), ['laser']);
  assert.deepEqual(render().map(item => item.effect), ['laser', 'arrow']);
});

test('timestamps and chapters take precedence over a saved viewing position', () => {
  const chapters = [{ id: 'intro', start_ms: 0 }, { id: 'demo', start_ms: 4000 }];
  const start = (query, saved = 1200) => startPosition(new URLSearchParams(query), chapters, 6000, saved);
  assert.equal(start(''), 1200);
  assert.equal(start('t=0'), 0);
  assert.equal(start('scene=demo'), 4000);
  assert.equal(start('t=2.5&scene=demo'), 2500);
  assert.equal(start('t=10'), 6000);
  assert.equal(start('t=bad&scene=demo'), 4000);
  assert.equal(start('', 6000), 0);
});

test('player labels prefer presentation metadata and omit generated chapter IDs', () => {
  const chapters = [{ id: 'intro', title: 'Totality' }];
  assert.deepEqual(presentationTitles({ chapters }), { label: 'Totality', page: 'Totality · SlideVideo' });
  assert.equal(presentationTitles({ chapters, branding: { title: ' Eclipse tour ' } }).page, 'Eclipse tour · SlideVideo');
  assert.equal(presentationTitles({ chapters: [{ id: 'scene-1', title: 'scene-1' }] }).page, 'SlideVideo');
});

test('autoplay falls back to muted playback with unmute recovery when the browser blocks unmuted audio', async t => {
  const prevAudio = globalThis.Audio;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  let blockMutedToo = false;
  const playCalls = [];
  class FakeAudio extends EventTarget {
    constructor(src = '') {
      super();
      this.src = src;
      this.muted = false;
      this.volume = 1;
      this.playbackRate = 1;
      this.currentTime = 0;
      this.paused = true;
      this.ended = false;
      this.seeking = false;
      this.error = null;
    }
    pause() { this.paused = true; }
    play() {
      playCalls.push({ src: this.src, muted: this.muted });
      if (!this.muted || blockMutedToo) {
        const err = new Error('User gesture required');
        err.name = 'NotAllowedError';
        return Promise.reject(err);
      }
      this.paused = false;
      return Promise.resolve();
    }
  }
  globalThis.Audio = FakeAudio;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    globalThis.Audio = prevAudio;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
  });

  let blockedCount = 0;
  const engine = createPlayback({
    duration: 5000,
    cues: [{ start_ms: 0, end_ms: 2000, src: 'cue-1.mp3' }],
    source: src => src,
    frame: () => {},
    onPlaybackBlocked: () => { blockedCount += 1; },
  });
  engine.setSoundtrack({ src: 'music.mp3', duration_ms: 5000, volume: 0.4 });
  engine.report('ready', 0);
  engine.play({ auto: true });
  await new Promise(r => setTimeout(r, 0));

  assert.equal(engine.status, 'playing');
  assert.equal(engine.muted, true);
  assert.equal(engine.autoMuted, true);
  assert.equal(engine.blocked, false);
  assert.ok(blockedCount >= 1);
  assert.ok(playCalls.some(c => c.src === 'cue-1.mp3' && c.muted === true));
  assert.ok(playCalls.some(c => c.src === 'music.mp3' && c.muted === true));

  engine.setMuted(false);
  assert.equal(engine.muted, false);
  assert.equal(engine.autoMuted, false);

  blockMutedToo = true;
  engine.report('ready', 0);
  engine.play({ auto: true });
  await new Promise(r => setTimeout(r, 0));
  await new Promise(r => setTimeout(r, 0));
  assert.equal(engine.status, 'paused');
  assert.equal(engine.autoMuted, false);
  assert.equal(engine.blocked, true);
});
