import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, glob, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [version, destination, extra] = process.argv.slice(2);
const releaseVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-alpha\.[1-9]\d*)?$/;
assert(version && releaseVersion.test(version) && destination && !extra,
  'Usage: npm run pack:cli -- <major.minor.patch[-alpha.N]> <new-output-directory>');

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = resolve(destination);
const checkout = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const files = [
  'CHANGELOG.md',
  'LICENSE',
  'addons/slidevideo/geometry.ts',
  'addons/slidevideo/global-top.vue',
  'addons/slidevideo/package.json',
  'addons/slidevideo/playback-entries.ts',
  'addons/slidevideo/preview.ts',
  'addons/slidevideo/runtime/annotation-paint.d.ts',
  'addons/slidevideo/runtime/annotation-paint.js',
  'addons/slidevideo/runtime/branding-paint.d.ts',
  'addons/slidevideo/runtime/branding-paint.js',
  'addons/slidevideo/runtime/companion-ui.d.ts',
  'addons/slidevideo/runtime/companion-ui.js',
  'addons/slidevideo/runtime/contracts.d.ts',
  'addons/slidevideo/runtime/contracts.js',
  'addons/slidevideo/runtime/diagram-element.d.ts',
  'addons/slidevideo/runtime/diagram-element.js',
  'skills/slidevideo/SKILL.md',
  'skills/slidevideo/references/decks.md',
  'skills/slidevideo/references/production.md',
  'skills/slidevideo/references/storyboard.md',
  'tools/edge-tts/edge-tts.py',
  'tools/edge-tts/requirements.lock',
  'tools/powerpoint/Native.cs',
  'tools/powerpoint/powerpoint.ps1',
  'tools/powerpoint/preview.ps1',
  'tools/powerpoint/requirements.json',
  'starter/slides.md',
  'starter/slidevideo.yaml',
];
for await (const font of glob('assets/fonts/*', { cwd: root })) files.push(font.replaceAll('\\', '/'));
for await (const schema of glob('schemas/*.json', { cwd: root })) files.push(schema.replaceAll('\\', '/'));
for await (const source of glob('src/**/*.ts', { cwd: root, exclude: ['**/*.d.ts'] })) {
  const emitted = source.replaceAll('\\', '/').replace(/^src\//, 'dist/').slice(0, -3);
  files.push(`${emitted}.js`, `${emitted}.d.ts`);
}
assert(files.includes(checkout.bin.slidevideo), 'Missing compiled slidevideo entry point in package inventory');

const manifest = {
  name: '@slidevideo/cli',
  version,
  description: 'Turn live web apps, vector diagrams, code, media clips and slides into interactive, web-native videos for playable docs, walkthroughs and explainers, with up to 4K MP4 export.',
  license: checkout.license,
  type: checkout.type,
  bin: checkout.bin,
  dependencies: checkout.dependencies,
  engines: { node: '>=22.22.0' },
  files: [...files].sort(),
  repository: { type: 'git', url: 'git+https://github.com/bitbeamer/slidevideo.git' },
  homepage: 'https://slidevideo.dev',
  publishConfig: { registry: 'https://registry.npmjs.org/', access: 'public', provenance: true },
};

await mkdir(output);
const stage = await mkdtemp(join(output, 'stage-'));
try {
  for (const file of files) {
    await mkdir(dirname(join(stage, file)), { recursive: true });
    await copyFile(join(root, file), join(stage, file));
  }
  const readme = await readFile(join(root, 'scripts/pack-cli/package-readme.md'), 'utf8');
  await writeFile(join(stage, 'README.md'), readme.replace('{{tag}}', version.includes('-alpha.') ? '@alpha' : '@latest'));
  await writeFile(join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');

  const report = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--json', '--ignore-scripts'], {
    cwd: stage, encoding: 'utf8',
  }));
  const [packed] = Array.isArray(report) ? report : Object.values(report);
  assert.equal(packed.name, manifest.name);
  assert.equal(packed.version, version);
  assert.equal(packed.filename, `slidevideo-cli-${version}.tgz`);
  assert.deepEqual(packed.files.map(file => file.path).sort(), [...manifest.files, 'README.md', 'package.json'].sort());
  const tarball = join(stage, packed.filename);
  const sha512 = createHash('sha512').update(await readFile(tarball)).digest('base64');
  assert.equal(packed.integrity, `sha512-${sha512}`);
  await rename(tarball, join(output, packed.filename));
  const packReport = JSON.stringify(packed, null, 2) + '\n';
  await writeFile(join(output, 'pack.json'), packReport);
  process.stdout.write(packReport);
} finally {
  await rm(stage, { recursive: true, force: true });
}
