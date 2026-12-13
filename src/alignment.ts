import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Alignment, AlignmentSettings, SpeechAsset } from './contracts.js';
import { digest, execute, json, saveJson, executionSignal } from './media.js';
import { ProductionError, requireCondition } from './errors.js';

const adapter = { provider: 'echogarden', version: '3.4.0', engine: 'whisper', model: 'base.en-20240405' } as const;
type Word = { text: string; startOffsetUtf16: number; endOffsetUtf16: number; startTime: number; endTime: number };

function mapWords(words: Word[], text: string, duration: number): Alignment {
  let cursor = 0, time = 0;
  const units = words.map(word => {
    const { startOffsetUtf16: start, endOffsetUtf16: end } = word;
    const start_ms = Math.round(word.startTime * 1000);
    const end_ms = Math.round(word.endTime * 1000);
    requireCondition(Number.isInteger(start) && Number.isInteger(end) && start >= cursor && end > start && end <= text.length &&
      !/[\p{L}\p{N}]/u.test(text.slice(cursor, start)) && text.slice(start, end) === word.text &&
      start_ms >= time && end_ms > start_ms && end_ms <= Math.ceil(duration),
      'ALIGNMENT_DATA', 'Word offsets or timestamps do not match the script and audio');
    time = end_ms;
    cursor = end;
    return { text: word.text, start, end, start_ms, end_ms: Math.min(duration, end_ms) };
  });
  requireCondition(units.length && !/[\p{L}\p{N}]/u.test(text.slice(cursor)), 'ALIGNMENT_DATA', 'Incomplete word coverage');
  return { form: 'original', granularity: 'word', text, units };
}

function whisperOptions(language: string) {
  return { engine: adapter.engine, language, crop: true, vad: { engine: 'adaptive-gate' }, whisper: { model: adapter.model.split('-')[0], enableGPU: false } };
}

async function alignOffline(asset: SpeechAsset, options: ReturnType<typeof whisperOptions>) {
  const root = join(homedir(), '.slidevideo', 'alignment', 'node_modules', 'echogarden');
  const installed = await json<{ version: string }>(join(root, 'package.json')).catch(() => undefined);
  requireCondition(installed?.version === adapter.version, 'ALIGNMENT_SETUP', `Echogarden ${adapter.version} is unavailable`);
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-align-'));
  try {
    await writeFile(join(dir, 'script.txt'), asset.transcript.original);
    await execute('ffmpeg', ['-v', 'error', '-xerror', '-i', asset.audio, '-ac', '1', '-ar', '16000', '-f', 'f32le', join(dir, 'audio.raw')]);
    // Keep native library failures and global Echogarden settings isolated from production.
    await execute(process.execPath, [fileURLToPath(new URL('./whisper.js', import.meta.url)), root, dir, JSON.stringify(options)]);
    return await json<Word[]>(join(dir, 'words.json'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function alignSpeech(asset: SpeechAsset, settings?: AlignmentSettings, cache?: string): Promise<SpeechAsset> {
  const provider = settings?.provider ?? 'auto';
  if (provider === 'none' || (provider === 'auto' && asset.alignment?.units.length)) return asset;
  const text = asset.transcript.original;
  const language = (settings?.language ?? 'en').toLowerCase();
  const options = whisperOptions(language);
  const key = digest(JSON.stringify({ ...adapter, options, text, sha256: asset.sha256 }));
  const path = cache && join(cache, 'alignment', key + '.json');
  const apply = (words: Word[]) => ({
    ...asset, alignment: mapWords(words, text, asset.duration_ms),
    timing_provenance: { ...adapter, language, key },
  });
  try {
    requireCondition(/^en(-[a-z]{2})?$/.test(language), 'ALIGNMENT_LANGUAGE', 'Unsupported language ' + language + '. Select English (en) for base.en');
    if (path) {
      try {
        const entry = await json<{ key: string; words: Word[] }>(path);
        if (entry.key === key) return apply(entry.words);
      } catch { /* Recompute missing or invalid derived timing from verified audio. */ }
    }
    const words = await alignOffline(asset, options);
    const result = apply(words);
    if (path) await saveJson(path, { key, words });
    return result;
  } catch (error) {
    executionSignal()?.throwIfAborted();
    const reason = error instanceof ProductionError && error.code.startsWith('ALIGNMENT_') ? error.message : 'Local Whisper alignment failed';
    const message = `Narration ${asset.id}: ${reason}. Check the transcript and install Echogarden and its base.en packages, or use alignment.provider none for sequential playback.`;
    if (provider === 'echogarden') throw new ProductionError('CUE_ALIGNMENT_REQUIRED', message);
    return { ...asset, alignment: null, alignment_warning: message };
  }
}
