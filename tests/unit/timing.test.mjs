import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveTiming } from '../../dist/timing.js';
import { writeCaptions } from '../../dist/captions.js';
import { projectDeckSchedule } from '../../dist/standalone-media.js';
import { assemble } from '../../dist/assembly.js';
import { prepareSoundtrack } from '../../dist/soundtrack.js';
import { probe } from '../../dist/media.js';

let fixtureDir;
let dummyAudioPath;
let dummyAudioSha;

before(async () => {
  fixtureDir = await mkdtemp(join(tmpdir(), 'slidevideo-timing-unit-'));
  dummyAudioPath = join(fixtureDir, 'dummy.mp3');
  const bytes = Buffer.from('synthetic-audio-fixture');
  await writeFile(dummyAudioPath, bytes);
  dummyAudioSha = createHash('sha256').update(bytes).digest('hex');
});

after(async () => {
  if (fixtureDir) await rm(fixtureDir, { recursive: true, force: true });
});

function wordUnits(text, stepMs = 300) {
  const units = [];
  let time = 0;
  for (const match of text.matchAll(/\S+/g)) {
    const start = match.index;
    const end = start + match[0].length;
    units.push({ text: match[0], start, end, start_ms: time, end_ms: time + stepMs });
    time += stepMs;
  }
  return { units, duration_ms: Math.max(stepMs, time) };
}

function speechFixture(id, text, stepMs = 300) {
  const { units, duration_ms } = wordUnits(text, stepMs);
  const asset = {
    id,
    key: `key-${id}`,
    audio: dummyAudioPath,
    sha256: dummyAudioSha,
    format: 'mp3',
    duration_ms,
    transcript: { original: text, normalized: text },
    alignment: { form: 'original', granularity: 'word', text, units },
    provenance: {
      adapter: 'edge-tts',
      version: '1',
      provider: 'edge-tts',
      voice: 'en-US-AriaNeural',
      options: {},
      generated_at: '2026-01-01T00:00:00.000Z',
    },
  };
  const verified = new Map([[dummyAudioSha, duration_ms]]);
  return { asset, verified };
}

function baseStory(overrides = {}) {
  return {
    version: 1,
    deck: '/tmp/slides.md',
    voice: { provider: 'edge-tts', voice: 'en-US-AriaNeural' },
    media: [],
    narration: [],
    scenes: [],
    cues: [],
    annotations: [],
    ...overrides,
  };
}

test('resolveTiming schedules sequential speak, hold, and phrase-cued reveal', async () => {
  const { asset, verified } = speechFixture('n1', 'Hello world reveal now please', 300);
  const story = baseStory({
    narration: [{ id: 'n1', text: asset.transcript.original }],
    scenes: [{
      id: 's1',
      slide: 'intro',
      actions: [
        { id: 'say1', type: 'speak', segment: 'n1' },
        { id: 'hold1', type: 'hold', duration_ms: 500 },
      ],
    }],
    cues: [{
      id: 'cue1',
      at: { segment: 'n1', phrase: 'reveal now', boundary: 'start', offset_ms: 50 },
      action: { type: 'reveal', click: 1, duration_ms: 200 },
    }],
  });

  const schedule = await resolveTiming(story, { version: 1, assets: [asset] }, verified);
  assert.equal(schedule.duration_ms, asset.duration_ms + 500);

  const reveal = schedule.actions.find(a => a.id === 'cue1');
  assert.ok(reveal);
  // "reveal" is word index 2 -> start_ms = 600; + 50 offset = 650
  assert.equal(reveal.start_ms, 650);
  assert.equal(reveal.end_ms, 850);
  assert.equal(reveal.action.type, 'reveal');
  assert.equal(reveal.action.click, 1);
});

test('resolveTiming rejects missing phrase cues before recording', async () => {
  const { asset, verified } = speechFixture('n1', 'Hello world', 300);
  const story = baseStory({
    narration: [{ id: 'n1', text: 'Hello world' }],
    scenes: [{
      id: 's1',
      slide: 'intro',
      actions: [{ id: 'say1', type: 'speak', segment: 'n1' }],
    }],
    cues: [{
      id: 'cue-missing',
      at: { segment: 'n1', phrase: 'nonexistent phrase', boundary: 'start', offset_ms: 0 },
      action: { type: 'reveal', click: 1, duration_ms: 200 },
    }],
  });

  await assert.rejects(
    () => resolveTiming(story, { version: 1, assets: [asset] }, verified),
    error => error?.code === 'CUE_PHRASE_MISSING',
  );
});

