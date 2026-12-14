# WebVideo distribution

Build from the repository root and pass a fresh output directory.

```sh
npm run build
npm run pack:webvideo -- artifacts/webvideo
```

The packer builds the browser script once from the export runtime, bundles the Node server from the same source as `slidevideo play`, and writes two npm tarballs. It checks the package inventory, dependencies, schemas, example, browser import in an isolated bundle, packed size and launcher startup against local and loopback HTTP sources. The one-second limit measures the installed launcher and excludes npm downloads and public network latency.

The `sync/` directory contains the generated distribution for `webvideo-dev/webvideo`. Serve that directory over HTTP to try `examples/basic/index.html` and `examples/basic/embed.html`. Use `packages/player/player.js` and `embed.js` for the v1 CDN. Update the TypeScript, templates and [format specification](SPEC.md) in this repository. The package versions come from the root `package.json`. The format version stays at v1.

## Release configuration

After `@slidevideo/cli` publishes, the [release workflow](../../.github/workflows/publish-npm.yml) calls the [sync workflow](../../.github/workflows/sync-webvideo.yml) with the exact release commit. Create the `webvideo-release` environment in the source repository and allow deployments from `main`. Set its `WEBVIDEO_SYNC_TOKEN` secret to a token with contents and workflows write access to `webvideo-dev/webvideo`. A repository or organization secret with the same name also works. The environment secret takes precedence. The token must allow pushes to `main` and release tags so the destination workflow runs.

The sync compares `LICENSE`, `README.md`, `SPEC.md`, `schemas/`, `examples/`, `packages/play/`, `packages/player/` and `.github/workflows/publish.yml` with the destination’s `main` branch. It ignores only the top-level `version` field in each package manifest. If the payload is unchanged, it creates no commit or tag. Otherwise it commits both packages at the SlideVideo release version and pushes `main` and `v<version>` atomically. An existing tag blocks a conflicting release.

Configure [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) for both packages with GitHub repository `webvideo-dev/webvideo`, workflow `publish.yml` and environment `npm-release`. The destination workflow publishes from that repository with provenance. Rerunning a completed sync skips the unchanged payload. If only one npm package published, rerun the destination workflow for the same tag. It skips a version with matching tarball integrity and stops on a mismatch. Running the local packer never pushes or publishes.
