import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test('the specification shows the first basic visual and links to a chapter with code', async () => {
  const spec = await readFile('scripts/pack-webvideo/SPEC.md', 'utf8');
  const example = JSON.parse(await readFile('examples/webvideo/webvideo.json', 'utf8'));
  const [, visual] = spec.match(/```json\n([\s\S]+?)\n```/);
  assert.deepEqual(JSON.parse(visual), example.visuals[0]);
  const [, id] = spec.match(/index\.html\?chapter=([^&]+)&panel=1&tab=code/);
  assert.ok(example.chapters.find(chapter => chapter.id === id)?.snippets.length);
});

test('WebVideo release gate ignores only the two package versions', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'webvideo-sync-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  const write = (path, text) => writeFile(join(cwd, path), text);
  const manifest = (name, version, type = 'module') => write('packages/' + name + '/package.json',
    JSON.stringify({ name, version, type }, null, 2) + '\n');
  for (const name of ['play', 'player']) {
    await mkdir(join(cwd, 'packages', name), { recursive: true });
    await manifest(name, '1.0.0');
  }
  await write('SPEC.md', 'original');
  git('add', '.');
  const base = git('write-tree');
  const gate = () => {
    git('add', '-A');
    return execFileSync(process.execPath, [resolve('scripts/pack-webvideo/changes.mjs'), base],
      { cwd, encoding: 'utf8' }).trim();
  };
  assert.equal(gate(), 'unchanged');
  await manifest('play', '1.2.0');
  await write('packages/player/package.json', '{"name":"player","type":"module","version":"1.2.0"}');
  assert.equal(gate(), 'unchanged');
  await manifest('play', '1.2.0', 'commonjs');
  assert.equal(gate(), 'changed');
  await manifest('play', '1.2.0');
  await write('SPEC.md', 'updated');
  assert.equal(gate(), 'changed');
  await rm(join(cwd, 'SPEC.md'));
  assert.equal(gate(), 'changed');
  await write('SPEC.md', 'original');
  await write('packages/player/player.js', 'export {}');
  assert.equal(gate(), 'changed');
});
