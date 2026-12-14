# Voices and alignment

Choose a default voice in `slidevideo.yaml`. You can override individual takes with [recorded audio](./preview.md#record-your-own-voice). Generated speech sends the text to your provider.

| Source | Setup | Word timing |
| --- | --- | --- |
| Edge TTS | Python environment, no key | Native |
| ElevenLabs | API key and voice ID | Derived from character timing |
| Gemini TTS | API key and voice name | Local alignment |
| WAV or MP3 | Recording and transcript | Local alignment |

## Edge TTS

Run `slidevideo setup --provider edge-tts`. To list voices, use the Python executable from `slidevideo setup --manual --json` with `-m edge_tts --list-voices`.

```yaml
voice:
  provider: edge-tts
  voice: en-US-AriaNeural
```

## ElevenLabs

Run `slidevideo setup --provider elevenlabs` and enter your key at the hidden prompt. Copy a voice ID from your dashboard and replace the placeholder below. For automated builds, set `ELEVENLABS_API_KEY` and optionally `ELEVENLABS_BASE_URL` for your account’s regional endpoint.

```yaml
voice:
  provider: elevenlabs
  voice: YOUR_VOICE_ID
```

## Gemini TTS

Run `slidevideo setup --provider gemini-tts` or set `GEMINI_API_KEY`. Describe the delivery in `style`.

```yaml
voice:
  provider: gemini-tts
  voice: Kore
  options:
    style: "Warm, conversational, with a slow pace"
```

## Time recorded speech

Sequential actions work with audio alone. Phrase cues and speech-following annotations need word timestamps. For English recordings and Gemini, [install the optional English Whisper model](https://github.com/bitbeamer/slidevideo/blob/main/docs/production.md#install-the-optional-english-model) once, then add this root field.

```yaml
alignment:
  provider: auto
  engine: whisper
  language: en
```

`auto` prefers provider timing and uses local alignment when needed. Use `echogarden` to require local timing or `none` to skip supplemental alignment. Check the transcript against the audio when a word lands early or late.
