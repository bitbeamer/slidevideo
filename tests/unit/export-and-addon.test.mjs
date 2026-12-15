import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { resolvePlayTarget } from '../../dist/play-target.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(root, 'dist/cli.js');
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function runCli(args, envOverrides = {}) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, SLIDEVIDEO_NO_UPDATE_CHECK: '1', ...envOverrides },
  });
}

test('CLI build --format/--web option validation and removal of export command return structured envelopes', () => {
  const help = runCli(['--help', '--json']);
  assert.equal(help.status, 0);
  const hJson = JSON.parse(help.stdout);
  assert.match(hJson.help, /\|dev\|build\|play\|/);
  assert.match(hJson.help, /--format <web\|mp4\|web,mp4\|mp4,web>/);
  assert.match(hJson.help, /--web/);
  assert.doesNotMatch(hJson.help, /\|export\|/);

  const removedExport = runCli(['export', '--storyboard', 'a.yaml', '--json']);
  assert.equal(removedExport.status, 2);
  assert.equal(JSON.parse(removedExport.stdout).errors[0].code, 'COMMAND');

  const playWithStoryboard = runCli(['play', '--storyboard', 'a.yaml', '--json']);
  assert.equal(playWithStoryboard.status, 2);
  assert.equal(JSON.parse(playWithStoryboard.stdout).errors[0].code, 'OPTION');

  const playWithTts = runCli(['play', '--tts', '--json']);
  assert.equal(playWithTts.status, 2);
  assert.equal(JSON.parse(playWithTts.stdout).errors[0].code, 'OPTION');

  const devWithBothTargets = runCli(['dev', '.', '--storyboard', 'a.yaml', '--json']);
  assert.equal(devWithBothTargets.status, 2);
  assert.equal(JSON.parse(devWithBothTargets.stdout).errors[0].code, 'OPTION');

  const badFormat = runCli(['build', '--storyboard', 'a.yaml', '--format', 'pptx', '--json']);
  assert.equal(badFormat.status, 2);
  assert.equal(JSON.parse(badFormat.stdout).errors[0].code, 'OPTION');

  const conflictingWeb = runCli(['build', '--storyboard', 'a.yaml', '--web', '--format', 'mp4', '--json']);
  assert.equal(conflictingWeb.status, 2);
  assert.equal(JSON.parse(conflictingWeb.stdout).errors[0].code, 'OPTION');

  const combinedWithOutput = runCli(['build', '--storyboard', 'a.yaml', '--format', 'mp4,web', '--output', 'out.mp4', '--json']);
  assert.equal(combinedWithOutput.status, 2);
  assert.equal(JSON.parse(combinedWithOutput.stdout).errors[0].code, 'OPTION');

  const webWithMp4Flag = runCli(['build', '--storyboard', 'a.yaml', '--web', '--fps', '60', '--json']);
  assert.equal(webWithMp4Flag.status, 2);
  assert.equal(JSON.parse(webWithMp4Flag.stdout).errors[0].code, 'OPTION');

  const offlineWithoutWeb = runCli(['build', '--storyboard', 'a.yaml', '--mp4', '--offline', '--json']);
  assert.equal(offlineWithoutWeb.status, 2);
  assert.equal(JSON.parse(offlineWithoutWeb.stdout).errors[0].code, 'OPTION');

  const bothPositionalAndStoryboard = runCli(['build', '.', '--storyboard', 'a.yaml', '--json']);
  assert.equal(bothPositionalAndStoryboard.status, 2);
  assert.equal(JSON.parse(bothPositionalAndStoryboard.stdout).errors[0].code, 'OPTION');

  const webOnValidate = runCli(['validate', '--storyboard', 'a.yaml', '--web', '--json']);
  assert.equal(webOnValidate.status, 2);
  assert.equal(JSON.parse(webOnValidate.stdout).errors[0].code, 'OPTION');

  const missingStoryboard = runCli(['build', join(root, 'nonexistent-project-dir'), '--json']);
  assert.equal(missingStoryboard.status, 2);
  assert.equal(JSON.parse(missingStoryboard.stdout).errors[0].code, 'STORYBOARD_REQUIRED');
});

