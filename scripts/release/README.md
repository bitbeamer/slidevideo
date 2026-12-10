# Release SlideVideo

Release from `main` with one version-increment choice. The workflow computes the next stable version from the root `package.json`, commits the bump to `main` and publishes with `latest`.

## Write release notes

Maintain [CHANGELOG.md](../../CHANGELOG.md) as the single source for release notes. Write entries under `## Unreleased` only for new application functionality or application bug fixes. Describe what users can now do or which problem is fixed in one short sentence. Combine related changes into one entry.

Website copy and styling, documentation, agent instructions, refactoring, schema housekeeping, tests, dependencies, CI, packaging and release-process work need no entry. When internal work adds application functionality or fixes an application bug, record only that user outcome. Keep implementation details and verification evidence in their existing technical documentation, PRs or workflow artifacts. Preserve published changelog sections.

Authors curate these notes during application changes. The workflow moves pending entries into the new version section and uses that section for GitHub release notes. It does not generate prose from commits or append verification metadata. The website renders the same changelog and includes pending entries by default.

## Choose the version increment

Run [Publish npm release](../../.github/workflows/publish-npm.yml) from `main` and select `patch`, `minor` or `major`, or supply an optional explicit stable `version` (for example `0.9.0`, which overrides `bump` and must be strictly higher than the current `package.json` version). Patch is the default. With a current version of `0.1.0`, the choices produce:

| Choice | Next version |
| --- | --- |
| `patch` | `0.1.1` |
| `minor` | `0.2.0` |
| `major` | `1.0.0` |

GitHub's choice input contains fixed labels, so the dropdown shows the increment names. The calculated version appears in the run summary. [GitHub input options](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onworkflow_dispatchinputsinput_idoptions)

The [version helper](bump-version.mjs) uses `npm version` with commit/tag creation and lifecycle scripts disabled. It updates `package.json` and `package-lock.json` together and moves pending Unreleased notes into the new version's changelog section. An empty Unreleased section stops the helper before either manifest changes. Existing published sections are preserved. The workflow commits these files as the GitHub Actions bot and pushes the commit to `main` before packaging. All later jobs check out that exact commit and verify its SHA. No manual version bump, tag input, or changelog heading is needed.

The bump job needs permission to push to `main`. A rejected push stops the release before packaging or publishing. The workflow does not force-push. The version commit records the workflow run ID, so rerunning either failed jobs or all jobs of that run reuses its original version and commit. Preparation also reuses an existing verified tarball from that run, checking its source metadata and integrity before reuse. An expired artifact stops the retry. A new workflow dispatch increments the version again. The main version commit remains even if packaging or publication fails.

Keep the user manual current and apply the release-note scope above when updating the changelog. Each workflow run is a release; local candidate checks below provide a way to verify packaging without changing main or publishing.

## Verify the candidate

The prepare job retains the `npm-<version>` artifact with the tarball, pack report and package verification report. It verifies the allowlisted files, checks tarball integrity, installs that exact tarball outside the checkout and checks the installed CLI version. It does not run setup, build a demo or generate video.

To reproduce the package check locally from the release checkout on Linux, run:

```sh
npm ci --ignore-scripts
npm run build
mkdir -p artifacts
slidevideo_release_version=$(node -p 'require("./package.json").version')
npm run pack:cli -- "$slidevideo_release_version" artifacts/candidate
bash scripts/release/verify-package.sh artifacts/candidate
```

Every command must exit zero. The installed binary must report the release version. The verification command writes `verification.json` next to the tarball and prints the temporary workspace path. The report records the source commit, version, tarball integrity, platform, Node.js version and completed package checks. To also check the current manual starter and noninteractive setup JSON, build the candidate site with `node scripts/website/build.mjs --release --cli-source .` and pass `dist/website` as the second argument to `verify-package.sh`. This uses isolated local configuration, validates the starter with both the source CLI and the installed candidate without recording, and accepts setup exit 3 only for reported missing prerequisites. Publication requires those checks and rechecks the tarball integrity. Verification evidence stays in the workflow artifact; GitHub release notes contain only the curated changelog entry.

## Optional local production check

Run the separate production check locally only when video verification is requested:

```sh
bash scripts/release/verify-production.sh artifacts/candidate
```

This command must exit zero. It installs the tarball outside the checkout, requires setup to report `ready`, and builds the shared demo with retained Edge TTS speech. It verifies that the completed MP4 has video and audio streams and writes `production-verification.json` beside the tarball. It leaves the package verification report unchanged. The npm release workflow does not call this script.

## Bootstrap the first public npm release

After explicit release approval, download and extract the verified npm artifact. Set `slidevideo_release_dir` to its absolute directory path. Sign in as an authorized member of the `slidevideo` npm organization and complete the two-factor authentication prompt.

```sh
npm login --registry https://registry.npmjs.org/
npm publish "$slidevideo_release_dir/slidevideo-cli-0.1.0-alpha.1.tgz" --access public --tag alpha --registry https://registry.npmjs.org/
node scripts/release/npm-release.mjs "$slidevideo_release_dir" 0.1.0-alpha.1 alpha
bash scripts/release/record-release.sh "$slidevideo_release_dir" alpha
```

The publish must report `@slidevideo/cli@0.1.0-alpha.1`. If it fails, run the registry check before retrying. The check must exit zero and report that the public tag and exact version resolve to the verified integrity. The last command creates or updates the GitHub release record and requires GitHub write access and the same checked-out source SHA as the verification report.

## Release subsequent versions

Register a GitHub Actions trusted publisher in the npm package settings using owner `bitbeamer`, repository `slidevideo`, workflow `publish-npm.yml`, and environment `npm-release`. Enable direct publishing and complete the first trusted publish within npm's two-day validation window. [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)

Select the version increment and run the workflow from `main`. The publish job uses npm OIDC to upload the verified tarball with `latest`, then checks the exact public version, tag and integrity. It polls for npm processing for five minutes before the registry check fails; individual registry requests have a 30-second timeout. An integrity mismatch fails immediately. The record job then creates the GitHub release and `v<version>` Git tag at the published source commit using the committed changelog notes. Retrying the same workflow run verifies an existing version against its retained tarball without publishing it again or changing its tag.

## Deploy the static website

By default, the `Publish npm release` workflow has the **Also publish release video and website** (`publish_video_and_website`) checkbox enabled. After npm publishing and release recording succeed, it calls the reusable `Publish release video` workflow (`.github/workflows/release-video.yml`), which runs `scripts/release/release-video.mjs` (using Gemini `gemini-4-neon` via `GEMINI_KEY` to rewrite the new `CHANGELOG.md` section into a ~1-minute narrated script), renders a 1080p MP4 + WebVTT captions with ElevenLabs voice `TkBXFhNSp04NiWhhR7jP` via `./action` (`ELEVENLABS_API_KEY` in the `website-release` environment), uploads the MP4/VTT/poster to S3 and the GitHub Release, records the entry in `website/release-videos.json` so `changelog.html` embeds the video player, and invokes the reusable [Deploy website](../../website/README.md#deploy-the-artifact) workflow. You can also run `Publish release video` manually (`workflow_dispatch`) for any existing version in `CHANGELOG.md` (such as `0.12.4`). Uncheck `publish_video_and_website` to publish to npm only.
