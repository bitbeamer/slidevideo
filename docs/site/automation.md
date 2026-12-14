# Coding agents and CI

## Give an agent the authoring reference

```sh
slidevideo skill --install
```

This links the bundled skill into `~/.agents/skills/slidevideo` and the Claude Code skills directory when detected. Add `--project` for a project-local installation. For agent-assisted setup on a new machine, share [the installation instructions](https://slidevideo.dev/install.md).

Open the project folder and describe what a reader should be able to do.

> Make this pull request playable. Walk through the new filter in our demo app with Playwright, add a chapter for the changed query and include a copyable example. Build the web bundle and give me the link to that chapter.

For a deck, try this prompt.

> Inspect slides.md and draft slidevideo.yaml using the existing speaker notes. Pause for two seconds after the final slide. Validate the storyboard and show me any unmatched slide names before generating speech.

Run `slidevideo skill storyboard`, `slidevideo skill decks` or `slidevideo skill production` to read the same references in your terminal.

## Build in continuous integration

The [GitHub Action](https://github.com/bitbeamer/slidevideo/tree/main/action) builds a web preview by default. Publish the entire `web_dir` output and link to its player page in the pull request. The `webvideo_json` output identifies the manifest.

For a shell job, use a runner with the CLI, browser, project dependencies and selected voice provider installed. Native PowerPoint needs an interactive Windows desktop. Supply provider credentials through your CI secret store.

```sh
set -eu
slidevideo setup --manual --json
slidevideo build --storyboard slidevideo.yaml --run runs/ci --json
```

Start each job with a fresh run directory. Keep progress on stderr and read the JSON result on stdout. Stop on nonzero exit. Check for `status: completed` and retain `runs/ci/web/` as the job artifact. For clips or a soundtrack, add `--media` to setup. For both outputs, add `--mp4` to setup and `--format web,mp4` to build. Retain the MP4 and any caption files alongside the web directory. Treat cached speech as private project data.

For a staged workflow, see [production commands](./reference/production.md#choose-the-operation).

## Watch an agent build two versions

[Watch the hands-on walkthrough](https://slidevideo.dev/media/slidevideo-hands-on.mp4) to see setup, cached speech and localization into German and UK English. [Download English captions](https://slidevideo.dev/media/slidevideo-hands-on.vtt).
