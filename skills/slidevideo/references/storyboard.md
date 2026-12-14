# Storyboard reference

## Purpose and format

The storyboard is the editable source for playable docs, walkthroughs and explainers. Combine app flows, vector diagrams, code in scene resources, clips, cards and slides. A default web build writes [`webvideo.json`](https://webvideo.dev/schemas/webvideo.v1.json) for the interactive player. Use `slidevideo build --mp4` for a video file or `--format web,mp4` for both. The CLI derives speech audio, transcript alignment, resolved timing, observed events and recordings from it. Those generated artifacts are separate from the YAML.

The conventional filename is `slidevideo.yaml`. A `.yml` filename also works through `--storyboard`. Relative `deck`, `media[].src`, and `overlays[].src` paths resolve from the storyboard directory, not the shell's working directory.

The bundled [JSON schema](../../../schemas/storyboard.v1.json) defines field syntax. Run `slidevideo validate --storyboard slidevideo.yaml` to check references and presentation capabilities. Timing resolution checks the schedule against actual speech and media. All defined objects reject extra fields except the provider-specific `voice.options` object. Its adapter rejects unknown options.

IDs and slide targets use `^[a-zA-Z][a-zA-Z0-9_-]*$`. They start with an ASCII letter, followed by letters, digits, underscores or hyphens. IDs are globally unique across media, narration, scenes, scene actions and cues. References reuse those IDs. Derived schedule IDs, such as `opening:slide`, are not authored IDs.

## Root fields

| Field | Required | Meaning |
| --- | --- | --- |
| `version` | Yes | Schema version. Always `1`. |
| `viewBox` | No | Logical stage in CSS pixels. Use even integer dimensions, 640–3840 wide and 360–2160 high. Defaults to 1920 × 1080. |
| `deck` | Conditional | Nonempty path to an existing Slidev `.md`, Reveal.js `.html`, Marp `.md`, or native PowerPoint `.pptx` input. Required whenever any scene uses `slide`; optional for storyboards containing only standalone `media`, `flow`, `card`, or `diagram` scenes. Playwright `.mjs`/`.js` flows belong in `flows[]`, not `deck`. |
| `voice` | No | Default for segments without `audio` or their own `voice`. |
| `alignment` | No | Optional local timing settings, independent of voice options. |
| `flows` | No | Optional array of declared Playwright live web app flows referenced by `scenes[].flow`. Each entry is either an inline pure-YAML declarative flow (`{ id, url, locale?, cursor?, storage_state?, server?: { command, cwd?, ready_url?, timeout_ms?, inputs? }, setup?, beats: [{ id, notes?, duration_ms?, ops?, steps?: [{ id?, duration_ms?, ops }] }] }` using ops `navigate`, `click`, `fill`, `type`, `press`, `hover`, `scroll`, `select`, `wait_for`, `wait`, with `selector`/`role`+`name`/`text`, 1-based `occurrence`, `optional: true`, and `env` for secret inputs) or a `.mjs`/`.js` module escape hatch (`{ id, src }`). |
| `media` | No | Array of declared source media. Defaults to `[]`. |
| `soundtrack` | No | [Local music or a generated score](#soundtracks) for MP4 and web exports. |
| `mix` | No | Narration gain and peak ceiling for the MP4 mix. |
| `narration` | No | Array of text segments. Defaults to `[]` for silent or source-audio-only productions. |
| `scenes` | Yes | Ordered scenes and their sequential actions. Total resolved production duration must be positive. |
| `cues` | No | Array of phrase-driven or video-anchored actions. Defaults to `[]`. |
| `annotations` | No | Array of phrase-triggered, video-anchored, or speech-following slide annotations (`highlight`, `underline`, `spotlight`, `laser`, `stamp`, `arrow`). Defaults to `[]`. |
| `overlays` | No | Frame-fixed image layers for the exported video. |
| `branding` | No | Optional frame-fixed stage chrome (`logo`, `title`, `subtitle`, `mode: corner \| split \| header \| footer \| frame`, `position`, `accent`, `background`, `text`, `font`, `opacity`, `frame_radius`, `frame_padding`, `hide_in_scenes`). |

Use `viewBox: { width: 1280, height: 800 }` in `slidevideo.yaml` for a 16:10 stage. The default stage is 1920 × 1080 CSS pixels. WebVideo stores these dimensions in `webvideo.json` as `viewport`. MP4 defaults to the stage size at 30 fps. Pass `--width` and `--height` together to change MP4 resolution while preserving the aspect ratio. Use `--fps` to change the frame rate.

## Voice fields and provider options

A voice object has required nonempty strings `provider` and `voice`, plus optional `options`. A narration segment's `voice` replaces the root voice object for that segment. Options are not merged between the two objects.

| Provider | `voice` | Supported options |
| --- | --- | --- |
| `edge-tts` | Edge voice name, such as `en-US-AriaNeural`. | `rate`, `volume` and `pitch`. |
| `elevenlabs` | ElevenLabs voice ID available to the account. | `model_id`, `stability`, `similarity_boost` and `speed`. |
| `gemini-tts` (also `gemini`) | A [Gemini TTS](https://ai.google.dev/gemini-api/docs/speech-generation) voice such as `Kore` or `Puck`. | `model_id` and `style`. |

Edge option values are strings. `rate` and `volume` require a sign, integer and `%`, such as `+10%` or `-5%`. `pitch` requires a sign, integer and `Hz`, such as `+0Hz`. These affect synthesized narration. `play.volume` separately controls source-media audio.

ElevenLabs option values are:

| Option | Accepted value | Omission behavior |
| --- | --- | --- |
| `model_id` | String model identifier. | The adapter selects `eleven_multilingual_v2`. |
| `stability` | Number from 0 to 1. | Provider default. |
| `similarity_boost` | Number from 0 to 1. | Provider default. |
| `speed` | Number from 0.7 to 1.2. | Provider default. |

Gemini detects the language from the text. Use `style` for spoken direction such as tone and pace. The supported models are `gemini-3.8-flash-tts` (default) and `gemini-3.8-flash-lite-tts`. Both names for the provider resolve to `gemini-tts` in policy checks and cache entries.

```yaml
voice:
  provider: gemini-tts
  voice: Kore
  options:
    model_id: gemini-3.8-flash-tts
    style: "Warm, conversational, with a slow pace"
```

Gemini supplies audio without timestamps. For phrase cues and `follow` annotations, install [local word alignment](production.md#recorded-narration-and-local-alignment).

Run `slidevideo setup --provider gemini-tts` to save a key as `gemini_api_key` in the mode-`600` per-user `config.json`. Alternatively, set `GEMINI_API_KEY` in the environment or a mode-`600` `.env` file in the working directory. The environment takes precedence over `.env`, then saved settings.

Credentials never belong in YAML. Run `slidevideo setup` in a terminal or `slidevideo setup --install --json` in a non-interactive shell to prepare speech providers. Interactive setup saves one ElevenLabs API key and optional custom API base URL (such as `https://api.eu.residency.elevenlabs.io` for EU data residency keys) in the mode-`600` per-user config file reported by `slidevideo setup --manual --json`. In non-interactive shells, set `ELEVENLABS_API_KEY` and optional `ELEVENLABS_BASE_URL` in the environment or a mode-`600` `.env` file, or save `"elevenlabs_api_key"` and `"elevenlabs_base_url"` in that mode-`600` `config.json`. Edge uses the pinned local Python adapter. List valid Edge voice names with `<edge-python> -m edge_tts --list-voices` using the `python` path from `slidevideo setup --manual --json`. List ElevenLabs voice IDs from the ElevenLabs dashboard or `<base-url>/v1/voices` using the `xi-api-key` header. Provider and voice selection remain in the storyboard.

## Media declarations

Each `media` item has required `id` and nonempty `src`. The ID identifies the controlled element in the presentation. The source file supplies measured duration and, when selected, audio for assembly.

For Slidev, the ID matches the actual media element's `id`. For PowerPoint, it matches the embedded video's `Shape.Name`. The declared source must match the actual presented media bytes. A visually similar re-encode is not the same source.

## Soundtracks

Choose one music source. A local file starts at the presentation origin and plays across scene boundaries. SlideVideo trims it to the film length. Short files stop unless you set `loop: true`. The fades apply once, at the beginning and end of the resulting music.

```yaml
soundtrack:
  src: ./music/ambient.wav
  loop: true
  volume_db: -18.6
  fade_in_ms: 1500
  fade_out_ms: 2500
mix:
  narration_db: 3
  limiter: 0.82
```

For generated music, replace the `soundtrack` block with the following example and substitute a cue ID from your storyboard for `eclipse`. The local `ambient` preset changes chords at scene boundaries. Each optional bell starts at the resolved cue time, including its offset. Changing the narration moves the bell with the cue.

```yaml
soundtrack:
  procedural:
    preset: ambient
    seed: 73
    accents:
      - { cue: eclipse, sound: bell }
  volume_db: -18.6
  fade_out_ms: 1350
```

- Use `preset: ambient` and `sound: bell` with this CLI. Omit `procedural.options` because `ambient` has no preset-specific settings. A newer preset can use the same storyboard version and still require a newer CLI.
- `seed` accepts integers from 0 to 4294967295 and defaults to 0. Use each cue once. Only file sources accept `loop`.
- `fade_in_ms` and `fade_out_ms` default to 0. Use whole milliseconds from 0 to 2147483647. Each fade is capped at the music duration.
- `volume_db` and `narration_db` accept −96 to +24 dB and default to 0 dB. Each source clip keeps its own `play.volume`.
- In MP4 builds with either block present, `limiter` sets the linear peak ceiling from 0.0625 to 1 (default 1) before AAC encoding. Decoded AAC peaks can differ slightly. Omit both blocks to keep the original mix.

Web exports keep one music file alongside the individual narration clips. The player starts at the authored music level. Select **♫** to adjust the music volume or mute the score independently. Master mute silences all tracks. The `mix` settings apply only to MP4. Live preview with `slidevideo dev` omits music. Music leaves the timeline and captions unchanged.

## Narration segments

Each `narration` item has required `id` and nonempty `text`, plus either an optional complete `voice` override or an `audio` path to a WAV or MP3 relative to the storyboard. A recording takes precedence over the root voice. Every segment must be referenced by exactly one sequential `speak` action. Unscheduled segments and multiple scheduling of one segment fail validation.

Use `alignment: { provider: auto, engine: whisper, language: en }` for native timestamps with local English fallback. Set `provider: echogarden` to require local timing or `provider: none` to skip supplemental alignment. Without timing, use sequential actions. Word cues require aligned speech.

The spoken duration comes from the recorded or generated audio. The YAML has no narration-duration field. Cue phrases match the paired alignment transcript, whose form can be original or provider-normalized text.

## Scenes

| Field | Required | Meaning |
| --- | --- | --- |
| `id` | Yes | Stable scene ID. |
| `slide` | Exclusive with `media`, `flow`, `card`, and `diagram` | Actual starting slide target in `deck` (Slidev `.md`, Reveal.js `.html`, Marp `.md` with `marp: true`, or PowerPoint `.pptx`). Selects that slide at scene start and resets its reveal count. |
| `media` | Exclusive with `slide`, `flow`, `card`, and `diagram` | Declared media ID for a standalone MP4 scene separate from `deck` (such as an intro/outro branding bumper with `audio: source` or a mid-deck/deck-free screen recording). Reads frames directly from `media[].src` in FFmpeg without embedding video into `slides.md` or `.pptx`. |
| `flow` / `beat` | Exclusive with `slide`, `media`, `card`, and `diagram` | Declared flow ID from `flows[]` and starting beat ID in that Playwright flow (inline YAML or `.mjs`/`.js` module). Supports `speak`, `hold`, `slide` (beat switch), and `reveal` (1-based `steps[]`), plus live DOM `element`, ARIA `role` (`{ type: role, role, name?, exact?, occurrence? }`), and `text` annotations; disallows deck-embedded `play`. |
| `card` | Exclusive with `slide`, `media`, `flow`, and `diagram` | Deck-free title, section, or outro card (`{ layout: title \| section \| outro, title, subtitle?, badge? }`) rendered with bundled OFL fonts. Supports `speak`, `hold`, `camera`, and coordinate annotations. |
| `diagram` | Exclusive with `slide`, `media`, `flow`, and `card` | Standalone vector diagram file (`.excalidraw`, `.mmd`, or `.svg`) with optional `theme: light \| dark`. Excalidraw files render with `@excalidraw/utils` `exportToSvg` (100% Excalidraw parity) and expose Excalidraw Frames (`[data-frame="..."]`), elements (`#id` / `[data-excalidraw-id="..."]`), groups (`[data-group="..."]`), and SVG `<text>` targets for `camera` and annotations. Supports `speak`, `hold`, and `camera`; disallows `slide`, `reveal`, and `play`. |
| `actions` | No | Ordered array of sequential actions (defaults to `[]`). Standalone `media` scenes support `play` (referencing the scene's `media`, including `overflow: continuous \| freeze \| fit_video`), `speak`, and `hold`, and disallow `slide` and `reveal`. |
| `duration_ms` | No | Nonnegative fixed total scene duration, including its actions. Remaining time becomes a final hold. Actions that exceed it fail resolution. |
| `title` | No | Optional chapter label shown in branding chrome, the segmented chapter bar, and the Companion Panel. |
| `branding` | No | Set to `false` to hide branding on this scene, or pass an override object (`mode`, `position`, `title`, `subtitle`, `accent`, `background`, `text`, `font`, `opacity`). |
| `resources` | No | Optional interactive companion resources (`links?: [{ label, url }]` with `http:`/`https:`/`mailto:` URLs, `snippets?: [{ label?, language?, kind?: terminal \| code, code }]`) merged with links and fenced code blocks extracted automatically from slides. |

Scenes execute in array order. Slide scenes can navigate across slides, and several scenes can start on the same slide. Standalone `media` scenes support video-anchored `cues`, normalized coordinate annotations (`region`, `point`, `path`, `connector`), and `hide_in_scenes` on global `overlays` (so persistent corner logos stay clear of branding bumpers).

Example interleaving an intro branding bumper with a presentation slide:

```yaml
media:
  - id: intro-bumper
    src: ./assets/brand-intro.mp4
scenes:
  - id: intro
    media: intro-bumper
    actions:
      - id: play-intro
        type: play
        media: intro-bumper
        audio: source
        volume: 1
  - id: main
    slide: overview
    actions:
      - id: speak-main
        type: speak
        segment: overview-narration
```

## Sequential actions

Every scene action has required `id` and `type`. The other fields depend on the type. Durations are nonnegative numbers in milliseconds, not seconds. Each action starts after the preceding sequential action finishes.

| Type | Other required fields | Optional fields | Duration and behavior |
| --- | --- | --- | --- |
| `speak` | `segment` | None | Plays the referenced narration segment for its measured audio duration. |
| `slide` | `target` | `duration_ms` (default `0`) | Selects the target slide and resets reveals. Reserves the declared settling interval. The deck supplies the visual transition. |
| `reveal` | `click` | `duration_ms` (default `0`) | Advances to an integer click step of at least 1 on the active slide. Reserves the complete effect duration. |
| `hold` | `duration_ms` | None | Adds waiting time without issuing a visual or audio action. Independent cues and audio can continue. |
| `play` | `media` | `audio` (default `source`), `volume` (default `1`, `0` when `muted`), `trim_start_ms`, `trim_end_ms`, `rate`, `overflow`, `min_rate`, `max_rate` | Plays declared media. Duration is the selected source interval divided by playback rate, plus any resolved beat holds or rate fits. |

`segment` references a narration ID. `target` is a slide target. `media` references a declared media ID. A reveal's `click` is the target step, not a count of extra clicks. Clicks advance until a slide selection resets them.

### Play options

| Field | Accepted values and defaults |
| --- | --- |
| `audio` | Optional `source` (default) or `muted`. `source` requires an audio stream in the declared media. |
| `volume` | Optional number from 0 to 4. Defaults to `1` (unchanged gain) when `audio: source`, and `0` when `audio: muted`. Applies to source audio, not narration. |
| `trim_start_ms` | Optional nonnegative source position. Default `0`. |
| `trim_end_ms` | Optional nonnegative source position. Default source duration. Must be after the start and no later than source duration. |
| `rate` | Optional number from 0.5 to 2. Default `1`. Picture and source audio use the same rate. |
| `overflow` | Optional `continuous` (default), `freeze`, or `fit_video` on scene `play` actions. Controls what happens when video-anchored `speak` cues overrun the next beat or clip end: `continuous` fails resolution with exact overrun milliseconds, `freeze` pauses the video on the beat frame until speech finishes, and `fit_video` computes a bounded playback rate for the overrunning interval. |
| `min_rate` / `max_rate` | Optional numbers from 0.5 to 2 (default `0.75` and `1.3`). Valid only with `overflow: fit_video`; `min_rate` cannot exceed `max_rate`. |

The duration formula is `(trim_end_ms - trim_start_ms) / rate`, with omitted trims replaced by their defaults, extended by any `freeze` holds or `fit_video` rate adjustments when video-anchored `speak` cues are attached. Schema acceptance does not imply adapter support. Native PowerPoint currently requires rate `1` and `overflow: continuous` and supports optional `trim_start_ms` and `trim_end_ms`.

Source-audio volume is an explicit fixed gain. The storyboard has no automatic ducking option.

## Phrase cues

Each cue has required `id`, `at` and `action`. Cues run independently of the sequential scene cursor. A cue can change slides or reveal content while one narration segment continues.

| `at` field | Required | Meaning |
| --- | --- | --- |
| `segment` | Yes | Narration segment containing the phrase. |
| `phrase` | Yes | Nonempty exact text to find in that segment's alignment transcript. |
| `occurrence` | No | One-based integer of at least 1. Required to disambiguate repeated matches. |
| `boundary` | Yes | `start` uses the first aligned unit's start. `end` uses the last aligned unit's end. |
| `offset_ms` | No | Optional number added to that boundary (default `0`). Negative values lead the phrase, positive values delay the action. |

The cue's `action` is `slide`, `reveal` or `play`, with the same fields as a sequential visual action except it has no nested `id`. The cue's own ID identifies the action. `hold` is not a cue action; `speak` is allowed only on media-anchored cues.

### Video-anchored cues

A cue or annotation `at` can also anchor to a scene `play` action using `{ media, time_ms, play?, offset_ms? }` instead of a phrase cue:

| `at` field | Required | Meaning |
| --- | --- | --- |
| `media` | Yes | Declared media ID played by a scene `play` action. |
| `time_ms` | Yes | Nonnegative source timestamp inside the clip's `[trim_start_ms, trim_end_ms]` window. |
| `play` | No | Scene `play` action ID. Required when the same `media` is played more than once. |
| `offset_ms` | No | Optional millisecond offset added to `time_ms`. |

Media-anchored cues support `speak`, `reveal`, `slide`, and `play` actions. A media-anchored `speak` cue also accepts optional `align: { phrase, occurrence?, boundary, offset_ms? }` to land a specific spoken phrase boundary on `time_ms` using TTS alignment (`speak.start_ms = target_ms - phrase_offset_ms`). Each narration segment must still be scheduled exactly once across `scenes[].actions` and `cues`. When `overflow: freeze` or `overflow: fit_video` splits or adjusts the clip, media-anchored `reveal` cues and `annotations` shift in lockstep with the resolved video slices.

Example of a beat-synced screen recording with `overflow: freeze` and phrase-to-frame alignment:

```yaml
scenes:
  - id: walkthrough
    slide: demo
    actions:
      - id: play-demo
        type: play
        media: demo-video
        audio: muted
        volume: 0
        overflow: freeze
cues:
  - id: say-open
    at: { media: demo-video, time_ms: 0 }
    action: { type: speak, segment: beat-1 }
  - id: say-deploy
    at: { media: demo-video, time_ms: 6400 }
    align: { phrase: "click Deploy", boundary: start }
    action: { type: speak, segment: beat-2 }
  - id: reveal-callout
    at: { media: demo-video, time_ms: 6400 }
    action: { type: reveal, click: 1, duration_ms: 300 }
```

The resolved start is the narration segment's scheduled start plus its aligned phrase boundary plus `offset_ms`. The action starts at that time. For slide and reveal actions, `duration_ms` is a settling allowance, not an instruction to complete at the phrase boundary.

Phrase matching requires exact text and aligned unit boundaries. For word alignment, a phrase must start and end at available word boundaries. Missing alignment, absent phrases, ambiguous occurrences or unavailable boundaries fail resolution. Guessed word timings are not a fallback.

A cue never lengthens the production. Its entire action must fit between time zero and the sequential production's end. An explicit sequential hold can provide room when intended.

## Timing and conflict rules

Speech and media lengths are measured before capture. A phrase cue does not stop or delay its narration. Sequential `speak` actions wait for the complete segment, so an action after speech occurs after that speech unless authored as an independent cue.

Competing slide/reveal actions cannot overlap. Repeated playback of the same media cannot overlap. A later slide selection cannot interrupt active media. Reveals must advance on the active slide. Native PowerPoint adds stricter rules for consecutive clicks and competing native operations, including playback of different video shapes.

The storyboard reserves intended durations. The resolved schedule establishes exact planned times. Execution events record what actually occurred, and optional decoded-frame checks evaluate only their stated coverage. A successful normal build is not timing acceptance.

## Presentation-specific authoring

| Concern | Slidev `.md` | Native PowerPoint `.pptx` |
| --- | --- | --- |
| Slide targets | Authored frontmatter `name`, otherwise `slide-<one-based effective index>`. Imports and filtering affect that index. | Unique native `Slide.Name`, or unambiguous `slide-<SlideID>`. SlideID is not the slide position. Names must also fit the YAML target syntax. |
| Reveals | Native click-driven content, such as `v-click`. Steps advance and must fit known or runtime-checked bounds. | Consecutive finite `MainSequence` click groups (entrance, emphasis, exit, and motion presets). The declared duration must cover the complete native group. |
| Slide changes | Authored deck transition, with a matching settling allowance. | Cuts or finite native slide transitions, plus optional automatic pre-click entry animations. Timed advancement, hidden slides, and interactive sequences are unsupported. |
| Video | Managed media element with a matching declared source. Trims, rates, video-anchored cues, and `overflow` policies follow the shared action contract. | Embedded video at rate `1` and `overflow: continuous` with exact source-byte matching and optional storyboard `trim_start_ms` / `trim_end_ms`. No native trim, autoplay, loop, rewind, or fullscreen transform. |
| Runtime | Playwright-controlled Chromium and the playback addon. | Windows desktop PowerPoint and FFmpeg native window capture on an unlocked interactive desktop. |
| Viewport and aspect ratio | Scales the deck to `--width` and `--height`, letterboxing when the aspect ratio differs from the slide canvas. | Scales the deck to `--width` and `--height`, letterboxing when the aspect ratio differs from the slide size and sizing the capture window dynamically to the monitor bounds. |

Linked or online media and unsupported dynamic PowerPoint objects fail capability validation. Run `slidevideo inspect --deck <file> --json` to list slide targets, `slide-<SlideID>` aliases, click counts, native click-group durations, media IDs, and unsupported native features before scheduling them in the storyboard.

## Minimal authored example

This structural example assumes an existing 16:9 deck with a valid `overview` slide target. The supplied deck determines the actual path and target.

```yaml
version: 1
deck: ./slides.pptx
voice:
  provider: edge-tts
  voice: en-US-AriaNeural
narration:
  - id: welcome
    text: "Here is the main idea."
scenes:
  - id: opening
    slide: overview
    actions:
      - id: say-welcome
        type: speak
        segment: welcome
      - id: opening-hold
        type: hold
        duration_ms: 1000
```

For Slidev, set `deck` to your Markdown presentation path, such as `./slides.md`, and use its slide's frontmatter name as the scene's `slide` value.

## Revision effects and unsupported fields

Changing narration text, voice, provider options or adapter version invalidates the matching speech cache entry. The new audio has new paired alignment. Dependent phrase cues and the timeline are resolved again. Old audio, alignment or hand-edited generated timestamps cannot establish the new timing.

Changing only a hold can reuse unchanged speech through a matching cache. A changed storyboard or deck requires a new run. Existing completed stages cannot be resumed against edited inputs.

The YAML has no fields for output dimensions, frame rate, output filenames, run directories, caches, credentials, timeouts, or timing-verification mode. Those belong to CLI options or the environment. It also has no arbitrary absolute action timestamp or dedicated settings for captions or automatic ducking. Extra fields are rejected rather than silently interpreted.

## Branding and deck-free title cards

Optional top-level `branding` configures frame-fixed logo, typography, and stage chrome across `build` (`mp4` and `web`), `dev`, and `play`:

```yaml
branding:
  logo: ./brand-logo.svg          # optional storyboard-relative .png or path-only .svg
  title: Product Tour             # optional presentation title
  subtitle: 2026 Overview         # optional fallback when a scene has no title
  mode: frame                     # corner (default) | split | header | footer | frame
  position: top-left              # only for mode: corner (top-left | top-right | bottom-left | bottom-right)
  accent: "#38bdf8"               # #RRGGBB
  background: "#0f172a"           # #RRGGBB
  text: "#f8fafc"                 # optional #RRGGBB (auto-contrasted from background when omitted)
  font: sans                      # bundled OFL font: sans | mono | serif
  opacity: 1                      # (0, 1]
  frame_radius: 0.016             # [0, 0.08] rounded corner radius in mode: frame
  frame_padding: 0.045            # [0.02, 0.15] outer margin in mode: frame
  hide_in_scenes: [outro]         # optional scene IDs where branding chrome is hidden
```

Each scene may also declare `title` (shown as the active chapter label in branding chrome and in the player scene selector) and `branding: false` or an object override (`mode`, `position`, `title`, `subtitle`, `accent`, `background`, `text`, `opacity`). In `mode: split`, the logo pill renders in the top-left corner and the active topic/chapter pill renders in the top-right corner. In `mode: frame`, scene content is inset inside a rounded container on `branding.background` and `AnnotationGeometry` maps into that inset content rectangle so all annotations and `type: camera` moves stay aligned while branding remains frame-fixed above content and below `overlays`.

Deck-free title, chapter, and outro cards use `scenes[].card` without requiring a Slidev or PowerPoint `deck`:

```yaml
scenes:
  - id: intro
    title: Intro
    card:
      layout: title               # title | section | outro
      title: Welcome to Acme
      subtitle: Fast narrated demos
      badge: Release 2.0          # optional accent pill
    duration_ms: 2500
    actions: []
```

Card scenes render full-bleed with `branding` tokens by default (omitting outer branding chrome unless `scenes[].branding` is explicitly set to an object override) and support `speak`, `hold`, `camera` (`region`/`slide`), and coordinate-only annotations (`region`, `point`, `path`, `connector`). All branding and card text is validated against the bundled OFL fonts (`BRANDING_GLYPH`).

## Marker highlights

The [storyboard schema](../../../schemas/storyboard.v1.json) accepts optional `annotations` (`highlight`, `underline`, `spotlight`, `laser`, `stamp`, and `arrow`; camera pan and zoom use `type: camera` actions in `scenes[].actions` or `cues`). All coordinates and dimensions are normalized (`0..1`). Each annotation has globally unique `id`, `scene`, `target`, and `effect` fields, `appearance` (optional for `highlight`, `underline`, `spotlight`, `laser`, and `arrow`; required for `stamp` because at least one of `text` or `symbol` is needed), optional `motion` where the effect defines it, and **one** of two timing forms:

- **Explicit duration (`at` + `duration_ms`):** `at` uses either the phrase-cue fields (`segment`, `phrase`, optional `occurrence`, `boundary`, `offset_ms`) or an explicit nonnegative scene-relative millisecond offset (`number`), and `duration_ms` supplies a positive lifetime in milliseconds.
- **Speech-following (`follow`):** `follow` derives exact aligned `[start_ms, end_ms)` intervals from retained speech alignment, either spanning a phrase (`mode: phrase`) or stepping word by word across a `type: text` target (`mode: words`, the default).

When `at` uses a phrase cue or `follow` is used, the referenced narration `segment` must be scheduled in `scene`.

```yaml
annotations:
  - id: title-marker
    scene: opening
    target:
      type: element
      selector: h1
    effect: highlight
    appearance:
      color: '#ffff00'
      opacity: 0.35
      padding: { x: 0.005, y: 0.005 }
    at:
      segment: introduction
      phrase: A storyboard
      boundary: start
    duration_ms: 2000
```

Run `slidevideo inspect --deck <file> --json` or `slidevideo inspect --storyboard slidevideo.yaml --json` in your presentation folder to find targets in your deck before adapting this example.

| Target | Fields | Adapter |
| --- | --- | --- |
| Region | `type: region`, `x`, `y`, `width`, `height` | Both. Coordinates use the top-left slide origin, with `x` and `width` relative to slide width and `y` and `height` relative to slide height. |
| Element | `type: element`, nonempty CSS `selector` | Slidev. Matches one visible element in the active audience slide. |
| Shape | `type: shape`, positive integer `id` | PowerPoint. Matches one native shape ID on the active slide, returned by inspection. Names are descriptions, not identities. |
| Text | `type: text`, nonempty `text`, optional `container`, optional `occurrence` | Both. Matches visible rendered slide text (whitespace runs collapse to single spaces) without modifying the deck. Optional `container` narrows lookup to `{ type: element, selector }` in Slidev or `{ type: shape, id }` in PowerPoint; optional one-based `occurrence` disambiguates repeated matches. Wrapped text emits one fragment per visual line rather than one bounding box across unrelated text. |

### Speech-following timing (`follow`)

Use `follow` instead of `at` + `duration_ms` when an annotation should track spoken alignment directly:

| `follow` field | Required | Meaning |
| --- | --- | --- |
| `segment` | Yes | Narration segment scheduled in the annotation's `scene`. |
| `phrase` | No | Exact non-whitespace substring in that segment's alignment transcript. Omit to follow the entire segment. |
| `occurrence` | No | One-based integer of at least `1` to disambiguate a repeated `phrase`. Requires `phrase`. |
| `mode` | No | `words` (default, requires `target.type: text`) or `phrase` (accepts any target type). |
| `offset_ms` | No | Millisecond shift applied equally to aligned start and end boundaries. Defaults to `0`. |
| `linger_ms` | No | Nonnegative post-word dwell in milliseconds added to aligned end boundaries, clamped to the next word's start and any upcoming reveal, slide, or scene boundary. Defaults to `180`; set `0` for raw acoustic end boundaries. |
| `tokens` | No | Optional array of `{ text, occurrence?, phrase, phrase_occurrence? }` mappings for editorial differences between slide text and spoken narration. Requires `mode: words`. |

- **`mode: words` (word-by-word read-along):** Expands into one resolved interval per word (`<id>:1`, `<id>:2`, ...), slicing `target.text` to each word's UTF-16 range. Default `linger_ms: 180` bridges brief consonant micro-gaps so adjacent words step smoothly without a 1–2 frame blink while clearing naturally during real speech pauses (`linger_ms: 0` uses raw acoustic ends). Minor boundary overlaps clamp the earlier word's end to the next word's start, and zero-duration or non-advancing intervals fail with `ANNOTATION_DURATION` or `ANNOTATION_ORDER`. When `tokens` is omitted, `target.text` and the spoken window must have the same word count and canonical words (ignoring case and surrounding punctuation), or resolution fails with `FOLLOW_TEXT_MISMATCH`.
- **`mode: phrase` (exact spoken span):** Keeps one resolved annotation from the first aligned unit's start to the last aligned unit's end of `phrase` (or the whole segment) plus `linger_ms` without guessing `duration_ms`.

```yaml
annotations:
  - id: read-along
    scene: opening
    target:
      type: text
      container: { type: element, selector: '#hero-copy' }
      text: Every word lands on beat.
    effect: highlight
    appearance:
      color: '#D8FF69'
      opacity: 0.55
      blend: darken
      padding: { x: 0.002, y: 0.003 }
    follow:
      segment: introduction
      phrase: Every word lands on beat
      mode: words

  - id: editorial-items
    scene: opening
    target:
      type: text
      text: zoom · callouts · arrows
    effect: highlight
    appearance:
      color: '#D8FF69'
      opacity: 0.5
      blend: darken
    follow:
      segment: introduction
      phrase: zoom, callouts, and arrows
      mode: words
      tokens:
        - { text: zoom, phrase: zoom }
        - { text: callouts, phrase: callouts }
        - { text: arrows, phrase: arrows }
```

Regions require `x` and `y` in `[0,1]`, positive `width` and `height` at most one, and `x + width` and `y + height` at most one. Appearance color is `#RRGGBB`, and opacity is greater than zero and at most one. Highlight padding has normalized `x` and `y` from zero to one, applied on each side relative to slide width and height (for `type: text` targets, horizontal padding is capped proportionally to the measured line height so word-level highlights stay clear of inter-word spaces and neighboring words). Expanded rectangles clip to slide bounds. Pixel mapping uses the actual captured slide-content rectangle, including letterboxing, rather than assuming the slide fills the output. Edges round outward to captured pixels before clipping.

Optional `appearance.blend` accepts `source-over` or `darken`, with `source-over` as the default. `darken` combines each channel using the darker source or captured value before applying opacity, keeping dark lettering legible on light backgrounds.

Optional `appearance.bottom_border` has required `color`, `opacity`, and `height` fields. Color and opacity use the fill ranges, and `height` is greater than zero and at most one, relative to actual slide-content height. The accent extends below the padded rectangle and clips to slide and viewport bounds. It uses normal alpha compositing and the fill's half-open interval. A height of `1/300` represents a 3-pixel accent in a 900-pixel-high source slide. Authored YAML must use the numeric value, such as `0.0033333333333333335`.

Requested final-frame verification reports fill and bottom-border checks separately. Thin accents below two output pixels are unobservable under `yuv420p` chroma subsampling and fail requested proof explicitly. Normal production leaves timing unevaluated.

The duration is positive milliseconds. An interval containing no output frame at the selected frame rate fails with `ANNOTATION_FRAME_RANGE`. Intervals are half-open `[start,end)` and do not extend scenes. They must fit one scene, slide visit, and settled reveal state. An annotation may end at a navigation or reveal boundary, and it cannot cross one or start during settling. Array order sets the drawing order, so later annotations draw above earlier ones. The first active frame is the first output frame at or after the resolved start, and removal begins on the first frame at or after the end.

Targets are stationary, visible, and axis-aligned. Missing, ambiguous, hidden, rotated, reflected, masked, clipped, or moving targets fail with annotation context (including Slidev SVG `<g>` groups, and rotated or warped WordArt text frames for PowerPoint `type: text` targets). Slidev excludes navigation, notes, and duplicate hidden slide instances and samples geometry each animation frame. Native PowerPoint shape support includes stationary unrotated groups, group members, and cropped pictures, while excluding hidden, rotated, flipped, 3D, paragraph-animated, moving or resized, exited, and hide- or dim-after-animation targets; supported animations must have settled. PowerPoint schedules native geometry samples 50 ms apart. Movement above 0.5 output pixels invalidates the target. Sampling checks the documented stationary subset rather than tracking moving targets or recognizing pixels.

For a PowerPoint shape, use a target such as `{ type: shape, id: 2 }` when `slidevideo inspect --deck slides.pptx --json` or `slidevideo inspect --storyboard slidevideo.yaml --json` lists that ID on the selected slide without unsupported shape diagnostics.

Raw captures contain no annotations. The shared assembler draws them after capture without stretching narration or freezing slide animation. Normal output retains timing `not_evaluated`. Requested timing verification decodes final frames at native output resolution and checks the expected visible and clear states near interval boundaries. Tiny, low-contrast, or obscured regions, or an end with no following output frame, fail requested proof explicitly.

## Underline annotations

Use `effect: underline` in `annotations` to draw a standalone horizontal stroke under a stationary `region`, Slidev `element`, PowerPoint `shape`, or visible `text` target (with either `at` + `duration_ms` or `follow` timing) without drawing a box fill.

```yaml
annotations:
  - id: title-underline
    scene: opening
    target:
      type: element
      selector: h1
    effect: underline
    appearance:
      color: '#2563eb'
      opacity: 0.95
      style: solid
      width: 0.006
      offset: 0.004
      padding_x: 0.005
    motion:
      type: wipe
      in_ms: 250
      out_ms: 200
    at:
      segment: introduction
      phrase: A storyboard
      boundary: start
    duration_ms: 2000
```

Underline `appearance` accepts these fields:

- `color` is `#RRGGBB`, and `opacity` is greater than zero and at most one.
- Optional `blend` accepts `source-over` or `darken` and defaults to `source-over`.
- Optional `style` accepts `solid` or `dashed` and defaults to `solid`. Dashed underlines anchor dash positions to the left edge of each fragment so dashes do not slide during an exit wipe.
- `units` is `normalized`.
- `width` is greater than zero and at most one, scaled by the captured slide-content height to determine stroke thickness.
- Optional `offset` ranges from `-1` to `1` in normalized slide-height units and defaults to `0`, placing the top of the stroke along the target's bottom edge. Positive values move the stroke downward, and negative values pull it upward inside the target box.
- Optional `padding_x` ranges from `0` to `1` in normalized slide-width units and defaults to `0`, extending the stroke horizontally on both sides before slide-content clipping.

Optional `motion` accepts `{ type: wipe, in_ms, out_ms }`. `in_ms` and `out_ms` are nonnegative durations in milliseconds and default to `0`. `in_ms` sweeps the right edge of the underline from left to right at the start of the interval, and `out_ms` sweeps the left edge from left to right at the end. When `in_ms + out_ms` exceeds `duration_ms`, validation fails with `ANNOTATION_MOTION`.

When a static `region` underline places the stroke completely outside `[0, 1]` vertically (`y + height + offset >= 1` or `y + height + offset + width <= 0`), validation fails with `ANNOTATION_BOUNDS`. When runtime slide-content clipping reduces an underline fragment's width or height to zero pixels, assembly fails with `ANNOTATION_GEOMETRY`. With `--verify-timing`, the analyzer checks native-resolution boundary frames and interior `wipe_in` and `wipe_out` progression frames. Strokes thinner than two output pixels or wipe durations with no observable partial frame at the selected frame rate fail requested timing verification explicitly.

## Spotlight annotations

Use `effect: spotlight` in `annotations` to dim the surrounding slide content while keeping a stationary `region`, Slidev `element`, PowerPoint `shape`, or visible `text` target bright (with either `at` + `duration_ms` or `follow` timing).

```yaml
annotations:
  - id: focus-card
    scene: opening
    target:
      type: element
      selector: '#summary-card'
    effect: spotlight
    appearance:
      color: '#000000'
      opacity: 0.58
      shape: rounded-rect
      radius: 0.016
      softness: 0.018
      padding: { x: 0.01, y: 0.008 }
    motion:
      type: fade
      in_ms: 200
      out_ms: 240
    at:
      segment: introduction
      phrase: main takeaway
      boundary: start
      offset_ms: -100
    duration_ms: 2200
```

Spotlight `appearance` accepts these fields:

- Optional `color` is `#RRGGBB` and defaults to `'#000000'`.
- `opacity` is greater than zero and at most one, setting the surrounding dim mask opacity.
- Optional `shape` accepts `rounded-rect` (default) or `ellipse`.
- Optional `padding` has `{ x, y }` with `x` and `y` in `[0, 1]` relative to slide width and height, defaulting to `0` on each axis.
- Optional `radius` ranges from `0` to `0.5` in normalized slide-height units on `rounded-rect` spotlights (defaulting to `0.012`; set `0` for sharp corners) and is rejected when `shape: ellipse` is selected. An `ellipse` aperture is inscribed in each fragment's padded box (`rx = width / 2`, `ry = height / 2`), so add `padding` when spotlighting rectangular cards or text with an elliptical cutout.
- Optional `softness` ranges from `0` to `0.5` in normalized slide-height units and defaults to `0`, feathering the dim mask smoothly outward from the bright padded aperture without dimming the target interior.

Optional `motion` accepts `{ type: fade, in_ms, out_ms }` with nonnegative millisecond durations defaulting to `0`. When `in_ms + out_ms` exceeds the explicit or resolved duration, validation or resolution fails with `ANNOTATION_MOTION`.

The dim mask clips to the actual captured slide-content rectangle so letterbox bars stay untinted, while partially off-slide padded apertures clip cleanly at the slide boundary without squashing corners or ellipse aspect ratios. Wrapped `type: text` targets punch one aperture per visual line rather than one bounding box across unrelated text. When runtime clipping leaves any aperture fragment with zero visible interior inside the slide-content rectangle, assembly and preview fail with `ANNOTATION_GEOMETRY`.

Simultaneous `spotlight` annotations share one unified spotlight mask plane: backdrop dim opacity uses the maximum active effective dim opacity (with opacity-weighted RGB when colors differ), and every active spotlight punches its bright aperture out of that shared mask (`destination-out`) scaled by its relative fade weight so overlapping or simultaneous spotlights illuminate all active targets instead of dimming one another. The unified spotlight mask renders beneath active `highlight` and `underline` annotations (which keep their storyboard array order) and beneath frame-fixed `overlays`, so annotation ordering never accidentally dims an active marker. With `--verify-timing`, the analyzer checks surrounding `dim` boundary states, bright `aperture` preservation per fragment, and interior `fade_in` and `fade_out` progression frames.

## Camera navigation (zoom and pan)

Use `type: camera` in `scenes[].actions` or `cues` to pan and zoom smoothly across slides, oversized inline SVG / Excalidraw / Mermaid diagrams, PowerPoint shapes, Playwright web app targets, or standalone media regions. Each `camera` action glides smoothly from the current camera framing to the new target over `transition_ms` (default `400` ms; `0` for an instant cut) and holds until the next `camera` action or a `slide` transition (which resets to `{ type: slide }`).

```yaml
scenes:
  - id: architecture
    slide: diagram
    actions:
      - id: focus-gateway
        type: camera
        target: { type: element, selector: '#api-gateway' }
        fit: contain
        max_scale: 6
        padding: { x: 0.04, y: 0.04 }
        transition_ms: 0
      - id: explain-arch
        type: speak
        segment: architecture_narration
cues:
  - id: glide-to-db
    at:
      segment: architecture_narration
      phrase: database cluster
      boundary: start
      offset_ms: -150
    action:
      type: camera
      target: { type: element, selector: '#db-cluster' }
      transition_ms: 600
      easing: ease-in-out
  - id: reset-overview
    at:
      segment: architecture_narration
      phrase: full system
      boundary: start
    action:
      type: camera
      target: { type: slide }
      transition_ms: 500
```

Camera action fields:

- `target` accepts any supported `AnnotationTarget` (`region`, `element`, `role`, `shape`, `text`) or `{ type: slide }` to reset to resting 1× framing.
- Optional `fit` accepts `contain` (default) or `cover`.
- Optional `scale` sets an explicit positive scale (`> 0`, up to `16`, allowing `< 1` to frame an entire oversized canvas or `> 1` to zoom in).
- Optional `max_scale` caps the derived scale (`> 0`, up to `16`, defaulting to `8` when `scale` is omitted). If both `scale` and `max_scale` are supplied, `scale` cannot exceed `max_scale` (`CAMERA_SCALE`).
- Optional `padding` has `{ x, y }` with `x` and `y` in `[0, 0.5]`, defaulting to `0.04` on each axis.
- Optional `transition_ms` (nonnegative, default `400`) sets the glide duration; `easing` accepts `ease-in-out` (default) or `linear`. Overlapping camera transitions on the same slide visit fail resolution with `CAMERA_OVERLAP`.

In browser adapters (Slidev and web presentation engines), the live camera transforms the DOM/SVG directly inside Chromium during MP4 capture, `dev`, and `build --web`—keeping inline SVG, Mermaid, and Excalidraw diagrams vector-sharp at any zoom level (no pixel upscaling) and allowing targets on oversized canvases extending beyond the 16:9 viewport. Slide-attached annotations (`spotlight`, `highlight`, `underline`, `arrow`, `stamp`, `laser`) map through the exact same camera transform while frame-fixed `overlays` stay untransformed above it. In PowerPoint and standalone media scenes, the same `camera` schedule runs in the post-capture compositor clamped to the captured slide frame.

## Laser pointer

Use `effect: laser` in `annotations` to move a glowing pointer along a declared slide-relative path without clicking, dragging, or mutating the presentation (with phrase-aligned `at` + `duration_ms`, explicit scene-relative numeric `at` + `duration_ms`, or `follow` with `mode: phrase`).

```yaml
annotations:
  - id: guide-cards
    scene: opening
    target:
      type: path
      points:
        - { x: 0.2, y: 0.45, dwell_ms: 200 }
        - target: { type: element, selector: '#key-metric' }
          anchor: center
          dwell_ms: 250
        - { x: 0.8, y: 0.55 }
    effect: laser
    appearance:
      color: '#ff2d2d'
      opacity: 0.95
      radius: 0.008
      glow: 0.024
      trail_ms: 240
      interpolation: smooth
    motion:
      type: fade
      in_ms: 150
      out_ms: 180
    follow:
      segment: introduction
      phrase: key metric
      mode: phrase
```

`target` uses `{ type: path, points }` with at least one waypoint. Each waypoint in `points` is either:

- Normalized slide coordinates `{ x, y, dwell_ms? }` with `x` and `y` in `[0, 1]`.
- Target-anchored `{ target, anchor?, dwell_ms? }` where `target` is any `region`, Slidev `element`, PowerPoint `shape`, or `text` target, and optional `anchor` selects `center` (default), `top-left`, `top`, `top-right`, `left`, `right`, `bottom-left`, `bottom`, or `bottom-right` on the target's bounds.

Optional laser `appearance` accepts these fields:

- Optional `color` is `#RRGGBB` and defaults to `'#ff2d2d'`.
- Optional `opacity` is greater than zero and at most one (default `0.95`).
- Optional `radius` is the core dot radius in normalized slide-height units (`(0, 0.1]`, default `0.008`).
- Optional `glow` is the outer halo radius in normalized slide-height units (`[0, 0.2]`, default `0.024`).
- Optional `trail_ms` is the decaying trail lifetime in milliseconds (`>= 0`, default `240`; set `0` to disable the trail).
- Optional `interpolation` accepts `smooth` (default, Catmull-Rom spline across 3+ waypoints) or `linear`, parameterized by arc length so travel speed stays uniform.

Optional `motion` accepts `{ type: fade, in_ms, out_ms }` for entrance/exit opacity fading, distinct from path traversal and trail decay. Waypoint `dwell_ms` values pause the pointer at each waypoint; for multi-point paths, total `dwell_ms` must leave positive traversal time within the resolved duration (`ANNOTATION_MOTION`), and `in_ms + out_ms` must fit within the duration. Single-point paths dwell at that point for the full interval. Active lasers clip to the slide-content rectangle, render above `spotlight`, `highlight`, and `underline` annotations, follow any active `camera` view transform, and stay beneath frame-fixed `overlays`. With `--verify-timing`, the analyzer checks pointer visibility/clearance at interval boundaries and interior movement along multi-point paths.

## Stamp and badge annotations

Use `effect: stamp` in `annotations` to place reproducible text and/or vector symbols (such as `APPROVED`, `OUTDATED`, `Important`, a check mark, or a cross) over a slide without changing the source deck.

```yaml
annotations:
  - id: approved-stamp
    scene: review
    target:
      type: element
      selector: '#summary-card'
    effect: stamp
    appearance:
      text: APPROVED
      symbol: check
      font: sans
      size: 0.042
      color: '#15803d'
      opacity: 0.95
      background: '#f0fdf4'
      background_opacity: 0.92
      border:
        color: '#15803d'
        opacity: 0.95
        width: 0.005
      radius: 0.012
      padding:
        x: 0.02
        y: 0.012
      anchor: center
      rotation_deg: -10
    motion:
      type: pop
      in_ms: 180
      out_ms: 200
      start_scale: 1.35
    follow:
      segment: review-voice
      phrase: approved for release
      mode: phrase
```

`target` accepts any `region`, Slidev `element`, PowerPoint `shape`, `text` target, or an explicit normalized point `{ type: point, x, y }` with `x` and `y` in `[0, 1]`.

Stamp `appearance` requires at least one of `text` or `symbol` and accepts these fields:

- Optional `text` is a non-empty string supporting explicit `\n` line breaks and automatic word wrapping when `max_width` is set. Characters must belong to the bundled Latin / Latin-Extended font coverage; unsupported glyphs (such as emojis or non-Latin scripts) fail validation with `STAMP_GLYPH` rather than falling back to unspecified system fonts.
- Optional `symbol` draws a crisp vector icon (`check`, `cross`, `warning`, `star`, `info`, or `arrow-right`).
- Optional `font` selects one of the bundled OFL fonts: `sans` (default, Plus Jakarta Sans), `mono` (JetBrains Mono), or `serif` (Instrument Serif).
- Optional `size` is the text height in normalized slide-height units (`(0, 0.25]`, default `0.036`).
- Optional `color` (`#RRGGBB`, default `'#ffffff'`) and `opacity` (`(0, 1]`, default `1`) set text/symbol ink and overall stamp opacity.
- Optional `background` (`#RRGGBB`) and `background_opacity` (`(0, 1]`, default `0.95`) fill the badge box; omit `background` for a transparent rubber-stamp look.
- Optional `border` (`{ color, opacity?, width? }`) strokes the badge box (`width` in normalized slide-height units `(0, 0.05]`, default `0.004`).
- Optional `radius` sets corner rounding in normalized slide-height units (`[0, 0.25]`, default `0.012`).
- Optional `padding` (`{ x, y }`, default `x: 0.018, y: 0.012`) pads inside the badge box.
- Optional `anchor` (`center` default, `top-left`, `top`, `top-right`, `left`, `right`, `bottom-left`, `bottom`, `bottom-right`) selects the anchor point on target bounds; optional `offset` (`{ x, y }`) nudges placement.
- Optional `rotation_deg` rotates the stamp in degrees (`[-180, 180]`, default `0`).
- Optional `max_width` (`(0, 1]` normalized slide width) enables word wrapping; optional `align` (`left`, `center` default, `right`) aligns multiline text; optional `overflow` selects `error` (default, fails with `STAMP_OVERFLOW` if an unbreakable word exceeds `max_width` or the rotated box extends outside slide bounds) or `clip`.

Optional `motion` accepts `{ type: fade, in_ms?, out_ms? }` or `{ type: pop, in_ms?, out_ms?, start_scale? }` (`start_scale` in `[0.2, 2.5]`, default `1.35`). `in_ms + out_ms` must fit within the resolved duration (`ANNOTATION_MOTION`). Active stamps clip to the slide-content rectangle, render above `spotlight`, `highlight`, `underline`, and `arrow` annotations (and beneath `laser` pointers), follow any active `camera` view transform, and stay beneath frame-fixed `overlays`. With `--verify-timing`, the analyzer checks stamp appearance and clearance at interval boundaries.

## Arrow annotations

Use `effect: arrow` in `annotations` to point to a target or connect two declared endpoints with a straight arrow (with phrase-aligned `at` + `duration_ms`, explicit scene-relative numeric `at` + `duration_ms`, or `follow` with `mode: phrase`). Curved or routed arrows are not supported in this first delivery.

```yaml
annotations:
  - id: point-to-metric
    scene: opening
    target:
      type: connector
      from:
        x: 0.22
        y: 0.35
      to:
        target:
          type: element
          selector: '#key-metric'
        anchor: left
        padding: 0.015
    effect: arrow
    appearance:
      color: '#ff2d2d'
      opacity: 0.95
      width: 0.006
      style: solid
      head: filled
      head_size: 0.024
    motion:
      type: draw
      in_ms: 250
      out_ms: 200
    follow:
      segment: introduction
      phrase: key metric
      mode: phrase
```

`target` uses `{ type: connector, from, to }`. Each endpoint (`from` and `to`) is either:

- Normalized slide coordinates `{ x, y, padding? }` with `x` and `y` in `[0, 1]`.
- Target-attached `{ target, anchor, padding? }` where `target` is any `region`, Slidev `element`, PowerPoint `shape`, or `text` target, and `anchor` is **required** (`center`, `top-left`, `top`, `top-right`, `left`, `right`, `bottom-left`, `bottom`, or `bottom-right` on the target's bounding box; attachment points are never chosen silently).

Optional `padding` on either endpoint (`[0, 0.25]` in normalized slide-height units, default `0`) trims the start forward along the arrow direction (`from.padding`) or trims the tip back from the target (`to.padding`). Coincident endpoints or padding that collapses the arrow to zero length fail explicitly with `ANNOTATION_GEOMETRY`.

Optional arrow `appearance` accepts these fields:

- Optional `color` is `#RRGGBB` and defaults to `'#ff2d2d'`.
- Optional `opacity` is greater than zero and at most one (default `0.95`).
- Optional `width` is the stroke width in normalized slide-height units (`(0, 0.05]`, default `0.006`).
- Optional `style` accepts `solid` (default) or `dashed`.
- Optional `head` accepts `filled` (default, solid triangle) or `open` (chevron).
- Optional `head_size` is the arrowhead length in normalized slide-height units (`(0, 0.15]`, default `0.024`).

Optional `motion` accepts `{ type: fade, in_ms?, out_ms? }` or `{ type: draw, in_ms?, out_ms? }` (draws progressively from `from` to `to` during `in_ms` and fades out during `out_ms`). `in_ms + out_ms` must fit within the resolved duration (`ANNOTATION_MOTION`). Active arrows clip to the slide-content rectangle, render above `spotlight`, `highlight`, and `underline` annotations (and beneath `stamp` and `laser` annotations), follow any active `camera` view transform, and stay beneath frame-fixed `overlays`. With `--verify-timing`, the analyzer checks arrow appearance and clearance at interval boundaries and interior `draw_in` progression when `motion.type: draw` is used.

## Image overlays

Add these root fields to the storyboard. Use your own image paths and scene IDs.

```yaml
overlays:
  - id: brand
    src: assets/logo.png
    box: { x: 0.79, y: 0.04, width: 0.17, height: 0.1 }
    opacity: 0.45
    hide_in_scenes: [opening]
  - id: opening-logo
    src: assets/title-logo.svg
    box: { x: 0.35, y: 0.36, width: 0.3, height: 0.28 }
    opacity: 0.8
    scene: opening
    visible:
      - { start: 0, end: 1200, fade_out_ms: 200 }
      - { start: 1700, end: 2400, fade_in_ms: 200 }
```

`brand` appears throughout the video except in `opening`. The replacement `opening-logo` appears during two intervals in that scene. Give each declaration a unique ID. Omit `scene` for video scope and omit `visible` to cover the whole scope.

- `box` uses fractions of output width and height, measured from the top-left corner. Keep it within the frame. The compositor centers the image inside the box and preserves its aspect ratio.
- `opacity` ranges from zero to one and multiplies the image's alpha. Later entries draw above earlier entries.
- Each `visible` interval includes its start and excludes its end. Numeric boundaries use milliseconds from the start of the selected scope. A boundary can also use a `PhraseCue` or `MediaCue` object (same format as a cue's `at` field). Scene-scoped phrase or media boundaries refer to narration or media in that scene.
- `fade_in_ms` and `fade_out_ms` default to zero. Intervals must fit the scope, stay disjoint, and leave time for both fades. `hide_in_scenes` takes precedence over visibility intervals for a video-wide overlay.
- Use a PNG or a static SVG with intrinsic dimensions or a view box. SVG supports groups, paths, rectangles, circles, ellipses, lines, polylines, polygons, transforms, and explicit solid fill and stroke attributes. Convert text to paths. External resources, stylesheets, gradients, masks, and animation are unsupported.

Image overlays appear in exported MP4s. Build the video to review them.
