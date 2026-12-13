import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { validateStoryboard } from '../../dist/storyboard.js';
import { normalizeSpeakerNotes } from '../../dist/contracts.js';

function minimalValid(overrides = {}) {
  return {
    version: 1,
    deck: './slides.md',
    voice: { provider: 'edge-tts', voice: 'en-US-AriaNeural' },
    media: [],
    narration: [{ id: 'n1', text: 'Welcome.' }],
    scenes: [{
      id: 's1',
      slide: 'intro',
      actions: [{ id: 'say1', type: 'speak', segment: 'n1' }],
    }],
    cues: [],
    annotations: [],
    ...overrides,
  };
}

test('validateStoryboard accepts valid storyboard and resolves deck relative to file', () => {
  const story = validateStoryboard(minimalValid(), '/tmp/project/slidevideo.yaml');
  assert.equal(story.deck, resolve('/tmp/project', './slides.md'));
});

test('validateStoryboard rejects duplicate stable IDs across sections', () => {
  assert.throws(
    () => validateStoryboard(minimalValid({
      scenes: [{
        id: 'n1',
        slide: 'intro',
        actions: [{ id: 'say1', type: 'speak', segment: 'n1' }],
      }],
    }), '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'DUPLICATE_ID',
  );
});

test('validateStoryboard rejects unscheduled narration segments', () => {
  assert.throws(
    () => validateStoryboard(minimalValid({
      narration: [
        { id: 'n1', text: 'Welcome.' },
        { id: 'n2', text: 'Never spoken.' },
      ],
    }), '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'UNSCHEDULED_NARRATION',
  );
});

test('validateStoryboard rejects region annotation exceeding normalized bounds', () => {
  assert.throws(
    () => validateStoryboard(minimalValid({
      annotations: [{
        id: 'hl1',
        scene: 's1',
        effect: 'highlight',
        target: { type: 'region', x: 0.7, y: 0.2, width: 0.5, height: 0.1 },
        appearance: { color: '#ffeb3b', opacity: 0.4, padding: { x: 0.01, y: 0.01 } },
        at: 0,
        duration_ms: 500,
      }],
    }), '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'ANNOTATION_BOUNDS',
  );
});

test('validateStoryboard rejects arrow annotation with coincident endpoints', () => {
  assert.throws(
    () => validateStoryboard(minimalValid({
      annotations: [{
        id: 'arr1',
        scene: 's1',
        effect: 'arrow',
        target: {
          type: 'connector',
          from: { x: 0.4, y: 0.5 },
          to: { x: 0.4, y: 0.5 },
        },
        at: 0,
        duration_ms: 500,
      }],
    }), '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'ANNOTATION_GEOMETRY',
  );
});

test('normalizeSpeakerNotes normalizes line endings, trims, and omits empty text', () => {
  assert.equal(normalizeSpeakerNotes('  Line 1\r\n\r\nLine 2\rLine 3  '), 'Line 1\n\nLine 2\nLine 3');
  assert.equal(normalizeSpeakerNotes('   \r\n\t  '), undefined);
  assert.equal(normalizeSpeakerNotes(undefined), undefined);
  assert.equal(normalizeSpeakerNotes(null), undefined);
});

test('validateStoryboard accepts video-anchored speak cues, phrase align, annotations, and play overflow', () => {
  const story = validateStoryboard(minimalValid({
    media: [{ id: 'demo', src: './public/clip.mp4' }],
    narration: [
      { id: 'n1', text: 'First step.' },
      { id: 'n2', text: 'Click deploy now.' },
    ],
    scenes: [{
      id: 's1',
      slide: 'intro',
      actions: [{
        id: 'play-demo',
        type: 'play',
        media: 'demo',
        audio: 'muted',
        volume: 0,
        overflow: 'fit_video',
        min_rate: 0.75,
        max_rate: 1.25,
      }],
    }],
    cues: [
      {
        id: 'say1',
        at: { media: 'demo', time_ms: 0 },
        action: { type: 'speak', segment: 'n1' },
      },
      {
        id: 'say2',
        at: { media: 'demo', time_ms: 1500 },
        align: { phrase: 'deploy', boundary: 'start' },
        action: { type: 'speak', segment: 'n2' },
      },
      {
        id: 'rev1',
        at: { media: 'demo', time_ms: 1500 },
        action: { type: 'reveal', click: 1, duration_ms: 200 },
      },
    ],
    annotations: [{
      id: 'hl1',
      scene: 's1',
      effect: 'highlight',
      target: { type: 'region', x: 0.1, y: 0.1, width: 0.3, height: 0.2 },
      appearance: { color: '#ffeb3b', opacity: 0.4, padding: { x: 0.01, y: 0.01 } },
      at: { media: 'demo', time_ms: 1500 },
      duration_ms: 500,
    }],
  }), '/tmp/project/slidevideo.yaml');
  assert.equal(story.cues.length, 3);
  assert.equal(story.annotations.length, 1);
});

test('validateStoryboard rejects min_rate/max_rate without overflow fit_video or inverted bounds', () => {
  assert.throws(
    () => validateStoryboard(minimalValid({
      media: [{ id: 'demo', src: './public/clip.mp4' }],
      scenes: [{
        id: 's1',
        slide: 'intro',
        actions: [
          { id: 'say1', type: 'speak', segment: 'n1' },
          { id: 'play-demo', type: 'play', media: 'demo', audio: 'muted', volume: 0, overflow: 'freeze', min_rate: 0.8 },
        ],
      }],
    }), '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'MEDIA_RATE_BOUNDS',
  );
  assert.throws(
    () => validateStoryboard(minimalValid({
      media: [{ id: 'demo', src: './public/clip.mp4' }],
      scenes: [{
        id: 's1',
        slide: 'intro',
        actions: [
          { id: 'say1', type: 'speak', segment: 'n1' },
          { id: 'play-demo', type: 'play', media: 'demo', audio: 'muted', volume: 0, overflow: 'fit_video', min_rate: 1.2, max_rate: 0.9 },
        ],
      }],
    }), '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'MEDIA_RATE_BOUNDS',
  );
});

test('validateStoryboard rejects ambiguous or missing play target for media cues', () => {
  assert.throws(
    () => validateStoryboard(minimalValid({
      media: [{ id: 'demo', src: './public/clip.mp4' }],
      scenes: [{ id: 's1', slide: 'intro', actions: [{ id: 'hold1', type: 'hold', duration_ms: 500 }] }],
      cues: [{ id: 'say1', at: { media: 'demo', time_ms: 0 }, action: { type: 'speak', segment: 'n1' } }],
    }), '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'MEDIA_CUE_TARGET',
  );
  assert.throws(
    () => validateStoryboard(minimalValid({
      media: [{ id: 'demo', src: './public/clip.mp4' }],
      scenes: [{
        id: 's1',
        slide: 'intro',
        actions: [
          { id: 'p1', type: 'play', media: 'demo', audio: 'muted', volume: 0 },
          { id: 'p2', type: 'play', media: 'demo', audio: 'muted', volume: 0 },
        ],
      }],
      cues: [{ id: 'say1', at: { media: 'demo', time_ms: 0 }, action: { type: 'speak', segment: 'n1' } }],
    }), '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'MEDIA_CUE_AMBIGUOUS',
  );
});

test('validateStoryboard accepts standalone MP4 scenes with or without a deck', () => {
  const deckFree = validateStoryboard({
    version: 1,
    voice: { provider: 'edge-tts', voice: 'en-US-AriaNeural' },
    media: [{ id: 'bumper', src: './assets/bumper.mp4' }],
    narration: [],
    scenes: [{
      id: 'intro',
      media: 'bumper',
      actions: [{ id: 'play-intro', type: 'play', media: 'bumper', audio: 'source', volume: 1 }],
    }],
    cues: [],
    annotations: [{
      id: 'hl1',
      scene: 'intro',
      effect: 'highlight',
      target: { type: 'region', x: 0.1, y: 0.1, width: 0.3, height: 0.2 },
      appearance: { color: '#ffeb3b', opacity: 0.4, padding: { x: 0.01, y: 0.01 } },
      at: { media: 'bumper', time_ms: 200 },
      duration_ms: 400,
    }],
  }, '/tmp/project/slidevideo.yaml');
  assert.equal(deckFree.deck, undefined);
  assert.equal(deckFree.scenes[0].media, 'bumper');
});

test('validateStoryboard rejects missing deck for slide scenes and deck-only targets on standalone media scenes', () => {
  const noDeckSlide = minimalValid();
  delete noDeckSlide.deck;
  assert.throws(
    () => validateStoryboard(noDeckSlide, '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'DECK_REQUIRED',
  );

  assert.throws(
    () => validateStoryboard({
      version: 1,
      media: [{ id: 'bumper', src: './assets/bumper.mp4' }],
      narration: [],
      scenes: [{
        id: 'intro',
        media: 'bumper',
        actions: [{ id: 'play-intro', type: 'play', media: 'bumper', audio: 'muted', volume: 0 }],
      }],
      cues: [],
      annotations: [{
        id: 'hl-bad',
        scene: 'intro',
        effect: 'highlight',
        target: { type: 'element', selector: '#card' },
        appearance: { color: '#ffeb3b', opacity: 0.4, padding: { x: 0.01, y: 0.01 } },
        at: 0,
        duration_ms: 300,
      }],
    }, '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'ANNOTATION_TARGET',
  );

  assert.throws(
    () => validateStoryboard({
      version: 1,
      media: [{ id: 'bumper', src: './assets/bumper.mp4' }],
      narration: [],
      scenes: [{
        id: 'intro',
        media: 'bumper',
        actions: [{ id: 'play-intro', type: 'play', media: 'bumper', audio: 'muted', volume: 0 }],
      }],
      cues: [{
        id: 'rev-bad',
        at: { media: 'bumper', time_ms: 200 },
        action: { type: 'reveal', click: 1, duration_ms: 200 },
      }],
      annotations: [],
    }, '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'MEDIA_SCENE_ACTION',
  );

  assert.throws(
    () => validateStoryboard({
      version: 1,
      media: [{ id: 'bumper', src: './assets/bumper.mp4' }],
      narration: [],
      scenes: [{
        id: 'intro',
        media: 'bumper',
        actions: [
          { id: 'play-intro', type: 'play', media: 'bumper', audio: 'muted', volume: 0 },
          { id: 'rev-seq', type: 'reveal', click: 1, duration_ms: 200 },
        ],
      }],
      cues: [],
      annotations: [],
    }, '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'SCHEMA' || error?.code === 'MEDIA_SCENE_ACTION',
  );

  // Phrase cue appearing before its media-anchored speak cue must still reject standalone reveal
  assert.throws(
    () => validateStoryboard({
      version: 1,
      media: [{ id: 'bumper', src: './assets/bumper.mp4' }],
      narration: [{ id: 'n1', text: 'Hello world' }],
      scenes: [{
        id: 'intro',
        media: 'bumper',
        actions: [{ id: 'play-intro', type: 'play', media: 'bumper', audio: 'muted', volume: 0 }],
      }],
      cues: [
        { id: 'rev-early', at: { segment: 'n1', phrase: 'Hello', boundary: 'start', offset_ms: 0 }, action: { type: 'reveal', click: 1, duration_ms: 200 } },
        { id: 'say1', at: { media: 'bumper', time_ms: 0 }, action: { type: 'speak', segment: 'n1' } },
      ],
      annotations: [],
    }, '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'MEDIA_SCENE_ACTION',
  );
});

test('v1 schema cleanup: minimal storyboard, omitted defaults, locator occurrence, flow deck rejection, and schema hygiene', async () => {
  const { readFile } = await import('node:fs/promises');
  const { resolve } = await import('node:path');

  // 1. Minimal storyboard: only version + scenes required, scenes[].actions optional
  const minimal = validateStoryboard({
    version: 1,
    scenes: [{ id: 's1', card: { layout: 'title', title: 'Hello' }, duration_ms: 1000 }],
  }, '/tmp/project/slidevideo.yaml');
  assert.deepEqual(minimal.media, []);
  assert.deepEqual(minimal.narration, []);
  assert.deepEqual(minimal.cues, []);
  assert.deepEqual(minimal.annotations, []);
  assert.deepEqual(minimal.scenes[0].actions, []);

  // 2. Defaults across cues, play, reveal, and effect appearances
  const defaulted = validateStoryboard({
    version: 1,
    deck: './slides.md',
    media: [{ id: 'clip', src: './clip.mp4' }],
    narration: [{ id: 'n1', text: 'Hello world' }],
    scenes: [{
      id: 's1',
      slide: 'intro',
      actions: [
        { id: 'say1', type: 'speak', segment: 'n1' },
        { id: 'rev1', type: 'reveal', click: 1 },
        { id: 'p1', type: 'play', media: 'clip' },
        { id: 'p2', type: 'play', media: 'clip', audio: 'muted' },
      ],
    }],
    cues: [
      { id: 'c1', at: { segment: 'n1', phrase: 'Hello', boundary: 'start' }, action: { type: 'reveal', click: 2 } },
    ],
    annotations: [
      { id: 'a-hl', scene: 's1', effect: 'highlight', target: { type: 'text', text: 'Hello' }, at: 0, duration_ms: 500 },
      { id: 'a-ul', scene: 's1', effect: 'underline', target: { type: 'text', text: 'Hello' }, at: 0, duration_ms: 500 },
      { id: 'a-sp', scene: 's1', effect: 'spotlight', target: { type: 'region', x: 0.1, y: 0.1, width: 0.3, height: 0.3 }, at: 0, duration_ms: 500 },
    ],
  }, '/tmp/project/slidevideo.yaml');
  assert.equal(defaulted.scenes[0].actions[1].duration_ms, 0);
  assert.equal(defaulted.scenes[0].actions[2].audio, 'source');
  assert.equal(defaulted.scenes[0].actions[2].volume, 1);
  assert.equal(defaulted.scenes[0].actions[3].audio, 'muted');
  assert.equal(defaulted.scenes[0].actions[3].volume, 0);
  assert.equal(defaulted.cues[0].at.offset_ms, 0);
  assert.equal(defaulted.cues[0].action.duration_ms, 0);
  assert.deepEqual(defaulted.annotations[0].appearance, { color: '#fde047', opacity: 0.35, padding: { x: 0, y: 0 } });
  assert.deepEqual(defaulted.annotations[1].appearance, { color: '#ef4444', opacity: 0.9, width: 0.004 });
  assert.deepEqual(defaulted.annotations[2].appearance, { color: '#0f172a', opacity: 0.65 });

  // 3. Reject units: normalized in region target
  assert.throws(
    () => validateStoryboard({
      version: 1,
      scenes: [{ id: 's1', card: { layout: 'title', title: 'Hi' }, duration_ms: 1000 }],
      annotations: [{
        id: 'hl',
        scene: 's1',
        effect: 'highlight',
        target: { type: 'region', units: 'normalized', x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
        at: 0,
        duration_ms: 400,
      }],
    }, '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'SCHEMA',
  );

  // 4. Reject deck: *.flow.mjs (must use flows[])
  assert.throws(
    () => validateStoryboard({
      version: 1,
      deck: './demo.flow.mjs',
      scenes: [{ id: 's1', slide: 'b1', actions: [{ id: 'h1', type: 'hold', duration_ms: 500 }] }],
    }, '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'FLOW_DECLARATION',
  );

  // 5. WebAppLocator: accepts 1-based occurrence, rejects 0-based nth, rejects missing locator on click, enforces hex cursor.color
  const flowStory = validateStoryboard({
    version: 1,
    flows: [{
      id: 'app',
      url: 'http://localhost:3000',
      cursor: { color: '#38bdf8' },
      beats: [{ id: 'b1', ops: [{ op: 'click', selector: 'button', occurrence: 2 }] }],
    }],
    scenes: [{ id: 's1', flow: 'app', beat: 'b1', actions: [{ id: 'h1', type: 'hold', duration_ms: 500 }] }],
  }, '/tmp/project/slidevideo.yaml');
  assert.equal(flowStory.flows[0].beats[0].ops[0].occurrence, 2);

  assert.throws(
    () => validateStoryboard({
      version: 1,
      flows: [{ id: 'app', url: 'http://localhost:3000', beats: [{ id: 'b1', ops: [{ op: 'click', selector: 'button', nth: 0 }] }] }],
      scenes: [{ id: 's1', flow: 'app', beat: 'b1', actions: [{ id: 'h1', type: 'hold', duration_ms: 500 }] }],
    }, '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'SCHEMA',
  );

  assert.throws(
    () => validateStoryboard({
      version: 1,
      flows: [{ id: 'app', url: 'http://localhost:3000', beats: [{ id: 'b1', ops: [{ op: 'click' }] }] }],
      scenes: [{ id: 's1', flow: 'app', beat: 'b1', actions: [{ id: 'h1', type: 'hold', duration_ms: 500 }] }],
    }, '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'SCHEMA',
  );

  assert.throws(
    () => validateStoryboard({
      version: 1,
      flows: [{ id: 'app', url: 'http://localhost:3000', cursor: { color: 'red' }, beats: [{ id: 'b1' }] }],
      scenes: [{ id: 's1', flow: 'app', beat: 'b1', actions: [{ id: 'h1', type: 'hold', duration_ms: 500 }] }],
    }, '/tmp/project/slidevideo.yaml'),
    error => error?.code === 'SCHEMA',
  );

  // 6. Schema $id uses slidevideo.dev and definitions/$ref keep storyboard.v1.json compact
  const schemaText = await readFile(resolve(process.cwd(), 'schemas/storyboard.v1.json'), 'utf8');
  const schema = JSON.parse(schemaText);
  assert.equal(schema.$id, 'https://slidevideo.dev/schemas/storyboard.v1.json');
  assert.ok(schema.definitions && Object.keys(schema.definitions).length >= 20);
  assert.ok(schemaText.length < 120_000, `Expected compact schema, got ${schemaText.length} bytes`);
});

test('v1 allows new score identifiers and options while the CLI checks support', async () => {
  const { readFile } = await import('node:fs/promises');
  const { Ajv } = await import('ajv');
  const schema = JSON.parse(await readFile('schemas/storyboard.v1.json', 'utf8'));
  const valid = new Ajv().compile(schema);
  const story = procedural => minimalValid({ soundtrack: { procedural } });
  for (const [procedural, code] of [
    [{ preset: 'future-pad', options: { synth: { voices: 2 } } }, 'SOUNDTRACK_PRESET'],
    [{ preset: 'ambient', options: { reverb: 0.5 } }, 'SOUNDTRACK_OPTION'],
    [{ preset: 'ambient', accents: [{ cue: 'intro', sound: 'chime' }] }, 'SOUNDTRACK_SOUND'],
  ]) {
    assert.ok(valid(story(procedural)), JSON.stringify(valid.errors));
    assert.throws(() => validateStoryboard(story(procedural), 'story.yaml'), { code });
  }
  for (const procedural of [{ preset: 'ambient' }, { preset: 'ambient', seed: 0, options: {} }]) {
    assert.deepEqual(validateStoryboard(story(procedural), 'story.yaml').soundtrack.procedural, procedural);
  }
});

test('soundtrack requires one valid source, known cues and bounded mix settings', () => {
  const parse = (soundtrack, mix) => validateStoryboard(minimalValid({ soundtrack, mix }), '/tmp/project/story.yaml');
  const procedural = { preset: 'ambient', seed: 73 };
  assert.equal(parse({ src: 'music.wav', loop: true }).soundtrack.src, resolve('/tmp/project/music.wav'));
  assert.deepEqual(parse({ procedural }).soundtrack.procedural, procedural);
  for (const invalid of [{}, { src: 'song', procedural }, { procedural, loop: true }, { procedural: { preset: 'bad name' } },
    { procedural: { ...procedural, options: [] } }, { procedural: { ...procedural, optons: {} } },
    { procedural: { ...procedural, seed: -1 } }, { src: 'song', fade_in_ms: -1 }, { src: 'song', volume_db: 25 }]) {
    assert.throws(() => parse(invalid), { code: 'SCHEMA' });
  }
  assert.throws(() => parse({ procedural: { ...procedural, accents: [{ sound: 'bell', cue: 'say1' }] } }), { code: 'SOUNDTRACK_CUE' });
  for (const mix of [{ limiter: 0 }, { limiter: 1.1 }, { narration_db: -100 }]) {
    assert.throws(() => parse(undefined, mix), { code: 'SCHEMA' });
  }
});
