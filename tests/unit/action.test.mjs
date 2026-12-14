import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import YAML from 'yaml';

import {
  detectChangedStoryboards,
  extractStoryboardReferences,
  findStoryboards,
  getChangedFiles,
  resolveTargetStoryboards,
} from '../../action/lib/discover.mjs';
import {
  COMMENT_MARKER,
  computeSceneDiff,
  extractSceneIdsFromYaml,
  extractScenesFromSchedule,
  formatDelta,
  formatDuration,
  readBaseStoryboardYaml,
  renderMarkdownReport,
} from '../../action/lib/diff.mjs';
import { upsertPrComment } from '../../action/lib/pr-comment.mjs';
import { runAction } from '../../action/lib/main.mjs';

test('action/action.yml is a composite action exposing required publish outputs without Docker', async () => {
  const raw = await readFile(resolve('action/action.yml'), 'utf8');
  const parsed = YAML.parse(raw);

  assert.equal(parsed.runs?.using, 'composite');
  assert.doesNotMatch(raw, /docker:\/\//i);

  for (const requiredOutput of ['web_dir', 'webvideo_json', 'mp4_path', 'vtt_path', 'srt_path', 'run_dir', 'report_json', 'changed_storyboards', 'status']) {
    assert.ok(parsed.outputs?.[requiredOutput], `missing output ${requiredOutput}`);
  }
  for (const requiredInput of ['mode', 'storyboard', 'pr-draft', 'cache-speech', 'cache-tools', 'elevenlabs-api-key', 'comment-on-pr']) {
    assert.ok(parsed.inputs?.[requiredInput], `missing input ${requiredInput}`);
  }
});

test('discover finds storyboards and detects changed storyboards from deck and asset edits', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-action-discover-'));
  try {
    await mkdir(join(dir, 'docs/intro'), { recursive: true });
    await mkdir(join(dir, 'docs/billing'), { recursive: true });
    await mkdir(join(dir, 'shared/diagrams'), { recursive: true });
    await mkdir(join(dir, 'runs/old'), { recursive: true });
    await mkdir(join(dir, 'node_modules/pkg'), { recursive: true });

    await writeFile(
      join(dir, 'docs/intro/slidevideo.yaml'),
      'version: 1\ndeck: slides.md\nscenes:\n  - id: arch\n    diagram: ../../shared/diagrams/arch.excalidraw\n',
    );
    await writeFile(
      join(dir, 'docs/billing/slidevideo.yaml'),
      'version: 1\ndeck: slides.md\nbranding:\n  logo: https://example.com/logo.png\n',
    );
    // Ignored directories should not be discovered.
    await writeFile(join(dir, 'runs/old/slidevideo.yaml'), 'version: 1\n');
    await writeFile(join(dir, 'node_modules/pkg/slidevideo.yaml'), 'version: 1\n');

    const found = await findStoryboards(dir);
    assert.deepEqual(found, ['docs/billing/slidevideo.yaml', 'docs/intro/slidevideo.yaml']);

    const refs = extractStoryboardReferences(await readFile(join(dir, 'docs/intro/slidevideo.yaml'), 'utf8'));
    assert.deepEqual(refs.sort(), ['../../shared/diagrams/arch.excalidraw', 'slides.md']);

    // Editing a shared diagram triggers only the storyboard referencing it.
    const byDiagram = await detectChangedStoryboards({
      rootDir: dir,
      changedFiles: ['shared/diagrams/arch.excalidraw', 'README.md'],
    });
    assert.deepEqual(byDiagram, ['docs/intro/slidevideo.yaml']);

    // Editing a deck inside a storyboard directory triggers that storyboard.
    const byDeck = await detectChangedStoryboards({
      rootDir: dir,
      changedFiles: ['docs/billing/slides.md'],
    });
    assert.deepEqual(byDeck, ['docs/billing/slidevideo.yaml']);

    // Unrelated edits return empty list.
    const none = await detectChangedStoryboards({
      rootDir: dir,
      changedFiles: ['src/unrelated.ts'],
    });
    assert.deepEqual(none, []);

    // Explicit storyboard input overrides PR discovery.
    const explicit = await resolveTargetStoryboards({
      rootDir: dir,
      storyboardInput: 'docs/billing/slidevideo.yaml, docs/intro/slidevideo.yaml',
      eventName: 'pull_request',
      changedFiles: [],
    });
    assert.deepEqual(explicit, ['docs/billing/slidevideo.yaml', 'docs/intro/slidevideo.yaml']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('diff computes scene duration deltas against baseline and renders sticky PR markdown', () => {
  assert.equal(formatDuration(12_340), '12.3s');
  assert.equal(formatDuration(75_000), '1m 15.0s');
  assert.equal(formatDelta(2500), '+2.5s');
  assert.equal(formatDelta(-1200), '-1.2s');
  assert.equal(formatDelta(10), '0.0s');

  const schedule = {
    version: 1,
    duration_ms: 15_000,
    scenes: [
      { id: 'intro', kind: 'slide', start_ms: 0, end_ms: 5000 },
      { id: 'demo', kind: 'flow', start_ms: 5000, end_ms: 12000 },
      { id: 'outro', kind: 'card', start_ms: 12000, end_ms: 15000 },
    ],
  };
  const currentScenes = extractScenesFromSchedule(schedule);
  const baseline = {
    version: 1,
    duration_ms: 12_000,
    scenes: [
      { id: 'intro', kind: 'slide', duration_ms: 5000 },
      { id: 'demo', kind: 'flow', duration_ms: 5000 },
      { id: 'legacy', kind: 'slide', duration_ms: 2000 },
    ],
  };

  const diff = computeSceneDiff({
    currentScenes,
    currentDurationMs: schedule.duration_ms,
    baseline,
  });

  assert.equal(diff.has_baseline, true);
  assert.equal(diff.duration_delta_ms, 3000);
  assert.equal(diff.changed_scenes, 3); // demo changed, outro added, legacy removed
  assert.deepEqual(
    diff.scenes.map((s) => [s.id, s.status, s.delta_ms]),
    [
      ['intro', 'unchanged', 0],
      ['demo', 'changed', 2000],
      ['outro', 'added', 3000],
      ['legacy', 'removed', -2000],
    ],
  );

  const md = renderMarkdownReport({
    entries: [
      {
        storyboard: 'docs/slidevideo.yaml',
        mode: 'build',
        status: 'completed',
        timing_status: 'accepted',
        viewport: { width: 1280, height: 720 },
        draft: true,
        diff,
      },
    ],
    mode: 'build',
    runUrl: 'https://github.com/org/repo/actions/runs/42',
    artifactName: 'slidevideo-output',
    prDraft: true,
  });

  assert.ok(md.startsWith(COMMENT_MARKER));
  assert.match(md, /Passed \(timing verified\)/);
  assert.match(md, /1280x720 \(draft\)/);
  assert.match(md, /\+3\.0s/);
  assert.match(md, /3 \/ 4/);
  assert.match(md, /Scene breakdown for <code>docs\/slidevideo\.yaml<\/code>/);
});

test('upsertPrComment creates a new sticky comment and updates an existing one', async () => {
  const calls = [];
  const createFetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body });
    if (init.method === 'GET') {
      return { ok: true, status: 200, json: async () => [{ id: 1, body: 'unrelated comment' }] };
    }
    return { ok: true, status: 201, json: async () => ({ id: 99, html_url: 'https://github.com/o/r/pull/1#issuecomment-99' }) };
  };

  const created = await upsertPrComment({
    repo: 'o/r',
    prNumber: 1,
    token: 'test-token',
    body: `${COMMENT_MARKER}\nhello`,
    fetchImpl: createFetch,
  });
  assert.equal(created.action, 'created');
  assert.equal(created.id, 99);
  assert.equal(calls[1].method, 'POST');

  const updateCalls = [];
  const updateFetch = async (url, init) => {
    updateCalls.push({ url, method: init.method });
    if (init.method === 'GET') {
      return { ok: true, status: 200, json: async () => [{ id: 42, body: `${COMMENT_MARKER}\nold` }] };
    }
    return { ok: true, status: 200, json: async () => ({ id: 42, html_url: 'https://github.com/o/r/pull/1#issuecomment-42' }) };
  };

  const updated = await upsertPrComment({
    repo: 'o/r',
    prNumber: 1,
    token: 'test-token',
    body: `${COMMENT_MARKER}\nnew`,
    fetchImpl: updateFetch,
  });
  assert.equal(updated.action, 'updated');
  assert.equal(updated.id, 42);
  assert.equal(updateCalls[1].method, 'PATCH');
  assert.match(updateCalls[1].url, /\/issues\/comments\/42$/);
});

test('runAction orchestrates validate + build, applies 720p PR draft, stages artifacts, and writes outputs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-action-e2e-'));
  try {
    await writeFile(join(dir, 'slidevideo.yaml'), 'version: 1\ndeck: slides.md\n', 'utf8');

    // Fake slidevideo CLI script implementing --json contracts for validate and build.
    const fakeBin = join(dir, 'fake-slidevideo.mjs');
    await writeFile(
      fakeBin,
      `#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name) => {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
};

if (cmd === 'validate') {
  console.log(JSON.stringify({ version: 1, command: 'validate', status: 'completed', warnings: [] }));
  process.exit(0);
}

if (cmd === 'build') {
  const runDir = resolve(flag('--run') || 'runs/ci');
  const timingDir = join(runDir, 'timing');
  mkdirSync(timingDir, { recursive: true });
  const schedulePath = join(timingDir, 'schedule.json');
  const mp4Path = join(runDir, 'final.mp4');
  const vttPath = join(runDir, 'final.vtt');
  const srtPath = join(runDir, 'final.srt');
  writeFileSync(schedulePath, JSON.stringify({
    version: 1,
    duration_ms: 8500,
    scenes: [
      { id: 'intro', kind: 'slide', start_ms: 0, end_ms: 4000 },
      { id: 'outro', kind: 'card', start_ms: 4000, end_ms: 8500 },
    ],
  }));
  writeFileSync(mp4Path, 'FAKE_MP4');
  writeFileSync(vttPath, 'WEBVTT\\n');
  writeFileSync(srtPath, '1\\n00:00:00,000 --> 00:00:04,000\\nHello\\n');
  console.log(JSON.stringify({
    version: 1,
    command: 'build',
    status: 'completed',
    run_dir: runDir,
    timing_status: 'not_evaluated',
    warnings: [],
    artifacts: {
      video: mp4Path,
      captions_vtt: vttPath,
      captions_srt: srtPath,
      schedule: schedulePath,
    },
    received_width: flag('--width'),
    received_height: flag('--height'),
  }));
  process.exit(0);
}
process.exit(1);
`,
      'utf8',
    );
    await chmod(fakeBin, 0o755);

    const outputFile = join(dir, 'github_output.txt');
    const summaryFile = join(dir, 'github_summary.md');
    const artifactDir = join(dir, 'staged-artifact');
    const baselineDir = join(dir, '.slidevideo/ci-baseline');
    await writeFile(outputFile, '', 'utf8');
    await writeFile(summaryFile, '', 'utf8');

    const result = await runAction({
      ...process.env,
      ACTION_WORKING_DIRECTORY: dir,
      ACTION_MODE: 'build',
      ACTION_FORMAT: 'mp4',
      ACTION_STORYBOARD: 'slidevideo.yaml',
      ACTION_PR_DRAFT: 'true',
      ACTION_RUN_DIR: 'runs/ci',
      ACTION_ARTIFACT_DIR: artifactDir,
      ACTION_ARTIFACT_NAME: 'slidevideo-preview',
      ACTION_BASELINE_DIR: baselineDir,
      ACTION_COMMENT_ON_PR: 'false',
      ACTION_SLIDEVIDEO_BIN: fakeBin,
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_OUTPUT: outputFile,
      GITHUB_STEP_SUMMARY: summaryFile,
    });

    assert.equal(result.status, 'completed');
    assert.equal(result.report.storyboards.length, 1);
    assert.deepEqual(result.report.storyboards[0].viewport, { width: 1280, height: 720 });
    assert.equal(result.report.storyboards[0].draft, true);

    const outputsText = await readFile(outputFile, 'utf8');
    assert.match(outputsText, /^mp4_path=runs\/ci\/final\.mp4$/m);
    assert.match(outputsText, /^vtt_path=runs\/ci\/final\.vtt$/m);
    assert.match(outputsText, /^srt_path=runs\/ci\/final\.srt$/m);
    assert.match(outputsText, /^run_dir=runs\/ci$/m);
    assert.match(outputsText, /^report_json=runs\/ci\/report\.json$/m);
    assert.match(outputsText, /^status=completed$/m);

    // Staged artifacts contain MP4, captions, and report.json.
    assert.equal(await readFile(join(artifactDir, 'final.mp4'), 'utf8'), 'FAKE_MP4');
    assert.match(await readFile(join(artifactDir, 'report.json'), 'utf8'), /"duration_ms": 4000/);

    const summaryText = await readFile(summaryFile, 'utf8');
    assert.match(summaryText, /1280x720 \(draft\)/);
    assert.match(summaryText, /8\.5s/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('extractSceneIdsFromYaml extracts only scene-level IDs and ignores nested action IDs', () => {
  const indentedYaml = `version: 1
deck: slides.md
scenes:
  - id: opening
    slide: intro
    actions:
      - id: say-greeting
        type: speak
        segment: s1
      - id: closing-pause
        type: hold
        duration_ms: 500
  - slide: demo
    id: walkthrough
    actions:
      - id: reveal-1
        type: reveal
        click: 1
narration:
  - id: s1
    text: Hello
`;
  assert.deepEqual(extractSceneIdsFromYaml(indentedYaml), ['opening', 'walkthrough']);

  const zeroIndentYaml = `version: 1
scenes:
- id: first
  actions:
    - id: nested-act
- slide: s2
  id: second
`;
  assert.deepEqual(extractSceneIdsFromYaml(zeroIndentYaml), ['first', 'second']);
});

test('git change detection and base storyboard lookup work when working-directory is a subdirectory', async () => {
  const repoDir = await mkdtemp(join(tmpdir(), 'sv-action-git-subdir-'));
  const git = (args) =>
    execFileSync('git', args, {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();

  try {
    git(['init', '-b', 'main']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'Test User']);

    const deckDir = join(repoDir, 'deck');
    await mkdir(deckDir, { recursive: true });
    await writeFile(join(deckDir, 'slides.md'), '# Slide 1\n', 'utf8');
    await writeFile(
      join(deckDir, 'slidevideo.yaml'),
      'version: 1\ndeck: slides.md\nscenes:\n  - id: intro\n    slide: s1\n',
      'utf8',
    );
    git(['add', '.']);
    git(['commit', '-m', 'initial']);
    const baseSha = git(['rev-parse', 'HEAD']);

    await writeFile(
      join(deckDir, 'slidevideo.yaml'),
      'version: 1\ndeck: slides.md\nscenes:\n  - id: intro\n    slide: s1\n  - id: demo\n    slide: s2\n',
      'utf8',
    );
    git(['add', '.']);
    git(['commit', '-m', 'add demo scene']);

    const changed = getChangedFiles(deckDir, baseSha);
    assert.deepEqual(changed, ['slidevideo.yaml']);

    const detected = await detectChangedStoryboards({ rootDir: deckDir, baseRef: baseSha });
    assert.deepEqual(detected, ['slidevideo.yaml']);

    const baseYaml = readBaseStoryboardYaml(deckDir, baseSha, 'slidevideo.yaml');
    assert.ok(baseYaml);
    assert.deepEqual(extractSceneIdsFromYaml(baseYaml), ['intro']);
  } finally {
    await rm(repoDir, { recursive: true, force: true });
  }
});

test('root-level storyboard detects nested assets referenced by its deck', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-action-root-assets-'));
  try {
    await mkdir(join(dir, 'assets'), { recursive: true });
    await mkdir(join(dir, 'diagrams'), { recursive: true });
    await writeFile(join(dir, 'slidevideo.yaml'), 'version: 1\ndeck: slides.md\n', 'utf8');
    await writeFile(
      join(dir, 'slides.md'),
      '# Intro\n\n![Chart](./assets/chart.png)\n\n<slidevideo-diagram src="./diagrams/flow.mmd" />\n',
      'utf8',
    );

    const byImage = await detectChangedStoryboards({
      rootDir: dir,
      changedFiles: ['assets/chart.png'],
    });
    assert.deepEqual(byImage, ['slidevideo.yaml']);

    const byDiagram = await detectChangedStoryboards({
      rootDir: dir,
      changedFiles: ['diagrams/flow.mmd'],
    });
    assert.deepEqual(byDiagram, ['slidevideo.yaml']);

    const unrelated = await detectChangedStoryboards({
      rootDir: dir,
      changedFiles: ['src/app.ts'],
    });
    assert.deepEqual(unrelated, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('runAction emits GITHUB_WORKSPACE-relative publish paths when working-directory is a subdirectory', async () => {
  const wsDir = await mkdtemp(join(tmpdir(), 'sv-action-ws-subdir-'));
  try {
    const deckDir = join(wsDir, 'deck');
    await mkdir(deckDir, { recursive: true });
    await writeFile(join(deckDir, 'slidevideo.yaml'), 'version: 1\ndeck: slides.md\n', 'utf8');

    const fakeBin = join(wsDir, 'fake-slidevideo.mjs');
    await writeFile(
      fakeBin,
      `#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const args = process.argv.slice(2);
const flag = (name) => {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
};
if (args[0] === 'validate') {
  console.log(JSON.stringify({ version: 1, command: 'validate', status: 'completed', warnings: [] }));
  process.exit(0);
}
if (args[0] === 'build') {
  const runDir = resolve(flag('--run'));
  mkdirSync(join(runDir, 'timing'), { recursive: true });
  const schedulePath = join(runDir, 'timing', 'schedule.json');
  const mp4Path = join(runDir, 'final.mp4');
  const vttPath = join(runDir, 'final.vtt');
  const srtPath = join(runDir, 'final.srt');
  writeFileSync(schedulePath, JSON.stringify({ version: 1, duration_ms: 4000, scenes: [{ id: 's1', kind: 'slide', start_ms: 0, end_ms: 4000 }] }));
  writeFileSync(mp4Path, 'MP4_BYTES');
  writeFileSync(vttPath, 'WEBVTT\\n');
  writeFileSync(srtPath, '1\\n');
  console.log(JSON.stringify({
    version: 1,
    command: 'build',
    status: 'completed',
    run_dir: runDir,
    timing_status: 'not_evaluated',
    warnings: [],
    artifacts: { video: mp4Path, captions_vtt: vttPath, captions_srt: srtPath, schedule: schedulePath },
  }));
  process.exit(0);
}
process.exit(1);
`,
      'utf8',
    );
    await chmod(fakeBin, 0o755);

    const outputFile = join(wsDir, 'github_output.txt');
    const artifactDir = join(wsDir, 'staged');
    await writeFile(outputFile, '', 'utf8');

    const result = await runAction({
      ...process.env,
      GITHUB_WORKSPACE: wsDir,
      ACTION_WORKING_DIRECTORY: 'deck',
      ACTION_MODE: 'build',
      ACTION_FORMAT: 'mp4',
      ACTION_STORYBOARD: 'slidevideo.yaml',
      ACTION_RUN_DIR: 'runs/ci',
      ACTION_ARTIFACT_DIR: artifactDir,
      ACTION_COMMENT_ON_PR: 'false',
      ACTION_SLIDEVIDEO_BIN: fakeBin,
      GITHUB_EVENT_NAME: 'push',
      GITHUB_OUTPUT: outputFile,
    });

    assert.equal(result.status, 'completed');
    const outputsText = await readFile(outputFile, 'utf8');
    assert.match(outputsText, /^mp4_path=deck\/runs\/ci\/final\.mp4$/m);
    assert.match(outputsText, /^vtt_path=deck\/runs\/ci\/final\.vtt$/m);
    assert.match(outputsText, /^srt_path=deck\/runs\/ci\/final\.srt$/m);
    assert.match(outputsText, /^run_dir=deck\/runs\/ci$/m);
    assert.match(outputsText, /^report_json=deck\/runs\/ci\/report\.json$/m);
    assert.equal(await readFile(join(artifactDir, 'final.mp4'), 'utf8'), 'MP4_BYTES');
  } finally {
    await rm(wsDir, { recursive: true, force: true });
  }
});

test('runAction with format: web stages the produced web bundle directory for artifact upload', async () => {
  const wsDir = await mkdtemp(join(tmpdir(), 'sv-action-web-stage-'));
  try {
    await writeFile(join(wsDir, 'slidevideo.yaml'), 'version: 1\nmedia: []\nscenes: []\n', 'utf8');
    const fakeBin = join(wsDir, 'fake-slidevideo.mjs');
    await writeFile(
      fakeBin,
      `#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const args = process.argv.slice(2);
const flag = (name) => {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
};
if (args[0] === 'setup') {
  writeFileSync('setup.json', JSON.stringify(args));
  process.exit(0);
}
if (args[0] === 'validate') {
  console.log(JSON.stringify({ version: 1, command: 'validate', status: 'completed', warnings: [] }));
  process.exit(0);
}
if (args[0] === 'build' && args.includes('--web')) {
  const runDir = resolve(flag('--run'));
  const webDir = join(runDir, 'web');
  mkdirSync(webDir, { recursive: true });
  writeFileSync(join(webDir, 'index.html'), '<!doctype html>');
  writeFileSync(join(webDir, 'webvideo.json'), '{"version":1}');
  console.log(JSON.stringify({
    version: 1,
    command: 'build',
    status: 'completed',
    format: 'web',
    output_dir: webDir,
    bundle: join(webDir, 'webvideo.json'),
    index: join(webDir, 'index.html'),
    warnings: [],
  }));
  process.exit(0);
}
process.exit(1);
`,
      'utf8',
    );
    await chmod(fakeBin, 0o755);

    const outputFile = join(wsDir, 'github_output.txt');
    const artifactDir = join(wsDir, 'staged-web');
    await writeFile(outputFile, '', 'utf8');

    const env = {
      ACTION_PROVIDER: 'edge-tts',
      ...process.env,
      GITHUB_WORKSPACE: wsDir,
      ACTION_MODE: 'build',
      ACTION_STORYBOARD: 'slidevideo.yaml',
      ACTION_RUN_DIR: 'runs/ci',
      ACTION_ARTIFACT_DIR: artifactDir,
      ACTION_COMMENT_ON_PR: 'false',
      ACTION_SLIDEVIDEO_BIN: fakeBin,
      GITHUB_EVENT_NAME: 'push',
      GITHUB_OUTPUT: outputFile,
    };

    const result = await runAction(env);
    const setupArgs = async () => JSON.parse(await readFile(join(wsDir, 'setup.json'), 'utf8'));
    assert.equal((await setupArgs()).includes('--media'), false);
    assert.equal(result.status, 'completed');
    const outputsText = await readFile(outputFile, 'utf8');
    assert.match(outputsText, /^web_dir=runs\/ci\/web$/m);
    assert.match(outputsText, /^webvideo_json=runs\/ci\/web\/webvideo\.json$/m);
    assert.equal(await readFile(join(artifactDir, 'web', 'index.html'), 'utf8'), '<!doctype html>');
    assert.equal(await readFile(join(artifactDir, 'web', 'webvideo.json'), 'utf8'), '{"version":1}');
    for (const field of ['media: [{ id: clip, src: ./demo.mp4 }]', 'soundtrack: { procedural: { preset: ambient } }']) {
      await writeFile(join(wsDir, 'slidevideo.yaml'), 'version: 1\n' + field + '\nscenes: []\n');
      await runAction(env);
      const args = await setupArgs();
      assert.ok(args.includes('--media'));
      assert.ok(!args.includes('--mp4'));
    }
  } finally {
    await rm(wsDir, { recursive: true, force: true });
  }
});
