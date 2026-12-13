# Making of Totality

A flagship narrated walkthrough showing how [Totality](../totality/) was authored and compiled with SlideVideo. Voiced by Gemini `Charon`, it breaks a SlideVideo production into three layers—**Slides**, **Speech & Sound**, and **Effects**—and demonstrates each capability directly with native SlideVideo features and zero external pre- or post-processing.

## Build both outputs

Configure `GEMINI_API_KEY` for Gemini TTS and install the [local English alignment model](../../docs/production.md#recorded-narration-and-local-alignment). From the repository root, run:

```sh
slidevideo build --storyboard examples/making-of-totality/slidevideo.yaml --format mp4,web --offline --quality high --run runs/making-of-totality-01
slidevideo play runs/making-of-totality-01/web
```

During the `interactive-player` scene, SlideVideo's Playwright `flows[]` adapter launches `slidevideo play` against the *Totality* web bundle (building `.slidevideo/totality-web` automatically on first run or whenever `examples/totality/` changes) and records real browser interactions with the player, Companion Panel, YAML snippet copy button, and `♫` music mixer.

## What each chapter demonstrates

| Chapter | Active Layers | SlideVideo Capabilities Shown |
| --- | --- | --- |
| **Three layers of a SlideVideo** (`opening`) | `01` → `02` → `03` | Opening `camera` glide, `spotlight` focus, phrase-cued `reveal` steps assembling the 3-layer Nano Banana 3 isometric stack, and a cue-synced procedural `bell` accent |
| **Where speech meets slides** (`slides-and-cues`) | `01 · SLIDES` + `02 · SPEECH & SOUND` | Agent-authored Slidev deck with four registered Nano Banana 3 eclipse plates merging into `Solar.vue`, word-locked `reveal` (`phrase: the Moon`, `duration_ms: 3500`), `spotlight` + `laser` on the YAML trigger, wipe `underline` on `Corona`, and word-by-word `highlight` (`mode: words`) on `Outer atmosphere` |
| **Highlights, laser, and vector camera** (`effects-stage`) | `01` + `02` + `03 · EFFECTS` | Word-by-word `highlight` across `Sun`, `Moon`, and `Earth`, smooth `laser` path tracing Earth's narrow shadow track, live vector `type: camera` zoom & reset (`#earth-zone`), drawn `arrow` (`motion: { type: draw }`), and `spotlight` under active zoom |
| **Voices and procedural ambient sound** (`voices-and-score`) | `02 · SPEECH & SOUND` | Multi-provider voice switching (`gemini-tts` `Charon` / `Achernar`, `elevenlabs`, `edge-tts`, recorded `WAV`/`MP3` + Whisper word alignment), `soundtrack.procedural` (`preset: ambient`, scene chord shifts, cue-locked `bell` accents), and a `pop` `stamp` badge |
| **Live interactive player review** (`interactive-player`) | Live `flows[]` web capture | Pure-YAML Playwright `flows[]` recording `slidevideo play` on *Totality*: docking the Companion Panel, jumping chapters via live thumbnails, copying a YAML cue snippet, opening the `♫` music control, and applying a live DOM `spotlight` |
| **One storyboard, two outputs** (`outro`) | `01` + `02` + `03` converged | Signature dual-output showcase outro (`slidevideo build --format mp4,web --quality high`) with progressive cue-lit deliverables |
| **Produced with SlideVideo** (`epilogue`) | Full-bleed eclipse horizon (`close`) | Original *Totality* closing horizon slide with live shimmering coronal plasma streamers (`TotalityCloseSolar.vue`), closing revelation line, and ambient score fade-out |

## Artwork and fonts

- `public/layers/layer-1-slides.png`, `public/layers/layer-2-sound.png`, and `public/layers/layer-3-effects.png` are `1024 × 1024` transparent RGBA isometric layer plates generated with Gemini Nano Banana 3 (`gemini-nano-banana-3`) representing **Slides**, **Speech & Sound**, and **Effects**.
- `public/dawn.jpg`, `public/sky.png`, `public/corona.png`, `public/disc.png`, `public/moon.png`, and `public/earth.png` reuse the registered Nano Banana 3 plates from [`examples/totality/`](../totality/README.md#artwork).
- Instrument Serif, Plus Jakarta Sans, and JetBrains Mono `.woff2` subsets are bundled locally under the [SIL Open Font License](public/OFL-LICENSES.txt).
