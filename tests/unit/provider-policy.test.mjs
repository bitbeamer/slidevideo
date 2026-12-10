import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  allowedProviders,
  parseAllowedProviders,
  requireProviderAllowed,
  saveAllowedProviders,
  withExecutables,
} from '../../dist/executables.js';
import { generateSpeech } from '../../dist/speech.js';
import { initStoryboard } from '../../dist/init.js';

test('parseAllowedProviders parses comma-separated lists and rejects empty or unknown providers', () => {
  assert.deepEqual(parseAllowedProviders('elevenlabs'), ['elevenlabs']);
  assert.deepEqual(parseAllowedProviders(' elevenlabs , edge-tts , elevenlabs '), ['elevenlabs', 'edge-tts']);
  assert.throws(() => parseAllowedProviders('   '), /must list at least one provider/);
  assert.throws(() => parseAllowedProviders('openai'), /Unsupported provider openai/);
});

test('allowedProviders prefers SLIDEVIDEO_ALLOWED_PROVIDERS over saved config and enforces requireProviderAllowed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-policy-config-'));
  const previousXdg = process.env.XDG_CONFIG_HOME;
  try {
    process.env.XDG_CONFIG_HOME = dir;
    assert.equal(withExecutables({}, () => allowedProviders({})), undefined);

    await saveAllowedProviders(['elevenlabs']);
    assert.deepEqual(withExecutables({}, () => allowedProviders({})), ['elevenlabs']);
    assert.throws(
      () => withExecutables({}, () => requireProviderAllowed('edge-tts', {})),
      /Speech provider edge-tts is disabled by allowed_providers/,
    );
    assert.doesNotThrow(() => withExecutables({}, () => requireProviderAllowed('elevenlabs', {})));

    assert.deepEqual(
      withExecutables({}, () => allowedProviders({ SLIDEVIDEO_ALLOWED_PROVIDERS: 'edge-tts,elevenlabs' })),
      ['edge-tts', 'elevenlabs'],
    );

    await saveAllowedProviders(null);
    assert.equal(withExecutables({}, () => allowedProviders({})), undefined);
  } finally {
    if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousXdg;
    await rm(dir, { recursive: true, force: true });
  }
});

test('generateSpeech rejects disallowed provider before invoking adapter', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-policy-speech-'));
  const previousAllowed = process.env.SLIDEVIDEO_ALLOWED_PROVIDERS;
  let called = false;
  try {
    process.env.SLIDEVIDEO_ALLOWED_PROVIDERS = 'elevenlabs';
    const fakeEdge = {
      id: 'edge-tts',
      version: '1',
      validate() { called = true; },
      async synthesize() { called = true; throw new Error('should not run'); },
    };
    const story = {
      version: 1,
      voice: { provider: 'edge-tts', voice: 'en-US-AriaNeural' },
      media: [],
      narration: [{ id: 'n1', text: 'Hello world' }],
      scenes: [{ id: 's1', slide: 'slide-1', actions: [{ id: 'a1', type: 'speak', segment: 'n1' }] }],
      cues: [],
      annotations: [],
    };
    await assert.rejects(
      () => generateSpeech(story, join(dir, 'speech'), new Map([['edge-tts', fakeEdge]])),
      /Speech provider edge-tts is disabled by allowed_providers/,
    );
    assert.equal(called, false);
  } finally {
    if (previousAllowed === undefined) delete process.env.SLIDEVIDEO_ALLOWED_PROVIDERS;
    else process.env.SLIDEVIDEO_ALLOWED_PROVIDERS = previousAllowed;
    await rm(dir, { recursive: true, force: true });
  }
});

test('initStoryboard respects SLIDEVIDEO_ALLOWED_PROVIDERS when defaulting or validating provider', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-policy-init-'));
  const previousAllowed = process.env.SLIDEVIDEO_ALLOWED_PROVIDERS;
  try {
    process.env.SLIDEVIDEO_ALLOWED_PROVIDERS = 'elevenlabs';
    const deck = join(dir, 'slides.md');
    await writeFile(deck, '---\nname: intro\n---\n\n# Intro\n\n<!--\nHello.\n-->\n', 'utf8');

    // Explicit edge-tts is blocked
    await assert.rejects(
      () => initStoryboard({ deck, provider: 'edge-tts' }),
      /Speech provider edge-tts is disabled by allowed_providers/,
    );

    // Omitting --provider switches default to elevenlabs and asks for --voice
    await assert.rejects(
      () => initStoryboard({ deck }),
      /Pass --voice <id> when using --provider elevenlabs/,
    );

    // Providing --voice succeeds with elevenlabs
    const result = await initStoryboard({ deck, voice: 'voice-eu-1' });
    assert.equal(result.voice.provider, 'elevenlabs');
    assert.equal(result.voice.voice, 'voice-eu-1');
  } finally {
    if (previousAllowed === undefined) delete process.env.SLIDEVIDEO_ALLOWED_PROVIDERS;
    else process.env.SLIDEVIDEO_ALLOWED_PROVIDERS = previousAllowed;
    await rm(dir, { recursive: true, force: true });
  }
});
