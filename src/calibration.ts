import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { execute, executionSignal, hasStageDeadline, saveJson } from './media.js';
import { executable } from './executables.js';
import { ProductionError } from './errors.js';
import type { TimingEvidence } from './contracts.js';
export type Reference = { id: string; expected_ms: number; before: string; after: string; mode: 'transition' | 'sample'; frame_period_ms: number; settle_ms?: number; exclude?: { left: number; top: number; right: number; bottom: number }[] };
export type Marker = { color: string; observed_ms: number; paint_interval_ms: number; rendered_by_ms: number };
const analysisWidth = 640; const analysisHeight = 360;
const bytes = analysisWidth * analysisHeight * 3;
async function pixels(file: string) { return execute('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${analysisWidth}:${analysisHeight}`, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']); }
async function* decodedFrames(file: string, range?: { first: number; last: number; start_ms: number; end_ms: number }) {
  const filters = [`scale=${analysisWidth}:${analysisHeight}`];
  const args = ['-v', 'error', '-xerror'];
  if (range) {
    args.push('-copyts', '-seek_timestamp', '1', '-ss', String(Math.max(0, range.start_ms) / 1000));
    filters.unshift(`select=between(t\\,${range.start_ms / 1000}\\,${range.end_ms / 1000})`);
  }
  args.push('-i', file, '-vf', filters.join(','), '-pix_fmt', 'rgb24', '-fps_mode', 'passthrough');
  if (range) args.push('-frames:v', String(range.last - range.first + 1));
  args.push('-f', 'rawvideo', '-');
  const signal = executionSignal();
  const child = spawn(executable('ffmpeg'), args, { stdio: ['ignore', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL', windowsHide: true });
  let error = '';
  child.stderr.on('data', data => { error = (error + data.toString()).slice(-4000); });
  const completion = new Promise<void>((resolve, reject) => {
    child.once('error', error => reject(new ProductionError('DEPENDENCY', `ffmpeg: ${error.message}`, 3)));
    child.once('close', code => code === 0 ? resolve() : reject(new ProductionError('SUBPROCESS', `ffmpeg exited ${code}: ${error}`, 3)));
  });
  void completion.catch(() => {});
  const timer = hasStageDeadline() ? undefined : setTimeout(() => child.kill('SIGKILL'), 120000);
  const frame = Buffer.alloc(bytes);
  let filled = 0; let index = range?.first ?? 0;
  try {
    for await (const chunk of child.stdout) {
      let position = 0;
      while (position < chunk.length) {
        const count = Math.min(bytes - filled, chunk.length - position);
        chunk.copy(frame, filled, position, position + count); filled += count; position += count;
        if (filled === bytes) { yield { frame, index: index++ }; filled = 0; }
      }
    }
    await completion;
    if (filled) throw new ProductionError('CAPTURE_FRAMES', 'Decoded capture ends with an incomplete frame', 6);
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill('SIGKILL');
    await completion.catch(() => {});
  }
}
async function scanMarkers(file: string, markers: Marker[], pts: number[], range?: { first: number; last: number; start_ms: number; end_ms: number }) {
  const markerIndices = new Map<string, number>();
  const colors = markers.map(marker => ({ color: marker.color, rgb: marker.color.match(/[a-f0-9]{2}/g)!.map(value => parseInt(value, 16)) }));
  const center = (analysisWidth * Math.floor(analysisHeight / 2) + Math.floor(analysisWidth / 2)) * 3;
  const samples = [(analysisWidth * 10 + 10) * 3, center, (analysisWidth * (analysisHeight - 11) + analysisWidth - 11) * 3];
  const matches = (frame: Buffer, rgb: number[]) => samples.every(offset => rgb.every((value, channel) => Math.abs(frame[offset + channel] - value) < 45));
  let firstContent: number | undefined;
  let frameCount = 0;
  for await (const { frame, index } of decodedFrames(file, range)) {
    frameCount++;
    for (const { color, rgb } of colors) {
      if (!markerIndices.has(color) && matches(frame, rgb)) markerIndices.set(color, index);
    }
    if (firstContent === undefined && markerIndices.has('#ffff00') && index > markerIndices.get('#ffff00')! && !matches(frame, [255, 255, 0])) firstContent = pts[index];
  }
  return { markerIndices, firstContent, frameCount };
}
export async function estimateOrigin(file: string, markers: Marker[], duration: number, directory: string, scanWindowSeconds = 10): Promise<TimingEvidence> {
  const windowSec = Math.max(10, Math.ceil(scanWindowSeconds));
  const data = JSON.parse((await execute('ffprobe', ['-v', 'error', '-read_intervals', `0%+${windowSec}`, '-select_streams', 'v:0', '-show_frames', '-show_entries', 'frame=best_effort_timestamp_time:stream=time_base', '-of', 'json', file])).toString());
  const pts: number[] = (data.frames ?? []).map((frame: { best_effort_timestamp_time: string }) => Number(frame.best_effort_timestamp_time) * 1000);
  const [tickNumerator, tickDenominator] = (data.streams?.[0]?.time_base ?? '').split('/').map(Number);
  const tick = 1000 * tickNumerator / tickDenominator;
  if (pts.length < 2 || !pts.every(Number.isFinite) || !Number.isFinite(tick) || markers.length !== 2 || markers[0].color !== '#ff00ff' || markers[1].color !== '#ffff00') throw new ProductionError('CAPTURE_ORIGIN', 'Opening marker timestamps are unavailable. Preserve the capture and record a new run.', 6);
  const { markerIndices, frameCount } = await scanMarkers(file, markers, pts, { first: 0, last: pts.length - 1, start_ms: pts[0] - tick / 2, end_ms: pts[pts.length - 1] + tick / 2 });
  const intervals = markers.map(marker => {
    const index = markerIndices.get(marker.color) ?? -1;
    if (index <= 0 || !Number.isFinite(marker.observed_ms) || !Number.isFinite(marker.rendered_by_ms) || marker.rendered_by_ms < marker.observed_ms) throw new ProductionError('CAPTURE_ORIGIN', `Opening marker ${marker.color} has no bounded decoded transition. Preserve the capture and record a new run.`, 6);
    return { lower: pts[index - 1] - marker.rendered_by_ms - tick, upper: pts[index] - marker.observed_ms + tick };
  });
  const lower = Math.max(...intervals.map(interval => interval.lower));
  const upper = Math.min(...intervals.map(interval => interval.upper));
  if (frameCount !== pts.length || markerIndices.get('#ff00ff')! >= markerIndices.get('#ffff00')! || !Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper) throw new ProductionError('CAPTURE_ORIGIN', 'Opening markers do not establish a presentation-to-capture origin and content trim. Preserve the capture and record a new run.', 6);
  const offset = (lower + upper) / 2;
  const report: TimingEvidence = {
    version: 1, status: 'not_evaluated', target_ms: 100, uncertainty_ms: (upper - lower) / 2,
    mapping: { offset_ms: offset, offset_min_ms: lower, offset_max_ms: upper, rate: 1, trim_start_ms: Math.max(0, upper), trim_end_ms: offset + duration },
    checks: [], coverage: [], gaps: ['The opening markers estimate capture origin only. The upper origin bound selects the opening trim, with any initial picture hold recorded by assembly. Per-cue timing and drift were not verified. Review the final video.'],
  };
  await saveJson(join(directory, 'calibration.json'), report);
  return report;
}
export async function calibrate(file: string, markers: Marker[], references: Reference[], duration: number, directory: string): Promise<TimingEvidence> {
  const checks: TimingEvidence['checks'] = [];
  const gaps = ['Checks cover the listed encoded visual transitions and source frames. They do not prove every frame or audible phoneme boundary.', 'Transition onset is the first decoded frame with mean RGB change above 8 on the reference mask and progress toward the settled image. Subthreshold changes are not measured.', 'Transition masks exclude visible video regions. Media timing uses separate source-frame samples.'];
  const pending = new Set([...markers.map(marker => `marker:${marker.color}`), ...references.map(reference => reference.id)]);
  const report: TimingEvidence = {
    version: 1, status: 'failed', target_ms: 100, uncertainty_ms: 1000,
    mapping: { offset_ms: 0, rate: 1, trim_start_ms: 0, trim_end_ms: 0 },
    checks, coverage: references.map(reference => reference.id), gaps: [],
  };
  const checkpoint = async () => {
    report.gaps = [...gaps, ...(pending.size ? [`Pending checks: ${[...pending].join(', ')}`] : [])];
    await saveJson(join(directory, 'calibration.json'), report);
  };
  gaps.push('Capture origin has not yet been established.');
  await checkpoint();
  try {
    const data = JSON.parse((await execute('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_entries', 'frame=best_effort_timestamp_time:stream=time_base', '-of', 'json', file])).toString());
    const pts: number[] = (data.frames ?? []).map((frame: { best_effort_timestamp_time: string }) => Number(frame.best_effort_timestamp_time) * 1000);
    const [tickNumerator, tickDenominator] = (data.streams?.[0]?.time_base ?? '').split('/').map(Number);
    const tick = 1000 * tickNumerator / tickDenominator;
    let failed = pts.length < 2 || markers.length !== 6 || !pts.every(Number.isFinite) || !Number.isFinite(tick);
    if (markers.length !== 6) gaps.push('Verified timing requires all six calibration markers.');
    if (pts.length < 2 || !pts.every(Number.isFinite) || !Number.isFinite(tick)) gaps.push('The capture timestamp inventory is unavailable or invalid.');
    const markerFrames: Record<string, number> = {};
    const { markerIndices, firstContent, frameCount } = await scanMarkers(file, markers, pts);
    if (frameCount !== pts.length) { failed = true; gaps.push('The decoded frame count does not match the capture timestamps.'); }
    const intervals: { lower: number; upper: number }[] = [];
    for (const marker of markers) {
      const index = markerIndices.get(marker.color) ?? -1;
      if (index <= 0 || !Number.isFinite(marker.rendered_by_ms) || marker.rendered_by_ms < marker.observed_ms) {
        failed = true; gaps.push(`Missing bounded decoded transition for marker ${marker.color}`); continue;
      }
      markerFrames[marker.color] = pts[index];
      intervals.push({ lower: pts[index - 1] - marker.rendered_by_ms - tick, upper: pts[index] - marker.observed_ms + tick });
      if (pts[index] - pts[index - 1] > 100) { failed = true; gaps.push(`Capture sampling exceeds 100 ms at marker ${marker.color}`); }
    }
    const lower = Math.max(...intervals.map(interval => interval.lower));
    const upper = Math.min(...intervals.map(interval => interval.upper));
    const bounded = intervals.length === 6 && Number.isFinite(lower) && Number.isFinite(upper) && lower <= upper;
    if (!bounded) { failed = true; gaps.push('Marker brackets do not establish a common presentation-to-capture offset.'); }
    else gaps.splice(gaps.indexOf('Capture origin has not yet been established.'), 1);
    const offset = bounded ? (lower + upper) / 2 : 0;
    const mappingUncertainty = bounded ? (upper - lower) / 2 : 1000;
    const uncertainty = mappingUncertainty + Math.max(...references.map(reference => reference.frame_period_ms), 0) + tick;
    if (!Number.isFinite(uncertainty)) failed = true;
    const closing = markerFrames['#00ff00'];
    if (firstContent === undefined || closing === undefined || Math.abs(firstContent - offset) > 100) { failed = true; gaps.push('Decoded opening content or closing trim does not satisfy the timing bound.'); }
    report.uncertainty_ms = Number.isFinite(uncertainty) ? uncertainty : 1000;
    report.mapping = { offset_ms: offset, offset_min_ms: bounded ? lower : 0, offset_max_ms: bounded ? upper : 0, rate: 1, trim_start_ms: firstContent ?? offset, trim_end_ms: Math.min(closing ?? offset + duration, offset + duration) };
    for (const marker of markers) {
      if (markerFrames[marker.color] !== undefined) {
        const time = markerFrames[marker.color]; const index = markerIndices.get(marker.color)!;
        const error = time - offset - marker.observed_ms;
        const bound = mappingUncertainty + tick;
        checks.push({ id: `marker:${marker.color}`, expected_ms: marker.observed_ms, observed_ms: time - offset, error_ms: error, evidence: file, frame_index: index, capture_ms: time, uncertainty_ms: bound, bracket_start_ms: pts[index - 1] - offset, bracket_end_ms: time - offset });
        if (Math.abs(error) + bound > 100) { failed = true; gaps.push(`Timing bound exceeds target for marker ${marker.color}`); }
      }
      pending.delete(`marker:${marker.color}`);
    }
    await checkpoint();
    const pixelCache = new Map<string, Promise<Buffer>>();
    const referencePixels = (path: string) => {
      let result = pixelCache.get(path);
      if (!result) { result = pixels(path); pixelCache.set(path, result); }
      return result;
    };
    type Distance = { time: number; index: number; old: number; current: number };
    type Prepared = { reference: Reference; before: Buffer; after: Buffer; mask: number[]; first: number; last: number; distances: Distance[] };
    const prepared: Prepared[] = [];
    for (const reference of references) {
      const before = await referencePixels(reference.before); const after = await referencePixels(reference.after);
      const mask: number[] = [];
      for (let i = 0; i < bytes; i += 3) {
        const x = i / 3 % analysisWidth / analysisWidth; const y = Math.floor(i / 3 / analysisWidth) / analysisHeight;
        if (reference.exclude?.some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) continue;
        if (Math.abs(before[i] - after[i]) + Math.abs(before[i + 1] - after[i + 1]) + Math.abs(before[i + 2] - after[i + 2]) > 90) mask.push(i);
      }
      if (mask.length < 8) { failed = true; gaps.push(`No discriminating content for ${reference.id}`); pending.delete(reference.id); await checkpoint(); continue; }
      if (reference.mode === 'sample') {
        let minX = analysisWidth; let maxX = 0; let minY = analysisHeight; let maxY = 0;
        for (const pixel of mask) { const x = pixel / 3 % analysisWidth; const y = Math.floor(pixel / 3 / analysisWidth); minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
        const left = Math.max(0, minX - 26); const right = Math.min(analysisWidth - 1, maxX + 26);
        const top = Math.max(0, minY - 6); const bottom = Math.min(analysisHeight - 1, maxY + 6);
        mask.length = 0;
        for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) mask.push((y * analysisWidth + x) * 3);
      }
      const first = pts.findIndex(time => time - offset >= reference.expected_ms - 550);
      let last = first;
      while (last >= 0 && last < pts.length && pts[last] - offset <= reference.expected_ms + (reference.settle_ms ?? 0) + 550) last++;
      last--;
      if (first < 0 || last < first) { failed = true; gaps.push(`Visible evidence missing for ${reference.id}`); pending.delete(reference.id); await checkpoint(); continue; }
      prepared.push({ reference, before, after, mask, first, last, distances: [] });
    }
    const windows: { first: number; last: number; references: Prepared[] }[] = [];
    for (const item of prepared.sort((a, b) => a.first - b.first)) {
      const previous = windows[windows.length - 1];
      if (previous && item.first <= previous.last + 1) { previous.last = Math.max(previous.last, item.last); previous.references.push(item); }
      else windows.push({ first: item.first, last: item.last, references: [item] });
    }
    const decide = (item: Prepared) => {
      const { reference, before, after, mask, distances } = item;
      pending.delete(reference.id);
      if (distances.length !== item.last - item.first + 1) { failed = true; gaps.push(`Incomplete decoded window for ${reference.id}`); return; }
      let found: Distance | undefined;
      if (reference.mode === 'transition') {
        let difference = 0;
        for (const pixel of mask) for (let channel = 0; channel < 3; channel++) difference += Math.abs(after[pixel + channel] - before[pixel + channel]);
        difference /= mask.length * 3;
        const onset = distances.find((entry, index) => index > 0 && distances[index - 1].old <= 8 && entry.old > 8 && entry.current < difference - 8);
        const settled = onset && distances.find(entry => entry.index >= onset.index && entry.current < 30 && entry.current < entry.old * 0.4);
        if (!settled || settled.time - offset > reference.expected_ms + (reference.settle_ms ?? 0) + 100) { failed = true; gaps.push(`Settled visual state missing within the declared duration for ${reference.id}`); return; }
        found = onset;
        const previous = onset && distances.find(entry => entry.index === onset.index - 1);
        if (!previous || previous.old > 8) { failed = true; gaps.push(`No bounded visible onset for ${reference.id}`); return; }
      } else found = distances.reduce<Distance | undefined>((best, entry) => !best || entry.current < best.current ? entry : best, undefined);
      if (!found || found.index === 0 || (reference.mode === 'sample' && found.current > 30)) { failed = true; gaps.push(`Visible evidence missing for ${reference.id}`); return; }
      const observed = found.time - offset; const error = observed - reference.expected_ms;
      const bound = mappingUncertainty + reference.frame_period_ms + tick;
      checks.push({ id: reference.id, expected_ms: reference.expected_ms, observed_ms: observed, error_ms: error, evidence: file, frame_index: found.index, capture_ms: found.time, uncertainty_ms: bound, bracket_start_ms: pts[found.index - 1] - offset, bracket_end_ms: observed });
      if (Math.abs(error) + bound > 100 || found.time - pts[found.index - 1] > 100) { failed = true; gaps.push(`Timing or capture-sampling bound exceeds target for ${reference.id}`); }
    };
    for (const window of windows) {
      const active = new Set<Prepared>();
      let next = 0;
      for await (const { frame, index } of decodedFrames(file, { first: window.first, last: window.last, start_ms: pts[window.first] - tick / 2, end_ms: pts[window.last] + tick / 2 })) {
        while (next < window.references.length && window.references[next].first <= index) active.add(window.references[next++]);
        for (const item of active) {
          let old = 0; let current = 0;
          for (const pixel of item.mask) for (let channel = 0; channel < 3; channel++) { old += Math.abs(frame[pixel + channel] - item.before[pixel + channel]); current += Math.abs(frame[pixel + channel] - item.after[pixel + channel]); }
          item.distances.push({ time: pts[index], index, old: old / (item.mask.length * 3), current: current / (item.mask.length * 3) });
          if (index === item.last) { decide(item); active.delete(item); await checkpoint(); }
        }
      }
      for (const item of window.references) if (pending.has(item.reference.id)) { decide(item); await checkpoint(); }
    }
    executionSignal()?.throwIfAborted();
    report.status = failed || pending.size ? 'failed' : 'accepted';
    await checkpoint();
    return report;
  } catch (error) {
    report.status = 'failed';
    gaps.push(`Calibration interrupted or failed: ${error instanceof Error ? error.message : String(error)}`);
    await checkpoint();
    throw error;
  }
}
