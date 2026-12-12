# SlideVideo

SlideVideo turns a presentation and storyboard into a narrated MP4. See [README.md](README.md) for setup and commands, [skills/slidevideo/references/storyboard.md](skills/slidevideo/references/storyboard.md) for the storyboard contract, and [docs/production.md](docs/production.md) for current commands and adapters. Use repository files for implemented behavior.

## Architecture

- Keep commands thin over reusable TypeScript modules. `src/contracts.ts` and [schemas/](schemas/) define versioned inputs and artifacts.
- Presentation adapters own inspection, capability validation, playback, capture, and cleanup. Slidev runs through Chromium on Linux, macOS, and Windows. Native `.pptx` runs through desktop PowerPoint on Windows. TTS adapters own provider options, generation, and normalization.
- Keep the resolver and assembler free of Vue, Chromium, and TTS provider response objects.
- Use Vue for the Slidev addon, Playwright for browser control, `@napi-rs/canvas` for post-capture compositing, FFmpeg and ffprobe for media, and the pinned Python adapter for Edge TTS. Try unmodified Slidev before patching or forking.
- Generate speech and resolve timing before capture. Keep authored intent, alignment, observed execution, and decoded-frame evidence separate. Playback or decoding alone does not prove synchronization.
- Follow [the effects framework](docs/effects-framework.md) for effect work. Changes to PowerPoint, overlays, hosting, advanced ducking, or licensing need their own scoped assignments.
- Do not add migration or backward-compatibility code unless the user explicitly requests it. Replace obsolete contracts and code directly without retaining legacy formats or aliases.
- Give each piece of state, contract, or list one owner. Derive secondary lists from the canonical source instead of hand-syncing copies, and keep only one code path for each task.
- Prefer deep modules with small public interfaces over pass-through wrappers, temporal stage splits that duplicate invariants, or leaked adapter and wire types.
- Keep module internals private so callers cannot import them directly. Model invariants in TypeScript types and schemas rather than runtime escape hatches.
- For non-trivial architecture or contract changes, sketch TypeScript types and module boundaries and compare at least two structural options before writing implementation code.

## Execution and token discipline

These rules override installed skills and delegated instructions. Skills do not expand scope, verification gates, or delivery authority.

- **Skip unrequested process ceremonies.** Work directly on local, reversible changes. Do not write plans, risk scripts, worklists, or call Orca `bot:Pull request review` unless the user explicitly asks for them.
- **Guard the main context window.** Never read PNG or JPEG screenshots, contact sheets, or large JSON artifacts such as `speech/manifest.json` and `visual.json` into the main thread. Query small JSON fields with `node -e` or `jq`. When your harness supports custom subagents, delegate E2E test runs, `ffmpeg` or `ffprobe` media probes, large artifact checks, and Playwright screenshot checks to `verifier` ([.agents/agents/verifier/agent.md](.agents/agents/verifier/agent.md) in Antigravity, defining it via `define_subagent` with `EnableWriteTools: true` and `EnableSubagentTools: false` if not preloaded; [.codex/agents/verifier.toml](.codex/agents/verifier.toml) in Codex). Never spawn `self` for verification. If your harness has no callable `verifier` subagent, run only the targeted check directly while still keeping screenshots and large JSON artifacts out of context. For interactive UI review, serve a local preview URL for the user.
- **Verify once per edit batch.** Finish all related edits before running a build or check. Reuse passing checks while code, inputs, and environment are unchanged. Commit, push, PR creation, and cleanup do not need another run. After a fix, recheck only the affected behavior. Stop when relevant checks pass, and reassess after two failed attempts on the same concern.
- **Write plain English directly.** Keep chat brief and omit status lines from docs. Document commands only after they exist.
- **Respect delivery boundaries.** A review returns findings only. Implementation stops at local changes unless the user authorizes commits, pushes, or a PR. Branch PRs from `origin/main` in `bitbeamer/slidevideo` without mixing unrelated local edits. Public publication and merges require separate requests.

## Development commands

From the project root:

```sh
npm ci --ignore-scripts
uv venv .venv
uv pip sync --python .venv/bin/python tools/edge-tts/requirements.lock
npm run build
```

