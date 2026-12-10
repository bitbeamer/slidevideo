import { rename, rm } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { execute } from '../media.js';

export type DynamicWindow = { start_ms: number; end_ms: number };

export type StaticSkip = {
  schedule_start_ms: number;
  schedule_end_ms: number;
  skip_ms: number;
};

export type AppliedSkip = {
  record_at_ms: number;
  skip_ms: number;
};

const LEADING_SETTLE_MS = 250;
const TRAILING_GUARD_MS = 200;
const CHECKPOINT_LEADING_MS = 50;
const CHECKPOINT_TRAILING_MS = 20;
const MIN_SKIP_MS = 500;

export function planStaticSkips(dynamicWindows: DynamicWindow[], checkpoints: number[], durationMs: number): StaticSkip[] {
  if (!Number.isFinite(durationMs) || durationMs <= LEADING_SETTLE_MS + TRAILING_GUARD_MS + MIN_SKIP_MS) return [];
  const keep: [number, number][] = [
    [0, Math.min(durationMs, LEADING_SETTLE_MS)],
    [Math.max(0, durationMs - TRAILING_GUARD_MS), durationMs],
  ];
  for (const window of dynamicWindows) {
    const start = Math.max(0, Math.min(durationMs, window.start_ms) - TRAILING_GUARD_MS);
    const end = Math.min(durationMs, Math.max(window.start_ms, window.end_ms) + LEADING_SETTLE_MS);
    keep.push([start, end]);
  }
  for (const point of checkpoints) {
    if (!Number.isFinite(point)) continue;
    const start = Math.max(0, point - CHECKPOINT_TRAILING_MS);
    const end = Math.min(durationMs, point + CHECKPOINT_LEADING_MS);
    keep.push([start, end]);
  }
  keep.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const interval of keep) {
    const last = merged[merged.length - 1];
    if (!last || interval[0] > last[1]) merged.push([interval[0], interval[1]]);
    else if (interval[1] > last[1]) last[1] = interval[1];
  }
  const skips: StaticSkip[] = [];
  for (let i = 0; i < merged.length - 1; i++) {
    const start = merged[i][1];
    const end = merged[i + 1][0];
    const skip = end - start;
    if (skip >= MIN_SKIP_MS) {
      skips.push({ schedule_start_ms: start, schedule_end_ms: end, skip_ms: skip });
    }
  }
  return skips;
}

export async function remapCaptureTimestamps(file: string, offsetMs: number, skips: AppliedSkip[]): Promise<void> {
  const valid = skips
    .filter(skip => Number.isFinite(skip.record_at_ms) && skip.record_at_ms >= 0 && Number.isFinite(skip.skip_ms) && skip.skip_ms > 0)
    .sort((a, b) => a.record_at_ms - b.record_at_ms);
  if (!valid.length) return;
  const terms = valid.map(skip => {
    const thresholdSec = ((offsetMs + skip.record_at_ms) / 1000).toFixed(6);
    const skipSec = (skip.skip_ms / 1000).toFixed(6);
    return `if(gte(TS*TB,${thresholdSec}),${skipSec},0)`;
  });
  const bsf = `setts=ts='TS+(${terms.join('+')})/TB'`;
  const temporary = join(dirname(file), `.remapped-${Date.now()}${extname(file)}`);
  try {
    await execute('ffmpeg', ['-v', 'error', '-xerror', '-y', '-i', file, '-c:v', 'copy', '-bsf:v', bsf, temporary]);
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}
