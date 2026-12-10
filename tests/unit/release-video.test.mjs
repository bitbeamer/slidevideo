import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import YAML from 'yaml';

import {
  DEFAULT_ELEVENLABS_VOICE,
  buildReleaseDeck,
  buildReleaseStoryboard,
  extractChangelogEntry,
  generateReleaseScript,
  registerReleaseVideo,
} from '../../scripts/release/release-video.mjs';
import { validateStoryboard } from '../../dist/storyboard.js';

test('extractChangelogEntry extracts the requested version section and rejects missing versions', () => {
  const changelog = `# SlideVideo changelog

## Unreleased

- Pending item.

## 0.13.0, 2026-12-09

- First highlight.
- Second highlight.

## 0.12.4

- Older change.
`;

  const entry = extractChangelogEntry(changelog, '0.13.0');
  assert.equal(entry.version, '0.13.0');
  assert.equal(entry.date, '2026-12-09');
  assert.match(entry.body, /First highlight/);
  assert.doesNotMatch(entry.body, /Older change/);

  assert.throws(() => extractChangelogEntry(changelog, '9.9.9'), /no release entry/);
});

test('generateReleaseScript calls OpenAI API and buildReleaseStoryboard passes validateStoryboard', async () => {
  let capturedRequest;
  const fakeFetch = async (url, init) => {
    capturedRequest = { url, headers: init.headers, body: JSON.parse(init.body) };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: 'SlideVideo 0.13.0',
                subtitle: 'CI video builds and instant starter projects',
                intro_narration: 'SlideVideo 0.13.0 is here with automated CI previews and a zero-config starter project.',
                highlights: [
                  {
                    badge: 'GitHub Action',
                    title: 'Automated PR video previews',
                    summary: 'Build 720p drafts and post scene diffs on every pull request',
                    bullets: ['Auto-detect changed storyboards on PRs', 'Post sticky scene-diff comments'],
                    example_title: '.github/workflows/video.yml',
                    example_badge: 'YAML',
                    example_lang: 'yaml',
                    example_code: '- uses: bitbeamer/slidevideo/action@main\n  with:\n    pr-draft: "true"',
                    narration: 'Our new official GitHub Action detects changed storyboards in pull requests and posts a scene diff preview comment automatically.',
                  },
                  {
                    badge: 'Quick Start',
                    title: 'Zero-flag starter scaffolding',
                    summary: 'Run slidevideo init in any empty folder',
                    bullets: ['Scaffolds slides.md and slidevideo.yaml', 'Zero external assets or API keys'],
                    example_title: 'terminal',
                    example_badge: 'CLI',
                    example_lang: 'sh',
                    example_code: '$ slidevideo init\n$ slidevideo build --storyboard slidevideo.yaml',
                    narration: 'Running slidevideo init in an empty folder now scaffolds a complete starter deck and storyboard ready to build in under a minute.',
                  },
                ],
                outro_title: 'Upgrade to SlideVideo 0.13.0',
                outro_subtitle: 'npm install --global @slidevideo/cli@0.13.0',
                outro_narration: 'Upgrade today with npm install global at slidevideo slash cli and read the full changelog at slidevideo dot io.',
              }),
            },
          },
        ],
      }),
    };
  };

  const script = await generateReleaseScript({
    version: '0.13.0',
    notes: '- Ship GitHub Action.\n- Bundle starter project.',
    apiKey: 'sk-test-key',
    fetchImpl: fakeFetch,
  });

  assert.equal(capturedRequest.url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal(capturedRequest.headers.Authorization, 'Bearer sk-test-key');
  assert.equal(capturedRequest.body.model, 'gemini-3.5-flash-lite');
  assert.equal(script.highlights.length, 2);

  await assert.rejects(
    () =>
      generateReleaseScript({
        version: '0.13.0',
        notes: '- Item',
        apiKey: 'sk-test-key',
        fetchImpl: async () => ({
          ok: false,
          status: 429,
          text: async () =>
            JSON.stringify({
              error: {
                type: 'insufficient_quota',
                code: 'insufficient_quota',
                message: 'You exceeded your current quota.',
              },
            }),
        }),
      }),
    /LLM API request failed \(429\): insufficient_quota — insufficient_quota — You exceeded your current quota\./,
  );

  await assert.rejects(
    () =>
      generateReleaseScript({
        version: '0.13.0',
        notes: '- Item',
        apiKey: 'sk-test-key',
        fetchImpl: async () => ({
          ok: false,
          status: 502,
          text: async () => 'Bad Gateway',
        }),
      }),
    /LLM API request failed \(502\): Bad Gateway/,
  );

  const deck = buildReleaseDeck(script, { version: '0.13.0' });
  assert.match(deck, /slidev-theme-slidevideo/);
  assert.match(deck, /<MonitorWindow id="example-1"/);
  assert.match(deck, /<SvCard id="card-1"/);
  assert.match(deck, /layout: closing/);

  const storyboard = buildReleaseStoryboard(script, { version: '0.13.0' });
  assert.deepEqual(storyboard.voice, {
    provider: 'elevenlabs',
    voice: DEFAULT_ELEVENLABS_VOICE,
  });
  assert.equal(storyboard.deck, './slides.md');
  assert.equal(storyboard.scenes.length, 4); // intro + 2 highlights + outro
  assert.equal(storyboard.narration.length, 4);
  assert.equal(storyboard.annotations.length, 2); // spotlight on #example-1 and #example-2

  // Must pass the canonical SlideVideo storyboard validator!
  const yamlText = YAML.stringify(storyboard, { lineWidth: 100 });
  const validated = validateStoryboard(YAML.parse(yamlText), resolve('slidevideo.yaml'));
  assert.equal(validated.scenes.length, 4);
  assert.equal(validated.annotations.length, 2);
});

