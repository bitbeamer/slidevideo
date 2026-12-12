import { writeFile } from 'node:fs/promises';
import { configuredElevenLabsBaseUrl, configuredElevenLabsKey } from '../executables.js';
import type { Alignment, Narration, SpeechAsset, TtsAdapter, Voice } from '../contracts.js';
import { requireCondition, ProductionError } from '../errors.js';
import { hashFile, probe, executionSignal, audioDuration, digest } from '../media.js';

export const defaultElevenLabsBaseUrl = 'https://api.elevenlabs.io';

export function elevenLabsApiKey(environment = process.env) {
  return environment.ELEVENLABS_API_KEY ?? environment.ELEVENLABS_KEY ?? configuredElevenLabsKey();
}

export function normalizeElevenLabsBaseUrl(value: string): string {
  const trimmed = value.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ProductionError('TTS_CONFIG', 'Invalid ElevenLabs API base URL; expected https://<host>', 3);
  }
  const loopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]';
  const validProtocol = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && loopback);
  requireCondition(validProtocol, 'TTS_CONFIG', `ElevenLabs API base URL must use https:// (got ${parsed.protocol})`, 3);
  requireCondition(!parsed.username && !parsed.password && !parsed.search && !parsed.hash, 'TTS_CONFIG', 'ElevenLabs API base URL must not include credentials, query parameters, or fragments', 3);
  const path = parsed.pathname.replace(/\/+$/, '').replace(/\/v1$/i, '');
  return `${parsed.origin}${path}`;
}

export function elevenLabsBaseUrl(environment = process.env): string {
  const raw = environment.ELEVENLABS_BASE_URL?.trim() || configuredElevenLabsBaseUrl()?.trim();
  return raw ? normalizeElevenLabsBaseUrl(raw) : defaultElevenLabsBaseUrl;
}

export function elevenLabsEndpointId(baseUrl: string): string | undefined {
  return baseUrl === defaultElevenLabsBaseUrl ? undefined : `sha256:${digest(baseUrl)}`;
}

const retryableStatuses = new Set([409, 429]);
const retryDelaysMs = [1000, 2000, 4000];

async function sleepWithSignal(ms: number, signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason;
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(signal?.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function elevenLabsErrorDetail(response: Response): Promise<string> {
  try {
    const raw = (await response.text()).trim();
    if (!raw) return '';
    try {
      const parsed = JSON.parse(raw) as { detail?: string | { status?: string; message?: string } };
      if (typeof parsed.detail === 'string' && parsed.detail.trim()) return `: ${parsed.detail.trim()}`;
      if (parsed.detail && typeof parsed.detail === 'object') {
        const parts = [parsed.detail.status, parsed.detail.message].filter(
          (part): part is string => typeof part === 'string' && part.trim().length > 0,
        );
        if (parts.length > 0) return `: ${parts.join(' — ')}`;
      }
    } catch { /* fall back to raw text */ }
    return `: ${raw.slice(0, 300)}`;
  } catch {
    return '';
  }
}

type CharacterAlignment = { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };
export class ElevenLabsAdapter implements TtsAdapter {
  readonly format = 'mp3';
  id = 'elevenlabs'; version = '1';
  concurrency = 2;
  retryDelaysMs = retryDelaysMs;
  endpoint() {
    return elevenLabsEndpointId(elevenLabsBaseUrl());
  }
  validate(voice: Voice) {
    const options = voice.options ?? {};
    for (const key of Object.keys(options)) requireCondition(['model_id', 'stability', 'similarity_boost', 'speed'].includes(key), 'VOICE_OPTION', `ElevenLabs does not support option ${key}`, 3);
    requireCondition(options.model_id === undefined || typeof options.model_id === 'string', 'VOICE_OPTION', 'model_id must be a string');
    for (const key of ['stability', 'similarity_boost', 'speed']) {
      const value = options[key];
      requireCondition(value === undefined || typeof value === 'number' && Number.isFinite(value) && value >= (key === 'speed' ? 0.7 : 0) && value <= (key === 'speed' ? 1.2 : 1), 'VOICE_OPTION', `Invalid ElevenLabs ${key}`);
    }
  }
  async synthesize(segment: Narration, voice: Voice, destination: string): Promise<Omit<SpeechAsset, 'key'>> {
    const key = elevenLabsApiKey();
    requireCondition(key, 'TTS_CREDENTIAL', 'Run slidevideo setup --provider elevenlabs to save an API key before generating speech', 4, { segment: segment.id });
    const baseUrl = elevenLabsBaseUrl();
    const options = voice.options ?? {};
    const { model_id = 'eleven_multilingual_v2', ...voice_settings } = options;
    let response!: Response;
    const signal = executionSignal();
    const url = `${baseUrl}/v1/text-to-speech/${encodeURIComponent(voice.voice)}/with-timestamps?output_format=mp3_44100_128`;
    const body = JSON.stringify({ text: segment.text, model_id, voice_settings });
    for (let attempt = 0; ; attempt++) {
      try {
        response = await fetch(url, {
          method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
          body, signal: AbortSignal.any([AbortSignal.timeout(90000), ...signal ? [signal] : []]),
        });
      } catch { throw new ProductionError('TTS_NETWORK', `ElevenLabs request failed for ${segment.id}`, 4); }
      if (response.ok || !retryableStatuses.has(response.status) || attempt >= this.retryDelaysMs.length) break;
      await sleepWithSignal(this.retryDelaysMs[attempt], signal);
    }
    if (!response.ok) {
      const detail = await elevenLabsErrorDetail(response);
      throw new ProductionError('TTS_PROVIDER', `ElevenLabs returned HTTP ${response.status} for ${segment.id}${detail}`, 4);
    }
    const data = await response.json() as { audio_base64: string; alignment?: CharacterAlignment; normalized_alignment?: CharacterAlignment };
    requireCondition(typeof data.audio_base64 === 'string', 'TTS_RESPONSE', 'ElevenLabs returned no audio', 4);
    const alignmentData = data.alignment ?? data.normalized_alignment;
    let alignment: Alignment | null = null;
    if (alignmentData) {
      let offset = 0;
      alignment = {
        form: data.alignment ? 'original' : 'normalized', granularity: 'character', text: alignmentData.characters.join(''),
        units: alignmentData.characters.map((text, index) => {
          const start = offset; offset += text.length;
          return { text, start, end: offset, start_ms: alignmentData.character_start_times_seconds[index] * 1000, end_ms: alignmentData.character_end_times_seconds[index] * 1000 };
        }),
      };
    }
    await writeFile(destination, Buffer.from(data.audio_base64, 'base64'));
    const properties = await probe(destination);
    requireCondition(properties.has_audio && properties.duration_ms > 0, 'TTS_AUDIO', `Invalid generated speech ${segment.id}`, 4);
    const duration_ms = await audioDuration(destination);
    return {
      id: segment.id, audio: destination, sha256: await hashFile(destination), format: this.format, duration_ms,
      transcript: { original: segment.text, normalized: data.normalized_alignment?.characters.join('') ?? segment.text }, alignment,
      provenance: {
        adapter: this.id,
        version: this.version,
        provider: this.id,
        voice: voice.voice,
        options,
        ...(elevenLabsEndpointId(baseUrl) ? { endpoint: elevenLabsEndpointId(baseUrl) } : {}),
        generated_at: new Date().toISOString(),
      },
    };
  }
}
