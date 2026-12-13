import { mkdir, copyFile, readFile, link, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, resolve, dirname } from 'node:path';
import { Ajv } from 'ajv';
import type { SpeechManifest, Storyboard, Narration, Voice, TtsAdapter, SpeechAsset, ProgressReporter } from './contracts.js';
import { digest, json, saveJson, probe, hashFile, executionScope, executionSignal, audioDuration } from './media.js';
import { requireCondition, ProductionError } from './errors.js';
import { requireProviderAllowed } from './executables.js';
const speechSchema = JSON.parse(await readFile(new URL('../schemas/speech.v1.json', import.meta.url), 'utf8'));
const validateSpeech = new Ajv({ allErrors: true }).compile<SpeechManifest>(speechSchema);
function speechPath(directory: string, id: string, format: string) {
  const path = resolve(directory, `${id}.${format}`);
  requireCondition(dirname(path) === resolve(directory), 'SPEECH_PATH', `Speech destination escapes its directory: ${id}`);
  return path;
}
export function resolveSpeechCache(storyboard: string, cache?: string | false): string | undefined {
  if (cache === false) return undefined;
  return resolve(cache ?? join(dirname(resolve(storyboard)), '.slidevideo', 'speech'));
}
export function speechKey(segment: Narration, voice: Voice, adapter: Pick<TtsAdapter, 'id' | 'version'> & { endpoint?: string | (() => string | undefined) }) {
  const options = Object.fromEntries(Object.entries(voice.options ?? {}).sort(([a], [b]) => a.localeCompare(b)));
  const endpoint = typeof adapter.endpoint === 'function' ? adapter.endpoint() : adapter.endpoint;
  return digest(JSON.stringify({
    text: segment.text,
    provider: voice.provider,
    voice: voice.voice,
    options,
    adapter: adapter.id,
    version: adapter.version,
    ...(endpoint ? { endpoint } : {}),
  }));
}
function matchesSpeechCache(asset: SpeechAsset, segment: Narration, voice: Voice, adapter: TtsAdapter) {
  const key = speechKey(segment, voice, adapter);
  const provenance = asset.provenance;
  const provenanceKey = speechKey(
    { ...segment, text: asset.transcript.original },
    { provider: provenance.provider, voice: provenance.voice, options: provenance.options },
    { id: provenance.adapter, version: provenance.version, endpoint: provenance.endpoint },
  );
  return asset.key === key && provenanceKey === key && asset.transcript.original === segment.text;
}
export type VerifiedSpeechAudio = { path: string; format: string };
export type SpeechTiming = Pick<SpeechAsset, 'id' | 'duration_ms' | 'transcript' | 'alignment'>;
export type RetainedSpeech = { timing: SpeechTiming; audio?: VerifiedSpeechAudio };
function checkAlignment(asset: SpeechTiming) {
  if (asset.alignment) {
    const alignment = asset.alignment;
    requireCondition(alignment.text === asset.transcript[alignment.form], 'ALIGNMENT_TEXT', `Alignment transcript mismatch: ${asset.id}`);
    let end = 0; let time = 0;
    for (const unit of alignment.units) {
      requireCondition(Number.isFinite(unit.start_ms) && Number.isFinite(unit.end_ms) && unit.start >= end && unit.start_ms >= time && unit.end_ms >= unit.start_ms && unit.end_ms <= asset.duration_ms + 100 && alignment.text.slice(unit.start, unit.end) === unit.text, 'ALIGNMENT_DATA', `Invalid alignment: ${asset.id}`);
      end = unit.end; time = unit.start_ms;
    }
  }
}
export async function retainedSpeechTiming(segment: Narration, voice: Voice, adapter: TtsAdapter, cache?: string): Promise<RetainedSpeech | undefined> {
  if (!cache) return undefined;
  const key = speechKey(segment, voice, adapter);
  const cached = join(resolve(cache), `${key}.json`);
  let entry: unknown;
  try { entry = await json<unknown>(cached); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new ProductionError('CACHE_INPUT', `Cannot read speech cache entry ${cached}`);
  }
  const manifest = { version: 1, assets: [entry] };
  requireCondition(validateSpeech(manifest), 'CACHE_INPUT', `Invalid speech cache entry for ${segment.id}: ${cached}`);
  const asset = manifest.assets[0];
  if (!matchesSpeechCache(asset, segment, voice, adapter)) return undefined;
  requireCondition(Number.isFinite(asset.duration_ms) && asset.duration_ms > 0, 'SPEECH_DURATION', `Invalid retained speech duration: ${segment.id}`);
  checkAlignment(asset);
  let audio: VerifiedSpeechAudio | undefined;
  if (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(asset.format)) {
    const audioPath = resolve(dirname(cached), asset.audio);
    if (dirname(audioPath) === resolve(cache)) {
      try {
        if (await hashFile(audioPath) === asset.sha256) audio = { path: audioPath, format: asset.format };
      } catch {}
    }
  }
  return { timing: { id: segment.id, duration_ms: asset.duration_ms, transcript: asset.transcript, alignment: asset.alignment }, ...(audio ? { audio } : {}) };
}
export type VerifiedSpeech = Map<string, number>;
export async function checkSpeech(asset: SpeechAsset, verified?: VerifiedSpeech) {
  requireCondition(/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(asset.format), 'SPEECH_FORMAT', `Invalid speech file format for ${asset.id}`);
  let hash: string;
  try { hash = await hashFile(asset.audio); } catch { throw new ProductionError('SPEECH_INPUT', `Cannot read speech audio for ${asset.id}: ${asset.audio}`); }
  requireCondition(hash === asset.sha256, 'SPEECH_INTEGRITY', `Speech asset changed: ${asset.id}`);
  const knownDuration = verified?.get(hash);
  if (knownDuration !== undefined) {
    requireCondition(Math.abs(knownDuration - asset.duration_ms) < 1, 'SPEECH_DURATION', `Speech duration mismatch: ${asset.id}`);
  } else {
    const properties = await probe(asset.audio);
    const durationMs = await audioDuration(asset.audio);
    requireCondition(properties.has_audio && properties.duration_ms > 0 && Math.abs(durationMs - asset.duration_ms) < 1, 'SPEECH_DURATION', `Speech duration mismatch: ${asset.id}`);
    verified?.set(hash, durationMs);
  }
  checkAlignment(asset);
}
class ConcurrencyLimiter {
  private active = 0;
  private readonly queue: (() => void)[] = [];
  constructor(private readonly limit: number) {}
  async run<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    if (this.active >= this.limit) {
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          const index = this.queue.indexOf(release);
          if (index >= 0) this.queue.splice(index, 1);
          reject(signal.reason);
        };
        const release = () => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        };
        signal.addEventListener('abort', onAbort, { once: true });
        this.queue.push(release);
      });
    }
    signal.throwIfAborted();
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}
export async function generateSpeech(story: Storyboard, directory: string, adapters: Map<string, TtsAdapter>, cache?: string, progress?: ProgressReporter, verified?: VerifiedSpeech): Promise<SpeechManifest> {
  await mkdir(directory, { recursive: true });
  const total = story.narration.length;
  const assets = new Array<SpeechAsset>(total);
  progress?.(`Speech: ${total} segments`);
  const prepared = story.narration.map((segment, index) => {
    const voice = segment.voice ?? story.voice;
    requireCondition(voice, 'VOICE_REQUIRED', `Narration ${segment.id} needs a voice`);
    const adapter = adapters.get(voice.provider);
    requireCondition(adapter, 'TTS_ADAPTER', `Unsupported TTS provider ${voice.provider}`, 3);
    requireProviderAllowed(voice.provider);
    adapter.validate(voice);
    const key = speechKey(segment, voice, adapter);
    const cached = cache ? join(resolve(cache), `${key}.json`) : undefined;
    return { index, segment, voice, adapter, key, cached };
  });
  const parentScope = executionScope.getStore();
  parentScope?.signal.throwIfAborted();
  const local = new AbortController();
  const onParentAbort = () => local.abort(parentScope!.signal.reason);
  parentScope?.signal.addEventListener('abort', onParentAbort, { once: true });
  const providerLimiters = new Map<string, ConcurrencyLimiter>();
  const limiterFor = (adapter: TtsAdapter) => {
    let limiter = providerLimiters.get(adapter.id);
    if (!limiter) {
      limiter = new ConcurrencyLimiter(Math.max(1, adapter.concurrency ?? 2));
      providerLimiters.set(adapter.id, limiter);
    }
    return limiter;
  };
  const cacheLimiter = new ConcurrencyLimiter(4);
  const inFlightByKey = new Map<string, Promise<SpeechAsset>>();
  let started = 0;
  let firstError: unknown;
  const recordError = (error: unknown) => {
    if (firstError === undefined) firstError = error;
    if (!local.signal.aborted) local.abort(error);
  };
  try {
    const tasks = prepared.map(({ index, segment, voice, adapter, key, cached }) =>
      executionScope.run({ signal: local.signal, bounded: parentScope?.bounded ?? false }, async () => {
        try {
          local.signal.throwIfAborted();
          let cachedAsset: SpeechAsset | undefined;
          if (cached && !inFlightByKey.has(key)) {
            let entry: unknown;
            try { entry = await json<unknown>(cached); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new ProductionError('CACHE_INPUT', `Cannot read speech cache entry ${cached}`); }
            if (entry !== undefined) {
              const manifest = { version: 1, assets: [entry] };
              requireCondition(validateSpeech(manifest), 'CACHE_INPUT', `Invalid speech cache entry for ${segment.id}: ${cached}`);
              cachedAsset = manifest.assets[0];
            }
          }
          if (cachedAsset) {
            const asset = await cacheLimiter.run(local.signal, async () => {
              progress?.(`Reusing cached speech ${segment.id} (${++started}/${total})`);
              const resolvedAudio = resolve(dirname(cached!), cachedAsset!.audio);
              const candidate: SpeechAsset = { ...cachedAsset!, audio: resolvedAudio };
              requireCondition(matchesSpeechCache(candidate, segment, voice, adapter), 'CACHE_MISMATCH', `Cache does not match ${segment.id}`);
              await checkSpeech(candidate, verified);
              const destination = speechPath(directory, segment.id, candidate.format);
              await copyFile(candidate.audio, destination);
              return { ...candidate, id: segment.id, audio: destination };
            });
            assets[index] = asset;
            return;
          }
          const existing = inFlightByKey.get(key);
          if (existing) {
            const source = await existing;
            local.signal.throwIfAborted();
            const destination = speechPath(directory, segment.id, source.format);
            await copyFile(source.audio, destination);
            assets[index] = { ...source, id: segment.id, audio: destination };
            return;
          }
          const synthPromise = limiterFor(adapter).run(local.signal, async () => {
            progress?.(`Generating speech ${segment.id} (${++started}/${total})`);
            const generated = await adapter.synthesize(segment, voice, speechPath(directory, segment.id, adapter.format));
            const asset: SpeechAsset = { ...generated, key };
            await checkSpeech(asset, verified);
            if (cached) {
              const directory = dirname(cached);
              const audio = `${asset.sha256}.${asset.format}`;
              const destination = join(directory, audio);
              const temporary = join(directory, randomUUID());
              await mkdir(directory, { recursive: true });
              try {
                await copyFile(asset.audio, temporary);
                try { await link(temporary, destination); }
                catch (error) {
                  if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
                  requireCondition(await hashFile(destination) === asset.sha256, 'SPEECH_INTEGRITY', `Invalid cached audio: ${audio}`);
                }
              } finally {
                await rm(temporary, { force: true });
              }
              await saveJson(cached, { ...asset, audio });
            }
            return asset;
          });
          inFlightByKey.set(key, synthPromise);
          assets[index] = await synthPromise;
        } catch (error) {
          recordError(error);
        }
      }),
    );
    await Promise.allSettled(tasks);
  } finally {
    parentScope?.signal.removeEventListener('abort', onParentAbort);
  }
  if (firstError !== undefined) throw firstError;
  executionSignal()?.throwIfAborted();
  const manifest: SpeechManifest = { version: 1, assets };
  await saveJson(join(directory, 'manifest.json'), manifest);
  return manifest;
}
