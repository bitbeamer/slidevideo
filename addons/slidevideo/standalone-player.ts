import type {
  KeyframeFlowManifest,
  KeyframeFrame,
  PlayerBundle,
  PlayerBundleAudioCue,
  PlayerBundleCaptionCue,
  PlayerBundleScene,
  ResolvedOverlay,
  Schedule,
} from './runtime/contracts.js'
import {
  annotationPaint,
  arrowPaint,
  arrowVisible,
  cameraEffects,
  cameraPaint,
  findTargetGeometry,
  laserPaint,
  laserVisible,
  spotlightAperturesVisible,
  stampPaint,
  stampVisible,
  underlineFragmentsVisible,
  type PaintableEffect,
} from './runtime/annotation-paint.js'

export type DeckSlideSnapshot = {
  id: string
  clicks: number
}

export type BundleDriftReport = {
  ok: boolean
  missingSlides: string[]
  clickMismatches: { slide: string; required: number; available: number }[]
  unsupportedScenes: { id: string; kind: string }[]
  messages: string[]
}

export function validateBundleDrift(bundle: PlayerBundle, deckSlides: readonly DeckSlideSnapshot[]): BundleDriftReport {
  const byId = new Map(deckSlides.map(slide => [slide.id, slide]))
  const missingSet = new Set<string>()
  const clickMaxBySlide = new Map<string, number>()
  const unsupportedScenes: { id: string; kind: string }[] = []
  const slidevSceneIds = new Set<string>()

  for (const scene of bundle.scenes) {
    if (scene.kind === 'slidev') {
      slidevSceneIds.add(scene.id)
      if (!byId.has(scene.slide)) missingSet.add(scene.slide)
    } else if (scene.kind !== 'webapp-keyframes' && scene.kind !== 'card' && scene.kind !== 'diagram') {
      unsupportedScenes.push({ id: scene.id, kind: scene.kind })
    }
  }

  let currentSlide = ''
  for (const item of bundle.schedule.actions) {
    if (bundle.scenes.length > 0 && !slidevSceneIds.has(item.scene)) continue
    if (item.action.type === 'slide') {
      currentSlide = item.action.target
      if (!byId.has(currentSlide)) missingSet.add(currentSlide)
    } else if (item.action.type === 'reveal' && currentSlide) {
      const prev = clickMaxBySlide.get(currentSlide) ?? 0
      if (item.action.click > prev) clickMaxBySlide.set(currentSlide, item.action.click)
    }
  }

  const clickMismatches: { slide: string; required: number; available: number }[] = []
  for (const [slide, required] of clickMaxBySlide) {
    const live = byId.get(slide)
    if (live && required > live.clicks) {
      clickMismatches.push({ slide, required, available: live.clicks })
    }
  }

  const missingSlides = [...missingSet]
  const messages: string[] = []
  if (missingSlides.length) {
    messages.push(`Missing slide${missingSlides.length === 1 ? '' : 's'} in deck: ${missingSlides.join(', ')}. Re-run slidevideo export.`)
  }
  for (const mismatch of clickMismatches) {
    messages.push(`Slide "${mismatch.slide}" expects click ${mismatch.required}, but deck only has ${mismatch.available}. Re-run slidevideo export.`)
  }
  for (const scene of unsupportedScenes) {
    messages.push(`Scene "${scene.id}" uses unsupported scene kind "${scene.kind}" in this addon version.`)
  }

  return {
    ok: messages.length === 0,
    missingSlides,
    clickMismatches,
    unsupportedScenes,
    messages,
  }
}

export function activeCaptionAt(bundle: PlayerBundle, timeMs: number): PlayerBundleCaptionCue | undefined {
  for (const cue of bundle.captions.cues) {
    if (timeMs >= cue.start_ms && timeMs < cue.end_ms) return cue
  }
  return undefined
}

export function activeSceneAt(bundle: PlayerBundle, timeMs: number): PlayerBundleScene | undefined {
  for (let i = bundle.scenes.length - 1; i >= 0; i--) {
    const scene = bundle.scenes[i]
    if (timeMs >= scene.start_ms && timeMs <= scene.end_ms) return scene
  }
  return bundle.scenes[0]
}

export function filterTranscriptCues(cues: readonly PlayerBundleCaptionCue[], query: string): PlayerBundleCaptionCue[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return [...cues]
  return cues.filter(cue => cue.text.toLowerCase().includes(normalized))
}

