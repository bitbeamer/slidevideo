# Pack Slidev Addon

Scripts for syncing the compiled browser runtime into `addons/slidevideo/runtime/` and staging a publishable `slidev-addon-slidevideo` npm tarball.

## Commands

Sync compiled `annotation-paint` and `contracts` files into `addons/slidevideo/runtime/` (run automatically by `npm run build`):

```sh
node scripts/pack-addon/sync-runtime.mjs
```

Build a standalone `slidev-addon-slidevideo` package tarball into a new output directory:

```sh
npm run pack:addon -- 0.12.3 /tmp/slidev-addon-pack
```

The script verifies the exact packed file inventory and SHA-512 integrity, writing `slidev-addon-slidevideo-<version>.tgz` and `pack.json` to the destination directory.
