import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [target, extra] = process.argv.slice(2);
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const isBump = ['patch', 'minor', 'major'].includes(target);
const isExplicit = typeof target === 'string' && stable.test(target);
assert((isBump || isExplicit) && !extra,
  'Usage: node scripts/release/bump-version.mjs <patch|minor|major|X.Y.Z>');
const root = fileURLToPath(new URL('../../', import.meta.url));
const manifest = join(root, 'package.json');
const current = JSON.parse(await readFile(manifest, 'utf8')).version;
assert.match(current, stable, 'The main version must be stable');
if (isExplicit) {
  const next = target.split('.').map(Number);
  const prev = current.split('.').map(Number);
  const higher = next[0] !== prev[0] ? next[0] > prev[0] : next[1] !== prev[1] ? next[1] > prev[1] : next[2] > prev[2];
  assert(higher, `Target version ${target} must be greater than current version ${current}`);
}
const changelog = join(root, 'CHANGELOG.md');
const sections = (await readFile(changelog, 'utf8')).split(/^## /m);
const unreleased = sections.findIndex(section => section.split(/\r?\n/, 1)[0] === 'Unreleased');
assert(unreleased > 0, 'CHANGELOG.md needs an Unreleased section');
const notes = sections[unreleased].slice('Unreleased'.length).trim();
assert(notes, 'Add release notes under Unreleased before bumping the version');

execFileSync('npm', ['version', target, '--no-git-tag-version', '--ignore-scripts'], { cwd: root, stdio: 'inherit' });
const version = JSON.parse(await readFile(manifest, 'utf8')).version;
sections.splice(unreleased, 1, 'Unreleased\n\n', `${version}\n\n${notes}\n\n`);
await writeFile(changelog, sections.join('## '));
