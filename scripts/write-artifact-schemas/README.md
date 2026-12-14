# Artifact schema generator

`write-artifact-schemas.mjs` defines and writes version 1 JSON schemas for speech, schedules, timing evidence, run manifests, WebVideo and keyframe flows under `schemas/`. The schedule schema includes resolved annotations and optional image overlays. Edit this generator when changing those artifact schemas, then regenerate the published files.

Run from the repository root:

```sh
node scripts/write-artifact-schemas/write-artifact-schemas.mjs
```

A nonzero exit or a missing output schema means generation failed. `npm run schemas` runs this generator and the storyboard schema generator together. Keep generated shapes consistent with `src/contracts.ts`.
