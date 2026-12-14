# Explain an architecture diagram

Start with a vector diagram and a question the viewer can follow. For example, where does a request wait when a worker is busy? SlideVideo keeps the diagram as SVG in the web player so labels stay sharp during a zoom.

## Start with Mermaid

After [setup](./setup.md), save this as `request.mmd` in a new project.

```text
flowchart LR
  A[API] --> B[Queue] --> C[Worker]
```

```sh
npm install mermaid
slidevideo init --diagram request.mmd
slidevideo dev
```

Open the preview URL to check the layout. To use an existing Excalidraw drawing, install `@excalidraw/utils` in its project and run `slidevideo init --diagram request.excalidraw` instead. A plain SVG works with `slidevideo init --diagram request.svg`.

## Focus on the queue

In `slidevideo.yaml`, replace the generated `scenes` list with the following scene. The camera moves toward the middle node, then holds the view.

```yaml
scenes:
  - id: queue
    diagram: ./request.mmd
    title: Where a request waits
    actions:
      - { id: overview, type: hold, duration_ms: 1500 }
      - id: zoom
        type: camera
        target: { type: region, x: 0.3, y: 0.25, width: 0.4, height: 0.5 }
        scale: 1.5
        transition_ms: 800
        easing: ease-in-out
      - { id: detail, type: hold, duration_ms: 3000 }
```

Press **R** to reload. Adjust the target to fit your diagram, then stop the preview with **Ctrl+C**. Run `slidevideo build` and `slidevideo play`. Share the [hosted player](./web.md) with `?scene=queue` to take readers to this step.

To time the camera to a spoken phrase, add [narration](./narration.md) and use a [camera cue](./reference/storyboard.md#camera-navigation-zoom-and-pan).
