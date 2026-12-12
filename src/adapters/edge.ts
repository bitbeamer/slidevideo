import { rm } from 'node:fs/promises';
import type { Narration, SpeechAsset, TtsAdapter, Voice } from '../contracts.js';
import { execute, saveJson, probe, hashFile, audioDuration } from '../media.js';
import { ProductionError, requireCondition } from '../errors.js';
import { packagePath } from '../installation.js';
import { executable } from '../executables.js';
export class EdgeAdapter implements TtsAdapter {
  readonly format = 'mp3';
  id = 'edge-tts'; version = '7.3.1-adapter-1';
  concurrency = 3;
  validate(voice: Voice) {
    for (const [key, value] of Object.entries(voice.options ?? {})) {
      requireCondition(['rate', 'volume', 'pitch'].includes(key), 'VOICE_OPTION', `Edge TTS does not support option ${key}`, 3);
      requireCondition(typeof value === 'string' && (key === 'pitch' ? /^[+-]\d+Hz$/ : /^[+-]\d+%$/).test(value), 'VOICE_OPTION', `Invalid Edge TTS ${key}`);
    }
  }
  async synthesize(segment: Narration, voice: Voice, destination: string): Promise<Omit<SpeechAsset, 'key'>> {
    const request = `${destination}.request.json`;
    await saveJson(request, { text: segment.text, voice: voice.voice, options: voice.options ?? {}, audio: destination });
    let data: { words: { text: string; start_ms: number; end_ms: number }[]; version: string };
    try {
      data = JSON.parse((await execute(executable('python'), [packagePath('tools', 'edge-tts', 'edge-tts.py'), request], 90000)).toString());
    } catch (error) { throw new ProductionError('TTS_PROVIDER', `Edge TTS failed for ${segment.id}: ${String(error)}`, 4); }
    finally { await rm(request, { force: true }); }
    requireCondition(data.version === '7.3.1', 'TTS_VERSION', `Install edge-tts 7.3.1, found ${data.version}`, 3);
    let cursor = 0;
    const units = data.words.map(word => {
      const start = segment.text.indexOf(word.text, cursor);
      requireCondition(start >= cursor, 'ALIGNMENT_MAPPING', `Edge word cannot map to transcript for ${segment.id}`, 4);
      cursor = start + word.text.length;
      return { ...word, start, end: cursor };
    });
    const properties = await probe(destination);
    requireCondition(properties.has_audio && properties.duration_ms > 0, 'TTS_AUDIO', `Edge returned invalid audio for ${segment.id}`, 4);
    const duration_ms = await audioDuration(destination);
    return {
      id: segment.id, audio: destination, sha256: await hashFile(destination), format: this.format, duration_ms,
      transcript: { original: segment.text, normalized: segment.text },
      alignment: { form: 'original', granularity: 'word', text: segment.text, units },
      provenance: { adapter: this.id, version: this.version, provider: this.id, voice: voice.voice, options: voice.options ?? {}, generated_at: new Date().toISOString() },
    };
  }
}
