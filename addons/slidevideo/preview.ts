import type { AnnotationGeometry, ResolvedAnnotation, Schedule, ScheduledAction } from './runtime/contracts.js'
import { activeViewTransform, annotationPaint, arrowPaint, arrowVisible, cameraEffects, findTargetGeometry, geometryRequests, laserPaint, laserVisible, spotlightAperturesVisible, stampPaint, stampVisible, underlineFragmentsVisible, type PaintableEffect, type ViewTransform } from './runtime/annotation-paint.js'
import { playbackEntries } from './playback-entries'
import { geometryCollector } from './geometry'

export type PreviewStatus = 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'error'
export type PreviewStateEvent = {
  status: PreviewStatus
  elapsedMs: number
  durationMs: number
  playbackRate: number
  seekId: number
  message?: string
}
type Position = { slide: string; visit: string; click: number; index: number }
export function createPreview(
  schedule: Schedule,
  hashes: Record<string, string>,
  parentOrigin: string,
  prepare: (schedule: Schedule, hashes: Record<string, string>) => Promise<void>,
  apply: (item: ScheduledAction) => Promise<void>,
  navigateTo: (slideTarget: string, visitId: string, click: number) => Promise<void>,
  position: () => Position,
  render: (effects: PaintableEffect[], timeMs: number) => void,
  onState?: (state: PreviewStateEvent) => void,
) {
  let status: PreviewStatus = 'loading'
  let message = ''
  let offset = 0
  let origin = 0
  let playbackRate = 1
  let generation = 0
  let nextIndex = 0
  let frame = 0
  let lastNotification = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let wake: (() => void) | undefined
  let running: Promise<void> | undefined
  let completedSeekId = 0
  let collector: ReturnType<typeof geometryCollector> | undefined
  let currentView: ViewTransform | undefined
  const geometry: AnnotationGeometry[] = []
  const active = new Map<string, ResolvedAnnotation>()
  const media = new Map<HTMLMediaElement, { rate: number; sourceAudio: boolean; volume: number }>()
  let mediaMuted = Boolean(parentOrigin)
  let audioCtx: AudioContext | undefined
  const gainNodes = new WeakMap<HTMLMediaElement, GainNode>()
  const animations = new Set<Animation>()

  function applyMediaAudio(element: HTMLMediaElement, sourceAudio: boolean, volume: number) {
    const wantAudio = sourceAudio && !mediaMuted && volume > 0
    element.muted = !wantAudio
    const existingGain = gainNodes.get(element)
    if (!wantAudio) {
      if (existingGain) existingGain.gain.value = 0
      return
    }
    if (volume > 1 || existingGain) {
      let node = existingGain
      if (!node && typeof AudioContext !== 'undefined') {
        try {
          audioCtx ??= new AudioContext()
          const source = audioCtx.createMediaElementSource(element)
          node = audioCtx.createGain()
          source.connect(node)
          node.connect(audioCtx.destination)
          gainNodes.set(element, node)
        } catch {}
      }
      if (node) {
        if (audioCtx?.state === 'suspended') void audioCtx.resume().catch(() => {})
        element.volume = 1
        node.gain.value = volume
        return
      }
    }
    element.volume = Math.min(1, volume)
  }
  const allGeometryRequests = geometryRequests(schedule)
  const entries: (ReturnType<typeof playbackEntries>[number] | { at: number; order: number; type: 'media-end'; id: string; trimEndSeconds?: number })[] = playbackEntries(schedule)
  for (const item of schedule.actions) if (item.action.type === 'play') entries.push({ at: item.end_ms, order: 0, type: 'media-end', id: item.action.media, trimEndSeconds: item.action.trim_end_ms !== undefined ? item.action.trim_end_ms / 1000 : undefined })
  entries.sort((a, b) => a.at - b.at || a.order - b.order)

  const elapsed = () => Math.min(schedule.duration_ms, status === 'playing' ? offset + (performance.now() - origin) * playbackRate : offset)
  function firstEntryAfter(targetMs: number) {
    let index = 0
    while (index < entries.length && entries[index].at <= targetMs) index++
    return index
  }
  function seekMediaElement(element: HTMLMediaElement, seconds: number) {
    return new Promise<void>(resolve => {
      if (Math.abs(element.currentTime - seconds) < 0.005) { resolve(); return }
      let settled = false
      const done = () => { if (!settled) { settled = true; clearTimeout(timeout); resolve() } }
      const timeout = setTimeout(done, 500)
      element.addEventListener('seeked', done, { once: true })
      element.currentTime = seconds
    })
  }
  function notify() {
    const state: PreviewStateEvent = { status, elapsedMs: elapsed(), durationMs: schedule.duration_ms, playbackRate, seekId: completedSeekId, ...(message ? { message } : {}) }
    if (parentOrigin) {
      window.parent.postMessage({ type: 'slidevideo-preview-state', ...state }, parentOrigin)
    }
    onState?.(state)
  }
  function interruptWait() {
    clearTimeout(timer); timer = undefined
    const resolve = wake; wake = undefined; resolve?.()
  }
  function freeze() {
    for (const animation of document.getAnimations()) if (animation.playState === 'running' || animation.pending) { animation.pause(); animations.add(animation) }
    for (const element of media.keys()) element.pause()
  }
  function stop() {
    generation++; interruptWait(); cancelAnimationFrame(frame)
    collector?.stop(); collector = undefined; currentView = undefined
    for (const element of media.keys()) element.pause()
    media.clear(); active.clear(); render([], elapsed())
  }
  function fail(error: unknown) {
    offset = elapsed(); status = 'error'; message = error instanceof Error ? error.message : String(error)
    freeze(); stop(); notify()
  }
  let measureCtx: CanvasRenderingContext2D | null = null
  const measureText = (font: string, text: string) => {
    measureCtx ??= document.createElement('canvas').getContext('2d')
    if (!measureCtx) return text.length * 12
    measureCtx.font = font
    return measureCtx.measureText(text).width
  }
  function paint() {
    const now = elapsed()
    const cameras = cameraEffects(schedule.camera ?? [], geometry, { capturedInBrowser: true })
    currentView = activeViewTransform(cameras, now)
    const output: PaintableEffect[] = [...cameras]
    for (const annotation of schedule.annotations) {
      if (!active.has(annotation.id)) continue
      const allowOffscreen = (schedule.camera ?? []).some(
        cam => cam.scene === annotation.scene && cam.visit === annotation.visit && cam.start_ms < annotation.end_ms && cam.end_ms > annotation.start_ms,
      )
      switch (annotation.effect) {
        case 'highlight':
        case 'underline':
        case 'spotlight': {
          const record = findTargetGeometry(geometry, annotation, annotation.target)
          if (!record) throw new Error(`Annotation ${annotation.id}: preview geometry is unavailable`)
          const painted = annotationPaint(annotation, record, { allowOffscreen })
          if (painted.effect === 'underline' && !underlineFragmentsVisible(painted)) {
            throw new Error(`Annotation ${annotation.id}: underline is clipped outside the slide-content rectangle`)
          }
          if (painted.effect === 'spotlight' && !allowOffscreen && !spotlightAperturesVisible(painted)) {
            throw new Error(`Annotation ${annotation.id}: spotlight aperture is clipped outside the slide-content rectangle`)
          }
          output.push(painted)
          break
        }
        case 'laser': {
          const slideRecord = findTargetGeometry(geometry, annotation, { type: 'slide' })
          if (!slideRecord) throw new Error(`Annotation ${annotation.id}: preview slide geometry is unavailable`)
          const painted = laserPaint(annotation, slideRecord, target => findTargetGeometry(geometry, annotation, target)?.fragments, { allowOffscreen })
          if (!allowOffscreen && !laserVisible(painted)) {
            throw new Error(`Annotation ${annotation.id}: laser path has no visible pointer inside the slide-content rectangle`)
          }
          output.push(painted)
          break
        }
        case 'stamp': {
          const target = annotation.target.type === 'point' ? { type: 'slide' as const } : annotation.target
          const record = findTargetGeometry(geometry, annotation, target)
          if (!record) throw new Error(`Annotation ${annotation.id}: preview geometry is unavailable`)
          const painted = stampPaint(annotation, record, measureText, { allowOffscreen })
          if (painted.overflow_error) throw new Error(`Annotation ${annotation.id}: ${painted.overflow_error}`)
          if (!allowOffscreen && !stampVisible(painted)) {
            throw new Error(`Annotation ${annotation.id}: stamp is clipped outside the slide-content rectangle`)
          }
          output.push(painted)
          break
        }
        case 'arrow': {
          const slideRecord = findTargetGeometry(geometry, annotation, { type: 'slide' })
          if (!slideRecord) throw new Error(`Annotation ${annotation.id}: preview slide geometry is unavailable`)
          const painted = arrowPaint(annotation, slideRecord, target => findTargetGeometry(geometry, annotation, target)?.fragments, { allowOffscreen })
          if (painted.degenerate_reason || (!allowOffscreen && !arrowVisible(painted))) {
            throw new Error(`Annotation ${annotation.id}: ${painted.degenerate_reason ?? 'arrow is clipped outside the slide-content rectangle'}`)
          }
          output.push(painted)
          break
        }
      }
    }
    render(output, elapsed())
  }
  async function waitUntil(at: number, current: number) {
    while (current === generation) {
      const remaining = at - elapsed()
      if (status === 'playing' && remaining <= 0) return true
      await new Promise<void>(resolve => { wake = resolve; if (status === 'playing') timer = setTimeout(() => { timer = undefined; wake = undefined; resolve() }, Math.max(0, remaining / playbackRate)) })
    }
    return false
  }
  function tick() {
    if (status !== 'playing' && status !== 'paused') return
    if (status === 'paused') freeze()
    else if (active.size || (schedule.camera?.length ?? 0) > 0) {
      try { paint() } catch (error) { fail(error); return }
    }
    const interval = onState ? 80 : 200
    if (performance.now() - lastNotification > interval) { notify(); lastNotification = performance.now() }
    frame = requestAnimationFrame(tick)
  }
  function activateCollectorAt(targetMs: number, keepRunning: boolean) {
    geometry.length = 0
    active.clear()
    currentView = undefined
    render([], targetMs)
    collector?.stop()
    collector = geometryCollector(allGeometryRequests, geometry, position, elapsed, fail, () => currentView)
    const pos = position()
    for (const request of allGeometryRequests) {
      if (request.start_ms <= targetMs && targetMs < request.end_ms) {
        collector.start(request)
      } else if (
        request.slide === pos.slide &&
        request.visit === pos.visit &&
        request.click === pos.click &&
        request.end_ms <= targetMs &&
        (schedule.camera ?? []).some(c => c.visit === pos.visit && c.start_ms <= targetMs && targetMs < c.end_ms)
      ) {
        collector.start(request)
        collector.end(request)
      }
    }
    for (const annotation of schedule.annotations) {
      if (annotation.start_ms <= targetMs && targetMs < annotation.end_ms) active.set(annotation.id, annotation)
    }
    paint()
    if (!keepRunning) {
      collector.stop()
      collector = undefined
    }
  }
  async function reconstructState(targetMs: number, shouldPlay: boolean) {
    let slideTarget = ''
    let visitId = ''
    let click = 0
    let lastVisualStartMs = 0
    for (const item of schedule.actions) {
      if (item.start_ms > targetMs) break
      if (item.action.type === 'slide') { slideTarget = item.action.target; visitId = item.id; click = 0; lastVisualStartMs = item.start_ms }
      else if (item.action.type === 'reveal') { click = item.action.click; lastVisualStartMs = item.start_ms }
    }
    if (slideTarget) {
      await navigateTo(slideTarget, visitId, click)
      const elapsedSinceVisual = Math.max(0, targetMs - lastVisualStartMs)
      for (const animation of document.getAnimations()) {
        if (animation.playState !== 'running' && !animation.pending) continue
        const timing = animation.effect?.getComputedTiming()
        const endTime = typeof timing?.endTime === 'number' ? timing.endTime : Number.POSITIVE_INFINITY
        if (Number.isFinite(endTime) && elapsedSinceVisual >= endTime) {
          try { animation.finish() } catch {}
        } else {
          if (elapsedSinceVisual > 0) { try { animation.currentTime = elapsedSinceVisual } catch {} }
          if (!shouldPlay) { animation.pause(); animations.add(animation) }
        }
      }
    }
    for (const element of media.keys()) element.pause()
    media.clear()
    for (const clip of schedule.media) {
      const element = document.getElementById(clip.id)
      if (element instanceof HTMLMediaElement) element.pause()
    }
    const activeMedia = new Set<string>()
    for (const item of schedule.actions) {
      if (item.action.type !== 'play') continue
      if (item.start_ms <= targetMs && targetMs < item.end_ms) {
        const element = document.getElementById(item.action.media)
        if (element instanceof HTMLMediaElement) {
          const authoredRate = item.action.rate ?? 1
          const sourceAudio = !parentOrigin && item.action.audio === 'source'
          const volume = Math.max(0, item.action.volume ?? 1)
          const mediaMs = (item.action.trim_start_ms ?? 0) + (targetMs - item.start_ms) * authoredRate
          applyMediaAudio(element, sourceAudio, volume)
          element.playbackRate = authoredRate * playbackRate
          await seekMediaElement(element, mediaMs / 1000)
          media.set(element, { rate: authoredRate, sourceAudio, volume })
          activeMedia.add(item.action.media)
          if (shouldPlay) await element.play()
          else element.pause()
        }
      }
    }
    const frozenMedia = new Map<string, number>()
    for (const item of schedule.actions) {
      if (item.action.type !== 'play' || activeMedia.has(item.action.media)) continue
      if (item.end_ms <= targetMs) {
        const endMs = item.action.trim_end_ms ?? ((item.action.trim_start_ms ?? 0) + (item.end_ms - item.start_ms) * (item.action.rate ?? 1))
        frozenMedia.set(item.action.media, endMs)
      }
    }
    for (const [mediaId, endMs] of frozenMedia) {
      const element = document.getElementById(mediaId)
      if (element instanceof HTMLMediaElement) {
        element.muted = true
        element.pause()
        await seekMediaElement(element, endMs / 1000)
      }
    }
    activateCollectorAt(targetMs, shouldPlay)
  }
  async function run(current: number, startIndex: number) {
    try {
      if (!collector) collector = geometryCollector(allGeometryRequests, geometry, position, elapsed, fail, () => currentView)
      for (let index = startIndex; index < entries.length; index++) {
        const entry = entries[index]
        if (!await waitUntil(entry.at, current)) return
        if (entry.type === 'geometry-start') {
          collector!.start(entry.request)
          if (schedule.camera?.length) paint()
        }
        else if (entry.type === 'geometry-end') collector!.end(entry.request)
        else if (entry.type === 'annotation-start') { active.set(entry.annotation.id, entry.annotation); paint() }
        else if (entry.type === 'annotation-end') { active.delete(entry.annotation.id); paint() }
        else if (entry.type === 'media-end') {
          const element = document.getElementById(entry.id)
          if (element instanceof HTMLMediaElement) {
            element.pause()
            if (entry.trimEndSeconds !== undefined && Math.abs(element.currentTime - entry.trimEndSeconds) > 0.02) {
              element.currentTime = entry.trimEndSeconds
            }
            media.delete(element)
          }
        } else {
          await apply(entry.item)
          if (current !== generation) return
          if (entry.item.action.type === 'play') {
            const element = document.getElementById(entry.item.action.media)
            if (element instanceof HTMLMediaElement) {
              const authoredRate = entry.item.action.rate ?? 1
              const sourceAudio = !parentOrigin && entry.item.action.audio === 'source'
              const volume = Math.max(0, entry.item.action.volume ?? 1)
              applyMediaAudio(element, sourceAudio, volume)
              element.playbackRate = authoredRate * playbackRate
              media.set(element, { rate: authoredRate, sourceAudio, volume })
            }
          }
          if (status === 'paused') freeze()
        }
        nextIndex = index + 1
      }
      if (!await waitUntil(schedule.duration_ms, current)) return
      offset = schedule.duration_ms; status = 'ended'; stop(); notify()
    } catch (error) { if (current === generation) fail(error) }
    finally { if (current === generation) running = undefined }
  }
  async function doReset() {
    stop(); await running; running = undefined
    for (const animation of animations) animation.cancel()
    animations.clear(); geometry.length = 0
    offset = 0; nextIndex = 0; status = 'loading'; message = ''; notify()
    await prepare(schedule, hashes)
    const first = schedule.actions[0]
    if (first?.action.type === 'slide') await apply(first)
    status = 'ready'; notify()
  }
  async function doSeek(rawMs: number, seekId?: number) {
    if (status === 'error') await doReset()
    const targetMs = Math.max(0, Math.min(schedule.duration_ms, Number.isFinite(rawMs) ? rawMs : 0))
    const wasPlaying = status === 'playing' && targetMs < schedule.duration_ms
    stop(); await running; running = undefined
    const current = generation
    for (const animation of animations) animation.cancel()
    animations.clear()
    offset = targetMs
    status = targetMs >= schedule.duration_ms ? 'ended' : targetMs === 0 && !wasPlaying ? 'ready' : 'paused'
    await reconstructState(targetMs, wasPlaying)
    if (current !== generation) return
    nextIndex = firstEntryAfter(targetMs)
    if (seekId !== undefined) completedSeekId = seekId
    if (targetMs >= schedule.duration_ms) {
      stop()
      notify()
      return
    }
    if (wasPlaying) {
      origin = performance.now()
      status = 'playing'
      frame = requestAnimationFrame(tick)
      running = run(generation, nextIndex)
    } else {
      freeze()
    }
    notify()
  }
  async function doPlay() {
    if (status === 'ended' || status === 'error') await doReset()
    if (status !== 'ready' && status !== 'paused') return
    const hadRunner = running !== undefined
    if (!hadRunner && nextIndex > 0) activateCollectorAt(offset, true)
    origin = performance.now(); status = 'playing'
    for (const animation of animations) animation.play()
    animations.clear()
    try {
      for (const [element, info] of media) {
        applyMediaAudio(element, info.sourceAudio, info.volume)
        element.playbackRate = info.rate * playbackRate
        await element.play()
      }
    } catch (error) { fail(error); return }
    interruptWait(); notify()
    if (!hadRunner) { frame = requestAnimationFrame(tick); running = run(generation, nextIndex) }
  }
  function doPause() {
    if (status !== 'playing') return
    offset = elapsed(); status = 'paused'; freeze(); interruptWait(); notify()
  }

  type OpPayload =
    | { type: 'reset' }
    | { type: 'play' }
    | { type: 'pause' }
    | { type: 'seek'; positionMs: number; seekId?: number }
  type QueuedOp = { payload: OpPayload; resolve: () => void }
  const cmdQueue: QueuedOp[] = []
  let processing = false
  let disposed = false

  function clearQueue() {
    while (cmdQueue.length) cmdQueue.shift()!.resolve()
  }
  function enqueue(payload: OpPayload): Promise<void> {
    if (disposed) return Promise.resolve()
    if (payload.type === 'seek' && cmdQueue.at(-1)?.payload.type === 'seek') {
      const tail = cmdQueue.at(-1)!
      tail.payload = payload
      return new Promise<void>(resolve => {
        const prev = tail.resolve
        tail.resolve = () => { prev(); resolve() }
      })
    }
    return new Promise<void>(resolve => {
      cmdQueue.push({ payload, resolve })
      void pumpQueue()
    })
  }
  async function pumpQueue() {
    if (processing) return
    processing = true
    try {
      while (cmdQueue.length && !disposed) {
        const op = cmdQueue.shift()!
        try {
          const p = op.payload
          if (p.type === 'reset') await doReset()
          else if (p.type === 'play') await doPlay()
          else if (p.type === 'pause') doPause()
          else if (p.type === 'seek') await doSeek(p.positionMs, p.seekId)
        } catch (error) {
          fail(error)
          clearQueue()
        } finally {
          op.resolve()
        }
      }
    } finally {
      processing = false
    }
  }

  const play = () => enqueue({ type: 'play' })
  const pause = () => {
    if (!processing && cmdQueue.length === 0) { doPause(); return }
    void enqueue({ type: 'pause' })
  }
  const restart = () => {
    clearQueue()
    return enqueue({ type: 'reset' })
  }
  const seek = (targetMs: number, seekId?: number) => enqueue({ type: 'seek', positionMs: targetMs, seekId })
  const setRate = (nextRate: number) => {
    const clamped = Math.max(0.5, Math.min(2, Number.isFinite(nextRate) ? nextRate : 1))
    if (Math.abs(clamped - playbackRate) < 0.001) return
    if (status === 'playing') {
      offset = elapsed()
      origin = performance.now()
    }
    playbackRate = clamped
    for (const [element, info] of media) element.playbackRate = info.rate * clamped
    interruptWait()
    notify()
  }
  const setMuted = (muted: boolean) => {
    mediaMuted = Boolean(parentOrigin) || muted
    for (const [element, info] of media) {
      applyMediaAudio(element, info.sourceAudio, info.volume)
    }
  }

  function receive(event: MessageEvent) {
    if (!parentOrigin || event.source !== window.parent || event.origin !== parentOrigin || event.data?.type !== 'slidevideo-preview') return
    if (event.data.action === 'hello') notify()
    if (event.data.action === 'rate') setRate(event.data.rate)
    if (event.data.action === 'play') void play()
    if (event.data.action === 'pause') pause()
    if (event.data.action === 'restart') {
      clearQueue()
      void enqueue({ type: 'reset' })
      void enqueue({ type: 'play' })
    }
    if (event.data.action === 'seek' && typeof event.data.positionMs === 'number') void seek(event.data.positionMs, typeof event.data.seekId === 'number' ? event.data.seekId : undefined)
  }
  if (parentOrigin) window.addEventListener('message', receive)
  return {
    get status() { return status },
    get elapsedMs() { return elapsed() },
    get playbackRate() { return playbackRate },
    durationMs: schedule.duration_ms,
    play, pause, restart, seek, setRate, setMuted,
    initialize: () => enqueue({ type: 'reset' }),
    dispose() { disposed = true; clearQueue(); stop(); void audioCtx?.close().catch(() => {}); audioCtx = undefined; if (parentOrigin) window.removeEventListener('message', receive) },
  }
}
