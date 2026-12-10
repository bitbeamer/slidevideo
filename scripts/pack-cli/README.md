# Pack the CLI for npm

Build the CLI from the repository root, then stage and pack it in a new output directory.

```sh
npm run build
npm run pack:cli -- 0.1.0-alpha.1 artifacts/alpha-1
```

Create the output directory's parent first, or use a new directory directly under the repository root. The pack command must exit zero and produce the named tarball and `pack.json` in the output directory. It checks the file list against the staged inventory and the integrity against the tarball bytes.

The staged manifest takes the Node.js dependencies, license identifier (`Apache-2.0`), and command mapping from the development manifest. The script copies the emitted CLI modules, schemas, addon, runtime helpers, starter deck/storyboard, [storyboard skill and its references](../../skills/slidevideo/SKILL.md), [Apache License 2.0](../../LICENSE), and [Imprint](../../IMPRESSUM.md). Website files, private examples, and project runs stay outside the tarball.
