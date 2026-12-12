import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [version, destination, extra] = process.argv.slice(2);
const releaseVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-alpha\.[1-9]\d*)?$/;
assert(version && releaseVersion.test(version) && destination && !extra,
  'Usage: npm run pack:addon -- <major.minor.patch[-alpha.N]> <new-output-directory>');

const root = fileURLToPath(new URL('../../', import.meta.url));
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
execFileSync(npmBin, ['run', '--silent', 'build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
const addonRoot = join(root, 'addons', 'slidevideo');
const output = resolve(destination);
const addonManifest = JSON.parse(await readFile(join(addonRoot, 'package.json'), 'utf8'));

const files = [
  'PlayerBar.vue',
  'README.md',
  'geometry.ts',
  'global-top.vue',
  'playback-entries.ts',
  'preview.ts',
  'runtime/annotation-paint.d.ts',
  'runtime/annotation-paint.js',
  'runtime/branding-paint.d.ts',
  'runtime/branding-paint.js',
  'runtime/companion-ui.d.ts',
  'runtime/companion-ui.js',
  'runtime/contracts.d.ts',
  'runtime/contracts.js',
  'runtime/diagram-element.d.ts',
  'runtime/diagram-element.js',
  'standalone-player.ts',
];

const manifest = {
  name: addonManifest.name,
  version,
  description: addonManifest.description,
  license: addonManifest.license,
  type: 'module',
  keywords: addonManifest.keywords,
  peerDependencies: addonManifest.peerDependencies,
  files: [...files, 'IMPRESSUM.md', 'LICENSE'].sort(),
  repository: { type: 'git', url: 'git+https://github.com/bitbeamer/slidevideo.git', directory: 'addons/slidevideo' },
  homepage: 'https://slidevideo.dev',
  publishConfig: { registry: 'https://registry.npmjs.org/', access: 'public', provenance: false },
};

await mkdir(output);
const stage = await mkdtemp(join(output, 'stage-'));
try {
  for (const file of files) {
    await mkdir(dirname(join(stage, file)), { recursive: true });
    await copyFile(join(addonRoot, file), join(stage, file));
  }
  await copyFile(join(root, 'IMPRESSUM.md'), join(stage, 'IMPRESSUM.md'));
  await copyFile(join(root, 'LICENSE'), join(stage, 'LICENSE'));
  await writeFile(join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');

  const report = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--json', '--ignore-scripts'], {
    cwd: stage, encoding: 'utf8',
  }));
  const [packed] = Array.isArray(report) ? report : Object.values(report);
  assert.equal(packed.name, manifest.name);
  assert.equal(packed.version, version);
  assert.equal(packed.filename, `slidev-addon-slidevideo-${version}.tgz`);
  assert.deepEqual(packed.files.map(file => file.path).sort(), [...manifest.files, 'package.json'].sort());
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
