import { createWriteStream } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Schedule, Soundtrack } from './contracts.js';
import { ProductionError, requireCondition } from './errors.js';
import { digest, execute, executionSignal, hashFile, json, saveJson } from './media.js';

export const scoreVersion = 'ambient-1';
const rate = 48000;
const samples = (ms: number) => Math.round(ms * rate / 1000);
const pcm = ['-ar', String(rate), '-ac', '2', '-f', 'f32le'];

export async function validateMusicFile(src: string) {
  try {
    if ((await stat(src)).isFile()) {
      const frame = await execute('ffmpeg', ['-v', 'error', '-xerror', '-i', src, '-map', '0:a:0', '-frames:a', '1', ...pcm, 'pipe:1']);
      if (frame.length) return;
    }
  } catch {
    executionSignal()?.throwIfAborted();
  }
  throw new ProductionError('SOUNDTRACK_AUDIO', `Expected a readable local file with an audio stream: ${src}`);
}

type Tone = {
  start: number; length: number; step: number; gain: number; pan: number;
  voice: 'pad' | 'bass' | 'bell';
};

function* ambient(schedule: Schedule, seed: number, accents: { start_ms: number }[]) {
  const tones: Tone[] = [];
  function note(voice: Tone['voice'], at: number, duration: number, pitch: number, gain: number, pan = 0) {
    const step = 2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12) / rate;
    tones.push({ voice, start: samples(at), length: samples(duration), step, gain, pan });
  }
  // Choose voicings by event order so moving a cue preserves its melody.
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  const chords = [[38, 57, 64, 65], [34, 53, 60, 62], [31, 55, 62, 69], [41, 57, 60, 67], [36, 55, 62, 64]];
  requireCondition(schedule.scenes?.length, 'SOUNDTRACK_SCENES', 'Ambient music requires resolved scene boundaries');
  for (const [i, scene] of schedule.scenes.entries()) {
    const span = scene.end_ms - scene.start_ms;
    if (span <= 0) continue;
    const [root, ...chord] = chords[i % chords.length];
    note('bass', scene.start_ms, span, root, .32);
    chord.forEach((pitch, j) => note('pad', scene.start_ms - 950, span + 1850, pitch, .075, (j - 1) * .5 + random() * .2 - .1));
    for (let t = 850; t < span - 300; t += 850) note('bass', scene.start_ms + t, 740, root + 12, .08);
  }
  const pitches = [69, 72, 74, 76, 77, 81];
  for (const accent of accents) {
    const pitch = pitches[Math.floor(random() * pitches.length)];
    note('bell', accent.start_ms, 2400, pitch, .16, -.28);
    note('bell', accent.start_ms + 340, 2250, pitch + 7, .07, .48);
  }
  tones.sort((a, b) => a.start - b.start);
  const end = samples(schedule.duration_ms);
  let first = 0;
  for (let base = 0; base < end; base += rate) {
    executionSignal()?.throwIfAborted();
    const count = Math.min(rate, end - base);
    const stereo = new Float32Array(count * 2);
    while (first < tones.length && tones[first].start + tones[first].length <= base) first++;
    for (let n = first; n < tones.length && tones[n].start < base + count; n++) {
      const { start, length, step, gain, pan, voice } = tones[n];
      const stop = Math.min(length, base + count - start);
      for (let i = Math.max(0, base - start); i < stop; i++) {
        const phase = i * step;
        const progress = i / length;
        let wave: number;
        if (voice === 'pad') {
          wave = (Math.sin(phase) + .45 * Math.sin(phase * 1.002) + .17 * Math.sin(phase * 1.998)) * Math.sin(Math.PI * progress) ** 1.55;
        } else if (voice === 'bass') {
          wave = (Math.sin(phase) + .24 * Math.sin(phase * 2)) * Math.min(1, i / rate * 9) * Math.exp(-4 * progress);
        } else {
          wave = (Math.sin(phase) + .21 * Math.sin(phase * 2.003) + .08 * Math.sin(phase * 3.96)) * Math.min(1, i / rate * 110) * Math.exp(-5 * progress);
        }
        const value = wave * gain * Math.min(1, (length - i) / rate * 12);
        const j = (start + i - base) * 2;
        stereo[j] += value * (1 - pan);
        stereo[j + 1] += value * (1 + pan);
      }
    }
    const chunk = Buffer.allocUnsafe(stereo.byteLength);
    for (let i = 0; i < stereo.length; i++) chunk.writeFloatLE(Math.tanh(stereo[i]), i * 4);
    yield chunk;
  }
}

