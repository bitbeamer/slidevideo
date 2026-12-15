import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Ajv } from 'ajv';
import {
  classifySnippetKind,
  extractHtmlResources,
  extractMarkdownResources,
  isSafeLinkUrl,
  mergeSceneResources,
  stripShellPrompts,
} from '../../dist/resource-extract.js';
import { buildPlayerChapters, buildTranscriptBlocks } from '../../dist/captions.js';
import { validateStoryboard } from '../../dist/storyboard.js';
import { buildWebBundle } from '../../dist/export-bundle.js';
import { buildEmbedScript } from '../../dist/web-export-assets.js';

test('extractMarkdownResources extracts safe links, terminal commands with prompt stripping, and code blocks', () => {
  const md = [
    '# Setup',
    'Read the [User Manual](https://slidevideo.dev/guide.html) and ignore ![logo](./logo.png).',
    'Unsafe links like [xss](javascript:alert(1)) and [hash](#section) are dropped.',
    '<a href="https://github.com/bitbeamer/slidevideo"><span>GitHub Repo</span></a>',
    '',
    '```sh',
    '# install globally',
    '$ npm install --global @slidevideo/cli',
    '$ slidevideo setup',
    '```',
    '',
    '```yaml',
    'version: 1',
    'scenes: []',
    '```',
  ].join('\n');

  const res = extractMarkdownResources(md);
  assert.deepEqual(res.links, [
    { label: 'GitHub Repo', url: 'https://github.com/bitbeamer/slidevideo' },
    { label: 'User Manual', url: 'https://slidevideo.dev/guide.html' },
  ]);
  assert.equal(res.snippets?.length, 2);
  assert.equal(res.snippets[0].kind, 'terminal');
  assert.equal(res.snippets[0].language, 'sh');
  assert.equal(
    res.snippets[0].copy_text,
    '# install globally\nnpm install --global @slidevideo/cli\nslidevideo setup',
  );
  assert.equal(res.snippets[1].kind, 'code');
  assert.equal(res.snippets[1].language, 'yaml');
  assert.equal(res.snippets[1].copy_text, undefined);
});

test('extractHtmlResources parses Reveal.js anchors and pre/code blocks safely', () => {
  const html = `
    <p><a href="https://slidevideo.dev">Docs</a> and <a href="data:text/html,bad">Bad</a></p>
    <pre><code class="language-bash">$ npx @slidevideo/cli play .</code></pre>
    <pre><code class="language-js"><span class="hljs-keyword">const</span> entity = &quot;&amp;lt;&quot;;</code></pre>
  `;
  const res = extractHtmlResources(html);
  assert.deepEqual(res.links, [{ label: 'Docs', url: 'https://slidevideo.dev' }]);
  assert.equal(res.snippets?.length, 2);
  assert.equal(res.snippets[0].kind, 'terminal');
  assert.equal(res.snippets[0].copy_text, 'npx @slidevideo/cli play .');
  assert.equal(res.snippets[1].kind, 'code');
  assert.equal(res.snippets[1].code, 'const entity = "&lt;";');
  assert.equal(isSafeLinkUrl('mailto:hello@slidevideo.dev'), true);
  assert.equal(isSafeLinkUrl('javascript:void(0)'), false);
  assert.equal(classifySnippetKind('powershell'), 'terminal');
  assert.equal(stripShellPrompts('PS> slidevideo init'), 'slidevideo init');
});

