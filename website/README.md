# SlideVideo website

The homepage opens with the CLI installation command and, when cleared for publication or viewed in a preview build, a SlideVideo output recording. It explains the six live-microphone barriers, includes an interactive word-cue and translation simulator, presents pre-rendered use cases across work, product QR guides, and personal projects, and introduces the supported starting points: existing PowerPoint decks on Windows, coding agents, Slidev/Marp/Reveal.js & diagrams, and live Playwright web apps. A three-step command walkthrough and the Apache-2.0 `#open-source` section complete the landing page. Separate pages provide examples, a branded `404.html`, the user manual, changelog, Imprint, and privacy notice. Templates and self-hosted webfont subsets live under `website/`. [Website build](../scripts/website/README.md)

The manual includes the full [starter storyboard](starter/slidevideo.yaml) and its matching deck. Agents can start at `/llms.txt` or `/llms-full.txt` for `/index.md`, `/install.md`, `/guide.md`, `/examples.md`, `/references/storyboard.md`, `/references/production.md`, `/references/decks.md` once the selected release tag ships `decks.md` or `--cli-source .` is passed, starter examples, the storyboard JSON schema, and product information. CloudFront also serves the matching `.md` document when an HTTP client sends `Accept: text/markdown`. These files use the same access controls as the rest of the site.

## Preview locally

From the repository root, run:

```sh
node scripts/website/build.mjs
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist/website
```

The build must exit zero and print `Built static website` with the release version. Open `http://127.0.0.1:4173/`. Stop the server with Ctrl+C. Rebuild after source edits.

## Prepare a release artifact

Render website videos locally with `npm run render:website-video`, passing the storyboard and a fresh run directory. Store rendered homepage and `/examples.html` videos, posters, and captions outside Git under the `media/` prefix in the website S3 bucket (`s3://$SITE_BUCKET/media/<slug>.mp4`, `<slug>-poster.jpg`, and `<slug>.vtt`, with `text/vtt` content type on `.vtt` files). For local previews before uploading to S3, place unversioned renders in `website/media/`. Non-release builds copy `website/media/` into `dist/website/media/`. Upload them to S3 with [the website media playbook](../ansible/iaac/README.md#upload-website-media).

The default build uses the latest version heading in [CHANGELOG.md](../CHANGELOG.md) and sets the npm install command to its dist-tag (`@latest` for stable releases). Its starter files, skill references, and schemas come from the matching release tag. Website templates, `guide.md`, `install.md`, `llms.txt`, self-hosted fonts, and nonempty Unreleased notes come from `main`. Empty Unreleased sections are omitted. Add pending notes only for new application functionality or application bug fixes, following the [release-note rules](../scripts/release/README.md#write-release-notes). Website content and styling changes need no changelog entry. For a candidate preview of current CLI changes, add `--cli-source .` and use the locally built CLI with those files.

```sh
node scripts/website/build.mjs --release
```

The build must exit zero and produce the homepage, examples page, manual, changelog, and matching `release.json` in `dist/website/`. Public release builds include the homepage video player when [site.json](site.json) sets `demoApprovedForPublication` to `true`. Otherwise the homepage shows the static production-steps card in the hero stage.

## Deploy the artifact

The canonical URL is `https://slidevideo.dev`. Provision the [Ansible infrastructure](../ansible/iaac/README.md) and activate the domain before using the workflow.

The repository owner creates the GitHub Actions environment `website-release` and sets its deployment branch policy to allow only the `main` branch. Add these environment variables from the website stack outputs.

| Variable | CloudFormation output |
| --- | --- |
| `SLIDEVIDEO_AWS_DEPLOY_ROLE` | `DeployRoleArn` |
| `SLIDEVIDEO_SITE_BUCKET` | `SiteBucketName` |
| `SLIDEVIDEO_CLOUDFRONT_DISTRIBUTION` | `SiteDistributionId` |

While the preview login is enabled, set the environment secrets `SLIDEVIDEO_SITE_PREVIEW_USERNAME` and `SLIDEVIDEO_SITE_PREVIEW_PASSWORD` to the CloudFront preview credentials.

In GitHub Actions, select [Deploy website](../.github/workflows/deploy-website.yml), choose `main`, and run it without inputs. The build derives its version from `CHANGELOG.md` and the workflow reads it from the generated `release.json`. The workflow fetches release tags and checks that the exact npm version exists before uploading. Verify its integrity before a public release. The workflow retains the `website-<commit-sha>` artifact, syncs the static files to S3 while preserving `s3://$SITE_BUCKET/media/*`, and waits for the CloudFront invalidation. A successful run confirms the derived version, install command, and changelog over HTTPS. Use a previous artifact to roll back a deployment.

When serving an artifact directly, preserve `/guide.html`, `/changelog.html`, and `/assets/` paths. If the artifact includes the demo, serve WebVTT as `text/vtt` and support range requests so viewers can seek in the MP4.
