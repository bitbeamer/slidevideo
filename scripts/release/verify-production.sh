#!/usr/bin/env bash
set -euo pipefail

package_dir=$(realpath "${1:?Provide the directory containing pack.json and the tarball}")
repository=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
scratch=$(mktemp -d)
echo "Local production verification workspace $scratch" >&2
export XDG_CONFIG_HOME="$scratch/config"
export XDG_DATA_HOME="$scratch/data"

version=$(node -p 'require(process.argv[1]).version' "$package_dir/pack.json")
tarball="$package_dir/slidevideo-cli-$version.tgz"
prefix="$scratch/prefix"
project="$scratch/project"
cp -R "$repository/tests/fixtures/slidev" "$project"
npm install --global --prefix "$prefix" --ignore-scripts --no-audit --no-fund "$tarball"
cli="$prefix/bin/slidevideo"
cd "$project"
test "$("$cli" --version)" = "$version"
"$cli" setup --presentation slidev --provider edge-tts --install --json > "$scratch/setup.json"
SLIDEVIDEO_PYTHON="$scratch/unavailable" "$cli" build --storyboard slidevideo.yaml --run runs/release --cache-dir fixtures/speech --json > "$scratch/build.json"
ffprobe -v error -show_entries stream=codec_type -of json runs/release/final.mp4 > "$scratch/streams.json"

SOURCE_SHA=$(git -C "$repository" rev-parse HEAD)
node --input-type=module - "$scratch" "$package_dir" "$SOURCE_SHA" <<'JS'
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { arch, platform, release } from 'node:os';
import { join } from 'node:path';

const [workspace, output, source_commit] = process.argv.slice(2);
const read = (directory, file) => JSON.parse(readFileSync(join(directory, file), 'utf8'));
const setup = read(workspace, 'setup.json');
const build = read(workspace, 'build.json');
const streams = read(workspace, 'streams.json').streams.map(stream => stream.codec_type);
const run = read(workspace, 'project/runs/release/manifest.json');
const pack = read(output, 'pack.json');
const speech = read(workspace, 'project/runs/release/speech/manifest.json');

assert.equal(setup.status, 'ready');
assert.equal(build.status, 'completed');
assert.ok(build.completed_stages.includes('assemble'));
assert.equal(build.artifacts.video, join(workspace, 'project/runs/release/final.mp4'));
assert.ok(streams.includes('video') && streams.includes('audio'));
assert.ok(run.versions.chromium, 'Capture did not report a Chromium version');
assert.ok(speech.assets.length > 0, 'No narration was assembled');
for (const asset of speech.assets) {
  const fixture = read(workspace, `project/fixtures/speech/${asset.key}.json`);
  assert.equal(asset.sha256, fixture.sha256);
  assert.deepEqual(asset.provenance, fixture.provenance);
}
const verification = {
  source_commit, version: pack.version, integrity: pack.integrity,
  platform: platform(), kernel: release(), architecture: arch(),
  browser: 'Chromium', browser_version: run.versions.chromium,
  speech: 'Edge TTS retained fixtures', streams,
};
writeFileSync(join(output, 'production-verification.json'), JSON.stringify(verification, null, 2) + '\n');
console.log(JSON.stringify(verification));
JS
