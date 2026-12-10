import assert from 'node:assert/strict';
import test from 'node:test';
import { planCompositor } from '../../dist/compositor.js';

function highlightApp(id, firstFrame, endFrame, blend = 'source-over') {
  return {
    id,
    effect: 'highlight',
    start_ms: firstFrame * 1000 / 30,
    end_ms: endFrame * 1000 / 30,
    first_frame: firstFrame,
    end_frame: endFrame,
    fragments: [
      {
        fill: {
          rectangle: { x: 100, y: 100, width: 300, height: 100 },
          color: '#ffe066',
          opacity: 0.5,
          blend,
        },
      },
    ],
  };
}

test('planCompositor uses timestamp-based half-frame between expressions for sparse overlay enable', () => {
  const plan = planCompositor(
    120,
    30,
    0,
    [
      highlightApp('h0', 0, 1),
      highlightApp('h1', 10, 20),
      highlightApp('h2', 40, 55, 'darken'),
    ],
    [],
  );

  assert.equal(plan.kind, 'sparse');
  assert.equal(
    plan.betweenExpr,
    '((between(t,-0.5/30,0.5/30)+between(t,9.5/30,19.5/30))+between(t,39.5/30,54.5/30))',
  );
  // Single-input decoder readback keeps exact frame-index selection.
  assert.equal(plan.readbackBetweenExpr, 'between(n,40,54)');
});
