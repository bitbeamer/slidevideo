# Walk through a live web app

SlideVideo runs a Playwright flow against your app. The web player replays captured keyframes and cursor movement. Readers can seek and replay steps without needing an account on your app.

In a fresh project, run `slidevideo init --flow https://example.org/` with your app URL to create a starting scene. For an existing Playwright flow module, use `slidevideo init --flow demo.flow.mjs`.

A flow describes a browser session. Each beat captures a part of the walkthrough. A scene selects a beat, and each `reveal` runs the corresponding step in order.

## Show a filter

This example assumes a demo dashboard with a **Filter** button. Replace the URL and accessible name with values from your app. Use a demo account with sample data, since the capture can expose everything visible in the browser.

```yaml
version: 1
voice: { provider: edge-tts, voice: en-US-AriaNeural }
narration:
  - id: explain
    text: "Open the filter to narrow the results."
flows:
  - id: app
    url: https://app.example.com
    setup:
      - { op: wait_for, role: button, name: Filter }
    beats:
      - id: dashboard
        notes: Open the results filter
        steps:
          - id: open-filter
            duration_ms: 800
            ops:
              - { op: click, role: button, name: Filter }
scenes:
  - id: demo
    flow: app
    beat: dashboard
    actions:
      - { id: intro, type: speak, segment: explain }
      - { id: show, type: reveal, click: 1, duration_ms: 800 }
      - { id: pause, type: hold, duration_ms: 1500 }
```

Save as `slidevideo.yaml`. Run `slidevideo validate --storyboard slidevideo.yaml` and `slidevideo dev`. The preview replays keyframes and cursor movement. Stop the preview, run `slidevideo build` and open the result with `slidevideo play`. Link to `?scene=demo` on the [published page](./web.md). Use `slidevideo build --mp4` for an MP4 capture.

## Adapt the steps

- Choose a role and accessible name, visible text or a CSS selector. Wait for the next control to appear before interacting with it.
- Use `hover`, `fill`, `type`, `press`, `scroll` or `select` for other interactions. Use `optional: true` on a conditional click such as a cookie banner.
- For a local app, add `server: { command: "npm run dev", ready_url: "http://127.0.0.1:3000" }` to the flow and set its URL to the local page.
- For branching logic, reference a JavaScript module with `{ id: app, src: ./app.flow.mjs }`. See the [flow reference](./reference/storyboard.md#root-fields).
