# SlideVideo Show HN Showreel (`slidevideo.dev`)

An **80.8-second** multi-engine launch showreel (*"You're Watching a YAML File Compile"*) combining **Slidev Shiki Magic Move**, a **2900×1600 dark-mode Excalidraw vector camera flight**, and a **live Playwright browser app (`flows[]`)** inside one declarative `slidevideo.yaml`.

## 6-Act Structure (`80.8 s`)

1. **Cold Open — Live YAML Compiler (`cold-open`):** Shiki Magic Move live-morphs a 5-line starter `slidevideo.yaml` into a multi-engine storyboard while an elliptical `#D8FF69` `laser` circles the compiled code window.
2. **Act I — Shiki Magic Move Code Diff (`magic-move`):** Real TypeScript N+1 query refactor morphs line-by-line into a pipelined batch fetch as a `16×` latency drop (`11.4 ms`), drawn `arrow`, and word-locked `highlight` snap in on the exact spoken words.
3. **Act II — Excalidraw 4× Vector Camera Flight (`scenes[].diagram`):** Cuts directly into `assets/pipeline.excalidraw` (`theme: dark`) and flies a live vector camera across `#zone-content-sources` → `#zone-speech-timing` → `#zone-outputs` with a `VECTOR 4X` `stamp` pop.
4. **Act III — Live Playwright Browser Flow (`flows[]`):** Launches `demo-app.html` (*PulseDB Edge Console*) on a managed local server, glides the cursor to click `EU-Frankfurt`, types `p99 < 15ms && cache:warm`, clicks `Verify SLA`, and applies a live DOM `spotlight` + `highlight` onto `#p99-card`.
5. **Act IV — `git diff` + AI Agents + `2.3 s` Rebuild (`git-diff`):** Shows `SKILL.md` + JSON Schema agent workflows and incremental SHA-256 cached-speech rebuilds.
6. **Finale — Kinetic Sign-Off (`finale`):** *"Edit a line. Not a timeline."* + `npx @slidevideo/cli init` · `slidevideo.dev`.

## Commands

From the repository root:

```sh
# Live browser preview (reuses .slidevideo/speech cache)
slidevideo play --storyboard examples/slidevideo-showcase/slidevideo.yaml --host 0.0.0.0

# Build the narrated 1080p MP4
slidevideo build --storyboard examples/slidevideo-showcase/slidevideo.yaml --output runs/slidevideo-showcase.mp4 --json
```
