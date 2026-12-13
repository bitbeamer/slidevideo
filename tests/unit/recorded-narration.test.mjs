import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { loadStoryboard, validateStoryboard, fingerprint } from '../../dist/storyboard.js';
import { acceptTake } from '../../dist/preview/takes.js';
import { hashFile } from '../../dist/media.js';
import { generateSpeech, validateSources } from '../../dist/speech.js';
import { resolvePreviewTiming, resolveTiming } from '../../dist/timing.js';
import { ttsAdapters } from '../../dist/adapters/registry.js';
import { alignSpeech } from '../../dist/alignment.js';

const segment = { id: 'intro', text: 'Hello, world!' };
const story = {
  version: 1, deck: './slides.md', alignment: { provider: 'none' },
  narration: [segment],
  scenes: [{ id: 'opening', slide: 'first', actions: [{ id: 'say', type: 'speak', segment: 'intro' }] }],
};

test('a recording replaces a voice and survives reload, failed saves and retakes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'takes-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'story.yaml');
  const voice = { provider: 'edge-tts', voice: 'en-US-AriaNeural' };
  const draft = { ...story, narration: [{ ...segment, voice }] };
  await writeFile(file, stringify(draft));
  for (const invalid of [{ voice, audio: 'take.wav' }, { audio: 'take.ogg' }]) {
    assert.throws(() => validateStoryboard({ ...story, narration: [{ ...segment, ...invalid }] }, file), { code: 'SCHEMA' });
  }
  const revision = await hashFile(file);
  await acceptTake(file, revision, 'intro', Buffer.alloc(48000));
  const reopened = await loadStoryboard(file);
  const [path] = await validateSources(reopened, new Map(), true);
  assert.equal(reopened.narration[0].voice, undefined);
  assert.equal((await readFile(path)).length, 48044);
  const first = await fingerprint(file, [path]);
  await assert.rejects(acceptTake(file, revision, 'intro', Buffer.alloc(48000)), /Reload/);
  await assert.rejects(acceptTake(file, await hashFile(file), 'intro', Buffer.alloc(0)), /Empty/);
  assert.equal((await loadStoryboard(file)).narration[0].audio, path);
  const speech = await generateSpeech(reopened, join(dir, 'run'), new Map());
  assert.equal(speech.assets[0].duration_ms, 1000);
  assert.equal(speech.assets[0].sha256, first.inputs[path]);
  const preview = await resolvePreviewTiming(reopened, new Map());
  assert.equal(preview.audio.get('intro').path, path);
  await acceptTake(file, await hashFile(file), 'intro', Buffer.alloc(24000));
  assert.notEqual((await loadStoryboard(file)).narration[0].audio, path);
  assert.equal(await hashFile(path), first.inputs[path]);
  await rm(path);
  await assert.rejects(validateSources(reopened, new Map(), true), /intro.*WAV/);
});

test('recorded MP3 and retained Edge share a schedule, with independent cache identities', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mixed-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = 'tests/fixtures/slidev/slidevideo.yaml';
  const cache = 'tests/fixtures/slidev/fixtures/speech';
  const mixed = await loadStoryboard(source);
  const bytes = await readFile(join(cache, '6b446300ffc9a0a1eeb8c6f5a5c2f94dfd7d5cc997067da43ecc8c7a0e78d7f5.mp3'));
  const audio = join(dir, 'take.mp3');
  await writeFile(audio, bytes);
  mixed.narration[0].audio = audio;
  mixed.alignment = { provider: 'auto', language: 'de' };
  const first = await fingerprint(source, [audio]);
  const result = await generateSpeech(mixed, join(dir, 'one'), ttsAdapters, cache);
  assert.match(result.assets[0].alignment_warning, /introduction.*Unsupported language/);
  assert.ok(result.assets[1].alignment.units.length);
  await assert.rejects(resolveTiming(mixed, result), { code: 'CUE_ALIGNMENT_REQUIRED' });
  await writeFile(audio, await readFile(join(cache, 'b09025b2bab794210901df517a0faa3b77c9735740c6b72e60692dcce0eb594d.mp3')));
  assert.notEqual((await fingerprint(source, [audio])).input_hash, first.input_hash);
  mixed.alignment = { provider: 'none' };
  const second = await generateSpeech(mixed, join(dir, 'two'), ttsAdapters, cache);
  assert.notEqual(result.assets[0].key, second.assets[0].key);
  assert.equal(result.assets[1].key, second.assets[1].key);
});

test('cached local words preserve original punctuation and reject mismatched or incomplete spans', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'aligned-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'alignment'));
  const asset = {
    id: 'intro', audio: join(dir, 'absent.wav'), sha256: 'a'.repeat(64), duration_ms: 1000,
    transcript: { original: segment.text, normalized: segment.text }, alignment: null,
  };
  // Retained Echogarden 3.4.0 base.en timing for this digest and script.
  const key = 'c000eb1bc4b3db22f83f8255f053916eeea355bb7e6a62e54d92081933fc7dd2';
  const file = join(dir, 'alignment', key + '.json');
  const first = { text: 'Hello', startOffsetUtf16: 0, endOffsetUtf16: 5, startTime: 0, endTime: 0.4 };
  const last = { text: 'world', startOffsetUtf16: 7, endOffsetUtf16: 12, startTime: 0.5, endTime: 1 };
  const settings = { provider: 'echogarden' };
  await writeFile(file, JSON.stringify({ key, words: [first, last] }));
  const result = await alignSpeech(asset, settings, dir);
  assert.equal(result.alignment.text, segment.text);
  assert.deepEqual(result.alignment.units[1], { text: 'world', start: 7, end: 12, start_ms: 500, end_ms: 1000 });
  assert.equal(result.timing_provenance.key, key);
  for (const change of [{ sha256: 'b'.repeat(64) }, { transcript: { original: 'Hello, world?' } }]) {
    await assert.rejects(alignSpeech({ ...asset, ...change }, settings, dir), /intro/);
  }
  for (const words of [[first], [first, { ...last, text: 'earth' }], [first, { ...last, endTime: 2 }], [last, first]]) {
    await writeFile(file, JSON.stringify({ key, words }));
    await assert.rejects(alignSpeech(asset, settings, dir), /intro/);
  }
});
