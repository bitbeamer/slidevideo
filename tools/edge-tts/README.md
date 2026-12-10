# Edge TTS runtime tool

`edge-tts.py` generates MP3 speech and word boundaries for the TypeScript Edge adapter. The adapter invokes this script. Use `slidevideo tts` or `slidevideo build` rather than invoking it manually.

The helper owns `requirements.txt` and the pinned `requirements.lock` in this directory. Install its dependencies from the repository root:

```sh
uv venv .venv
uv pip sync --python .venv/bin/python tools/edge-tts/requirements.lock
```

On Windows, use `.venv/Scripts/python.exe` in the sync command. Both commands must exit zero. The adapter looks for a shared environment in `$XDG_DATA_HOME/slidevideo/edge-tts` on Linux, defaulting to `~/.local/share/slidevideo/edge-tts`, or `%LOCALAPPDATA%\SlideVideo\edge-tts` on Windows. A source checkout can use its own `.venv`. Set `SLIDEVIDEO_PYTHON` to select another interpreter with the pinned package. Speech generation requires network access to Edge TTS.

To regenerate the lock file, run `uv pip compile requirements.txt -o requirements.lock` from this directory. Review dependency changes before committing the generated lock file.

The adapter passes the path to a request JSON file as the first argument. That request contains `text`, `voice`, `options` and the destination `audio` path. The helper writes the audio file and prints JSON containing word boundaries and the provider package version. The TypeScript adapter maps those words to transcript spans and validates the resulting audio.

Routine tests reuse saved Edge TTS fixtures and do not invoke this helper. See the [speech configuration](../../README.md#configuration) and [Slidev fixture](../../tests/fixtures/slidev/README.md).
