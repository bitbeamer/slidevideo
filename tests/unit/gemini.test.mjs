import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { geminiApiKey } from '../../dist/adapters/gemini.js';
import { ttsAdapters } from '../../dist/adapters/registry.js';
import { parseAllowedProviders, requireProviderAllowed, saveGeminiKey } from '../../dist/executables.js';
import { userConfigFile } from '../../dist/installation.js';
import { generateSpeech, retainedSpeechTiming, speechKey } from '../../dist/speech.js';
import { validateStoryboard } from '../../dist/storyboard.js';
import { resolveTiming } from '../../dist/timing.js';

const voice = { provider: 'gemini-tts', voice: 'Kore', options: { style: 'Warm and relaxed' } };
const segment = { id: 'intro', text: 'Hello world' };
const adapter = ttsAdapters.get(voice.provider);
const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url));

async function isolate(t) {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-gemini-'));
  const original = process.env;
  process.env = { ...original, XDG_CONFIG_HOME: dir, LOCALAPPDATA: dir, SLIDEVIDEO_NO_UPDATE_CHECK: '1' };
  delete process.env.GEMINI_API_KEY;
  delete process.env.SLIDEVIDEO_ALLOWED_PROVIDERS;
  t.after(async () => { process.env = original; await rm(dir, { recursive: true, force: true }); });
  return dir;
}

test('Gemini names share a policy and canonical storyboard voice', () => {
  assert.deepEqual(parseAllowedProviders('gemini,gemini-tts'), ['gemini-tts']);
  assert.throws(() => requireProviderAllowed('gemini', { SLIDEVIDEO_ALLOWED_PROVIDERS: 'edge-tts' }), { code: 'PROVIDER_DISALLOWED' });
  const selected = { ...voice, provider: 'gemini' };
  const story = validateStoryboard({
    version: 1, deck: './slides.md', voice: selected,
    narration: [{ ...segment, voice: { ...selected } }],
    scenes: [{ id: 'opening', slide: 'first', actions: [{ id: 'say', type: 'speak', segment: segment.id }] }],
  }, '/tmp/story.yaml');
  assert.deepEqual(story.voice, voice);
  assert.deepEqual(story.narration[0].voice, voice);
});

test('Gemini validates options and varies cache identity with voice, style and model', () => {
  for (const options of [{ api_key: 'invalid' }, { style: ' ' }, { model_id: 'text-only' }, { rate: 1 }]) {
    assert.throws(() => adapter.validate({ ...voice, options }), { code: 'VOICE_OPTION' });
  }
  const key = speechKey(segment, voice, adapter);
  for (const change of [{ voice: 'Puck' }, { options: { style: 'Bright' } },
    { options: { ...voice.options, model_id: 'gemini-3.8-flash-lite-tts' } }]) {
    adapter.validate({ ...voice, ...change });
    assert.notEqual(speechKey(segment, { ...voice, ...change }, adapter), key);
  }
});

test('setup reads restricted Gemini credentials without disclosing them', async t => {
  const dir = await isolate(t);
  const setup = () => spawnSync(process.execPath, [cli, 'setup', '--manual', '--provider', 'gemini', '--json'],
    { cwd: dir, env: process.env, encoding: 'utf8' });
  const dotenv = join(dir, '.env');
  await writeFile(dotenv, 'GEMINI_API_KEY=test-dotenv\nSLIDEVIDEO_ALLOWED_PROVIDERS=gemini\n', { mode: 0o600 });
  const result = setup();
  assert.doesNotMatch(result.stdout + result.stderr, /test-dotenv/);
  const report = JSON.parse(result.stdout);
  assert.equal(report.providers['gemini-tts'].status, 'ready');
  assert.equal(report.voice.provider, 'gemini-tts');
  if (process.platform !== 'win32') {
    await chmod(dotenv, 0o644);
    assert.match(setup().stdout, /ENV_READ/);
  }
  await saveGeminiKey('test-saved');
  if (process.platform !== 'win32') assert.equal((await stat(userConfigFile())).mode & 0o777, 0o600);
  assert.equal(geminiApiKey({}), 'test-saved');
  assert.equal(geminiApiKey({ GEMINI_API_KEY: 'test-env' }), 'test-env');
});

