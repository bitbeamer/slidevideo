#!/usr/bin/env bash
set -euo pipefail

package_dir=$(realpath "${1:?Provide the verified package directory}")
dist_tag=${2:?Provide the verified dist-tag}
repository=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
version=$(node -p 'require(process.argv[1]).version' "$package_dir/pack.json")
source_sha=$(node -p 'require(process.argv[1]).source_commit' "$package_dir/verification.json")
test "$source_sha" = "$(git -C "$repository" rev-parse HEAD)"
node "$repository/scripts/release/npm-release.mjs" "$package_dir" "$version" "$dist_tag"

notes=$(mktemp)
trap 'rm -f -- "$notes"' EXIT
node --input-type=module - "$repository/CHANGELOG.md" "$package_dir/verification.json" > "$notes" <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const [changelog, report] = process.argv.slice(2);
const verification = JSON.parse(readFileSync(report, 'utf8'));
const entries = readFileSync(changelog, 'utf8').split(/^## /m).slice(1);
const entry = entries.find(item => item.split(/[,\n]/, 1)[0] === verification.version)
  ?? entries.find(item => item.split('\n', 1)[0] === 'Unreleased');
assert.ok(entry, 'CHANGELOG.md needs release notes or an Unreleased section');
console.log('## ' + entry.replace(/^Unreleased/, verification.version).trim());
JS

repo=bitbeamer/slidevideo
tag="v$version"
if gh release view "$tag" --repo "$repo" >/dev/null 2>&1; then
  test "$(gh api "repos/$repo/commits/$tag" --jq .sha)" = "$source_sha"
  gh release edit "$tag" --repo "$repo" --notes-file "$notes"
else
  options=()
  if [[ $dist_tag == alpha ]]; then options+=(--prerelease --latest=false); fi
  gh release create "$tag" --repo "$repo" --target "$source_sha" --title "SlideVideo $version" --notes-file "$notes" "${options[@]}"
fi