test('pack:addon builds a self-contained slidev-addon-slidevideo tarball without legacy standalone player files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-addon-pack-'));
  const outDir = join(dir, 'out');
  try {
    const stdout = execFileSync(
      npmBin,
      ['run', '--silent', 'pack:addon', '--', '0.0.1', outDir],
      { cwd: root, encoding: 'utf8' },
    );
    const report = JSON.parse(stdout);
    assert.equal(report.name, 'slidev-addon-slidevideo');
    assert.equal(report.version, '0.0.1');
    const paths = new Set(report.files.map(f => f.path));
    for (const required of [
      'LICENSE',
      'README.md',
      'geometry.ts',
      'global-top.vue',
      'package.json',
      'playback-entries.ts',
      'preview.ts',
      'runtime/annotation-paint.js',
      'runtime/branding-paint.js',
      'runtime/browser-stage.js',
      'runtime/contracts.js',
    ]) {
      assert.ok(paths.has(required), `Missing required addon file: ${required}`);
    }
    assert.equal(paths.has('PlayerBar.vue'), false, 'PlayerBar.vue must not be packaged');
    assert.equal(paths.has('standalone-player.ts'), false, 'standalone-player.ts must not be packaged');
    assert.equal(paths.has('LICENSE-TERMS.md'), false, 'LICENSE-TERMS.md must not be packaged');
    const savedReport = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf8'));
    assert.equal(savedReport.filename, 'slidev-addon-slidevideo-0.0.1.tgz');
    const addonManifest = JSON.parse(await readFile(join(root, 'addons/slidevideo/package.json'), 'utf8'));
    assert.equal(addonManifest.license, 'Apache-2.0');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('keyframe flow manifest validates against keyframe-flow.v1.json schema', async () => {
  const manifest = {
    version: 1,
    flow: 'demo-app',
    viewport: { width: 1920, height: 1080 },
    cursor_color: '#785cbe',
    frames: [
      { at_ms: 2000, src: 'flows/demo-app/frames/a.jpg', sha256: 'aaa', beat: 'login', click: 0 },
      { at_ms: 4200, src: 'flows/demo-app/frames/b.jpg', sha256: 'bbb', beat: 'login', click: 1 },
    ],
    cursor: [
      { at_ms: 3000, x: 0.2, y: 0.3, kind: 'move' },
      { at_ms: 4100, x: 0.6, y: 0.7, kind: 'click' },
    ],
    annotation_geometry: [],
  };

  const schema = JSON.parse(await readFile(join(root, 'schemas/keyframe-flow.v1.json'), 'utf8'));
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);
  assert.equal(validate(manifest), true, `Keyframe manifest schema failed: ${JSON.stringify(validate.errors)}`);
});

