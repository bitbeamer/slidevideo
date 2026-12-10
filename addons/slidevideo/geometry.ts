import type { AnnotationGeometry, GeometryRequest } from './runtime/contracts.js'
import type { ViewTransform } from './runtime/annotation-paint.js'
import {
  applyStageCamera,
  createStageGeometryCollector,
  inspectStageTargets,
  measureStageRequest,
  type StageElements,
  type StageHost,
  type StagePlaybackPosition,
} from './runtime/browser-stage.js'

export function slidevStage(index: number): StageElements {
  const viewport = document.querySelector<HTMLElement>('#slide-container > #slide-content')
  const slides = viewport?.querySelectorAll<HTMLElement>(`#slideshow > .slidev-page[data-slidev-no="${index}"]`)
  if (!viewport || slides?.length !== 1 || !slides[0].checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
    throw new Error('Active audience slide is unavailable or ambiguous')
  }
  return { viewport, stage: slides[0], cameraTarget: slides[0] }
}

export const slidevStageHost: StageHost = {
  getStage: slidevStage,
}

export function geometryCollector(
  requests: GeometryRequest[],
  output: AnnotationGeometry[],
  position: () => StagePlaybackPosition,
  elapsed: () => number,
  fail: (message: string) => void,
  activeView?: () => ViewTransform | undefined,
) {
  return createStageGeometryCollector(slidevStageHost, requests, output, position, elapsed, fail, activeView)
}

export function measureSlidevRequest(request: GeometryRequest, position: StagePlaybackPosition, activeView?: ViewTransform) {
  return measureStageRequest(slidevStageHost, request, position, activeView)
}

export function applySlidevCamera(index: number, view: ViewTransform | undefined) {
  try {
    applyStageCamera(slidevStage(index), view)
  } catch {}
}

export function inspectAudienceTargets(index: number) {
  return inspectStageTargets(slidevStageHost, index)
}