export function overlayOpacityAt(overlay: ResolvedOverlay, timeMs: number): number {
  for (const hidden of overlay.hidden) {
    if (timeMs >= hidden.start_ms && timeMs < hidden.end_ms) return 0
  }
  let factor = 0
  for (const interval of overlay.visible) {
    if (timeMs < interval.start_ms || timeMs >= interval.end_ms) continue
    let alpha = 1
    if (interval.fade_in_ms > 0 && timeMs - interval.start_ms < interval.fade_in_ms) {
      alpha = Math.min(alpha, Math.max(0, (timeMs - interval.start_ms) / interval.fade_in_ms))
    }
    if (interval.fade_out_ms > 0 && interval.end_ms - timeMs < interval.fade_out_ms) {
      alpha = Math.min(alpha, Math.max(0, (interval.end_ms - timeMs) / interval.fade_out_ms))
    }
    if (alpha > factor) factor = alpha
  }
  return factor * overlay.opacity
}

export function formatPlaybackTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

export function resolveBundleAssetUrl(bundleBaseUrl: string, relativePath: string): string {
  const base = bundleBaseUrl.endsWith('/') ? bundleBaseUrl : `${bundleBaseUrl}/`
  return new URL(relativePath.replace(/^\/+/, ''), base).toString()
}

export function filterSlidevSchedule(bundle: PlayerBundle): Schedule {
  const slidevSceneIds = new Set(
    bundle.scenes.filter(scene => scene.kind === 'slidev').map(scene => scene.id),
  )
  const actions = bundle.schedule.actions.filter(item => slidevSceneIds.has(item.scene))
  const usedMediaIds = new Set(
    actions.flatMap(item => (item.action.type === 'play' ? [item.action.media] : [])),
  )
  const { camera: rawCamera, ...baseSchedule } = bundle.schedule
  const slidevCamera = (rawCamera ?? []).filter(cam => slidevSceneIds.has(cam.scene))
  return {
    ...baseSchedule,
    actions,
    media: bundle.schedule.media.filter(item => usedMediaIds.has(item.id)),
    annotations: bundle.schedule.annotations.filter(ann => slidevSceneIds.has(ann.scene)),
    ...(slidevCamera.length ? { camera: slidevCamera } : {}),
  }
}

export function activeKeyframeAt(manifest: KeyframeFlowManifest, timeMs: number): KeyframeFrame | undefined {
  let chosen: KeyframeFrame | undefined
  for (const frame of manifest.frames) {
    if (frame.at_ms <= timeMs) chosen = frame
    else break
  }
  return chosen ?? manifest.frames[0]
}

