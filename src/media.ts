import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { ProductionError } from './errors.js';
import { executable, isExecutable, toolCandidate } from './executables.js';
import type { MediaProperties } from './contracts.js';
export type ExecutionContext = { signal: AbortSignal; bounded: boolean };
export const executionScope = new AsyncLocalStorage<ExecutionContext>();
export function executionSignal() { return executionScope.getStore()?.signal; }
export function hasStageDeadline() { return executionScope.getStore()?.bounded === true; }
export async function execute(command: string, args: string[], timeout?: number, env = process.env): Promise<Buffer> {
  if (command === 'ffmpeg' || command === 'ffprobe') command = executable(command);
  return new Promise((resolve, reject) => {
    const context = executionScope.getStore();
    const signal = context?.signal;
    signal?.throwIfAborted();
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], env, signal, killSignal: 'SIGKILL', windowsHide: true });
    const out: Buffer[] = []; const err: Buffer[] = [];
    const limit = timeout ?? (context?.bounded ? undefined : 120000);
    const timer = limit !== undefined ? setTimeout(() => { child.kill('SIGKILL'); }, limit) : undefined;
    child.stdout.on('data', data => out.push(data)); child.stderr.on('data', data => err.push(data));
    child.on('error', error => { clearTimeout(timer); reject(new ProductionError('DEPENDENCY', `${command}: ${error.message}`, 3)); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new ProductionError('SUBPROCESS', `${command} exited ${code}: ${Buffer.concat(err).toString().slice(-4000)}`, 3));
      else resolve(Buffer.concat(out));
    });
  });
}
export const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export async function hashFile(path: string): Promise<string> {
  executionSignal()?.throwIfAborted();
  const hash = createHash('sha256');
  const stream = createReadStream(path);
  try {
    for await (const chunk of stream) {
      executionSignal()?.throwIfAborted();
      hash.update(chunk);
    }
    return hash.digest('hex');
  } finally {
    stream.destroy();
  }
}
export async function json<T>(path: string): Promise<T> { return JSON.parse(await readFile(path, 'utf8')); }
export async function saveJson(path: string, value: unknown) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
export async function probe(path: string): Promise<MediaProperties> {
  const data = JSON.parse((await execute('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path])).toString());
  const video = data.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
  const [n, d] = (video?.avg_frame_rate ?? '0/1').split('/').map(Number);
  return { width: video?.width ?? 0, height: video?.height ?? 0, fps: d ? n / d : 0, duration_ms: Number(data.format.duration) * 1000, has_audio: data.streams.some((s: { codec_type: string }) => s.codec_type === 'audio') };
}
export async function decode(path: string) { await execute('ffmpeg', ['-v', 'error', '-xerror', '-i', path, '-f', 'null', '-']); }

export function balancedSum(terms: readonly string[]): string {
  if (terms.length === 0) return '0';
  let level = [...terms];
  while (level.length > 1) {
    const next: string[] = [];
    for (let index = 0; index < level.length; index += 2) {
      next.push(index + 1 < level.length ? `(${level[index]}+${level[index + 1]})` : level[index]);
    }
    level = next;
  }
  return level[0];
}

const filterScriptFlags = new Map<string, Promise<{ complex: string; video: string }>>();
export function ffmpegFilterScriptFlags(ffmpegPath = executable('ffmpeg')) {
  let cached = filterScriptFlags.get(ffmpegPath);
  if (!cached) {
    cached = execute(ffmpegPath, ['-version'], 10000).then(output => {
      const major = Number(output.toString().match(/^\s*libavfilter\s+(\d+)\./m)?.[1] ?? 0);
      return major >= 10
        ? { complex: '-/filter_complex', video: '-/vf' }
        : { complex: '-filter_complex_script', video: '-filter_script:v' };
    }).catch(error => {
      filterScriptFlags.delete(ffmpegPath);
      throw error;
    });
    filterScriptFlags.set(ffmpegPath, cached);
  }
  return cached;
}

export async function audioDuration(path: string): Promise<number> {
  const candidate = toolCandidate('ffmpeg');
  if (!candidate || !isExecutable(candidate.path)) {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ executablePath: executable('browser') });
    try {
      const page = await browser.newPage();
      return await page.evaluate(async encoded => {
        const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
        const context = new OfflineAudioContext(1, 1, 48000);
        return (await context.decodeAudioData(bytes.buffer)).duration * 1000;
      }, (await readFile(path)).toString('base64'));
    } finally {
      await browser.close();
    }
  }
  const command = candidate.path;
  const args = ['-v', 'error', '-xerror', '-i', path, '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le', '-'];
  return new Promise((resolve, reject) => {
    const context = executionScope.getStore();
    const signal = context?.signal;
    signal?.throwIfAborted();
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL', windowsHide: true });
    let bytes = 0;
    const err: Buffer[] = [];
    const limit = context?.bounded ? undefined : 120000;
    const timer = limit !== undefined ? setTimeout(() => { child.kill('SIGKILL'); }, limit) : undefined;
    child.stdout.on('data', (data: Buffer) => { bytes += data.length; });
    child.stderr.on('data', (data: Buffer) => err.push(data));
    child.on('error', error => { clearTimeout(timer); reject(new ProductionError('DEPENDENCY', `${command}: ${error.message}`, 3)); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new ProductionError('SUBPROCESS', `${command} exited ${code}: ${Buffer.concat(err).toString().slice(-4000)}`, 3));
      else resolve(bytes / 96);
    });
  });
}
export async function videoFramePeriod(path: string) {
  const data = JSON.parse((await execute('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_entries', 'frame=best_effort_timestamp_time,duration_time', '-of', 'json', path])).toString());
  const frames: { best_effort_timestamp_time: string; duration_time?: string }[] = data.frames;
  let maximum = 0;
  for (let index = 0; index < frames.length; index++) {
    maximum = Math.max(maximum, Number(frames[index].duration_time ?? 0) * 1000);
    if (index > 0) maximum = Math.max(maximum, (Number(frames[index].best_effort_timestamp_time) - Number(frames[index - 1].best_effort_timestamp_time)) * 1000);
  }
  return Math.ceil(maximum);
}
