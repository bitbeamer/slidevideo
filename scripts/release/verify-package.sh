#!/usr/bin/env bash
set -euo pipefail

package_dir=$(realpath "${1:?Provide the directory containing pack.json and the tarball}")
website_dir=${2:+$(realpath "$2")}
repository=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
scratch=$(mktemp -d)
echo "Package verification workspace $scratch" >&2
export XDG_CONFIG_HOME="$scratch/config"
export XDG_DATA_HOME="$scratch/data"

node --input-type=module - "$package_dir" <<'JS'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [directory] = process.argv.slice(2);
const pack = JSON.parse(readFileSync(join(directory, 'pack.json'), 'utf8'));
assert.equal(pack.name, '@slidevideo/cli');
assert.equal(pack.filename, `slidevideo-cli-${pack.version}.tgz`);
const integrity = 'sha512-' + createHash('sha512').update(readFileSync(join(directory, pack.filename))).digest('base64');
assert.equal(integrity, pack.integrity, 'Tarball differs from the pack report');
JS

version=$(node -p 'require(process.argv[1]).version' "$package_dir/pack.json")
tarball="$package_dir/slidevideo-cli-$version.tgz"
prefix="$scratch/prefix"
npm install --global --prefix "$prefix" --ignore-scripts --no-audit --no-fund "$tarball"
cli="$prefix/bin/slidevideo"
cd "$scratch"
"$cli" --version > cli-version.txt
if [[ -n $website_dir ]]; then
  mkdir "$scratch/project"
  cp -- "$website_dir/examples/slidevideo.yaml" "$website_dir/examples/slides.md" "$scratch/project/"
  cd "$scratch/project"
  node "$repository/dist/cli.js" validate --storyboard slidevideo.yaml --json > source-starter-result.json
  "$cli" validate --storyboard slidevideo.yaml --json > starter-result.json
  setup_status=0
  "$cli" setup --manual --json > setup-result.json || setup_status=$?
  test "$setup_status" -eq 0 -o "$setup_status" -eq 3
  node --input-type=module - "$setup_status" <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const starter = JSON.parse(readFileSync('starter-result.json', 'utf8'));
const sourceStarter = JSON.parse(readFileSync('source-starter-result.json', 'utf8'));
const setup = JSON.parse(readFileSync('setup-result.json', 'utf8'));
assert.equal(starter.status, 'completed');
assert.equal(sourceStarter.status, 'completed');
assert.equal(setup.command, 'setup');
assert.equal(setup.status, process.argv[2] === '0' ? 'ready' : 'missing_dependencies');
JS
  cd "$scratch"
fi

SOURCE_SHA=$(git -C "$repository" rev-parse HEAD)
node --input-type=module - "$scratch" "$package_dir" "$SOURCE_SHA" "$website_dir" <<'JS'
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { arch, platform, release } from 'node:os';
import { join } from 'node:path';

const [workspace, output, source_commit, website] = process.argv.slice(2);
const pack = JSON.parse(readFileSync(join(output, 'pack.json'), 'utf8'));
const installed_version = readFileSync(join(workspace, 'cli-version.txt'), 'utf8').trim();

assert.equal(installed_version, pack.version, 'Installed CLI version differs from the pack report');
const verification = {
  source_commit, version: pack.version, integrity: pack.integrity,
  platform: platform(), kernel: release(), architecture: arch(),
  node: process.version,
  checks: ['tarball_integrity', 'external_install', 'cli_version', ...(website ? ['source_starter', 'website_starter', 'setup_json'] : [])],
};
writeFileSync(join(output, 'verification.json'), JSON.stringify(verification, null, 2) + '\n');
console.log(JSON.stringify(verification));
JS