export type CursorState = {
  x: number
  y: number
  clicking: boolean
  rippleProgress: number
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

export function cursorStateAt(manifest: KeyframeFlowManifest, timeMs: number): CursorState | undefined {
  const events = manifest.cursor
  if (!events.length) return undefined

  let prevIndex = -1
  for (let i = 0; i < events.length; i++) {
    if (events[i].at_ms <= timeMs) prevIndex = i
    else break
  }

  const next = events[prevIndex + 1]
  const prev = prevIndex >= 0 ? events[prevIndex] : undefined
  const GLIDE_MS = 280
  const RIPPLE_MS = 420

  let x: number
  let y: number
  if (!prev && next) {
    if (next.at_ms - timeMs > GLIDE_MS * 2) return undefined
    x = next.x
    y = next.y
  } else if (prev && next) {
    const glideStart = Math.max(prev.at_ms, next.at_ms - GLIDE_MS)
    if (timeMs >= glideStart && next.at_ms > glideStart) {
      const t = easeInOutCubic((timeMs - glideStart) / (next.at_ms - glideStart))
      x = prev.x + (next.x - prev.x) * t
      y = prev.y + (next.y - prev.y) * t
    } else {
      x = prev.x
      y = prev.y
    }
  } else if (prev) {
    x = prev.x
    y = prev.y
  } else {
    return undefined
  }

  let rippleProgress = 0
  let clicking = false
  for (let i = prevIndex; i >= 0; i--) {
    const ev = events[i]
    if (ev.kind !== 'click') continue
    const dt = timeMs - ev.at_ms
    if (dt >= 0 && dt <= RIPPLE_MS) {
      rippleProgress = dt / RIPPLE_MS
      clicking = dt <= 140
    }
    break
  }

  return { x, y, clicking, rippleProgress }
}

export function flowEffectsAt(
  bundle: PlayerBundle,
  manifest: KeyframeFlowManifest,
  sceneId: string,
  timeMs: number,
  measureText: (font: string, text: string) => number,
): PaintableEffect[] {
  const output: PaintableEffect[] = [
    ...cameraEffects((bundle.schedule.camera ?? []).filter(cam => cam.scene === sceneId), manifest.annotation_geometry),
  ]
  const geometry = manifest.annotation_geometry
  for (const annotation of bundle.schedule.annotations) {
    if (annotation.scene !== sceneId) continue
    if (timeMs < annotation.start_ms || timeMs >= annotation.end_ms) continue
    switch (annotation.effect) {
      case 'highlight':
      case 'underline':
      case 'spotlight': {
        const record = findTargetGeometry(geometry, annotation, annotation.target)
        if (!record) continue
        const painted = annotationPaint(annotation, record)
        if (painted.effect === 'underline' && !underlineFragmentsVisible(painted)) continue
        if (painted.effect === 'spotlight' && !spotlightAperturesVisible(painted)) continue
        output.push(painted)
        break
      }
      case 'laser': {
        const slideRecord = findTargetGeometry(geometry, annotation, { type: 'slide' })
        if (!slideRecord) continue
        const painted = laserPaint(annotation, slideRecord, target => findTargetGeometry(geometry, annotation, target)?.fragments)
        if (laserVisible(painted)) output.push(painted)
        break
      }
      case 'stamp': {
        const target = annotation.target.type === 'point' ? { type: 'slide' as const } : annotation.target
        const record = findTargetGeometry(geometry, annotation, target)
        if (!record) continue
        const painted = stampPaint(annotation, record, measureText)
        if (!painted.overflow_error && stampVisible(painted)) output.push(painted)
        break
      }
      case 'arrow': {
        const slideRecord = findTargetGeometry(geometry, annotation, { type: 'slide' })
        if (!slideRecord) continue
        const painted = arrowPaint(annotation, slideRecord, target => findTargetGeometry(geometry, annotation, target)?.fragments)
        if (arrowVisible(painted)) output.push(painted)
        break
      }
    }
  }
  return output
}

export function diagramEffectsAt(
  bundle: PlayerBundle,
  scene: Extract<PlayerBundleScene, { kind: 'diagram' }>,
  timeMs: number,
  measureText: (font: string, text: string) => number,
): PaintableEffect[] {
  const manifest: KeyframeFlowManifest = {
    version: 1,
    flow: scene.id,
    viewport: bundle.viewport,
    frames: [],
    cursor: [],
    annotation_geometry: scene.annotation_geometry ?? [],
  }
  return flowEffectsAt(bundle, manifest, scene.id, timeMs, measureText)
}

export function cardEffectsAt(
  bundle: PlayerBundle,
  sceneId: string,
  timeMs: number,
  measureText: (font: string, text: string) => number,
): PaintableEffect[] {
  const fullRect = { x: 0, y: 0, width: bundle.viewport.width, height: bundle.viewport.height }
  const baseGeometry = { viewport: bundle.viewport, content: fullRect }
  const targetFragments = (target: { type: string; x?: number; y?: number; width?: number; height?: number }) =>
    target.type === 'region' && typeof target.x === 'number' && typeof target.y === 'number' && typeof target.width === 'number' && typeof target.height === 'number'
      ? [{ x: target.x, y: target.y, width: target.width, height: target.height }]
      : []
  const output: PaintableEffect[] = []
  const prevSourceByVisit = new Map<string, { x: number; y: number; width: number; height: number }>()
  for (const cam of bundle.schedule.camera ?? []) {
    if (cam.scene !== sceneId) continue
    const fragments = cam.target.type === 'region'
      ? [{ x: cam.target.x, y: cam.target.y, width: cam.target.width, height: cam.target.height }]
      : []
    const visitKey = `${cam.scene}\0${cam.visit}`
    const painted = cameraPaint(cam, { ...baseGeometry, fragments }, { fromSource: prevSourceByVisit.get(visitKey), clampToSlide: true })
    prevSourceByVisit.set(visitKey, painted.to_source)
    if (timeMs >= cam.start_ms && timeMs < cam.end_ms) output.push(painted)
  }
  for (const annotation of bundle.schedule.annotations) {
    if (annotation.scene !== sceneId) continue
    if (timeMs < annotation.start_ms || timeMs >= annotation.end_ms) continue
    switch (annotation.effect) {
      case 'highlight':
      case 'underline':
      case 'spotlight': {
        const painted = annotationPaint(annotation, { ...baseGeometry, fragments: targetFragments(annotation.target) })
        if (painted.effect === 'underline' && !underlineFragmentsVisible(painted)) continue
        if (painted.effect === 'spotlight' && !spotlightAperturesVisible(painted)) continue
        output.push(painted)
        break
      }
      case 'laser': {
        const painted = laserPaint(annotation, baseGeometry, target => targetFragments(target))
        if (laserVisible(painted)) output.push(painted)
        break
      }
      case 'stamp': {
        const painted = stampPaint(annotation, { ...baseGeometry, fragments: targetFragments(annotation.target) }, measureText)
        if (!painted.overflow_error && stampVisible(painted)) output.push(painted)
        break
      }
      case 'arrow': {
        const painted = arrowPaint(annotation, baseGeometry, target => targetFragments(target))
        if (arrowVisible(painted)) output.push(painted)
        break
      }
    }
  }
  return output
}

export function createAudioController(cues: readonly PlayerBundleAudioCue[], bundleBaseUrl: string) {
  let audio: HTMLAudioElement | undefined
  let activeSegment = ''
  let muted = false
  let volume = 1
  let rate = 1
  let unlocked = false
  let preloadPromise: Promise<void> | undefined
  const blobUrls = new Map<string, string>()
  const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='

  const ensureElement = () => {
    if (!audio) {
      audio = new Audio()
      audio.preload = 'auto'
      audio.muted = muted
      audio.volume = volume
      audio.playbackRate = rate
    }
    return audio
  }

  function preload(): Promise<void> {
    if (preloadPromise) return preloadPromise
    const uniqueSrcs = [...new Set(cues.map(cue => cue.src))]
    preloadPromise = Promise.all(uniqueSrcs.map(async src => {
      if (blobUrls.has(src)) return
      const url = resolveBundleAssetUrl(bundleBaseUrl, src)
      const response = await fetch(url)
      if (!response.ok) throw new Error(`Narration audio unavailable: ${src}`)
      const blob = await response.blob()
      blobUrls.set(src, URL.createObjectURL(blob))
    })).then(() => undefined, error => {
      preloadPromise = undefined
      throw error
    })
    return preloadPromise
  }

  function unlock() {
    if (unlocked || !cues.length) return
    unlocked = true
    const el = ensureElement()
    if (!el.src) el.src = SILENT_WAV
    const prevMuted = el.muted
    el.muted = true
    void el.play().then(() => {
      el.pause()
      el.muted = muted
    }).catch(() => {
      el.muted = prevMuted
      unlocked = false
    })
  }

  function findCue(timeMs: number): PlayerBundleAudioCue | undefined {
    for (const cue of cues) {
      if (timeMs >= cue.start_ms && timeMs < cue.end_ms) return cue
    }
    return undefined
  }

  function sync(timeMs: number, playing: boolean, nextRate: number) {
    rate = nextRate
    const cue = findCue(timeMs)
    if (!cue) {
      if (audio && !audio.paused) audio.pause()
      return
    }
    const el = ensureElement()
    const targetSrc = blobUrls.get(cue.src) ?? resolveBundleAssetUrl(bundleBaseUrl, cue.src)
    const offsetSec = Math.max(0, (timeMs - cue.start_ms) / 1000)
    if (activeSegment !== cue.segment || el.src !== targetSrc) {
      activeSegment = cue.segment
      el.src = targetSrc
      el.currentTime = offsetSec
    } else if (Math.abs(el.currentTime - offsetSec) > 0.22) {
      el.currentTime = offsetSec
    }
    if (Math.abs(el.playbackRate - rate) > 0.001) el.playbackRate = rate
    el.muted = muted
    el.volume = volume
    if (playing) {
      if (el.paused) void el.play().catch(() => {})
    } else if (!el.paused) {
      el.pause()
    }
  }

  function pause() {
    if (audio && !audio.paused) audio.pause()
  }

  function setMuted(nextMuted: boolean) {
    muted = nextMuted
    if (audio) audio.muted = muted
  }

  function setVolume(nextVolume: number) {
    volume = Math.max(0, Math.min(1, nextVolume))
    if (audio) audio.volume = volume
  }

  function dispose() {
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      audio = undefined
    }
    for (const url of blobUrls.values()) URL.revokeObjectURL(url)
    blobUrls.clear()
    preloadPromise = undefined
    activeSegment = ''
  }

  return { unlock, preload, sync, pause, setMuted, setVolume, dispose }
}
