import { writeFile } from 'node:fs/promises';
import type { Narration, SpeechAsset, TtsAdapter, Voice } from '../contracts.js';
import { ProductionError, requireCondition } from '../errors.js';
import { configuredGeminiKey } from '../executables.js';
import { audioDuration, executionSignal, hashFile } from '../media.js';

const models = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];
type AudioPart = { type?: string; data?: string };
type Interaction = { status?: string; steps?: { type?: string; content?: AudioPart[] }[] };

export function geminiApiKey(environment = process.env) {
  return (environment.GEMINI_API_KEY ?? configuredGeminiKey())?.trim();
}

export class GeminiAdapter implements TtsAdapter {
  readonly id = 'gemini-tts';
  readonly version = '1';
  readonly format = 'wav';

  validate(voice: Voice) {
    requireCondition(voice.voice.trim() && voice.voice === voice.voice.trim(), 'VOICE_OPTION', 'Specify a Gemini voice name such as Kore');
    const options = voice.options ?? {};
    for (const key of Object.keys(options)) {
      requireCondition(key === 'model_id' || key === 'style', 'VOICE_OPTION', `Gemini TTS does not support option ${key}`, 3);
    }
    requireCondition(options.model_id === undefined || typeof options.model_id === 'string' && models.includes(options.model_id),
      'VOICE_OPTION', `Gemini model_id must be one of ${models.join(', ')}`);
    requireCondition(options.style === undefined || typeof options.style === 'string' && options.style.trim(),
      'VOICE_OPTION', 'Gemini style must be a nonempty string');
  }

  async synthesize(segment: Narration, voice: Voice, destination: string): Promise<Omit<SpeechAsset, 'key'>> {
    this.validate(voice);
    const key = geminiApiKey();
    requireCondition(key, 'TTS_CREDENTIAL', 'Run slidevideo setup --provider gemini-tts to save an API key before generating speech', 4, { segment: segment.id });
    const options = voice.options ?? {};
    const { model_id = models[0], style } = options;
    const signal = executionSignal();
    const body = {
      model: model_id,
      store: false,
      input: [{ type: 'user_input', content: [{
        type: 'text', text: segment.text,
        ...(style ? { annotations: [{ type: 'speech_metadata', style }] } : {}),
      }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice: voice.voice }] },
    };
    let response: Response;
    try {
      response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST', redirect: 'error',
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.any([AbortSignal.timeout(90000), ...signal ? [signal] : []]),
      });
    } catch {
      signal?.throwIfAborted();
      throw new ProductionError('TTS_NETWORK', `Gemini request failed for ${segment.id}`, 4);
    }
    // Never echo provider response bodies or request headers in diagnostics.
    requireCondition(response.ok, 'TTS_PROVIDER', `Gemini returned HTTP ${response.status} for ${segment.id}`, 4);
    const result: Interaction | null = await response.json().catch(() => null);
    const invalid = `Gemini returned incomplete or invalid WAV audio for ${segment.id}`;
    requireCondition(result?.status === 'completed' && Array.isArray(result.steps), 'TTS_RESPONSE', invalid, 4);
    const parts = result.steps.flatMap(step => step?.type === 'model_output' && Array.isArray(step.content)
      ? step.content.filter(part => part?.type === 'audio') : []);
    const data = parts[0]?.data;
    requireCondition(parts.length === 1 && typeof data === 'string', 'TTS_RESPONSE', invalid, 4);
    const bytes = Buffer.from(data, 'base64');
    requireCondition(bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE'
      && bytes.readUInt32LE(4) + 8 === bytes.length, 'TTS_RESPONSE', invalid, 4);
    await writeFile(destination, bytes);
    const duration_ms = await audioDuration(destination);
    requireCondition(duration_ms > 0, 'TTS_AUDIO', invalid, 4);
    return {
      id: segment.id, audio: destination, format: this.format, sha256: await hashFile(destination), duration_ms,
      transcript: { original: segment.text, normalized: segment.text }, alignment: null,
      provenance: { adapter: this.id, version: this.version, provider: this.id, voice: voice.voice,
        options, generated_at: new Date().toISOString() },
    };
  }
}
