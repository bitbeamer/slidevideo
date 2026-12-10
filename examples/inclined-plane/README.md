# The Inclined Plane: Forces, Angles & Friction

This example produces a narrated `1920x1080` physics explainer aimed at young adults and adult learners, breaking down the classic mechanics problem of a **50 kg** cargo crate on a **30°** ramp (`μs = 0.40`, `μk = 0.30`). It uses a custom [Observatory Blueprint Slidev theme](theme/README.md) with illustrated indigo and architectural-vellum widescreen backgrounds (`theme/assets/`), Prussian blueprint free-body diagrams, two editorial science illustrations (`public/images/`), and the British ElevenLabs educator voice `Daniel` (`onwK4e9ZLuTAKqWW03F9`, speed `0.92`).

## Slide sequence

1. `the-question` (`cover`, dark) frames the concrete engineering question (`50 kg`, `30°`, `μs = 0.40`, `μk = 0.30`) while zooming into and spotlighting the telemetry strip.
2. `tilt-the-axes` (`two-cols`, paper) reveals the `30°` rotated coordinate system and gravity decomposition (`Fg → F⊥ + F∥`), pairing word-by-word `follow` highlights with a glowing `laser` vector trace.
3. `hidden-angle-proof` (`two-cols`, deep) visually proves why the ramp angle `θ` reappears at the top of the force triangle (`(90° − θ) + θ = 90°`), spotlighting the complement step and zooming into the similar-triangles SVG.
4. `sine-vs-cosine` (`two-cols`, paper) locks in `mg sin θ` vs. `mg cos θ`, glides a `laser` pointer across the two cards, stamps the swapped-cosine exam trap (`FAILS AT 0 DEG`), and wipes an `underline` beneath the `θ = 0°` flat-floor test.
5. `friction-gatekeeper` (`two-cols`, dark) illustrates microscopic surface asperities, reveals the critical slip threshold `tan θc = μs`, and highlights word-by-word why mass cancels out completely.
6. `stick-or-slip` (`two-cols`, paper) solves Part 1 (`245.0 N` downhill pull vs. `169.7 N` max static grip) with phrase-cued click reveals and a `SLIPS! +75.3 N` warning `stamp`.
7. `acceleration-and-speed` (`two-cols`, deep) solves Part 2 using kinetic friction (`a = 2.35 m/s²`, `v = 4.70 m/s` at `t = 2.0 s`), combining a card `zoom`, an animated `underline`, and a `laser` sweep down the stroboscopic motion diagram.
8. `mental-checklist` (`grid`, dark) recaps the three reusable habits with sequential `spotlight` focus and a closing `SOLVED` check `stamp`.

## Validate and build

Configure `ELEVENLABS_API_KEY` or save a key with `slidevideo setup`, then run from the repository root:

```sh
slidevideo inspect --storyboard examples/inclined-plane/slidevideo.yaml --json
slidevideo validate --storyboard examples/inclined-plane/slidevideo.yaml --json
slidevideo build --storyboard examples/inclined-plane/slidevideo.yaml --run runs/inclined-plane-001 --json
```

To preview the storyboard interactively in a browser without rendering an MP4:

```sh
slidevideo play --storyboard examples/inclined-plane/slidevideo.yaml
```
