# WebVideo distribution

Build from the repository root and pass a fresh output directory.

```sh
npm run build
npm run pack:webvideo -- artifacts/webvideo
```

The packer builds the browser script once from the export runtime, bundles the Node server from the same source as `slidevideo play`, and writes two npm tarballs. It checks the package inventory, dependencies, schemas, example, browser import in an isolated bundle, packed size and launcher startup against local and loopback HTTP sources. The one-second limit measures the installed launcher and excludes npm downloads and public network latency.

The `sync/` directory contains the generated distribution for `webvideo-dev/webvideo`. Serve that directory over HTTP to try `examples/basic/index.html` and `examples/basic/embed.html`. Use `packages/player/player.js` and `embed.js` for the v1 CDN. Edit the original TypeScript and templates here. Regenerate the distribution for each release.

## Release configuration

The [sync workflow](../../.github/workflows/sync-webvideo.yml) runs only on a `webvideo-v<version>` tag matching the version in `pack.mjs`. It targets the existing `main` branch in `webvideo-dev/webvideo`. Configure `WEBVIDEO_SYNC_TOKEN` in the source repository’s `webvideo-release` environment with contents and workflows write access to that destination. The sync owns `LICENSE`, `README.md`, `SPEC.md`, `packages/`, `schemas/`, `examples/` and `.github/workflows/publish.yml`. It replaces those paths and pushes the matching `v<version>` tag atomically.

Configure [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) for both packages with GitHub repository `webvideo-dev/webvideo`, workflow `publish.yml` and environment `npm-release`. The destination workflow publishes from that repository with provenance. A sync retry reuses an existing release tag when the generated files match. If only one npm package published, rerun the destination workflow for the same tag. It skips a version with matching tarball integrity and stops on a mismatch. Running the local packer never pushes or publishes.
