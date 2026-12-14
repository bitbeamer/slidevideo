# @webvideo/play

Run `npx @webvideo/play ./video` or `npx @webvideo/play https://example.org/video/webvideo.json` with Node.js 22 or later. Open the printed address in your browser. Press Ctrl+C to stop the server.

The launcher listens on `127.0.0.1` and chooses an available port by default. Use `--port 8080` for a fixed port or `--port 0` for automatic selection. To listen on all IPv4 interfaces in a container, run `npx @webvideo/play ./video --host 0.0.0.0 --port 8080`. Use a dedicated video directory because anyone who can reach the server can read its files.