See [the install guide](README.md#install) for the local executable and Windows interpreter path. Validate and build the shared Slidev fixture with retained speech:

```sh
slidevideo validate --storyboard tests/fixtures/slidev/slidevideo.yaml --json
slidevideo build --storyboard tests/fixtures/slidev/slidevideo.yaml --run runs/demo-001 --cache-dir tests/fixtures/slidev/fixtures/speech --json
```

Use a new run directory for each changed input revision and retain failed captures in their run. Leave timing unevaluated during normal production. Add `--verify-timing` only when timing proof is requested.

## Verification

Keep new tests focused and lightweight using Node's built-in `node:test` under `tests/unit/` for pure logic, CLI contracts, and packaging. Do not add component, snapshot, or formal verification suites, coverage targets, third-party testing frameworks, mocks of Chromium/FFmpeg/PowerPoint, or custom verification harnesses without an explicit user request.

- **Docs, comments, and skills.** Read the edited text and `git diff` only. Run no application or test commands.
- **Website templates, styles, and scripts (in `private/`).** Run `node private/scripts/website/build.mjs --cli-source .`.
- **Build scripts or TypeScript types without runtime changes.** Run `npm run build`.
- **Pure logic, CLI options, validation, `init`, captions, or packaging changes.** Run `npm run build && npm run test:fast`.
- **Recording, playback, compositing, or end-to-end video production changes.** Run `npm run build && npm run test:fast`, plus only the single matching scenario in `tests/fixtures/slidev/tests/production.test.mjs`, covering successful production, required phrase-cue failure before recording, or imported-slide fingerprint invalidation:

```sh
node --test --test-name-pattern='<exact existing scenario name>' tests/fixtures/slidev/tests/production.test.mjs
```

- **Speech providers.** Test with Edge TTS using retained fixtures. Prove live Edge TTS separately only when speech generation changes or the user requests it. Other speech providers always require explicit user authorization.
- **Editorial review.** The user reviews delivered videos. Agent viewing, listening, or editorial approval is not a gate.
- **Pass criteria.** Checks must exit zero with at least one matching test. Report what ran and what remains unverified in chat.

## Files and artifacts

- Keep credentials, `.env` files, dependencies, local settings, `.worktrees/`, `private/`, and `runs/` out of Git. Never print credentials or `.env` values. Set credential files to mode `600`.
- Track fast unit, CLI, and packaging tests under `tests/unit/`, regression fixtures and E2E tests under `tests/fixtures/`, the starter deck and storyboard under `starter/`, and public user-facing presentations and themes under `examples/`. Private website, Ansible IaC, release-video workflows, internal marketing decks, and roadmap issues live in `bitbeamer/slidevideo-dev`, mounted locally under `.gitignore`d `private/` (operate on it with `git -C private ...` and `gh ... --repo bitbeamer/slidevideo-dev`; never stage or copy `private/` files into the public repo).
- Give each addon under `addons/` a `package.json` and `README.md`, each runtime tool under `tools/` dependency files and a `README.md`, and each script under `scripts/`, presentation or theme under `examples/`, and fixture under `tests/fixtures/` its own `README.md`.
- Keep canonical project skills under `skills/` with relative symlinks in `.agents/skills/`, and workspace custom subagents under `.agents/agents/<name>/agent.md` and `.codex/agents/<name>.toml`. On Windows, if a symlink materializes as text, use a local directory junction marked with `git update-index --skip-worktree` and clear that flag before changing the tracked link.

## Before a PR

Read and update **only** the documentation files whose documented surface changed in your diff:

- **CLI commands, flags, defaults, config paths, or credentials.** Update `src/cli.ts` help text, [README.md](README.md), and [scripts/pack-cli/package-readme.md](scripts/pack-cli/package-readme.md) in this repo, and when `private/` is present update `private/website/guide.md` and `private/website/llms.txt` in `bitbeamer/slidevideo-dev` separately.
- **Storyboard schema or effects.** Update [skills/slidevideo/](skills/slidevideo/), [docs/contracts.md](docs/contracts.md), and [docs/effects-framework.md](docs/effects-framework.md).
- **Adapters, pipeline stages, website build, or infrastructure.** Update [docs/production.md](docs/production.md), `private/website/README.md`, `private/ansible/iaac/README.md`, or the affected directory `README.md`.
- **Internal refactors, bug fixes that do not change a documented surface, tests, and website copy or styling.** Read and update zero docs.

Distinguish source edits from live website or Lambda deployments and report deployment gaps. GitHub runs automated PR review on push. Call Orca `bot:Pull request review` before opening a PR only when the user explicitly asks for an independent pre-PR review.

## Releases

- Add `CHANGELOG.md` entries under `## Unreleased` in one short user-outcome sentence only for new application functionality or application bug fixes. Omit entries for website, docs, agent instructions, refactoring, schemas, tests, dependencies, CI, packaging, and release changes.
- Use `CHANGELOG.md` directly for website and GitHub release notes without commit-log generation or delivery metadata. Preserve published entries.
- Website deployment runs from `bitbeamer/slidevideo-dev` (`private/`), builds from `main`, includes nonempty Unreleased notes, uses the `latest` npm dist-tag for stable releases, reads `starter/`, `skills/slidevideo/`, `schemas/`, and `CHANGELOG.md` from `bitbeamer/slidevideo`, and takes templates, `guide.md`, `install.md`, `llms.txt`, `impressum.md`, `privacy.md`, and fonts from `private/website/`. Upload `private/website/media/` assets with `private/ansible/iaac/website-media.yml` before deploying HTML that references them.
- The release workflow takes a `patch`, `minor`, or `major` bump (or an optional explicit higher stable `version` such as `0.9.0`), updates `package.json`, `package-lock.json`, and `CHANGELOG.md` on `main`, and publishes `@slidevideo/cli` with `latest` from that exact commit.