test('buildTranscriptBlocks and buildPlayerChapters preserve word timings and merge slide + authored resources', () => {
  const story = {
    version: 1,
    deck: '/tmp/slides.md',
    media: [],
    narration: [{ id: 'n1', text: 'Hello SlideVideo world' }],
    scenes: [
      {
        id: 'intro',
        title: 'Quickstart',
        slide: 'welcome',
        resources: {
          links: [{ label: 'Extra Docs', url: 'https://slidevideo.dev/llms.txt' }],
          snippets: [{ label: 'Run CLI', language: 'sh', code: '$ slidevideo play' }],
        },
        actions: [{ id: 's1', type: 'speak', segment: 'n1' }],
      },
    ],
    cues: [],
    annotations: [],
  };
  const schedule = {
    version: 1,
    duration_ms: 1500,
    scenes: [{ id: 'intro', kind: 'slide', slide: 'welcome', title: 'Quickstart', start_ms: 0, end_ms: 1500 }],
    actions: [
      { id: 'intro:slide', scene: 'intro', start_ms: 0, end_ms: 0, action: { id: 'intro:slide', type: 'slide', target: 'welcome', duration_ms: 0 } },
      { id: 's1', scene: 'intro', start_ms: 200, end_ms: 1400, action: { id: 's1', type: 'speak', segment: 'n1' } },
    ],
    media: [],
    annotations: [],
  };
  const speechAssets = [
    {
      id: 'n1',
      duration_ms: 1200,
      transcript: { original: 'Hello SlideVideo world', normalized: 'Hello SlideVideo world' },
      alignment: {
        form: 'original',
        granularity: 'word',
        text: 'Hello SlideVideo world',
        units: [
          { text: 'Hello', start: 0, end: 5, start_ms: 0, end_ms: 300 },
          { text: 'SlideVideo', start: 6, end: 16, start_ms: 350, end_ms: 800 },
          { text: 'world', start: 17, end: 22, start_ms: 850, end_ms: 1200 },
        ],
      },
    },
  ];
  const inspection = {
    slides: [
      {
        id: 'welcome',
        index: 1,
        clicks: 0,
        resources: {
          links: [{ label: 'Home', url: 'https://slidevideo.dev' }],
        },
      },
    ],
    media_ids: [],
    files: [],
    capabilities: [],
  };

  const blocks = buildTranscriptBlocks(schedule, speechAssets, 0, new Set(['n1']));
  const introBlocks = blocks.get('intro');
  assert.equal(introBlocks?.length, 1);
  assert.equal(introBlocks[0].approximate, true);
  assert.deepEqual(introBlocks[0].words, [
    { text: 'Hello', start_ms: 200, end_ms: 500 },
    { text: 'SlideVideo', start_ms: 550, end_ms: 1000 },
    { text: 'world', start_ms: 1050, end_ms: 1400 },
  ]);

  const chapters = buildPlayerChapters(story, schedule, speechAssets, { inspection });
  assert.equal(chapters.length, 1);
  assert.equal(chapters[0].title, 'Quickstart');
  assert.equal(chapters[0].links.length, 2);
  assert.equal(chapters[0].snippets.length, 1);
  assert.equal(chapters[0].snippets[0].copy_text, 'slidevideo play');

  const merged = mergeSceneResources([{ links: [{ label: 'A', url: 'https://a.example' }] }], { links: [{ label: 'A dup', url: 'https://a.example' }] });
  assert.equal(merged.links.length, 1);
});

test('validateStoryboard rejects unsafe scenes[].resources link URLs', () => {
  assert.throws(
    () => validateStoryboard({
      version: 1,
      scenes: [{
        id: 'c1',
        card: { layout: 'title', title: 'Hello' },
        resources: { links: [{ label: 'Bad', url: 'javascript:alert(1)' }] },
        actions: [{ id: 'h1', type: 'hold', duration_ms: 1000 }],
      }],
    }, '/tmp/story.yaml'),
    error => error?.code === 'SCENE_RESOURCE_URL',
  );
});

