import test from 'node:test';
import assert from 'node:assert/strict';
import { planStaticSkips } from '../../dist/adapters/capture-compression.js';

test('planStaticSkips returns empty array when duration is too short to skip', () => {
  assert.deepEqual(planStaticSkips([], [], 900), []);
  assert.deepEqual(planStaticSkips([], [], Number.NaN), []);
});

test('planStaticSkips compresses a long static slide while preserving settle and guard margins', () => {
  const skips = planStaticSkips([], [], 5000);
  assert.deepEqual(skips, [
    { schedule_start_ms: 250, schedule_end_ms: 4800, skip_ms: 4550 },
  ]);
});

test('planStaticSkips respects dynamic windows and checkpoints and omits sub-500ms gaps', () => {
  const skips = planStaticSkips(
    [{ start_ms: 2000, end_ms: 2500 }],
    [4000, Number.NaN],
    6000,
  );
  // Keep intervals:
  // [0, 250], [1800, 2750], [3980, 4050], [5800, 6000]
  assert.deepEqual(skips, [
    { schedule_start_ms: 250, schedule_end_ms: 1800, skip_ms: 1550 },
    { schedule_start_ms: 2750, schedule_end_ms: 3980, skip_ms: 1230 },
    { schedule_start_ms: 4050, schedule_end_ms: 5800, skip_ms: 1750 },
  ]);

  // Gap between 250 and 700 is 450ms (< 500ms MIN_SKIP_MS) -> not skipped
  const narrow = planStaticSkips([{ start_ms: 900, end_ms: 1500 }], [], 2000);
  assert.deepEqual(narrow, []);
});
