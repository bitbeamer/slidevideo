# Storyboard schema generator

`write-schemas.mjs` defines and writes `schemas/storyboard.v1.json`. It publishes one storyboard schema with `version: 1`, including marker highlights, underline annotations, and image overlays. Every storyboard includes an `annotations` array, which can be empty. Edit this generator when changing the storyboard schema, then regenerate the published file.

Run from the repository root:

```sh
node scripts/write-schemas/write-schemas.mjs
```

A nonzero exit or missing `schemas/storyboard.v1.json` means generation failed. `npm run schemas` runs this generator and the artifact schema generator together.
