import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import Ajv from 'ajv';
import { rolldown } from 'rolldown';
import { buildEmbedScript, buildFlowWebPlayerHtml, buildFlowWebPlayerScript, playerRuntimeFiles } from '../../dist/web-export-assets.js';

const { version } = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
assert.match(version, /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/, 'Expected a stable release version');
const [destination = 'artifacts/webvideo', extra] = process.argv.slice(2);
assert(!extra, 'Usage: npm run pack:webvideo -- <new-output-directory>');
const output = resolve(destination);
const sync = join(output, 'sync');
const example = join(sync, 'examples/basic');
const repository = 'git+https://github.com/webvideo-dev/webvideo.git';
const work = await mkdtemp(join(tmpdir(), 'webvideo-pack-'));

async function bundle(input, platform) {
  const build = await rolldown({
    input,
    platform,
    // Keep temporary directory names out of the generated module comments.
    cwd: platform === 'browser' ? work : process.cwd(),
    onwarn(warning) { throw new Error(warning.message); },
  });
  try {
    const { output: chunks } = await build.generate({ format: 'esm' });
    assert.equal(chunks.length, 1);
    const [chunk] = chunks;
    assert.equal(chunk.type, 'chunk');
    assert(chunk.imports.every(name => platform === 'node' && isBuiltin(name)));
    assert.equal(chunk.dynamicImports.length, 0);
    if (platform === 'node') assert.ok(chunk.code.startsWith('#!/usr/bin/env node'));
    assert(!chunk.code.includes(basename(work)));
    assert.doesNotMatch(chunk.code, /@napi-rs|playwright|@slidevideo\/cli|edge-tts|gemini-tts|elevenlabs|slidevideo (?:build|dev)/i);
    return chunk.code;
  } finally {
    await build.close();
  }
}

async function verifyLaunch(entry, args, verify) {
  const started = performance.now();
  const child = spawn(process.execPath, [entry, ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout });
  const timeout = setTimeout(() => child.kill('SIGKILL'), 5000);
  try {
    const { value = '' } = await lines[Symbol.asyncIterator]().next();
    const ms = Math.round(performance.now() - started);
    const url = value.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
    assert(url, 'Launcher failed to print a playback URL');
    assert(ms < 1000, `Launcher took ${ms} ms`);
    clearTimeout(timeout);
    console.log(`Launcher ready in ${ms} ms`);
    await verify(url);
  } finally {
    clearTimeout(timeout);
    lines.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit');
      child.kill();
      await stopped;
    }
  }
}

