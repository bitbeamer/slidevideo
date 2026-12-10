# Contributing to SlideVideo

Contributions are welcome! SlideVideo is licensed under the [Apache License 2.0](LICENSE).

## License for Contributions

Under Section 5 of the Apache License 2.0, any contribution intentionally submitted for inclusion in this repository is licensed under the Apache License 2.0 without additional terms or a separate Contributor License Agreement (CLA).

## Development Setup

```sh
npm ci --ignore-scripts
npm run build
npm run test:fast
```

See [README.md](README.md) for Python/Edge TTS setup and [docs/production.md](docs/production.md) for production pipeline details.

## Pull Requests

- Branch from `main` and keep changes focused.
- Add or update unit tests under `tests/unit/` for logic, CLI contract, or packaging changes.
- Run `npm run build && npm run test:fast` (and `node scripts/website/build.mjs` for website changes) before opening a PR.
- Keep credentials, `.env` files, `runs/`, and generated artifacts out of Git.
