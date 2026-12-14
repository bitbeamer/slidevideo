import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(root, 'dist/cli.js');
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function runCli(args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, SLIDEVIDEO_NO_UPDATE_CHECK: '1' },
  });
}

test('CLI --version --json, --help --json, and skill --json return valid envelopes', () => {
  const version = runCli(['--version', '--json']);
  assert.equal(version.status, 0);
  const vJson = JSON.parse(version.stdout);
  assert.equal(vJson.version, 1);
  assert.match(vJson.package_version, /^\d+\.\d+\.\d+/);

  const help = runCli(['--help', '--json']);
  assert.equal(help.status, 0);
  const hJson = JSON.parse(help.stdout);
  assert.equal(hJson.version, 1);
  assert.match(hJson.help, /\binit\b/);
  assert.match(hJson.help, /\binspect\b/);
  assert.match(hJson.help, /--watermark/);
  assert.match(hJson.help, /--quality <standard\|high>/);

  const skill = runCli(['skill', '--json']);
  assert.equal(skill.status, 0);
  const sJson = JSON.parse(skill.stdout);
  assert.equal(sJson.command, 'skill');
  assert.ok(sJson.document.includes('slidevideo.yaml'));
});

test('CLI rejects invalid option combinations with structured JSON errors', () => {
  const cases = [
    ['build', '--quality', 'ultra', '--json'],
    ['build', '--web', '--quality', 'high', '--json'],
    ['record', '--quality', 'standard', '--json'],
    ['init', '--deck', '', '--json'],
    ['build', '--storyboard', 'a.yaml', '--cache-dir', 'c', '--no-cache', '--json'],
    ['validate', '--storyboard', 'a.yaml', '--width', '1280', '--json'],
    ['validate', '--storyboard', 'a.yaml', '--watermark', '--json'],
    ['inspect', '--deck', 'a.md', '--storyboard', 'a.yaml', '--json'],
  ];

  for (const args of cases) {
    const res = runCli(args);
    assert.equal(res.status, 2, `Expected exit 2 for ${args.join(' ')}`);
    const payload = JSON.parse(res.stdout);
    assert.equal(payload.status, 'failed');
    assert.equal(payload.errors[0].code, 'OPTION');
  }
});

test('CLI init scaffolds the starter project and validates cleanly in an empty folder', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-cli-starter-'));
  try {
    const initRes = runCli(['init', '--output', dir, '--json']);
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);
    const initPayload = JSON.parse(initRes.stdout);
    assert.equal(initPayload.status, 'completed');
    assert.equal(initPayload.starter, true);
    assert.equal(initPayload.deck, join(dir, 'slides.md'));
    assert.equal(initPayload.output, join(dir, 'slidevideo.yaml'));

    const valRes = runCli(['validate', '--storyboard', initPayload.output, '--json']);
    assert.equal(valRes.status, 0, valRes.stderr || valRes.stdout);
    const valPayload = JSON.parse(valRes.stdout);
    assert.equal(valPayload.status, 'completed');

    // Non-JSON starter init targeting another directory prints cd before npm install
    const textDir = join(dir, 'nested-starter');
    const textRes = runCli(['init', '--output', textDir]);
    assert.equal(textRes.status, 0, textRes.stderr || textRes.stdout);
    const cdIdx = textRes.stdout.indexOf(`cd ${JSON.stringify(textDir)}`);
    const npmIdx = textRes.stdout.indexOf('npm install -D @slidev/cli @slidev/theme-default');
    assert.ok(cdIdx >= 0 && npmIdx > cdIdx, `Expected cd before npm install in:\n${textRes.stdout}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('CLI setup --manual --json returns structured readiness report', () => {
  const res = runCli(['setup', '--manual', '--json']);
  assert.ok(res.status === 0 || res.status === 3, `Unexpected exit code ${res.status}`);
  const payload = JSON.parse(res.stdout);
  assert.equal(payload.version, 1);
  assert.deepEqual(payload.shared_checks, []);
  for (const flag of ['--mp4', '--media']) {
    const scoped = runCli(['setup', '--manual', flag, '--json']);
    assert.deepEqual(JSON.parse(scoped.stdout).shared_checks.map(check => check.name), ['ffmpeg', 'ffprobe']);
  }
  assert.ok(payload.presentations?.slidev);
  assert.ok(payload.providers?.['edge-tts']);
});

test('pack:cli builds a complete tarball with all required runtime assets', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-pack-test-'));
  const outDir = join(dir, 'out');
  try {
    const stdout = execFileSync(
      npmBin,
      ['run', '--silent', 'pack:cli', '--', '0.0.1', outDir],
      { cwd: root, encoding: 'utf8' },
    );
    const report = JSON.parse(stdout);
    assert.equal(report.name, '@slidevideo/cli');
    assert.equal(report.version, '0.0.1');
    const paths = new Set(report.files.map(f => f.path));
    for (const required of [
      'LICENSE',
      'dist/cli.js',
      'dist/init.js',
      'dist/adapters/gemini.js',
      'schemas/storyboard.v1.json',
      'skills/slidevideo/SKILL.md',
      'addons/slidevideo/global-top.vue',
      'tools/edge-tts/edge-tts.py',
      'tools/powerpoint/powerpoint.ps1',
      'starter/slides.md',
      'starter/slidevideo.yaml',
      'README.md',
      'package.json',
    ]) {
      assert.ok(paths.has(required), `Missing required packaged file: ${required}`);
    }
    assert.equal(paths.has('LICENSE-TERMS.md'), false, 'LICENSE-TERMS.md must not be packaged');
    assert.equal(paths.has('dist/revoked-keys.json'), false, 'dist/revoked-keys.json must not be packaged');
    const savedReport = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf8'));
    assert.equal(savedReport.filename, 'slidevideo-cli-0.0.1.tgz');
    const rootManifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
    assert.equal(rootManifest.license, 'Apache-2.0');
    for (const excluded of ['@slidev/cli', '@slidev/theme-default', 'vue']) {
      assert.equal(rootManifest.dependencies[excluded], undefined, `${excluded} should not be a required CLI dependency`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