async function cachedMusic(
  directory: string, cache: string | undefined, key: unknown, format: 'f32le' | 'm4a',
  render: (path: string) => Promise<void>,
) {
  const root = cache ? join(cache, 'soundtrack') : directory;
  const entry = join(root, digest(JSON.stringify(key)) + '.' + format + '.json');
  if (cache) {
    try {
      const sha256 = (await json<{ sha256: string }>(entry))?.sha256;
      if (/^[a-f0-9]{64}$/.test(sha256)) {
        const path = join(root, sha256 + '.' + format);
        if (await hashFile(path) === sha256) return { path, sha256 };
      }
    } catch (error) {
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await mkdir(root, { recursive: true });
  }
  const temporary = join(root, randomUUID() + '.' + format);
  try {
    await render(temporary);
    const sha256 = await hashFile(temporary);
    if (!cache) return { path: temporary, sha256 };
    const path = join(root, sha256 + '.' + format);
    await rename(temporary, path);
    await saveJson(entry, { sha256 });
    return { path, sha256 };
  } finally {
    if (cache) await rm(temporary, { force: true });
  }
}

export async function prepareSoundtrack(track: Soundtrack, schedule: Schedule, directory: string, expectedHash?: string, cache?: string) {
  const loop = 'src' in track && Boolean(track.loop);
  let source;
  let raw;
  const total = samples(schedule.duration_ms);
  if ('src' in track) {
    const sha256 = await hashFile(track.src);
    requireCondition(!expectedHash || sha256 === expectedHash, 'INPUT_CHANGED', 'Soundtrack changed after validation');
    // Count decoded samples so encoder padding and container duration cannot shift the loop or fade.
    raw = await cachedMusic(directory, cache, ['decode-1', sha256, total], 'f32le', async path => {
      await execute('ffmpeg', ['-v', 'error', '-xerror', '-i', track.src, '-map', '0:a:0', '-t', String(schedule.duration_ms / 1000), ...pcm, path]);
    });
    source = { src: track.src, sha256, loop };
  } else {
    const { preset, seed = 0, accents = [] } = track.procedural;
    const starts = new Map(schedule.actions.map(item => [item.id, item.start_ms]));
    const resolved = accents.map(accent => {
      const start_ms = starts.get(accent.cue);
      requireCondition(start_ms !== undefined, 'SOUNDTRACK_CUE', `Missing scheduled cue ${accent.cue}`);
      return { ...accent, start_ms };
    });
    const boundaries = schedule.scenes?.map(scene => [scene.start_ms, scene.end_ms]);
    const key = [scoreVersion, seed, total, boundaries, resolved.map(a => [a.sound, a.start_ms])];
    raw = await cachedMusic(directory, cache, key, 'f32le', path =>
      pipeline(ambient(schedule, seed, resolved), createWriteStream(path)));
    source = { procedural: { preset, seed, accents: resolved, generator_version: scoreVersion, pcm_sha256: raw.sha256 } };
  }
  const frames = (await stat(raw.path)).size / 8;
  requireCondition(frames > 0, 'SOUNDTRACK_AUDIO', 'Empty soundtrack');
  const end = loop ? total : Math.min(frames, total);
  const fadeIn = Math.min(end, samples(track.fade_in_ms ?? 0));
  const fadeOut = Math.min(end, samples(track.fade_out_ms ?? 0));
  const volume_db = track.volume_db ?? 0;
  const filters = [`atrim=end_sample=${end}`, 'asetpts=N/SR/TB'];
  if (fadeIn) filters.push(`afade=t=in:ns=${fadeIn}`);
  if (fadeOut) filters.push(`afade=t=out:ss=${end - fadeOut}:ns=${fadeOut}`);
  return {
    args: [...(loop && frames < total ? ['-stream_loop', String(Math.ceil(total / frames) - 1)] : []), ...pcm, '-i', raw.path],
    filters, sha256: raw.sha256,
    report: { ...source, volume_db, duration_ms: end * 1000 / rate, fade_in_ms: fadeIn * 1000 / rate, fade_out_ms: fadeOut * 1000 / rate },
  };
}

export async function exportSoundtrack(track: Soundtrack, schedule: Schedule, directory: string, audioDir: string, cache?: string) {
  const music = await prepareSoundtrack(track, schedule, directory, undefined, cache);
  // Keep attenuation adjustable at playback. HTMLMediaElement cannot amplify above unity.
  const filters = [...music.filters];
  if (music.report.volume_db > 0) filters.push(`volume=${music.report.volume_db}dB`, 'alimiter=level=false:latency=true');
  const encoded = await cachedMusic(directory, cache, ['aac-1', music.sha256, filters], 'm4a', async path => {
    await execute('ffmpeg', ['-v', 'error', '-xerror', ...music.args, '-af', filters.join(','), '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', path]);
  });
  const filename = `music-${encoded.sha256.slice(0, 16)}.m4a`;
  await mkdir(audioDir, { recursive: true });
  await copyFile(encoded.path, join(audioDir, filename));
  return { src: `assets/audio/${filename}`, duration_ms: music.report.duration_ms, volume: Math.min(1, 10 ** (music.report.volume_db / 20)) };
}
