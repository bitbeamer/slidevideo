# Summarize adoption metrics

`report.mjs` reports SlideVideo adoption over a UTC date window from two privacy-preserving sources:

1. **npm registry downloads** (`api.npmjs.org`) for `@slidevideo/cli`.
2. **CloudFront standard access logs** stored in the website stack's 14-day S3 log bucket (`SiteLogsBucketName`), covering:
   - Daily active CLI installations via the 24-hour update check against `/release.json` (`slidevideo-cli/<version> (<platform>; <arch>)`), grouped by day, OS/architecture, and CLI version.
   - Agent-guided installation and starter downloads (`/llms.txt`, `/llms-full.txt`, `/install.md`, `/examples/slidevideo.yaml`, `/examples/slides.md`).
   - Website page and video requests (`/`, `/examples.html`, `/guide.html`, `/changelog.html`, `/contact`, `/media/*.mp4`).

## Usage

Query npm downloads and the deployed `slidevideo-website` stack's CloudFront logs:

```sh
AWS_PROFILE=slidevideo node scripts/adoption/report.mjs --stack slidevideo-website --days 14
```

Pass `--s3-bucket <bucket>` to sync directly from a known log bucket, `--logs-dir <dir>` to analyze already-downloaded `.gz` or `.log` files offline, `--no-npm` to skip `api.npmjs.org`, and `--json` for machine-readable output.
