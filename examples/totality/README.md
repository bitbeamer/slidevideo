# Totality

A short narrated film about a total solar eclipse. It follows the Moon’s shadow to Earth, compares two viewpoints near the path of totality and shows why the corona becomes visible. The geometry is schematic. The illustrated path does not represent a particular eclipse. See [NASA’s guide to eclipse types](https://science.nasa.gov/eclipses/types/) for the science.

## Build the film

Use the [CLI prerequisites](../../README.md#install), configure `GEMINI_API_KEY` for Gemini TTS and install the [local English alignment model](../../docs/production.md#install-the-optional-english-model). The first build sends the narration text to Gemini. Image generation is unnecessary because the deck includes the artwork.

From the repository root, run

```sh
slidevideo build --storyboard examples/totality/slidevideo.yaml --format mp4,web --offline --quality high --run runs/totality-01
slidevideo play runs/totality-01/web
```

The run contains `final.mp4`, WebVTT and SRT captions, and a standalone interactive presentation under `web/`. Use a fresh run directory for subsequent builds. Keep the default speech cache to reuse unchanged lines.

## Follow the effects

Open the interactive player’s companion to copy the cue examples. The [storyboard](slidevideo.yaml) drives the film.

| Shot | What to look for | YAML |
| --- | --- | --- |
| Twilight | The camera moves toward the eclipse over the mountains. | `opening-glide` |
| Alignment | The narration highlights each body by name. The camera moves toward the shadow on Earth. | `name-moon`, `name-sun`, `name-earth`, `approach-earth` |
| The path | The laser traces the narrow band. A spotlight isolates the view outside it. | `trace`, `track-words`, `partial` |
| Totality | The Moon covers the Sun. A wipe underlines “Corona” and a marker follows “Outer atmosphere” word by word. | `eclipse`, `corona-line`, `definition` |
| End card | The score fades over the final image. | `credit`, `fade_out_ms` |

## Change the timing

In [the storyboard](slidevideo.yaml), find the `shadow` segment. Add a few words before “the Moon” and rebuild. The `eclipse` cue finds those words in Achernar’s narration and triggers the first reveal on the eclipse slide. [Solar.vue](components/Solar.vue) moves the Moon across the Sun over 3.5 seconds. Keep the reveal duration and the CSS transition together if you change the crossing speed.

The same slide stays on screen for the corona and the return of daylight. A two-second hold lets the viewer watch totality without narration. The CLI generates the ambient score with seed 73. The web player lets listeners adjust it separately.

## Artwork

[Gemini Nano Banana 3](https://ai.google.dev/gemini-api/docs/image-generation#layer-decomposition) (`gemini-nano-banana-3`) generated a widescreen illustration and separated it into four registered PNG layers.

<details>
<summary>Original image prompts</summary>

**Illustration**

> Produce a widescreen 16:9 scientific illustration for an elegant high budget planetarium feature film, side-by-side separated celestial bodies for motion graphics. Space as seen through a filtered telescope. Sun is a perfect fully visible circular sphere centered at 50% x 50% y, diameter precisely 35 percent of image height. Intricately detailed turbulent amber and golden granulation fills the disc, orange rim, few tiny prominences. Silky white looping corona filaments and delicate wispy radial streamers around Sun fade into the ink black navy sky, no cutoffs, no lens flare. To the LEFT of the sun at 22 percent x, 50 percent y floats the Moon exactly same diameter as Sun, a fully visible round near-black silhouette with very faint charcoal grey lunar crater texture in the earthshine. Black sky gap between discs. Subtle sparse pinprick stars. Deep pure space. No other objects, no earth, no typography, no labels, no border.

**Layer decomposition**

> Decompose this image into exactly 4 separate full-canvas registered layers at the original pixel positions, sizes and scales, no recentering or cropping. (1) opaque dark starfield only, remove both bodies and all glow, fully inpaint, (2) white solar corona streamers and glow ONLY centered around the Sun, on transparent background with feathered alpha, no solid Sun or Moon or stars, (3) the complete circular amber solar disc ONLY with sharp circular limb, no glow, transparent outside the Sun, (4) the full dark round Moon ONLY with subtle crater detail and transparency outside the disc. Do not duplicate any object across layers.

**Opening landscape**

> A fine art large format film photograph of a total solar eclipse at midday seen above a completely still glacial lagoon in Patagonia. Twilight, deep midnight blue sky, cobalt haze and very thin copper sunset band on the horizon. Silhouetted sawtooth Andes and still lake with a faint glimmer below the corona. Off-center composition. A perfect small black eclipsed Sun, with delicate white silver fine wispy radial corona centered at 72% x 35% y, dark disc diameter 10 percent of frame height. One tiny point of diamond light on its upper right edge. Ultra clear deep dark sky across entire left half, no clouds or distractions in that space, for an editorial title to be added later. Horizon 72 percent down. Restrained luminous color, realistic quiet scale and subtle film grain. No people, artificial graphic elements, typography, labels, light streaks or watermarks.

**Earth**

> A single full globe of planet Earth, perfect round outline, scientifically realistic cinematic satellite imagery, western hemisphere centered on Mexico seen from space. Rich deep sapphire blue Pacific ocean, detailed Baja California and North America, tiny jewel-like golden desert tones, white cotton cloud swirls, delicate atmospheric cyan scattering on the limb. Sunlight from left. Western side daylight; right quarter slopes into rich navy night in soft shadow. Entire globe is visible, filling exactly 90 percent of the square frame, centered with equal clear margins on all sides. Isolated on transparent background. No text, graphics, contour lines, haze outside the edge, starfield, sun or moon.

</details>

| Layer | File | Use |
| --- | --- | --- |
| 0 | `public/sky.png` | Star field behind the diagram, path, crossing and credit |
| 1 | `public/corona.png` | Streamers revealed as the glare fades |
| 2 | `public/disc.png` | Solar surface in the close-up and side view |
| 3 | `public/moon.png` | Moving lunar disc |

Each layer is 2720 × 1530. The Sun is centered at (1360, 765) and the Moon at (509, 765). The slide uses circular masks and background positioning to isolate the discs. The diagram uses SVG for the shadow cone and the illustrative path. The eclipse landscape and Earth are additional Nano Banana 3 illustrations. Instrument Serif and Plus Jakarta Sans are bundled under the [SIL Open Font License](public/OFL-LICENSES.txt).