async function pack(name, files, options) {
  const directory = `packages/${name}`;
  const dir = join(sync, directory);
  await mkdir(dir, { recursive: true });
  const manifest = {
    name: `@webvideo/${name}`, version, type: 'module', license: 'Apache-2.0',
    repository: { type: 'git', url: repository, directory },
    publishConfig: { access: 'public', provenance: true },
    ...options,
  };
  await writeFile(join(dir, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  await copyFile('LICENSE', join(dir, 'LICENSE'));
  await copyFile(join(import.meta.dirname, `${name}.md`), join(dir, 'README.md'));
  for (const [file, text] of Object.entries(files)) await writeFile(join(dir, file), text);
  if (manifest.bin) await chmod(join(dir, 'play.js'), 0o755);
  const report = JSON.parse(execFileSync(process.execPath,
    [process.env.npm_execpath, 'pack', '--json', '--ignore-scripts', '--pack-destination', output], { cwd: dir }));
  const [result] = Object.values(report);
  assert.equal(result.id, `${manifest.name}@${version}`);
  assert.deepEqual(result.files.map(file => file.path).sort(), ['LICENSE', 'README.md', 'package.json', ...Object.keys(files)].sort());
  assert.deepEqual(result.bundled, []);
  console.log(`${result.id} packed ${result.size} bytes`);
  if (manifest.bin) {
    assert(result.size <= 120 * 1024, 'Launcher exceeds 120 KiB packed');
    execFileSync('tar', ['-xzf', join(output, result.filename), '-C', work]);
  }
}

try {
  await mkdir(dirname(output), { recursive: true });
  await mkdir(output);
  await mkdir(join(sync, 'schemas'), { recursive: true });
  await mkdir(join(sync, '.github/workflows'), { recursive: true });
  await mkdir(example, { recursive: true });
  await copyFile('LICENSE', join(sync, 'LICENSE'));
  await copyFile(join(import.meta.dirname, 'distribution.md'), join(sync, 'README.md'));
  await copyFile(join(import.meta.dirname, 'SPEC.md'), join(sync, 'SPEC.md'));
  await copyFile(join(import.meta.dirname, 'publish.yml'), join(sync, '.github/workflows/publish.yml'));
  const ajv = new Ajv({ strict: false });
  for (const name of ['webvideo', 'keyframe-flow']) {
    const file = `schemas/${name}.v1.json`;
    const schema = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(schema.$id, 'https://webvideo.dev/' + file);
    const validate = ajv.compile(schema);
    if (name === 'webvideo') {
      const data = JSON.parse(await readFile('examples/webvideo/webvideo.json', 'utf8'));
      assert(validate(data), ajv.errorsText(validate.errors));
      await copyFile('examples/webvideo/webvideo.json', join(example, 'webvideo.json'));
      await writeFile(join(example, 'index.html'), buildFlowWebPlayerHtml('WebVideo', data.viewport, {
        playerScriptUrl: '../../packages/player/player.js',
      }));
    }
    await copyFile(file, join(sync, file));
  }
  await writeFile(join(example, 'embed.html'), `<!doctype html>
<title>Embedded WebVideo</title>
<script type="module" src="../../packages/player/embed.js"></script>
<webvideo-player src="./webvideo.json" panel="open"></webvideo-player>
`);
  await mkdir(join(work, 'runtime'));
  for (const file of playerRuntimeFiles) await copyFile(join('dist', file), join(work, 'runtime', file));
  await writeFile(join(work, 'entry.js'), buildFlowWebPlayerScript());
  const scripts = {
    'player.js': await bundle(join(work, 'entry.js'), 'browser'),
    'embed.js': buildEmbedScript({ width: 16, height: 9 }),
  };
  const playerPage = buildFlowWebPlayerHtml('WebVideo', { width: 16, height: 9 }, { offline: true });
  await pack('player', { ...scripts, 'index.html': playerPage }, {
    exports: { '.': './embed.js', './index.html': './index.html', './embed.js': './embed.js', './player.js': './player.js' },
  });
  // A consumer can bundle just the component entry without copying sibling scripts.
  const consumer = join(work, 'consumer');
  const installed = join(consumer, 'node_modules/@webvideo/player');
  await mkdir(installed, { recursive: true });
  for (const file of ['package.json', 'embed.js']) {
    await copyFile(join(sync, 'packages/player', file), join(installed, file));
  }
  await writeFile(join(consumer, 'app.js'), "import '@webvideo/player';\n");
  const app = await bundle(join(consumer, 'app.js'), 'browser');
  assert.match(app, /webvideo-player/);
  assert.doesNotMatch(app, /import\.meta|player\.js|srcdoc/);
  const launcher = await bundle(join(import.meta.dirname, 'play.mjs'), 'node');
  await pack('play', { ...scripts, 'play.js': launcher }, {
    bin: { 'webvideo-play': './play.js' }, engines: { node: '>=22' },
  });
  const entry = join(work, 'package/play.js');
  for (const value of ['-1', '65536', '1.5']) {
    const invalid = spawnSync(process.execPath, [entry, example, '--port=' + value], { encoding: 'utf8', timeout: 2000 });
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /--port must be between 0 and 65535/);
  }
  await verifyLaunch(entry, [example], async local => {
    await verifyLaunch(entry, ['--host', '127.0.0.1', local + 'webvideo.json', '--port', '0'], async remote => {
      assert.match(await (await fetch(remote)).text(), /webvideo-root/);
      assert.equal((await (await fetch(remote + 'webvideo.json')).json()).version, 1);
      for (const [name, text] of Object.entries(scripts)) {
        assert.equal(await (await fetch(remote + name)).text(), text);
      }
    });
  });
} finally {
  await rm(work, { recursive: true, force: true });
}