test('buildWebBundle writes schema-valid chapters, copies companion-ui.js, and exposes embed attributes/events', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-companion-export-'));
  try {
    const storyPath = join(dir, 'slidevideo.yaml');
    const outDir = join(dir, 'dist-web');
    await writeFile(storyPath, [
      'version: 1',
      'scenes:',
      '  - id: opening',
      '    title: Opening Card',
      '    card:',
      '      layout: title',
      '      title: SlideVideo Companion',
      '    resources:',
      '      links:',
      '        - { label: "SlideVideo Docs", url: "https://slidevideo.dev/guide.html" }',
      '      snippets:',
      '        - { label: "Install", language: "sh", code: "$ npm i -g @slidevideo/cli" }',
      '    actions:',
      '      - { id: h1, type: hold, duration_ms: 1500 }',
    ].join('\n'), 'utf8');

    const result = await buildWebBundle({ storyboard: storyPath, output: outDir, cache: false });
    assert.equal(result.status, 'completed');

    const bundle = JSON.parse(await readFile(result.bundle, 'utf8'));
    const schema = JSON.parse(await readFile(resolve(process.cwd(), 'schemas/legacy-export-bundle.v1.json'), 'utf8'));
    const validate = new Ajv({ allErrors: true }).compile(schema);
    assert.equal(validate(bundle), true, JSON.stringify(validate.errors));
    assert.equal(bundle.chapters.length, 1);
    assert.equal(bundle.chapters[0].title, 'Opening Card');
    const page = await readFile(join(outDir, 'index.html'), 'utf8');
    assert.ok(page.includes('<title>SlideVideo Companion</title>'));
    assert.equal(bundle.chapters[0].links[0].url, 'https://slidevideo.dev/guide.html');
    assert.equal(bundle.chapters[0].snippets[0].copy_text, 'npm i -g @slidevideo/cli');

    const companionRuntime = await readFile(join(outDir, 'runtime', 'companion-ui.js'), 'utf8');
    assert.match(companionRuntime, /createCompanionPanel/);
    assert.match(companionRuntime, /createSegmentedScrubber/);

    const embedJs = buildEmbedScript({ width: 1920, height: 1080 });
    assert.match(embedJs, /'controls'/);
    assert.match(embedJs, /'background'/);
    assert.match(embedJs, /'loop'/);
    assert.match(embedJs, /'panel'/);
    assert.match(embedJs, /'tab'/);
    assert.match(embedJs, /'scene'/);
    assert.match(embedJs, /webvideo-embed-event/);
    for (const event of ['ready', 'state', 'ended', 'error']) assert.ok(embedJs.includes('webvideo:' + event));
    for (const event of ['chapter', 'copy', 'link']) assert.ok(embedJs.includes("data.event === '" + event + "'"));
    assert.equal(schema.$id, 'https://slidevideo.dev/schemas/legacy-export-bundle.v1.json');
    const webvideoSchema = JSON.parse(await readFile('schemas/webvideo.v1.json', 'utf8'));
    assert.equal(webvideoSchema.$id, 'https://webvideo.dev/schemas/webvideo.v1.json');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildPlayerChapters partitions transcript blocks across intra-scene slide fallback chapters', () => {
  const story = {
    version: 1,
    deck: 'slides.md',
    media: [],
    narration: [
      { id: 'n1', text: 'First slide intro.' },
      { id: 'n2', text: 'Second slide walkthrough.' },
    ],
    scenes: [
      { id: 'demo', slide: 'intro', actions: [] },
    ],
    cues: [],
    annotations: [],
    overlays: [],
  };
  const schedule = {
    schema_version: '1',
    duration_ms: 2500,
    actions: [
      { id: 'demo:slide', scene: 'demo', start_ms: 0, end_ms: 0, action: { id: 'demo:slide', type: 'slide', target: 'intro', duration_ms: 0 } },
      { id: 's1', scene: 'demo', start_ms: 0, end_ms: 900, action: { id: 's1', type: 'speak', segment: 'n1' } },
      { id: 'goto2', scene: 'demo', start_ms: 1000, end_ms: 1000, action: { id: 'goto2', type: 'slide', target: 'walkthrough', duration_ms: 0 } },
      { id: 's2', scene: 'demo', start_ms: 1100, end_ms: 2000, action: { id: 's2', type: 'speak', segment: 'n2' } },
      { id: 'goto3', scene: 'demo', start_ms: 2000, end_ms: 2000, action: { id: 'goto3', type: 'slide', target: 'walkthrough', duration_ms: 0 } },
    ],
    audio: [
      { id: 's1', kind: 'narration', segment: 'n1', start_ms: 0, end_ms: 900, gain: 1 },
      { id: 's2', kind: 'narration', segment: 'n2', start_ms: 1100, end_ms: 2000, gain: 1 },
    ],
    annotations: [],
    overlays: [],
  };
  const speech = [
    { id: 'n1', transcript: { original: 'First slide intro.', normalized: 'First slide intro.' }, duration_ms: 900 },
    { id: 'n2', transcript: { original: 'Second slide walkthrough.', normalized: 'Second slide walkthrough.' }, duration_ms: 900 },
  ];
  const chapters = buildPlayerChapters(story, schedule, speech);
  assert.equal(chapters.length, 3);
  assert.equal(chapters[0].id, 'demo');
  assert.equal(chapters[0].transcript.length, 1);
  assert.equal(chapters[0].transcript[0].text, 'First slide intro.');
  assert.equal(chapters[1].id, 'demo · walkthrough');
  assert.equal(chapters[1].transcript.length, 1);
  assert.equal(chapters[1].transcript[0].text, 'Second slide walkthrough.');
  assert.equal(chapters[2].id, 'demo · walkthrough (2)');
  assert.equal(new Set(chapters.map(c => c.id)).size, 3);
});