test('resolveTiming resolves phrase-mode and word-following annotations', async () => {
  const { asset, verified } = speechFixture('n1', 'Focus on key metrics today', 300);
  const story = baseStory({
    narration: [{ id: 'n1', text: asset.transcript.original }],
    scenes: [{
      id: 's1',
      slide: 'intro',
      actions: [
        { id: 'say1', type: 'speak', segment: 'n1' },
        { id: 'hold1', type: 'hold', duration_ms: 500 },
      ],
    }],
    annotations: [
      {
        id: 'hl-phrase',
        scene: 's1',
        effect: 'highlight',
        target: { type: 'text', text: 'key metrics' },
        appearance: { color: '#ffeb3b', opacity: 0.4, padding: { x: 0.005, y: 0.005 } },
        follow: { segment: 'n1', phrase: 'key metrics', mode: 'phrase', linger_ms: 100 },
      },
      {
        id: 'hl-words',
        scene: 's1',
        effect: 'highlight',
        target: { type: 'text', text: 'key metrics' },
        appearance: { color: '#ffeb3b', opacity: 0.4, padding: { x: 0.005, y: 0.005 } },
        follow: { segment: 'n1', phrase: 'key metrics', mode: 'words' },
      },
    ],
  });

  const schedule = await resolveTiming(story, { version: 1, assets: [asset] }, verified);
  const phraseAnn = schedule.annotations.find(a => a.id === 'hl-phrase');
  assert.ok(phraseAnn);
  // "key" (600..900), "metrics" (900..1200) + 100ms linger
  assert.equal(phraseAnn.start_ms, 600);
  assert.equal(phraseAnn.end_ms, 1300);

  const wordAnns = schedule.annotations.filter(a => a.source_id === 'hl-words');
  assert.equal(wordAnns.length, 2);
  assert.equal(wordAnns[0].start_ms, 600);
  assert.equal(wordAnns[0].end_ms, 900);
  assert.equal(wordAnns[1].start_ms, 900);
  // Final word includes default 180 ms linger
  assert.equal(wordAnns[1].end_ms, 1380);
});

test('resolveTiming resolves stateful camera glides and rejects overlapping transitions', async () => {
  const { asset, verified } = speechFixture('n1', 'First focus alpha then beta', 500);
  const story = baseStory({
    narration: [{ id: 'n1', text: 'First focus alpha then beta' }],
    scenes: [{
      id: 's1',
      slide: 'intro',
      actions: [
        { id: 'c0', type: 'camera', target: { type: 'region', x: 0.1, y: 0.1, width: 0.3, height: 0.3 }, transition_ms: 0 },
        { id: 'say1', type: 'speak', segment: 'n1' },
      ],
    }],
    cues: [
      {
        id: 'c1',
        at: { segment: 'n1', phrase: 'alpha', boundary: 'start', offset_ms: 0 },
        action: { type: 'camera', target: { type: 'region', x: 0.5, y: 0.5, width: 0.3, height: 0.3 }, transition_ms: 400 },
      },
      {
        id: 'c2',
        at: { segment: 'n1', phrase: 'beta', boundary: 'start', offset_ms: 0 },
        action: { type: 'camera', target: { type: 'slide' }, transition_ms: 300 },
      },
    ],
  });

  const schedule = await resolveTiming(story, { version: 1, assets: [asset] }, verified);
  assert.equal(schedule.camera?.length, 3);
  assert.equal(schedule.camera[0].id, 'c0');
  assert.equal(schedule.camera[0].start_ms, 0);
  assert.equal(schedule.camera[0].end_ms, schedule.camera[1].start_ms);
  assert.equal(schedule.camera[1].id, 'c1');
  assert.equal(schedule.camera[1].end_ms, schedule.camera[2].start_ms);
  assert.equal(schedule.camera[2].id, 'c2');
  assert.equal(schedule.camera[2].target.type, 'slide');
  assert.equal(schedule.camera[2].end_ms, schedule.duration_ms);

  const overlapping = baseStory({
    narration: [{ id: 'n1', text: 'First focus alpha then beta' }],
    scenes: [{
      id: 's1',
      slide: 'intro',
      actions: [{ id: 'say1', type: 'speak', segment: 'n1' }],
    }],
    cues: [
      {
        id: 'c1',
        at: { segment: 'n1', phrase: 'alpha', boundary: 'start', offset_ms: 0 },
        action: { type: 'camera', target: { type: 'region', x: 0.1, y: 0.1, width: 0.3, height: 0.3 }, transition_ms: 1200 },
      },
      {
        id: 'c2',
        at: { segment: 'n1', phrase: 'beta', boundary: 'start', offset_ms: 0 },
        action: { type: 'camera', target: { type: 'region', x: 0.5, y: 0.5, width: 0.3, height: 0.3 }, transition_ms: 300 },
      },
    ],
  });

  await assert.rejects(
    () => resolveTiming(overlapping, { version: 1, assets: [asset] }, verified),
    error => error?.code === 'CAMERA_OVERLAP',
  );

  // Persistent camera spanning a reveal splits cleanly at the reveal boundary
  const withReveal = baseStory({
    narration: [{ id: 'n1', text: 'First focus alpha then beta' }],
    scenes: [{
      id: 's1',
      slide: 'intro',
      actions: [
        { id: 'c0', type: 'camera', target: { type: 'region', x: 0.1, y: 0.1, width: 0.3, height: 0.3 }, transition_ms: 0 },
        { id: 'say1', type: 'speak', segment: 'n1' },
      ],
    }],
    cues: [
      {
        id: 'r1',
        at: { segment: 'n1', phrase: 'alpha', boundary: 'start', offset_ms: 0 },
        action: { type: 'reveal', click: 1, duration_ms: 0 },
      },
    ],
  });
  const splitSchedule = await resolveTiming(withReveal, { version: 1, assets: [asset] }, verified);
  assert.equal(splitSchedule.camera?.length, 2);
  assert.equal(splitSchedule.camera[0].click, 0);
  assert.equal(splitSchedule.camera[0].end_ms, 1000);
  assert.equal(splitSchedule.camera[1].click, 1);
  assert.equal(splitSchedule.camera[1].start_ms, 1000);
  assert.equal(splitSchedule.camera[1].transition_ms, 0);
  assert.equal(splitSchedule.camera[1].end_ms, splitSchedule.duration_ms);
});

