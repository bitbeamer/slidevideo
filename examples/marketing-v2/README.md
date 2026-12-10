# SlideVideo Marketing Deck v2 Example

An updated version of the SlideVideo product overview deck (`examples/marketing/` remains untouched), respecting the existing `slidev-theme-slidevideo` cover, dark closing slides, and theme chrome.

## What changed vs. `examples/marketing/`

- **Theme-first chrome (no double-branding):** Keeps the original `slidev-theme-slidevideo` cover, fact, and get-started slides without overlapping `branding:` pills.
- **Standalone Excalidraw architecture walkthrough:** Adds `assets/slidevideo-pipeline.excalidraw` rendered via `@excalidraw/utils` with smooth `type: camera` glides (`700ms`, `ease-in-out`) across `#zone-inputs`, `#zone-engine`, and `#zone-outputs`.
- **Up-to-date capabilities:** Covers Slidev, PowerPoint, Reveal.js, Marp, Excalidraw/Mermaid/SVG diagrams, declarative Playwright flows, MP4 clips, ElevenLabs EU residency & provider allowlists, `slidevideo play`, `slidevideo build` (captions), and `slidevideo export --web`.
- **Progressive reveals & consistent effect grammar:** Phrase-cued `v-click` card reveals (`320ms`), uniform `700ms` camera glides, `#D8FF69` highlights, focused `0.52` spotlights, and crisp `650–950ms` scene holds.

## Commands

```sh
npm --prefix examples/marketing-v2 install
slidevideo validate --storyboard examples/marketing-v2/slidevideo.yaml
slidevideo play --storyboard examples/marketing-v2/slidevideo.yaml
slidevideo build --storyboard examples/marketing-v2/slidevideo.yaml
```
