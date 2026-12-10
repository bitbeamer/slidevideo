import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const [directory, version, tag, mode] = process.argv.slice(2);
const validVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-alpha\.[1-9]\d*)?$/;
assert(directory && validVersion.test(version) && (!mode || ['--publish', '--verify-artifact'].includes(mode)),
  'Usage: node scripts/release/npm-release.mjs <package-directory> <version> <alpha|latest> [--publish|--verify-artifact]');
assert.equal(tag, version.includes('-alpha.') ? 'alpha' : 'latest', 'Dist-tag must match the release version');

const name = '@slidevideo/cli';
const registry = 'https://registry.npmjs.org/';
const pack = JSON.parse(await readFile(join(directory, 'pack.json'), 'utf8'));
const verification = JSON.parse(await readFile(join(directory, 'verification.json'), 'utf8'));
assert.equal(pack.name, name);
assert.equal(pack.version, version);
assert.equal(pack.filename, `slidevideo-cli-${version}.tgz`);
assert.equal(verification.version, version);
assert.equal(verification.integrity, pack.integrity);
assert.deepEqual(verification.checks, ['tarball_integrity', 'external_install', 'cli_version']);
assert.match(verification.source_commit, /^[0-9a-f]{40}$/);
const expectedSource = process.env.RELEASE_SOURCE_SHA ?? process.env.GITHUB_SHA;
if (expectedSource) assert.equal(verification.source_commit, expectedSource);
const tarball = join(directory, pack.filename);
const sha512 = createHash('sha512').update(await readFile(tarball)).digest('base64');
assert.equal(pack.integrity, `sha512-${sha512}`, 'Tarball differs from the verified package');
if (mode === '--verify-artifact') {
  console.log(`Verified ${name}@${version} artifact with ${pack.integrity}`);
  process.exit(0);
}

function lookup(ref) {
  const npm = spawnSync('npm', ['view', `${name}@${ref}`, 'version', 'dist.integrity', '--json', '--prefer-online', '--registry', registry], {
    encoding: 'utf8', timeout: 30000,
  });
  if (npm.error) throw npm.error;
  const result = npm.stdout ? JSON.parse(npm.stdout) : undefined;
  if (npm.status !== 0) {
    if (result?.error?.code === 'E404') return undefined;
    throw new Error(`npm view exited ${npm.status}: ${npm.stderr.trim()}`);
  }
  return Array.isArray(result) ? result[0] : result;
}

function verify(entry, ref) {
  assert.equal(entry?.version, version, `${name}@${ref} should resolve to ${version}`);
  assert.equal(entry['dist.integrity'], pack.integrity, `${name}@${ref} differs from the verified tarball`);
}

async function verifyRegistry() {
  const deadline = Date.now() + (mode === '--publish' ? 300_000 : 12_000);
  for (;;) {
    const exact = lookup(version);
    if (exact) verify(exact, version);
    const tagged = lookup(tag);
    if (tagged?.version === version) {
      verify(tagged, tag);
      if (exact) return;
    }
    if (Date.now() >= deadline) {
      verify(exact, version);
      verify(tagged, tag);
    }
    await wait(3000);
  }
}

if (mode === '--publish') {
  const existing = lookup(version);
  if (existing) verify(existing, version);
  else {
    const publish = spawnSync('npm', ['publish', tarball, '--access', 'public', '--tag', tag, '--registry', registry, '--provenance', '--ignore-scripts'], {
      stdio: 'inherit', timeout: 120000,
    });
    if (publish.status !== 0) {
      try { await verifyRegistry(); }
      catch (error) { throw new Error(`npm publish did not succeed: ${publish.error?.message ?? publish.status}`, { cause: error }); }
    }
  }
}
await verifyRegistry();
console.log(`${name}@${tag} resolves to ${version} with ${pack.integrity}`);