test('registerReleaseVideo creates and updates website/release-videos.json', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-release-video-manifest-'));
  const manifestPath = join(dir, 'release-videos.json');
  try {
    await registerReleaseVideo(manifestPath, {
      version: '0.13.0',
      mp4: '/media/releases/slidevideo-0.13.0.mp4',
      vtt: '/media/releases/slidevideo-0.13.0.vtt',
      poster: '/media/releases/slidevideo-0.13.0-poster.jpg',
    });
    await registerReleaseVideo(manifestPath, {
      version: '0.13.1',
      mp4: '/media/releases/slidevideo-0.13.1.mp4',
      vtt: '/media/releases/slidevideo-0.13.1.vtt',
      poster: '/media/releases/slidevideo-0.13.1-poster.jpg',
    });

    const saved = JSON.parse(await readFile(manifestPath, 'utf8'));
    assert.equal(saved.version, 1);
    assert.equal(saved.videos['0.13.0'].mp4, '/media/releases/slidevideo-0.13.0.mp4');
    assert.equal(saved.videos['0.13.1'].vtt, '/media/releases/slidevideo-0.13.1.vtt');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('publish-npm.yml, release-video.yml, and deploy-website.yml wire checkbox, manual backfill, and reusable deploy', async () => {
  const publishYaml = YAML.parse(await readFile(resolve('.github/workflows/publish-npm.yml'), 'utf8'));
  const releaseVideoYaml = YAML.parse(await readFile(resolve('.github/workflows/release-video.yml'), 'utf8'));
  const deployYaml = YAML.parse(await readFile(resolve('.github/workflows/deploy-website.yml'), 'utf8'));

  const checkbox = publishYaml.on?.workflow_dispatch?.inputs?.publish_video_and_website;
  assert.equal(checkbox?.type, 'boolean');
  assert.equal(checkbox?.default, true);
  assert.equal(checkbox?.description, 'Also publish release video and website');

  assert.equal(publishYaml.jobs?.['release-video']?.uses, './.github/workflows/release-video.yml');
  assert.deepEqual(publishYaml.jobs['release-video'].needs, ['bump', 'prepare', 'publish', 'record']);
  assert.equal(publishYaml.jobs['release-video'].permissions?.['id-token'], 'write');
  assert.equal(publishYaml.jobs?.['deploy-website']?.uses, './.github/workflows/deploy-website.yml');
  assert.equal(publishYaml.jobs['deploy-website'].permissions?.['id-token'], 'write');

  assert.ok('workflow_dispatch' in (releaseVideoYaml.on ?? {}));
  assert.ok('workflow_call' in (releaseVideoYaml.on ?? {}));
  assert.equal(releaseVideoYaml.on.workflow_dispatch.inputs.version.required, true);
  assert.equal(releaseVideoYaml.on.workflow_dispatch.inputs.deploy_website.default, true);

  assert.ok('workflow_call' in (deployYaml.on ?? {}));
});