test('Gemini does not send requests without credentials or echo provider errors', async t => {
  const dir = await isolate(t);
  const call = () => adapter.synthesize(segment, voice, join(dir, 'intro.wav'));
  const request = t.mock.method(globalThis, 'fetch', async () => new Response('test-secret', { status: 403 }));
  await assert.rejects(call, { code: 'TTS_CREDENTIAL' });
  assert.equal(request.mock.callCount(), 0);
  process.env.GEMINI_API_KEY = 'test-secret';
  await assert.rejects(call, { code: 'TTS_PROVIDER', message: 'Gemini returned HTTP 403 for intro' });
  request.mock.mockImplementation(async () => Response.json({ status: 'completed', steps: [
    { type: 'model_output', content: [{ type: 'audio', data: 'YWJj' }] },
  ] }));
  await assert.rejects(call, { code: 'TTS_RESPONSE' });
});

test('Gemini measures and caches a WAV response and rejects speech-dependent cues without alignment', async t => {
  const dir = await isolate(t);
  const cache = join(dir, 'cache');
  process.env.GEMINI_API_KEY = 'test-only-key';
  // One second of silent 24 kHz mono PCM in a RIFF container.
  const wav = Buffer.alloc(48044);
  wav.write('RIFF'); wav.writeUInt32LE(48036, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(48000, 40);
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'completed', steps: [
    { type: 'model_output', content: [{ type: 'audio', data: wav.toString('base64') }] },
  ] }));
  const story = { version: 1, alignment: { provider: 'none' }, voice, narration: [segment], media: [], cues: [], annotations: [],
    scenes: [{ id: 'opening', slide: 'first', actions: [{ id: 'say', type: 'speak', segment: segment.id }] }] };
  const manifest = await generateSpeech(story, join(dir, 'first'), ttsAdapters, cache);
  const [url, init] = request.mock.calls[0].arguments;
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(init.headers['x-goog-api-key'], process.env.GEMINI_API_KEY);
  const body = JSON.parse(init.body);
  assert.equal(body.store, false);
  assert.equal(body.generation_config.speech_config[0].voice, voice.voice);
  assert.equal(body.input[0].content[0].text, segment.text);
  assert.equal(body.input[0].content[0].annotations[0].style, voice.options.style);
  const [asset] = manifest.assets;
  assert.equal(asset.audio, join(dir, 'first', 'intro.wav'));
  assert.equal(asset.sha256, createHash('sha256').update(wav).digest('hex'));
  assert.equal(asset.duration_ms, 1000);
  assert.equal(asset.alignment, null);
  assert.deepEqual(asset.transcript, { original: segment.text, normalized: segment.text });
  assert.doesNotMatch(await readFile(join(cache, asset.key + '.json'), 'utf8'), /test-only-key/);
  delete process.env.GEMINI_API_KEY;
  const reused = await generateSpeech(story, join(dir, 'second'), ttsAdapters, cache);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(reused.assets[0].sha256, asset.sha256);
  assert.equal((await retainedSpeechTiming(segment, voice, adapter, cache)).audio.format, 'wav');
  const verified = new Map([[asset.sha256, 1000]]);
  assert.equal((await resolveTiming(story, manifest, verified)).duration_ms, 1000);
  const at = { segment: segment.id, phrase: 'Hello', boundary: 'start' };
  const cue = { id: 'cue', at, action: { type: 'reveal', click: 1, duration_ms: 100 } };
  const follow = { id: 'mark', scene: 'opening', effect: 'highlight', target: { type: 'text', text: 'Hello' },
    follow: { segment: segment.id, mode: 'words' } };
  for (const changes of [{ cues: [cue] }, { annotations: [follow] }]) {
    await assert.rejects(resolveTiming({ ...story, ...changes }, manifest, verified), { code: 'CUE_ALIGNMENT_REQUIRED' });
  }
});
