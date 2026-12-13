import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import type { Schedule, ScheduledAction, SpeechAsset, SpeechManifest, Storyboard } from './contracts.js';
import { ProductionError, requireCondition } from './errors.js';
import { executable } from './executables.js';
import { executionScope, executionSignal } from './media.js';
import { prepareSoundtrack } from './soundtrack.js';

const NARRATION_SAMPLE_RATE = 48000;
const NARRATION_CHANNELS = 2;
const NARRATION_BYTES_PER_SAMPLE = 4 * NARRATION_CHANNELS; // f32le stereo
const ZERO_CHUNK = Buffer.alloc(65536);

async function writeChunk(stream: ReturnType<typeof createWriteStream>, chunk: Buffer): Promise<void> {
  executionSignal()?.throwIfAborted();
  if (stream.write(chunk)) return;
  await new Promise<void>((resolve, reject) => {
    const onDrain = () => { cleanup(); resolve(); };
    const onError = (error: Error) => { cleanup(); reject(error); };
    const cleanup = () => { stream.off('drain', onDrain); stream.off('error', onError); };
    stream.once('drain', onDrain);
    stream.once('error', onError);
  });
}

async function appendDecodedNarration(stream: ReturnType<typeof createWriteStream>, audioPath: string, maxBytes: number): Promise<number> {
  const command = executable('ffmpeg');
  const context = executionScope.getStore();
  const signal = context?.signal;
  signal?.throwIfAborted();
  const child = spawn(command, ['-v', 'error', '-xerror', '-i', audioPath, '-vn', '-ac', String(NARRATION_CHANNELS), '-ar', String(NARRATION_SAMPLE_RATE), '-f', 'f32le', '-'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    signal,
    killSignal: 'SIGKILL',
    windowsHide: true,
  });
  const err: Buffer[] = [];
  const limit = context?.bounded ? undefined : 120000;
  const timer = limit !== undefined ? setTimeout(() => { child.kill('SIGKILL'); }, limit) : undefined;
  child.stderr.on('data', data => err.push(data));
  const exit = new Promise<void>((resolve, reject) => {
    child.on('error', error => { clearTimeout(timer); reject(new ProductionError('DEPENDENCY', `${command}: ${error.message}`, 3)); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new ProductionError('SUBPROCESS', `${command} exited ${code}: ${Buffer.concat(err).toString().slice(-4000)}`, 3));
      else resolve();
    });
  });
  let written = 0;
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      const remaining = maxBytes - written;
      if (remaining <= 0) continue;
      const slice = chunk.length <= remaining ? chunk : chunk.subarray(0, remaining);
      if (slice.length > 0) {
        await writeChunk(stream, slice);
        written += slice.length;
      }
    }
    await exit;
  } catch (error) {
    child.kill('SIGKILL');
    await exit.catch(() => {});
    throw error;
  }
  return written;
}

async function writeNarrationTrack(destination: string, items: { item: ScheduledAction; asset: SpeechAsset }[], audioOrigin: number): Promise<void> {
  const stream = createWriteStream(destination);
  let writtenSamples = 0;
  try {
    for (const { item, asset } of items) {
      executionSignal()?.throwIfAborted();
      const targetStartSample = Math.round(((item.start_ms + audioOrigin) * NARRATION_SAMPLE_RATE) / 1000);
      requireCondition(targetStartSample >= writtenSamples, 'ASSEMBLY', `Narration segment ${item.id} overlaps an earlier segment`, 7);
      let gapBytes = (targetStartSample - writtenSamples) * NARRATION_BYTES_PER_SAMPLE;
      while (gapBytes > 0) {
        const size = Math.min(gapBytes, ZERO_CHUNK.length);
        await writeChunk(stream, size === ZERO_CHUNK.length ? ZERO_CHUNK : ZERO_CHUNK.subarray(0, size));
        gapBytes -= size;
      }
      writtenSamples = targetStartSample;
      const maxSamples = Math.round((asset.duration_ms * NARRATION_SAMPLE_RATE) / 1000);
      const writtenBytes = await appendDecodedNarration(stream, asset.audio, maxSamples * NARRATION_BYTES_PER_SAMPLE);
      const remainder = writtenBytes % NARRATION_BYTES_PER_SAMPLE;
      if (remainder !== 0) {
        await writeChunk(stream, ZERO_CHUNK.subarray(0, NARRATION_BYTES_PER_SAMPLE - remainder));
      }
      writtenSamples += Math.ceil(writtenBytes / NARRATION_BYTES_PER_SAMPLE);
    }
    await new Promise<void>((resolve, reject) => {
      stream.once('error', reject);
      stream.end(() => resolve());
    });
  } catch (error) {
    stream.destroy();
    throw error;
  }
}