test('writeCaptions exports shifted WebVTT and SRT and enforces protectExisting', async () => {
  const { asset, verified } = speechFixture('n1', 'Hello world', 500);
  const story = baseStory({
    narration: [{ id: 'n1', text: 'Hello world' }],
    scenes: [{
      id: 's1',
      slide: 'intro',
      actions: [{ id: 'say1', type: 'speak', segment: 'n1' }],
    }],
  });
  const speech = { version: 1, assets: [asset] };
  const schedule = await resolveTiming(story, speech, verified);

  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-captions-test-'));
  try {
    const none = await writeCaptions(schedule, speech, 'none', join(dir, 'none'));
    assert.deepEqual(none, {});

    const base = join(dir, 'final');
    const written = await writeCaptions(schedule, speech, 'both', base, 250);
    assert.equal(written.vtt, `${base}.vtt`);
    assert.equal(written.srt, `${base}.srt`);

    const vtt = await readFile(written.vtt, 'utf8');
    const srt = await readFile(written.srt, 'utf8');
    assert.match(vtt, /^WEBVTT/);
    assert.match(vtt, /00:00:00\.250 --> 00:00:01\.250/);
    assert.match(vtt, /Hello world/);
    assert.match(srt, /00:00:00,250 --> 00:00:01,250/);

    await assert.rejects(
      () => writeCaptions(schedule, speech, 'vtt', base, 250, { protectExisting: true }),
      error => error?.code === 'OUTPUT_EXISTS',
    );

    const owned = {};
    const options = { protectExisting: true, owned, onPublished: async (path, hash) => { owned[path] = hash; } };
    const publish = () => writeCaptions(schedule, speech, 'both', join(dir, 'external'), 250, options);
    const external = await publish();
    assert.deepEqual(await publish(), external);
    await rm(external.srt);
    assert.deepEqual(await publish(), external);
    assert.equal(await readFile(external.srt, 'utf8'), srt);
    await writeFile(external.vtt, 'edited');
    await assert.rejects(publish, { code: 'OUTPUT_EXISTS' });
    assert.equal(await readFile(external.vtt, 'utf8'), 'edited');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const clipFixturePath = join(process.cwd(), 'tests/fixtures/slidev/public/clip.mp4');

async function distinctSpeechFixtures(entries) {
  const assets = [];
  const verified = new Map();
  for (const { id, text, stepMs } of entries) {
    const { units, duration_ms } = wordUnits(text, stepMs);
    const audioPath = join(fixtureDir, `${id}-${duration_ms}.mp3`);
    const bytes = Buffer.from(`synthetic-${id}-${duration_ms}`);
    await writeFile(audioPath, bytes);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    assets.push({
      id,
      key: `key-${id}`,
      audio: audioPath,
      sha256,
      format: 'mp3',
      duration_ms,
      transcript: { original: text, normalized: text },
      alignment: { form: 'original', granularity: 'word', text, units },
      provenance: {
        adapter: 'edge-tts',
        version: '1',
        provider: 'edge-tts',
        voice: 'en-US-AriaNeural',
        options: {},
        generated_at: '2026-01-01T00:00:00.000Z',
      },
    });
    verified.set(sha256, duration_ms);
  }
  return { speech: { version: 1, assets }, verified };
}

test('resolveTiming aligns video-anchored speak cues, phrase-to-frame sync, reveals, and annotations', async () => {
  // n1: 2 words * 300ms = 600ms; n2: 3 words * 300ms = 900ms ("deploy" starts at 300ms)
  const { speech, verified } = await distinctSpeechFixtures([
    { id: 'n1', text: 'Open panel', stepMs: 300 },
    { id: 'n2', text: 'Click deploy now', stepMs: 300 },
  ]);
  const story = baseStory({
    media: [{ id: 'demo', src: clipFixturePath }],
    narration: [
      { id: 'n1', text: 'Open panel' },
      { id: 'n2', text: 'Click deploy now' },
    ],
    scenes: [{
      id: 's1',
      slide: 'demo',
      actions: [{ id: 'play-demo', type: 'play', media: 'demo', audio: 'muted', volume: 0 }],
    }],
    cues: [
      { id: 'say1', at: { media: 'demo', time_ms: 0 }, action: { type: 'speak', segment: 'n1' } },
      // "deploy" (offset 300ms) lands on 1500ms -> speak starts at 1200ms
      { id: 'say2', at: { media: 'demo', time_ms: 1500 }, align: { phrase: 'deploy', boundary: 'start' }, action: { type: 'speak', segment: 'n2' } },
      { id: 'rev1', at: { media: 'demo', time_ms: 1500 }, action: { type: 'reveal', click: 1, duration_ms: 200 } },
    ],
    annotations: [{
      id: 'hl1',
      scene: 's1',
      effect: 'highlight',
      target: { type: 'region', x: 0.1, y: 0.1, width: 0.3, height: 0.2 },
      appearance: { color: '#ffeb3b', opacity: 0.4, padding: { x: 0.01, y: 0.01 } },
      at: { media: 'demo', time_ms: 1800 },
      duration_ms: 400,
    }],
  });

  const schedule = await resolveTiming(story, speech, verified);
  assert.equal(schedule.duration_ms, 3000);
  // No overrun -> single merged play action keeping original ID
  const plays = schedule.actions.filter(a => a.action.type === 'play');
  assert.equal(plays.length, 1);
  assert.equal(plays[0].id, 'play-demo');
  assert.equal(plays[0].start_ms, 0);
  assert.equal(plays[0].end_ms, 3000);

  const say1 = schedule.actions.find(a => a.id === 'say1');
  const say2 = schedule.actions.find(a => a.id === 'say2');
  const rev1 = schedule.actions.find(a => a.id === 'rev1');
  assert.equal(say1.start_ms, 0);
  assert.equal(say1.end_ms, 600);
  assert.equal(say2.start_ms, 1200);
  assert.equal(say2.end_ms, 2100);
  assert.equal(rev1.start_ms, 1500);
  assert.equal(schedule.annotations[0].start_ms, 1800);
  assert.equal(schedule.annotations[0].end_ms, 2200);
});

test('resolveTiming rejects beat overrun under continuous overflow', async () => {
  // n1 is 1500ms, beat 2 starts at 1000ms -> 500ms overrun
  const { speech, verified } = await distinctSpeechFixtures([
    { id: 'n1', text: 'One two three', stepMs: 500 },
    { id: 'n2', text: 'Next step', stepMs: 300 },
  ]);
  const story = baseStory({
    media: [{ id: 'demo', src: clipFixturePath }],
    narration: [
      { id: 'n1', text: 'One two three' },
      { id: 'n2', text: 'Next step' },
    ],
    scenes: [{
      id: 's1',
      slide: 'demo',
      actions: [{ id: 'play-demo', type: 'play', media: 'demo', audio: 'muted', volume: 0, overflow: 'continuous' }],
    }],
    cues: [
      { id: 'say1', at: { media: 'demo', time_ms: 0 }, action: { type: 'speak', segment: 'n1' } },
      { id: 'say2', at: { media: 'demo', time_ms: 1000 }, action: { type: 'speak', segment: 'n2' } },
    ],
  });

  await assert.rejects(
    () => resolveTiming(story, speech, verified),
    error => error?.code === 'MEDIA_BEAT_OVERRUN' && error.message.includes('500 ms'),
  );
});

test('resolveTiming inserts freeze holds and shifts subsequent beats under overflow freeze', async () => {
  // n1 is 1500ms at 0ms, n2 is 1200ms at 1000ms -> freezes 500ms at media 1000ms
  // Video 1000..3000ms plays 1500..3500ms; total duration = 3500ms
  const { speech, verified } = await distinctSpeechFixtures([
    { id: 'n1', text: 'One two three', stepMs: 500 },
    { id: 'n2', text: 'Next step now', stepMs: 400 },
  ]);
  const story = baseStory({
    media: [{ id: 'demo', src: clipFixturePath }],
    narration: [
      { id: 'n1', text: 'One two three' },
      { id: 'n2', text: 'Next step now' },
    ],
    scenes: [{
      id: 's1',
      slide: 'demo',
      actions: [{ id: 'play-demo', type: 'play', media: 'demo', audio: 'muted', volume: 0, overflow: 'freeze' }],
    }],
    cues: [
      { id: 'say1', at: { media: 'demo', time_ms: 0 }, action: { type: 'speak', segment: 'n1' } },
      { id: 'say2', at: { media: 'demo', time_ms: 1000 }, action: { type: 'speak', segment: 'n2' } },
      { id: 'rev2', at: { media: 'demo', time_ms: 1000 }, action: { type: 'reveal', click: 1, duration_ms: 200 } },
    ],
  });

  const schedule = await resolveTiming(story, speech, verified);
  assert.equal(schedule.duration_ms, 3500);
  const plays = schedule.actions.filter(a => a.action.type === 'play');
  assert.equal(plays.length, 2);
  assert.equal(plays[0].start_ms, 0);
  assert.equal(plays[0].end_ms, 1000);
  assert.equal(plays[0].action.trim_start_ms, 0);
  assert.equal(plays[0].action.trim_end_ms, 1000);
  // 500ms freeze gap from 1000..1500ms
  assert.equal(plays[1].start_ms, 1500);
  assert.equal(plays[1].end_ms, 3500);
  assert.equal(plays[1].action.trim_start_ms, 1000);
  assert.equal(plays[1].action.trim_end_ms, 3000);

  const say2 = schedule.actions.find(a => a.id === 'say2');
  const rev2 = schedule.actions.find(a => a.id === 'rev2');
  assert.equal(say2.start_ms, 1500);
  assert.equal(rev2.start_ms, 1500);
});

test('resolveTiming computes bounded playback rate under overflow fit_video and rejects out-of-bounds rate', async () => {
  // n1 is 1250ms at 0ms, n2 starts at 1000ms -> fitted rate = 1000 / 1250 = 0.8 (within [0.75, 1.3])
  const { speech, verified } = await distinctSpeechFixtures([
    { id: 'n1', text: 'One two three four five', stepMs: 250 },
    { id: 'n2', text: 'Done', stepMs: 400 },
  ]);
  const story = baseStory({
    media: [{ id: 'demo', src: clipFixturePath }],
    narration: [
      { id: 'n1', text: 'One two three four five' },
      { id: 'n2', text: 'Done' },
    ],
    scenes: [{
      id: 's1',
      slide: 'demo',
      actions: [{ id: 'play-demo', type: 'play', media: 'demo', audio: 'muted', volume: 0, overflow: 'fit_video', min_rate: 0.75, max_rate: 1.3 }],
    }],
    cues: [
      { id: 'say1', at: { media: 'demo', time_ms: 0 }, action: { type: 'speak', segment: 'n1' } },
      { id: 'say2', at: { media: 'demo', time_ms: 1000 }, action: { type: 'speak', segment: 'n2' } },
    ],
  });

  const schedule = await resolveTiming(story, speech, verified);
  const plays = schedule.actions.filter(a => a.action.type === 'play');
  assert.equal(plays.length, 2);
  assert.ok(Math.abs(plays[0].action.rate - 0.8) < 1e-6);
  assert.equal(plays[0].end_ms, 1250);
  assert.equal(plays[1].start_ms, 1250);
  assert.equal(plays[1].action.rate, 1);
  assert.equal(schedule.duration_ms, 3250);

  // Tighter min_rate: 0.9 should reject 0.8 with MEDIA_BEAT_RATE
  story.scenes[0].actions[0].min_rate = 0.9;
  await assert.rejects(
    () => resolveTiming(story, speech, verified),
    error => error?.code === 'MEDIA_BEAT_RATE',
  );
});

test('resolveTiming rejects fit_video overrun when aligned phrase lands on interval boundary', async () => {
  // "now" starts at 600ms (word 2 of 4, total 1200ms) aligned to clip end 3000ms -> 600ms tail overrun with 0ms post-anchor video
  const { speech, verified } = await distinctSpeechFixtures([
    { id: 'n1', text: 'Ship it now please', stepMs: 300 },
  ]);
  const story = baseStory({
    media: [{ id: 'demo', src: clipFixturePath }],
    narration: [{ id: 'n1', text: 'Ship it now please' }],
    scenes: [{
      id: 's1',
      slide: 'demo',
      actions: [{ id: 'play-demo', type: 'play', media: 'demo', audio: 'muted', volume: 0, overflow: 'fit_video', min_rate: 0.5, max_rate: 2 }],
    }],
    cues: [
      { id: 'say1', at: { media: 'demo', time_ms: 3000 }, align: { phrase: 'now', boundary: 'start' }, action: { type: 'speak', segment: 'n1' } },
    ],
  });

  await assert.rejects(
    () => resolveTiming(story, speech, verified),
    error => error?.code === 'MEDIA_BEAT_RATE' && error.message.includes('aligned phrase'),
  );
});

test('resolveTiming resolves mixed standalone MP4 bumpers with slide scenes and projects deck schedule cleanly', async () => {
  const { speech, verified } = await distinctSpeechFixtures([
    { id: 'n1', text: 'Main slide narration', stepMs: 400 },
  ]);
  const story = baseStory({
    media: [{ id: 'bumper', src: clipFixturePath }],
    narration: [{ id: 'n1', text: 'Main slide narration' }],
    scenes: [
      {
        id: 'intro-bumper',
        media: 'bumper',
        actions: [{ id: 'play-intro', type: 'play', media: 'bumper', audio: 'source', volume: 1, trim_start_ms: 0, trim_end_ms: 1000 }],
      },
      {
        id: 'main',
        slide: 'overview',
        actions: [{ id: 'say1', type: 'speak', segment: 'n1' }],
      },
      {
        id: 'outro-bumper',
        media: 'bumper',
        actions: [{ id: 'play-outro', type: 'play', media: 'bumper', audio: 'source', volume: 1, trim_start_ms: 0, trim_end_ms: 1000 }],
      },
    ],
  });

  const schedule = await resolveTiming(story, speech, verified);
  assert.equal(schedule.duration_ms, 3200);
  assert.equal(schedule.scenes?.length, 3);
  assert.deepEqual(schedule.scenes, [
    { id: 'intro-bumper', kind: 'media', media: 'bumper', start_ms: 0, end_ms: 1000 },
    { id: 'main', kind: 'slide', slide: 'overview', start_ms: 1000, end_ms: 2200 },
    { id: 'outro-bumper', kind: 'media', media: 'bumper', start_ms: 2200, end_ms: 3200 },
  ]);

  const projected = projectDeckSchedule(story, schedule);
  assert.ok(projected);
  assert.equal(projected.schedule.duration_ms, 1200);
  assert.equal(projected.windows.length, 1);
  assert.equal(projected.windows[0].full_start_ms, 1000);
  assert.equal(projected.windows[0].deck_start_ms, 0);
  assert.equal(projected.storyboard.media.length, 0);
});

test('assemble splices standalone MP4 scenes with source audio and region annotations directly in FFmpeg', async () => {
  const story = {
    version: 1,
    media: [{ id: 'bumper', src: clipFixturePath }],
    narration: [],
    scenes: [{
      id: 'intro',
      media: 'bumper',
      actions: [{ id: 'play-intro', type: 'play', media: 'bumper', audio: 'source', volume: 1, trim_start_ms: 0, trim_end_ms: 1000 }],
    }],
    cues: [],
    annotations: [{
      id: 'hl-bumper',
      scene: 'intro',
      effect: 'highlight',
      target: { type: 'region', x: 0.1, y: 0.1, width: 0.3, height: 0.2 },
      appearance: { color: '#ffeb3b', opacity: 0.4, padding: { x: 0.01, y: 0.01 } },
      at: { media: 'bumper', time_ms: 200 },
      duration_ms: 500,
    }],
  };
  const schedule = await resolveTiming(story, { version: 1, assets: [] });
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-standalone-asm-'));
  try {
    const outPath = join(dir, 'final.mp4');
    const mapping = { offset_ms: 0, rate: 1, trim_start_ms: 0, trim_end_ms: schedule.duration_ms };
    const visual = {
      version: 1,
      file: '',
      properties: { width: 640, height: 360, duration_ms: schedule.duration_ms, fps: 30, has_audio: false },
      events: [],
      origin: { method: 'opening_markers', uncertainty_ms: 0, mapping },
      timing: { version: 1, status: 'not_evaluated', target_ms: 100, uncertainty_ms: 0, mapping, checks: [], coverage: [], gaps: [] },
      provenance: { adapter: 'standalone-media', version: '1' },
    };
    let pending;
    const publish = options => assemble(schedule, { version: 1, assets: [] }, visual, join(dir, 'assembly'), outPath, {
      verify_timing: false,
      output: { width: 640, height: 360, fps: 30 },
      onPrepared: async record => { pending = record; },
      ...options,
    });
    const { report } = await publish();
    await assert.rejects(() => publish(), { code: 'OUTPUT_EXISTS' });
    assert.deepEqual((await publish({ pending })).report, JSON.parse(JSON.stringify(report)));
    assert.equal(report.watermark, false);
    const props = await probe(outPath);
    assert.equal(props.width, 640);
    assert.equal(props.height, 360);
    assert.equal(props.has_audio, true);
    assert.ok(Math.abs(props.duration_ms - 1000) <= 100);

    await writeFile(outPath, 'edited');
    await assert.rejects(() => publish({ pending }), { code: 'OUTPUT_EXISTS' });
    assert.equal(await readFile(outPath, 'utf8'), 'edited');

    const watermarkedPath = join(dir, 'final-watermarked.mp4');
    const { report: wmReport } = await assemble(schedule, { version: 1, assets: [] }, visual, join(dir, 'assembly-wm'), watermarkedPath, {
      verify_timing: false,
      output: { width: 640, height: 360, fps: 30 },
      watermark: true,
    });
    assert.equal(wmReport.watermark, true);
    const wmProps = await probe(watermarkedPath);
    assert.equal(wmProps.width, 640);
    assert.equal(wmProps.height, 360);
    assert.equal(wmProps.has_audio, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('resolveTiming rejects standalone media scenes whose source lacks a video stream', async () => {
  const audioOnlyPath = join(process.cwd(), 'tests/fixtures/slidev/fixtures/speech/6b446300ffc9a0a1eeb8c6f5a5c2f94dfd7d5cc997067da43ecc8c7a0e78d7f5.mp3');
  const story = {
    version: 1,
    media: [{ id: 'audio-only', src: audioOnlyPath }],
    narration: [],
    scenes: [{
      id: 'intro',
      media: 'audio-only',
      actions: [{ id: 'play-intro', type: 'play', media: 'audio-only', audio: 'source', volume: 1 }],
    }],
    cues: [],
    annotations: [],
  };
  await assert.rejects(
    () => resolveTiming(story, { version: 1, assets: [] }),
    error => error?.code === 'MEDIA_VIDEO_REQUIRED',
  );
});

test('projectDeckSchedule retains deck media played via phrase cue on media-anchored speak segment', async () => {
  const { speech, verified } = await distinctSpeechFixtures([
    { id: 'n1', text: 'Watch clip two now', stepMs: 300 },
  ]);
  const story = baseStory({
    media: [
      { id: 'bumper', src: clipFixturePath },
      { id: 'bg', src: clipFixturePath },
      { id: 'inset', src: clipFixturePath },
    ],
    narration: [{ id: 'n1', text: 'Watch clip two now' }],
    scenes: [
      {
        id: 'intro',
        media: 'bumper',
        actions: [{ id: 'play-intro', type: 'play', media: 'bumper', audio: 'muted', volume: 0, trim_start_ms: 0, trim_end_ms: 500 }],
      },
      {
        id: 'main',
        slide: 'overview',
        actions: [{ id: 'play-bg', type: 'play', media: 'bg', audio: 'muted', volume: 0, trim_start_ms: 0, trim_end_ms: 2500 }],
      },
    ],
    cues: [
      { id: 'say1', at: { media: 'bg', time_ms: 0 }, action: { type: 'speak', segment: 'n1' } },
      {
        id: 'play-inset',
        at: { segment: 'n1', phrase: 'clip', boundary: 'start', offset_ms: 0 },
        action: { type: 'play', media: 'inset', audio: 'muted', volume: 0, trim_start_ms: 0, trim_end_ms: 1000 },
      },
    ],
  });
  const schedule = await resolveTiming(story, speech, verified);
  const projected = projectDeckSchedule(story, schedule);
  assert.ok(projected);
  assert.deepEqual(projected.schedule.media.map(m => m.id).sort(), ['bg', 'inset']);
  assert.deepEqual(projected.storyboard.media.map(m => m.id).sort(), ['bg', 'inset']);
});

test('resolveTiming rejects cued play slices that overrun a standalone media scene', async () => {
  const story = {
    version: 1,
    media: [
      { id: 'bumper1', src: clipFixturePath },
      { id: 'bumper2', src: clipFixturePath },
    ],
    narration: [],
    scenes: [
      {
        id: 'intro',
        media: 'bumper1',
        actions: [{ id: 'play-intro', type: 'play', media: 'bumper1', audio: 'muted', volume: 0, trim_start_ms: 0, trim_end_ms: 1000 }],
      },
      {
        id: 'outro',
        media: 'bumper2',
        actions: [{ id: 'play-outro', type: 'play', media: 'bumper2', audio: 'muted', volume: 0, trim_start_ms: 0, trim_end_ms: 2000 }],
      },
    ],
    cues: [{
      id: 'extra-play',
      at: { media: 'bumper1', play: 'play-intro', time_ms: 1000 },
      action: { type: 'play', media: 'bumper1', audio: 'muted', volume: 0, trim_start_ms: 0, trim_end_ms: 500 },
    }],
    annotations: [],
  };
  await assert.rejects(
    () => resolveTiming(story, { version: 1, assets: [] }),
    error => error?.code === 'MEDIA_SCENE_RANGE',
  );
});

test('resolveTiming resolves MediaCue overlay boundaries and scenes[].branding.font overrides', async () => {
  const story = {
    version: 1,
    branding: { title: 'Demo', font: 'sans' },
    media: [{ id: 'bumper', src: clipFixturePath }],
    narration: [],
    scenes: [{
      id: 'intro',
      media: 'bumper',
      branding: { font: 'mono', title: 'Code View' },
      actions: [{ id: 'play-intro', type: 'play', media: 'bumper', audio: 'muted', volume: 0, trim_start_ms: 0, trim_end_ms: 1500 }],
    }],
    cues: [],
    annotations: [],
    overlays: [{
      id: 'badge',
      src: '/tmp/badge.png',
      scene: 'intro',
      box: { x: 0.7, y: 0.05, width: 0.2, height: 0.1 },
      opacity: 1,
      visible: [{
        start: { media: 'bumper', time_ms: 200 },
        end: { media: 'bumper', time_ms: 900, offset_ms: 100 },
      }],
    }],
  };
  const schedule = await resolveTiming(story, { version: 1, assets: [] });
  assert.equal(schedule.overlays?.length, 1);
  assert.equal(schedule.overlays[0].visible[0].start_ms, 200);
  assert.equal(schedule.overlays[0].visible[0].end_ms, 1000);
  assert.equal(schedule.branding?.scenes[0].font, 'mono');
});

test('ambient PCM repeats exactly and bells move with the resolved phrase', async () => {
  const { asset, verified } = speechFixture('voice', 'the moon appears');
  async function render(intro, seed = 73, accents = [{ cue: 'eclipse', sound: 'bell' }]) {
    const soundtrack = { procedural: { preset: 'ambient', seed, accents } };
    const story = baseStory({
      soundtrack,
      narration: [{ id: 'voice', text: asset.transcript.original }],
      scenes: [
        { id: 'first', slide: 'intro', actions: [{ id: 'wait', type: 'hold', duration_ms: intro }] },
        { id: 'second', slide: 'sky', actions: [{ id: 'say', type: 'speak', segment: 'voice' }] },
      ],
      cues: [{ id: 'eclipse', at: { segment: 'voice', phrase: 'moon', boundary: 'start', offset_ms: 0 },
        action: { type: 'reveal', click: 1, duration_ms: 100 } }],
    });
    const schedule = await resolveTiming(story, { version: 1, assets: [asset] }, verified);
    const music = await prepareSoundtrack(soundtrack, schedule, fixtureDir);
    const pcm = await readFile(music.args.at(-1));
    assert.equal(pcm.length, (intro + asset.duration_ms) * 48 * 8);
    return pcm;
  }
  const original = await render(400);
  assert.ok(original.equals(await render(400)));
  assert.ok(!original.equals(await render(400, 74)));
  for (const intro of [400, 950]) {
    const bells = intro === 400 ? original : await render(intro);
    const bed = await render(intro, 73, []);
    const onset = (intro + 300) * 48 * 8;
    assert.ok(bells.subarray(0, onset).equals(bed.subarray(0, onset)));
    assert.ok(!bells.subarray(onset, onset + 480).equals(bed.subarray(onset, onset + 480)));
  }
});