test('slidevideo build defaults to web and builds a unified static web bundle with Slidev compiled into deck/', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-web-build-test-'));
  const outDir = join(dir, 'web-out');
  try {
    const res = runCli([
      'build',
      join(root, 'tests/fixtures/slidev'),
      '--cache-dir', join(root, 'tests/fixtures/slidev/fixtures/speech'),
      '--output', outDir,
      '--json',
      '--quiet',
    ]);
    assert.equal(res.status, 0, `web build failed:\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
    const report = JSON.parse(res.stdout);
    assert.equal(report.version, 1);
    assert.equal(report.command, 'build');
    assert.equal(report.status, 'completed');
    assert.equal(report.format, 'web');
    assert.equal(report.output_dir, outDir);
    assert.equal(report.index, join(outDir, 'index.html'));
    assert.equal(report.embed_script, join(outDir, 'embed.js'));
    assert.equal(report.bundle, join(outDir, 'webvideo.json'));
    assert.match(report.embed.iframe, /<iframe/);
    assert.match(report.embed.iframe, /\?embed=1/);
    assert.match(report.embed.web_component, /<webvideo-player/);
    assert.match(report.embed.web_component, /embed\.js/);

    await access(join(outDir, 'index.html'));
    await access(join(outDir, '404.html'));
    await access(join(outDir, 'player.js'));
    await access(join(outDir, 'deck', 'index.html'));
    const embedJs = await readFile(join(outDir, 'embed.js'), 'utf8');
    assert.match(embedJs, /customElements\.define\('webvideo-player'/);
    assert.match(embedJs, /webvideo-embed-command/);
    assert.match(embedJs, /webvideo-embed-state/);

    const bundle = JSON.parse(await readFile(join(outDir, 'webvideo.json'), 'utf8'));
    const schema = JSON.parse(await readFile(join(root, 'schemas/legacy-export-bundle.v1.json'), 'utf8'));
    const ajv = new Ajv({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    assert.equal(validate(bundle), true, `Schema validation failed: ${JSON.stringify(validate.errors)}`);
    assert.equal(bundle.format, 'web');
    assert.ok(bundle.scenes.length > 0);
    assert.ok(bundle.scenes.every(scene => scene.kind === 'html-deck' && scene.adapter === 'slidev' && scene.src === 'deck/index.html'));
    assert.equal(bundle.captions.vtt, 'assets/captions.vtt');
    await access(join(outDir, bundle.captions.vtt));
    for (const cue of bundle.audio) {
      await access(join(outDir, cue.src));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('slidevideo build --format mp4,web produces both final.mp4 and run/web bundle in one command', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-combined-build-test-'));
  const runDir = join(dir, 'run-both');
  try {
    const fixture = join(root, 'tests/fixtures/slidev/fixtures/speech/b09025b2bab794210901df517a0faa3b77c9735740c6b72e60692dcce0eb594d.mp3');
    await writeFile(join(dir, 'intro.mp3'), await readFile(fixture));
    await writeFile(join(dir, 'slidevideo.yaml'), [
      'version: 1',
      'viewBox: { width: 1280, height: 800 }',
      'scenes:',
      '  - id: intro',
      '    title: Unified Build',
      '    card:',
      '      layout: title',
      '      title: Both Formats',
      '    actions:',
      '      - { id: say, type: speak, segment: recording }',
      'alignment: { provider: none }',
      'narration:',
      '  - id: recording',
      '    audio: ./intro.mp3',
      '    text: The demonstration is complete. Measured timing keeps the picture and sound together.',
    ].join('\n'), 'utf8');

    const res = runCli([
      'build',
      dir,
      '--format', 'mp4,web',
      '--run', runDir,
      '--width', '640',
      '--height', '400',
      '--fps', '15',
      '--no-cache',
      '--json',
      '--quiet',
    ]);
    assert.equal(res.status, 0, `combined build failed:\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
    const report = JSON.parse(res.stdout);
    assert.equal(report.status, 'completed');
    assert.deepEqual(report.formats, ['mp4', 'web']);
    assert.equal(report.web.audio_cues, 1);
    assert.equal(report.artifacts.video, join(runDir, 'final.mp4'));
    assert.equal(report.artifacts.web_dir, join(runDir, 'web'));
    assert.equal(report.artifacts.web_bundle, join(runDir, 'web', 'webvideo.json'));
    await access(report.artifacts.video);
    assert.deepEqual(JSON.parse(await readFile(report.artifacts.web_bundle, 'utf8')).viewport, { width: 1280, height: 800 });
    await access(report.artifacts.web_index);

    const playTarget = resolvePlayTarget(runDir);
    assert.equal(playTarget.kind, 'bundle');
    assert.equal(playTarget.rootDir, join(runDir, 'web'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('slidevideo build --format mp4,web --no-cache --resume reuses retained run speech without invoking TTS', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-combined-resume-test-'));
  const runDir = join(dir, 'run-resumed');
  const storyPath = join(dir, 'slidevideo.yaml');
  try {
    await writeFile(storyPath, [
      'version: 1',
      'voice:',
      '  provider: edge-tts',
      '  voice: en-US-AriaNeural',
      'narration:',
      '  - id: conclusion',
      '    text: "The demonstration is complete. Measured timing keeps the picture and sound together."',
      'scenes:',
      '  - id: outro',
      '    title: Outro Card',
      '    card:',
      '      layout: title',
      '      title: Resumed Combined Build',
      '    actions:',
      '      - { id: speak-outro, type: speak, segment: conclusion }',
    ].join('\n'), 'utf8');

    const ttsRes = runCli([
      'tts',
      '--storyboard', storyPath,
      '--run', runDir,
      '--cache-dir', join(root, 'tests/fixtures/slidev/fixtures/speech'),
      '--json',
      '--quiet',
    ]);
    assert.equal(ttsRes.status, 0, `tts stage failed:\nstdout: ${ttsRes.stdout}\nstderr: ${ttsRes.stderr}`);

    const buildRes = runCli(
      [
        'build',
        dir,
        '--format', 'mp4,web',
        '--run', runDir,
        '--resume',
        '--no-cache',
        '--width', '640',
        '--height', '360',
        '--fps', '15',
        '--json',
        '--quiet',
      ],
      { SLIDEVIDEO_PYTHON: '/nonexistent/slidevideo-python' },
    );
    assert.equal(buildRes.status, 0, `resumed combined build failed:\nstdout: ${buildRes.stdout}\nstderr: ${buildRes.stderr}`);
    const report = JSON.parse(buildRes.stdout);
    assert.deepEqual(report.formats, ['mp4', 'web']);
    assert.equal(report.web.audio_cues, 1);
    await access(report.artifacts.video);
    await access(report.artifacts.web_bundle);

    // Resuming again without --width/--height keeps the logical web stage independent of the recorded resolution
    const secondResumeRes = runCli(
      [
        'build',
        dir,
        '--format', 'mp4,web',
        '--run', runDir,
        '--resume',
        '--no-cache',
        '--json',
        '--quiet',
      ],
      { SLIDEVIDEO_PYTHON: '/nonexistent/slidevideo-python' },
    );
    assert.equal(secondResumeRes.status, 0, `second resumed combined build failed:\nstdout: ${secondResumeRes.stdout}\nstderr: ${secondResumeRes.stderr}`);
    const secondReport = JSON.parse(secondResumeRes.stdout);
    const secondBundle = JSON.parse(await readFile(secondReport.artifacts.web_bundle, 'utf8'));
    assert.deepEqual(secondBundle.viewport, { width: 1920, height: 1080 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