export async function prepareAudioMix(
  schedule: Schedule,
  speech: SpeechManifest,
  options: Pick<Storyboard, 'soundtrack' | 'mix'> & { inputHashes?: Record<string, string>; soundtrackCache?: string },
  temporaryDirectory: string,
  input = 0,
  audioOrigin = 0,
) {
  const inputs: string[] = [];
  const filters: string[] = [];
  const tracks: string[] = [];
  const transformations: unknown[] = [];
  const duration = (schedule.duration_ms + audioOrigin) / 1000;
  const mix = options.soundtrack || options.mix
    ? { narration_db: options.mix?.narration_db ?? 0, limiter: options.mix?.limiter ?? 1 }
    : undefined;
  const narrationItems: { item: ScheduledAction; asset: SpeechAsset }[] = [];
  for (const item of schedule.actions) {
    if (item.action.type === 'speak') {
      const segment = item.action.segment;
      const asset = speech.assets.find(a => a.id === segment)!;
      narrationItems.push({ item, asset });
      transformations.push({ id: item.id, kind: 'narration', start_ms: item.start_ms, duration_ms: asset.duration_ms });
    }
  }
  if (narrationItems.length) {
    const narrationPath = join(temporaryDirectory, 'narration.pcm');
    await writeNarrationTrack(narrationPath, narrationItems, audioOrigin);
    inputs.push('-f', 'f32le', '-ar', String(NARRATION_SAMPLE_RATE), '-ac', String(NARRATION_CHANNELS), '-i', narrationPath);
    if (mix?.narration_db) {
      filters.push(`[${input}:a]volume=${mix.narration_db}dB[voice]`);
      tracks.push('[voice]');
    } else tracks.push(`[${input}:a]`);
    input++;
  }
  for (const item of schedule.actions) {
    if (item.action.type === 'play' && item.action.audio === 'source') {
      const action = item.action;
      const media = schedule.media.find(m => m.id === action.media)!;
      inputs.push('-i', media.src);
      filters.push(`[${input}:a]atrim=start=${(action.trim_start_ms ?? 0) / 1000}:end=${(action.trim_end_ms ?? media.duration_ms) / 1000},asetpts=PTS-STARTPTS,atempo=${action.rate ?? 1},volume=${action.volume},adelay=${item.start_ms + audioOrigin}:all=1[a${input}]`);
      tracks.push(`[a${input}]`); transformations.push({ id: item.id, kind: 'source', start_ms: item.start_ms, trim_start_ms: action.trim_start_ms ?? 0, trim_end_ms: action.trim_end_ms ?? media.duration_ms, rate: action.rate ?? 1, volume: action.volume }); input++;
    }
  }
  const track = options.soundtrack;
  const music = track && await prepareSoundtrack(track, schedule, temporaryDirectory,
    'src' in track ? options.inputHashes?.[track.src] : undefined, options.soundtrackCache);
  if (music) {
    inputs.push(...music.args);
    filters.push(`[${input}:a]${music.filters.join(',')},volume=${music.report.volume_db}dB,adelay=${audioOrigin}:all=1[music]`);
    tracks.push('[music]');
  }
  if (tracks.length) {
    const chain = [];
    if (tracks.length > 1) chain.push(`amix=inputs=${tracks.length}:normalize=0`);
    chain.push('apad', `atrim=duration=${duration}`);
    if (mix) chain.push(`alimiter=limit=${mix.limiter}:level=false:latency=true`);
    filters.push(`${tracks.join('')}${chain.join(',')}[a]`);
  }
  return {
    inputs, filters,
    output: tracks.length ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'] : [],
    report: { transformations, ...(mix ? { mix } : {}), ...(music ? { soundtrack: music.report } : {}) },
  };
}
