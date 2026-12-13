import test from 'node:test';
import assert from 'node:assert/strict';
import { activeAt, activeKeyframeAt, advanceTime, cursorStateAt, sceneAt } from '../../dist/playback.js';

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
  assert.equal(activeKeyframeAt(flow, 950), flow.frames[1]);
  assert.equal(cursorStateAt(flow, 950).clicking, true);
  assert.equal(cursorStateAt(flow, 950).rippleProgress, 50 / 420);
  assert.equal(activeKeyframeAt(flow, 760), flow.frames[0]);
  assert.deepEqual(cursorStateAt(flow, 760), { x: 0.5, y: 0.5, clicking: false, rippleProgress: 0 });
});
