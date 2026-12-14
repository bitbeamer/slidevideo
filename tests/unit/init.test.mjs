import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { initStoryboard } from '../../dist/init.js';
import { validateStoryboard } from '../../dist/storyboard.js';

const sampleDeck = `---
name: intro
clicks: 0
---

# Intro

<!--
First paragraph.

Second paragraph.
-->

---
name: silent
clicks: 0
---

# Silent slide

---
name: clicks-marked
clicks: 2
---

# Marked clicks

<!--
Before click [click] First point [click] Second point
-->

---
name: clicks-plain
clicks: 2
---

# Plain clicks

<!--
Talk through everything then reveal.
-->

---
name: clicks-silent
clicks: 1
---

# Silent click

---
name: stray-marker
clicks: 0
---

# Stray marker

<!--
Hello [click] world
-->
`;

test('initStoryboard scaffolds valid YAML for notes, silent slides, and reveal clicks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-init-unit-'));
  try {
    const deck = join(dir, 'slides.md');
    await writeFile(deck, sampleDeck, 'utf8');

    const result = await initStoryboard({ deck });
    assert.equal(result.status, 'completed');
    assert.equal(result.slides, 6);
    assert.equal(result.narrated_slides, 4);
    assert.equal(result.output, join(dir, 'slidevideo.yaml'));
    assert.ok(result.warnings.some(w => w.includes('stray-marker')));

    const yamlText = await readFile(result.output, 'utf8');
    const parsed = parse(yamlText);
    assert.equal(parsed.deck, './slides.md');
    // Must pass canonical validator (which resolves deck path in-place)
    validateStoryboard(parsed, result.output);

    assert.equal(parsed.scenes.length, 6);

    const markedScene = parsed.scenes.find(s => s.slide === 'clicks-marked');
    assert.deepEqual(
      markedScene.actions.map(a => a.type),
      ['speak', 'reveal', 'speak', 'reveal', 'speak', 'hold'],
    );
    assert.deepEqual(
      markedScene.actions.filter(a => a.type === 'reveal').map(a => a.click),
      [1, 2],
    );

    const straySegment = parsed.narration.find(n => n.id.includes('stray-marker'));
    assert.equal(straySegment.text, 'Hello\n\nworld');

    // Overwrite protection
    await assert.rejects(
      () => initStoryboard({ deck }),
      error => error?.code === 'OUTPUT_EXISTS',
    );
    const forced = await initStoryboard({ deck, force: true });
    assert.equal(forced.status, 'completed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('initStoryboard validates provider and voice options', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-init-opts-'));
  try {
    const deck = join(dir, 'slides.md');
    await writeFile(deck, '---\nname: one\nclicks: 0\n---\n\n# One\n', 'utf8');

    await assert.rejects(
      () => initStoryboard({ deck, provider: 'elevenlabs' }),
      error => error?.code === 'OPTION',
    );
    await assert.rejects(
      () => initStoryboard({ deck, provider: 'unknown-provider' }),
      error => error?.code === 'TTS_ADAPTER',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('initStoryboard without --deck scaffolds the bundled starter project into an empty directory', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-init-starter-'));
  try {
    const target = join(dir, 'my-first-video');
    const result = await initStoryboard({ output: target });
    assert.equal(result.status, 'completed');
    assert.equal(result.starter, true);
    assert.equal(result.deck, join(target, 'slides.md'));
    assert.equal(result.output, join(target, 'slidevideo.yaml'));
    assert.equal(result.slides, 1);
    assert.equal(result.narrated_slides, 1);
    assert.deepEqual(result.voice, { provider: 'edge-tts', voice: 'en-US-AriaNeural' });

    const deckText = await readFile(result.deck, 'utf8');
    const yamlText = await readFile(result.output, 'utf8');
    assert.match(deckText, /name: welcome/);
    const parsed = parse(yamlText);
    assert.equal(parsed.deck, './slides.md');
    validateStoryboard(parsed, result.output);

    // Refuses to overwrite existing starter files without --force
    await assert.rejects(
      () => initStoryboard({ output: target }),
      error => error?.code === 'OUTPUT_EXISTS',
    );

    // Rejects a .yaml file path as --output in starter mode
    await assert.rejects(
      () => initStoryboard({ output: join(dir, 'custom.yaml') }),
      error => error?.code === 'OPTION',
    );

    // Supports overriding provider/voice with --force
    const overridden = await initStoryboard({
      output: target,
      provider: 'elevenlabs',
      voice: 'EXAVITQu4vr4xnSDxMaL',
      force: true,
    });
    assert.equal(overridden.starter, true);
    assert.deepEqual(overridden.voice, { provider: 'elevenlabs', voice: 'EXAVITQu4vr4xnSDxMaL' });
    const updatedYaml = parse(await readFile(overridden.output, 'utf8'));
    assert.deepEqual(updatedYaml.voice, { provider: 'elevenlabs', voice: 'EXAVITQu4vr4xnSDxMaL' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('init creates a single playable scene from a card, URL, diagram or flow module', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-sources-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const output = join(dir, 'slidevideo.yaml');
  const create = async options => {
    await initStoryboard({ ...options, output, force: true });
    const story = validateStoryboard(parse(await readFile(output, 'utf8')), output);
    assert.equal(story.scenes.length, 1);
    return story;
  };
  assert.equal((await create({ card: 'Quick tour' })).scenes[0].card.title, 'Quick tour');
  const url = 'https://example.org/';
  assert.equal((await create({ flow: url })).flows[0].url, url);
  for (const ext of ['svg', 'mmd', 'excalidraw']) {
    const diagram = join(dir, 'overview.' + ext);
    await writeFile(diagram, '');
    assert.equal((await create({ diagram })).scenes[0].diagram, diagram);
  }
  const flow = join(dir, 'demo.flow.mjs');
  await writeFile(flow, "export default { url: 'https://example.org/', beats: [{ id: 'login', async run() {} }] };");
  assert.equal((await create({ flow })).scenes[0].beat, 'login');
  await assert.rejects(create({ flow, card: 'Conflict' }), { code: 'OPTION' });
});
