# Coding agents and CI

## Give an agent the authoring reference

```sh
slidevideo skill --install
```

This links the bundled skill into `~/.agents/skills/slidevideo` and the Claude Code skills directory when detected. Add `--project` for a project-local installation. For agent-assisted setup on a new machine, share [the installation instructions](https://slidevideo.dev/install.md).

Open the deck folder and try this prompt.

> Inspect slides.md and draft slidevideo.yaml using the existing speaker notes. Pause for two seconds after the final slide. Validate the storyboard and show me any unmatched slide names before generating speech.

Run `slidevideo skill storyboard`, `slidevideo skill decks` or `slidevideo skill production` to read the same references in your terminal.

## Build in continuous integration

Use a runner with the CLI, browser, media tools, project dependencies and selected speech provider installed. Native PowerPoint needs an interactive Windows desktop. Supply provider credentials through your CI secret store.

```sh
set -eu
slidevideo setup --mp4 --manual --json
slidevideo validate --storyboard slidevideo.yaml --json
slidevideo build --mp4 --storyboard slidevideo.yaml --run runs/ci --json
```

Start each job with a fresh run directory. Keep progress on stderr and read the JSON result on stdout. Stop on nonzero exit. Check for `status: completed` and retain the MP4 and captions as job artifacts. Treat cached speech as private project data.

For a staged workflow, see [production commands](./reference/production.md#choose-the-operation).

## Watch an agent build two versions

[Watch the hands-on walkthrough](https://slidevideo.dev/media/slidevideo-hands-on.mp4) to see setup, cached speech and localization into German and UK English. [Download English captions](https://slidevideo.dev/media/slidevideo-hands-on.vtt).
