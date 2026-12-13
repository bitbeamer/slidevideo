import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { generateSpeech } from '../../dist/speech.js';
import { hashFile, json } from '../../dist/media.js';

test('concurrent speech writers publish complete audio for the same key', async t => {
  const root = await mkdtemp(join(tmpdir(), 'speech-race-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fixtures = join(process.cwd(), 'tests/fixtures/slidev/fixtures/speech');
  const files = (await readdir(fixtures)).filter(name => name.endsWith('.json'));
  const takes = await Promise.all(files.map(name => json(join(fixtures, name))));
  const { id, transcript, provenance } = takes[0];
  const story = { voice: { provider: provenance.provider, voice: provenance.voice }, narration: [{ id, text: transcript.original }] };
  const cache = join(root, 'cache');
  let ready = 0;
  let release;
  const barrier = new Promise(resolve => { release = resolve; });
  const results = await Promise.all(takes.map((take, index) => {
    const adapter = {
      id: provenance.adapter, version: provenance.version, format: take.format,
      validate() {},
      async synthesize(_segment, _voice, audio) {
        if (++ready === takes.length) release();
        await barrier;
        await copyFile(join(fixtures, take.audio), audio);
        return { id, audio, transcript, provenance, format: take.format, sha256: take.sha256, duration_ms: take.duration_ms };
      },
    };
    return generateSpeech(story, join(root, String(index)), new Map([[adapter.id, adapter]]), cache);
  }));
  const key = results[0].assets[0].key;
  for (const { assets: [asset] } of results) {
    assert.equal(asset.key, key);
    assert.equal(await hashFile(join(cache, asset.sha256 + '.' + asset.format)), asset.sha256);
  }
  const published = await json(join(cache, key + '.json'));
  assert.equal(await hashFile(join(cache, published.audio)), published.sha256);
});
