import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  defaultElevenLabsBaseUrl,
  ElevenLabsAdapter,
  elevenLabsBaseUrl,
  normalizeElevenLabsBaseUrl,
} from '../../dist/adapters/elevenlabs.js';
import { saveElevenLabsBaseUrl, withExecutables } from '../../dist/executables.js';
import { speechKey } from '../../dist/speech.js';

test('normalizeElevenLabsBaseUrl normalizes EU residency and strips trailing slashes and /v1', () => {
  assert.equal(
    normalizeElevenLabsBaseUrl('https://api.eu.residency.elevenlabs.io'),
    'https://api.eu.residency.elevenlabs.io',
  );
  assert.equal(
    normalizeElevenLabsBaseUrl('  https://api.eu.residency.elevenlabs.io/v1/  '),
    'https://api.eu.residency.elevenlabs.io',
  );
  assert.equal(
    normalizeElevenLabsBaseUrl('https://proxy.example.com/elevenlabs/v1'),
    'https://proxy.example.com/elevenlabs',
  );
  assert.equal(
    normalizeElevenLabsBaseUrl('http://127.0.0.1:8787/'),
    'http://127.0.0.1:8787',
  );
});

test('normalizeElevenLabsBaseUrl rejects insecure non-loopback URLs, credentials, queries, and invalid URLs', () => {
  assert.throws(() => normalizeElevenLabsBaseUrl('http://api.eu.residency.elevenlabs.io'), /https:\/\//);
  assert.throws(() => normalizeElevenLabsBaseUrl('https://user:pass@api.eu.residency.elevenlabs.io'), /credentials/);
  assert.throws(() => normalizeElevenLabsBaseUrl('https://api.eu.residency.elevenlabs.io?foo=bar'), /query/);
  assert.throws(() => normalizeElevenLabsBaseUrl('not-a-url'), /Invalid ElevenLabs API base URL/);
});

test('elevenLabsBaseUrl prefers ELEVENLABS_BASE_URL over saved per-user config and falls back to default', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-el-config-'));
  const previousXdg = process.env.XDG_CONFIG_HOME;
  try {
    process.env.XDG_CONFIG_HOME = dir;
    assert.equal(withExecutables({}, () => elevenLabsBaseUrl({})), defaultElevenLabsBaseUrl);

    await saveElevenLabsBaseUrl('https://api.eu.residency.elevenlabs.io');
    assert.equal(
      withExecutables({}, () => elevenLabsBaseUrl({})),
      'https://api.eu.residency.elevenlabs.io',
    );
    assert.equal(
      withExecutables({}, () => elevenLabsBaseUrl({ ELEVENLABS_BASE_URL: 'https://api.us.elevenlabs.io/v1' })),
      'https://api.us.elevenlabs.io',
    );

    await saveElevenLabsBaseUrl(null);
    assert.equal(withExecutables({}, () => elevenLabsBaseUrl({})), defaultElevenLabsBaseUrl);
  } finally {
    if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousXdg;
    await rm(dir, { recursive: true, force: true });
  }
});

test('ElevenLabsAdapter.synthesize targets the configured EU residency base URL', async () => {
  const previousKey = process.env.ELEVENLABS_API_KEY;
  const previousBase = process.env.ELEVENLABS_BASE_URL;
  const previousFetch = globalThis.fetch;
  let requestedUrl = '';
  try {
    process.env.ELEVENLABS_API_KEY = 'test-eu-key';
    process.env.ELEVENLABS_BASE_URL = 'https://api.eu.residency.elevenlabs.io/';
    globalThis.fetch = async (url) => {
      requestedUrl = String(url);
      return new Response('unauthorized', { status: 401 });
    };
    const adapter = new ElevenLabsAdapter();
    await assert.rejects(
      () => adapter.synthesize(
        { id: 'seg-1', text: 'Hello EU' },
        { provider: 'elevenlabs', voice: 'voice123' },
        join(tmpdir(), 'unused.mp3'),
      ),
      /HTTP 401/,
    );
    assert.equal(
      requestedUrl,
      'https://api.eu.residency.elevenlabs.io/v1/text-to-speech/voice123/with-timestamps?output_format=mp3_44100_128',
    );
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.ELEVENLABS_BASE_URL;
    else process.env.ELEVENLABS_BASE_URL = previousBase;
  }
});

test('speechKey distinguishes custom ElevenLabs endpoints from the default endpoint', () => {
  const previousBase = process.env.ELEVENLABS_BASE_URL;
  try {
    const adapter = new ElevenLabsAdapter();
    const segment = { id: 'seg-1', text: 'Hello world' };
    const voice = { provider: 'elevenlabs', voice: 'voice123' };

    delete process.env.ELEVENLABS_BASE_URL;
    const defaultKey = speechKey(segment, voice, adapter);
    assert.equal(adapter.endpoint(), undefined);

    process.env.ELEVENLABS_BASE_URL = 'https://api.elevenlabs.io/v1/';
    assert.equal(speechKey(segment, voice, adapter), defaultKey);

    process.env.ELEVENLABS_BASE_URL = 'https://api.eu.residency.elevenlabs.io/';
    const euKey = speechKey(segment, voice, adapter);
    assert.match(adapter.endpoint() ?? '', /^sha256:[a-f0-9]{64}$/);
    assert.ok(!adapter.endpoint()?.includes('api.eu.residency.elevenlabs.io'));
    assert.notEqual(euKey, defaultKey);
  } finally {
    if (previousBase === undefined) delete process.env.ELEVENLABS_BASE_URL;
    else process.env.ELEVENLABS_BASE_URL = previousBase;
  }
});

test('ElevenLabsAdapter retries HTTP 409/429 and surfaces detail message on failure', async () => {
  const previousKey = process.env.ELEVENLABS_API_KEY;
  const previousFetch = globalThis.fetch;
  let attempts = 0;
  try {
    process.env.ELEVENLABS_API_KEY = 'test-key';
    globalThis.fetch = async () => {
      attempts++;
      return new Response(
        JSON.stringify({ detail: { status: 'too_many_concurrent_requests', message: 'Concurrency limit reached' } }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      );
    };
    const adapter = new ElevenLabsAdapter();
    adapter.retryDelaysMs = [1, 1];
    await assert.rejects(
      () => adapter.synthesize(
        { id: 'seg-409', text: 'Retry test' },
        { provider: 'elevenlabs', voice: 'voice123' },
        join(tmpdir(), 'unused-409.mp3'),
      ),
      /ElevenLabs returned HTTP 409 for seg-409: too_many_concurrent_requests — Concurrency limit reached/,
    );
    assert.equal(attempts, 3);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = previousKey;
  }
});
