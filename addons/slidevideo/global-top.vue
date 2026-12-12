<script setup lang="ts">
import { ref, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { useNav } from '@slidev/client'
import type { Schedule, ObservedEvent, ScheduledAction, AnnotationGeometry, PresentationInspection, PlayerBundle, KeyframeFlowManifest } from './runtime/contracts.js'
import { activeViewTransform, cameraEffects, geometryRequests, groupEffectsByBlend, hasActiveArrow, hasActiveLaser, hasActiveSpotlight, hasActiveStamp, paintArrows, paintLasers, paintPrimitives, paintSpotlightMask, paintStamps, type CameraEffect, type PaintableEffect, type ViewTransform } from './runtime/annotation-paint.js'
import { applySlidevCamera, geometryCollector, inspectAudienceTargets } from './geometry'
import type { createPreview, PreviewStatus } from './preview'
import { playbackEntries } from './playback-entries'
import { activeSceneAt, createAudioController, filterSlidevSchedule, resolveBundleAssetUrl, validateBundleDrift, type BundleDriftReport } from './standalone-player'
import './runtime/diagram-element.js'
import PlayerBar from './PlayerBar.vue'
const nav = useNav()
const marker = ref('')
const enabled = new URLSearchParams(location.search).has('slidevideo')
const previewEnabled = enabled && new URLSearchParams(location.search).has('slidevideo-preview')
const previewCanvases: HTMLCanvasElement[] = []
let preview: ReturnType<typeof createPreview> | undefined
let previewParentOrigin = ''
let lastPostedView = ''
let programmaticNavDepth = 0

const standaloneBundle = ref<PlayerBundle | null>(null)
const standaloneBundleBase = ref('')
const standaloneFlowManifests = ref<Record<string, KeyframeFlowManifest>>({})
const standaloneActive = ref(false)
const standaloneStatus = ref<PreviewStatus>('ready')
const standaloneElapsedMs = ref(0)
const standaloneRate = ref(1)
const standaloneMuted = ref(false)
const standaloneError = ref('')
const standaloneManualPaused = ref(false)
const standaloneDrift = ref<BundleDriftReport>({ ok: true, missingSlides: [], clickMismatches: [], unsupportedScenes: [], messages: [] })
const standaloneInitialCaptions = ref(true)
const standaloneInitialTranscript = ref(false)
const standaloneInitialTab = ref<'all' | 'chapters' | 'code' | 'links'>('all')
let standaloneAudio: ReturnType<typeof createAudioController> | undefined
let standaloneFontsLoaded = false
let standaloneInitialized = false
let standaloneSession = 0
let lastEmbedPostedStatus = ''
let lastEmbedPostedMs = -1

function postEmbedEvent(eventName: 'chapter' | 'copy' | 'link', detail: Record<string, unknown>) {
  if (window.parent === window) return
  window.parent.postMessage({ type: 'slidevideo-embed-event', event: eventName, detail }, '*')
}

function postEmbedState(force = false) {
  if (window.parent === window || !standaloneBundle.value) return
  if (!force && standaloneStatus.value === lastEmbedPostedStatus && Math.abs(standaloneElapsedMs.value - lastEmbedPostedMs) < 150) return
  lastEmbedPostedStatus = standaloneStatus.value
  lastEmbedPostedMs = standaloneElapsedMs.value
  const scene = activeSceneAt(standaloneBundle.value, standaloneElapsedMs.value)
  window.parent.postMessage({
    type: 'slidevideo-embed-state',
    status: standaloneStatus.value,
    elapsedMs: Math.round(standaloneElapsedMs.value),
    durationMs: standaloneBundle.value.duration_ms,
    sceneId: scene?.id ?? '',
    playbackRate: standaloneRate.value,
    muted: standaloneMuted.value,
    ...(standaloneError.value ? { error: standaloneError.value } : {}),
  }, '*')
}

function handleEmbedMessage(event: MessageEvent) {
  const data = event.data as { type?: unknown; action?: unknown; ms?: unknown; rate?: unknown; muted?: unknown } | null
  if (!data || typeof data !== 'object' || data.type !== 'slidevideo-embed-command') return
  if (!standaloneBundle.value) return
  if (data.action === 'play') {
    if (!standaloneActive.value || !preview) void onStandaloneStart()
    else if (standaloneStatus.value !== 'playing') onStandaloneTogglePlay()
  } else if (data.action === 'pause') {
    if (standaloneStatus.value === 'playing') onStandaloneTogglePlay()
  } else if (data.action === 'restart') {
    if (!standaloneActive.value || !preview) void onStandaloneStart()
    else onStandaloneRestart()
  } else if (data.action === 'seek') {
    const targetMs = Math.max(0, Math.min(standaloneBundle.value.duration_ms, Number(data.ms) || 0))
    if (!standaloneActive.value || !preview) {
      standaloneActive.value = true
      void ensureStandaloneReady().then(() => {
        onStandaloneSeek(targetMs)
        postEmbedState(true)
      })
    } else {
      onStandaloneSeek(targetMs)
      postEmbedState(true)
    }
  } else if (data.action === 'setRate' && Number.isFinite(Number(data.rate))) {
    onStandaloneSetRate(Number(data.rate))
    postEmbedState(true)
  } else if (data.action === 'setMuted') {
    const nextMuted = Boolean(data.muted)
    if (standaloneMuted.value !== nextMuted) onStandaloneToggleMute()
    postEmbedState(true)
  }
}

function renderPreview(effects: PaintableEffect[], timeMs: number) {
  const view = activeViewTransform(effects, timeMs)
  applySlidevCamera(nav.currentSlideNo.value, view)
  if (previewParentOrigin && lastPostedView !== '') {
    lastPostedView = ''
    window.parent.postMessage({ type: 'slidevideo-preview-view', view: null }, previewParentOrigin)
  }
  const spotlightActive = hasActiveSpotlight(effects, timeMs)
  const arrowActive = hasActiveArrow(effects, timeMs)
  const stampActive = hasActiveStamp(effects, timeMs)
  const laserActive = hasActiveLaser(effects, timeMs)
  const groups = groupEffectsByBlend(effects, timeMs)
  const planeCount = (spotlightActive ? 1 : 0) + groups.length + (arrowActive ? 1 : 0) + (stampActive ? 1 : 0) + (laserActive ? 1 : 0)
  while (previewCanvases.length > planeCount) previewCanvases.pop()!.remove()
  const width = innerWidth
  const height = innerHeight
  const paintPlane = (index: number, blend: 'normal' | 'darken', draw: (context: CanvasRenderingContext2D) => void) => {
    let canvas = previewCanvases[index]
    if (!canvas) {
      canvas = document.createElement('canvas')
      canvas.dataset.slidevideoCanvas = String(index)
      Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '999998', pointerEvents: 'none' })
      document.body.append(canvas)
      previewCanvases.push(canvas)
    }
    if (canvas.style.transform) canvas.style.transform = ''
    if (canvas.style.transformOrigin) canvas.style.transformOrigin = ''
    if (canvas.style.mixBlendMode !== blend) canvas.style.mixBlendMode = blend
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('2D canvas context is unavailable for preview')
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, width, height)
    if (view) {
      const { content: c, source: s, scale } = view
      context.save()
      context.beginPath()
      context.rect(c.x, c.y, c.width, c.height)
      context.clip()
      context.translate(c.x, c.y)
      context.scale(scale, scale)
      context.translate(-s.x, -s.y)
      draw(context)
      context.restore()
    } else {
      draw(context)
    }
  }
  let offset = 0
  if (spotlightActive) {
    paintPlane(0, 'normal', context => { paintSpotlightMask(context, effects, timeMs) })
    offset = 1
  }
  for (const [index, group] of groups.entries()) {
    paintPlane(offset + index, group.blend === 'darken' ? 'darken' : 'normal', context => { paintPrimitives(context, group.primitives, { backdrop: false }) })
  }
  let topOffset = offset + groups.length
  if (arrowActive) {
    paintPlane(topOffset, 'normal', context => { paintArrows(context, effects, timeMs) })
    topOffset += 1
  }
  if (stampActive) {
    paintPlane(topOffset, 'normal', context => { paintStamps(context, effects, timeMs) })
    topOffset += 1
  }
  if (laserActive) {
    paintPlane(topOffset, 'normal', context => { paintLasers(context, effects, timeMs) })
  }
}
function silence(event: Event) {
  if (event.target instanceof HTMLMediaElement && !event.target.muted) event.target.muted = true
}
function preventNavigation(event: Event) { event.preventDefault(); event.stopImmediatePropagation() }
if (previewEnabled) {
  document.addEventListener('play', silence, true)
  document.addEventListener('volumechange', silence, true)
  for (const type of ['keydown', 'pointerdown', 'click', 'dblclick', 'wheel']) document.addEventListener(type, preventNavigation, { capture: true, passive: false })
}
type StaticSkip = { schedule_start_ms: number; schedule_end_ms: number; skip_ms: number }
type AppliedSkip = { record_at_ms: number; skip_ms: number }
const state = { version: 1, phase: 'idle', events: [] as ObservedEvent[], markers: [] as { color: string; observed_ms: number; paint_interval_ms: number; rendered_by_ms: number }[], failure: '', annotation_geometry: [] as AnnotationGeometry[], applied_skips: [] as AppliedSkip[] }
let generation = 0
let origin = 0
let skippedMs = 0
const scheduleNow = () => (performance.now() - origin) + skippedMs
let schedule: Schedule
let visit = ''
let geometry: ReturnType<typeof geometryCollector> | undefined
const monitors = new Map<HTMLMediaElement, { timer: number; item: ScheduledAction }>()
function stopMedia(element: HTMLMediaElement, completed: boolean) {
  const monitor = monitors.get(element)
  if (!monitor) return
  if (window.__slidevideoTimers) window.__slidevideoTimers.clearInternalInterval(monitor.timer)
  else window.clearInterval(monitor.timer)
  monitors.delete(element); element.pause()
  if (completed && monitor.item.action.type === 'play' && monitor.item.action.trim_end_ms !== undefined) {
    const endSeconds = monitor.item.action.trim_end_ms / 1000
    if (Math.abs(element.currentTime - endSeconds) > 0.02) element.currentTime = endSeconds
  }
  if (completed) state.events.push({ id: `${monitor.item.id}:ended`, type: 'media-ended', scheduled_ms: monitor.item.end_ms, observed_ms: scheduleNow(), media_ms: element.currentTime * 1000 })
}
const waits = new Map<number, () => void>()
const wait = (ms: number) => new Promise<void>(resolve => {
  const scheduleTimer = window.__slidevideoTimers ? window.__slidevideoTimers.setInternalTimeout : (cb: () => void, delay: number) => window.setTimeout(cb, delay)
  const timer = scheduleTimer(() => { waits.delete(timer); resolve() }, Math.max(0, ms))
  waits.set(timer, resolve)
})
function clearWaits() {
  const cancelTimer = window.__slidevideoTimers ? window.__slidevideoTimers.clearInternalTimeout : (id: number) => window.clearTimeout(id)
  for (const [timer, resolve] of waits) { cancelTimer(timer); resolve() }
  waits.clear()
}
const painted = async () => {
  await nextTick()
  const first = await new Promise<number>(resolve => requestAnimationFrame(resolve))
  const second = await new Promise<number>(resolve => requestAnimationFrame(resolve))
  return second - first
}
const media = (id: string) => {
  const element = document.getElementById(id)
  if (!(element instanceof HTMLMediaElement)) throw new Error(`Missing media ${id}`)
  return element
}
function slideReady(index: number) {
  const page = document.querySelector(`#slide-content #slideshow > .slidev-page[data-slidev-no="${index}"]`)
  if (!page?.firstElementChild || page.querySelector('.slidev-slide-loading')) return false
  for (const mermaid of page.querySelectorAll('.mermaid')) {
    const svg = mermaid.querySelector('svg') ?? mermaid.shadowRoot?.querySelector('svg')
    if (!svg || !(svg.getBoundingClientRect().width > 0)) return false
  }
  return true
}
async function navigate(index: number, click = 0) {
  programmaticNavDepth++
  try {
    if (index !== nav.currentSlideNo.value) applySlidevCamera(nav.currentSlideNo.value, undefined)
    await nav.slides.value[index - 1]?.load()
    await nav.go(index, click, true); await painted()
    const deadline = performance.now() + 10000
    let waited = false
    while (!slideReady(index)) {
      if (performance.now() >= deadline) throw new Error(`Slide ${index} did not finish loading`)
      waited = true; await wait(10)
    }
    if (waited) await painted()
  } finally {
    programmaticNavDepth--
  }
}
function slideIndex(id: string) {
  const slide = nav.slides.value.find(s => (s.meta.slide.frontmatter.name ?? `slide-${s.no}`) === id)
  if (!slide) throw new Error(`Unknown slide ${id}`)
  return slide.no
}
async function apply(item: ScheduledAction) {
  for (const [element, monitor] of monitors) if (item.start_ms >= monitor.item.end_ms) stopMedia(element, true)
  const action = item.action
  if (action.type === 'slide') { await navigate(slideIndex(action.target)); visit = item.id }
  if (action.type === 'reveal') {
    if (action.click > nav.clicksTotal.value) throw new Error(`Unsupported reveal ${item.id}`)
    await navigate(nav.currentSlideNo.value, action.click)
  }
  if (action.type === 'play') {
    const element = media(action.media)
    stopMedia(element, true)
    const startSeconds = (action.trim_start_ms ?? 0) / 1000
    if (Math.abs(element.currentTime - startSeconds) > 0.02) element.currentTime = startSeconds
    element.playbackRate = action.rate ?? 1
    element.muted = true
    await element.play()
    await painted()
  }
}
async function prepare(value: Schedule, expectedHashes: Record<string, string> = {}) {
  generation++; clearWaits()
  geometry?.stop(); geometry = undefined; visit = ''
  for (const element of monitors.keys()) stopMedia(element, false)
  state.phase = 'preparing'; state.events = []; state.markers = []; state.failure = ''; state.annotation_geometry = []; state.applied_skips = []; marker.value = ''
  schedule = value
  for (const slide of nav.slides.value) { await navigate(slide.no); }
  await document.fonts.ready
  for (const clip of schedule.media) {
    const owner = nav.slides.value.find(slide => { const content = slide.meta.slide.content; return content.includes(`id="${clip.id}"`) || content.includes(`id='${clip.id}'`) })
    if (!owner) throw new Error(`Missing media declaration ${clip.id}`)
    await navigate(owner.no)
    const deadline = performance.now() + 10000
    while (!document.getElementById(clip.id) && performance.now() < deadline) await wait(20)
    const element = media(clip.id)
    if (expectedHashes[clip.id]) {
      const response = await fetch(element.currentSrc || element.src)
      if (!response.ok) throw new Error(`MEDIA_SOURCE_UNAVAILABLE ${clip.id}`)
      if (globalThis.crypto?.subtle?.digest) {
        const hash = Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', await response.arrayBuffer())), value => value.toString(16).padStart(2, '0')).join('')
        if (hash !== expectedHashes[clip.id]) throw new Error(`MEDIA_SOURCE_MISMATCH ${clip.id}`)
      } else if (!previewEnabled) {
        throw new Error(`MEDIA_SOURCE_HASH_UNAVAILABLE ${clip.id}`)
      }
    }
    element.muted = true; element.pause(); element.currentTime = 0; element.playbackRate = 1
    if (element.readyState < 3) await new Promise<void>((resolve, reject) => {
      const scheduleTimer = window.__slidevideoTimers ? window.__slidevideoTimers.setInternalTimeout : (cb: () => void, delay: number) => window.setTimeout(cb, delay)
      const cancelTimer = window.__slidevideoTimers ? window.__slidevideoTimers.clearInternalTimeout : (id: number) => window.clearTimeout(id)
      const timer = scheduleTimer(() => reject(new Error(`Media readiness timeout ${clip.id}`)), 10000)
      element.addEventListener('canplay', () => { cancelTimer(timer); resolve() }, { once: true })
      element.addEventListener('error', () => { cancelTimer(timer); reject(new Error(`Media cannot load ${clip.id}`)) }, { once: true })
    })
  }
  let selected = nav.slides.value[0]
  for (const item of schedule.actions) {
    if (item.action.type === 'slide') selected = nav.slides.value[slideIndex(item.action.target) - 1]
    if (item.action.type === 'reveal' && item.action.click > nav.getPrimaryClicks(selected).total) throw new Error(`Unsupported reveal ${item.id}`)
  }
  await navigate(1)
  state.phase = 'ready'
}
async function showMarker(color: string, current: number) {
  if (current !== generation) throw new Error('Playback reset')
  marker.value = color; await nextTick()
  const observed_ms = performance.now() - origin
  const paint_interval_ms = await painted()
  state.markers.push({ color, observed_ms, paint_interval_ms, rendered_by_ms: performance.now() - origin })
  await wait(350)
  if (current !== generation) throw new Error('Playback reset')
}
const STATIC_RASTER_EXT = /\.(?:jpe?g|bmp|ico)$/i
const STATIC_RASTER_DATA = /^data:image\/(?:jpe?g|bmp|x-icon)(?:[;,]|$)/i
const SVG_EXT = /\.svg$/i
const SVG_DATA = /^data:image\/svg\+xml(?:[;,]|$)/i
const PNG_EXT = /\.png$/i
const PNG_DATA = /^data:image\/png(?:[;,]|$)/i
const SVG_DYNAMIC_CONTENT = /<(?:[a-z_][\w.-]*:)?(?:animate|animateTransform|animateMotion|animateColor|set|discard|script|foreignObject|image)\b|<(?:[a-z_][\w.-]*:)?use\b[^>]*\bhref\s*=\s*["'](?!#)|@keyframes\b|\banimation(?:-name)?\s*:/i
const svgStaticCache = new Map<string, boolean>()
const pngStaticCache = new Map<string, boolean>()
function isStaticPngBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 24 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 8
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset)
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7])
    if (type === 'acTL') return false
    if (type === 'IDAT' || type === 'IEND') return true
    offset += 12 + length
  }
  return false
}
async function isPngImageStatic(src: string, deadlineMs: number): Promise<boolean> {
  const cached = pngStaticCache.get(src)
  if (cached !== undefined) return cached
  if (performance.now() >= deadlineMs) return false
  try {
    let bytes: Uint8Array
    if (/^data:image\/png/i.test(src)) {
      if (src.length > 262144) return false
      const comma = src.indexOf(',')
      const meta = comma >= 0 ? src.slice(0, comma) : ''
      const payload = comma >= 0 ? src.slice(comma + 1) : ''
      const raw = /;base64/i.test(meta) ? atob(payload) : decodeURIComponent(payload)
      bytes = Uint8Array.from(raw, ch => ch.charCodeAt(0))
    } else {
      const remaining = deadlineMs - performance.now()
      if (remaining <= 0) return false
      const resolved = new URL(src, location.href)
      if (resolved.origin !== location.origin) { pngStaticCache.set(src, false); return false }
      const controller = new AbortController()
      const scheduleTimer = window.__slidevideoTimers ? window.__slidevideoTimers.setInternalTimeout : (cb: () => void, delay: number) => window.setTimeout(cb, delay)
      const cancelTimer = window.__slidevideoTimers ? window.__slidevideoTimers.clearInternalTimeout : (id: number) => window.clearTimeout(id)
      const timer = scheduleTimer(() => controller.abort(), remaining)
      try {
        const response = await fetch(resolved.href, { signal: controller.signal })
        if (!response.ok) { pngStaticCache.set(src, false); return false }
        bytes = new Uint8Array(await response.arrayBuffer())
      } finally {
        cancelTimer(timer)
      }
    }
    const isStatic = isStaticPngBytes(bytes)
    pngStaticCache.set(src, isStatic)
    return isStatic
  } catch {
    return false
  }
}
async function isSvgImageStatic(src: string, deadlineMs: number): Promise<boolean> {
  const cached = svgStaticCache.get(src)
  if (cached !== undefined) return cached
  if (performance.now() >= deadlineMs) return false
  try {
    let text = ''
    if (/^data:image\/svg\+xml/i.test(src)) {
      if (src.length > 262144) return false
      const comma = src.indexOf(',')
      const meta = comma >= 0 ? src.slice(0, comma) : ''
      const payload = comma >= 0 ? src.slice(comma + 1) : ''
      text = /;base64/i.test(meta) ? atob(payload) : decodeURIComponent(payload)
    } else {
      const remaining = deadlineMs - performance.now()
      if (remaining <= 0) return false
      const resolved = new URL(src, location.href)
      if (resolved.origin !== location.origin) { svgStaticCache.set(src, false); return false }
      const controller = new AbortController()
      const scheduleTimer = window.__slidevideoTimers ? window.__slidevideoTimers.setInternalTimeout : (cb: () => void, delay: number) => window.setTimeout(cb, delay)
      const cancelTimer = window.__slidevideoTimers ? window.__slidevideoTimers.clearInternalTimeout : (id: number) => window.clearTimeout(id)
      const timer = scheduleTimer(() => controller.abort(), remaining)
      try {
        const response = await fetch(resolved.href, { signal: controller.signal })
        if (!response.ok) { svgStaticCache.set(src, false); return false }
        text = await response.text()
      } finally {
        cancelTimer(timer)
      }
    }
    const isStatic = !SVG_DYNAMIC_CONTENT.test(text)
    svgStaticCache.set(src, isStatic)
    return isStatic
  } catch {
    return false
  }
}
async function isImageUrlStatic(src: string, deadlineMs: number): Promise<boolean> {
  if (!src) return true
  if (STATIC_RASTER_DATA.test(src)) return true
  if (SVG_DATA.test(src)) return isSvgImageStatic(src, deadlineMs)
  if (PNG_DATA.test(src)) return isPngImageStatic(src, deadlineMs)
  if (/^data:/i.test(src) || /^blob:/i.test(src)) return false
  let pathname = ''
  try { pathname = new URL(src, location.href).pathname } catch { return false }
  if (STATIC_RASTER_EXT.test(pathname)) return true
  if (SVG_EXT.test(pathname)) return isSvgImageStatic(src, deadlineMs)
  if (PNG_EXT.test(pathname)) return isPngImageStatic(src, deadlineMs)
  return false
}
function hasSlideScriptOrMotion(): boolean {
  const slide = nav.currentSlideRoute.value?.meta?.slide
  if (!slide) return true
  const raw = String(slide.content ?? '')
  const stripped = raw.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '')
  return /<script\b/i.test(stripped) || /\bv-motion\b/.test(stripped)
}
async function isSlideStatic(current: number, maxBudgetMs: number): Promise<boolean> {
  if (monitors.size > 0 || hasSlideScriptOrMotion() || window.__slidevideoTimers?.hasPending()) return false
  if (await window.__slidevideoHasInFlightRequests?.()) return false
  const root = document.body
  if (!root || window.__slidevideoTimers?.hasShadowHost(root)) return false
  const svgDeadline = performance.now() + Math.min(100, Math.max(0, maxBudgetMs))
  const hasDynamicDom = async () => {
    for (const mediaEl of root.querySelectorAll<HTMLMediaElement>('video, audio')) {
      if (!mediaEl.paused && !mediaEl.ended) return true
    }
    for (const element of root.querySelectorAll('canvas, iframe, object, embed, progress:not([value])')) {
      if (element.tagName === 'CANVAS' && element.hasAttribute('data-slidevideo-canvas')) continue
      if (element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return true
    }
    if (root.querySelector('svg animate, svg animateTransform, svg animateMotion, svg animateColor, svg set, svg discard, svg foreignObject')) return true
    for (const refEl of root.querySelectorAll('svg image, svg use')) {
      const href = refEl.getAttribute('href') || refEl.getAttribute('xlink:href') || ''
      if (href && !href.startsWith('#') && !(await isImageUrlStatic(href, svgDeadline))) return true
    }
    for (const img of root.querySelectorAll('img')) {
      if (!img.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      if (!img.complete && (img.currentSrc || img.getAttribute('src') || img.getAttribute('srcset'))) return true
      const src = img.currentSrc || img.getAttribute('src') || ''
      if (src && !(await isImageUrlStatic(src, svgDeadline))) return true
    }
    for (const element of root.querySelectorAll('*')) {
      if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      for (const pseudo of [null, '::before', '::after'] as const) {
        const style = getComputedStyle(element, pseudo)
        for (const prop of ['backgroundImage', 'content', 'maskImage', 'borderImageSource', 'listStyleImage'] as const) {
          const value = style[prop]
          if (!value || value === 'none' || value === 'normal' || !value.includes('url(')) continue
          for (const match of value.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi)) {
            const bgUrl = match[1] ?? match[2] ?? match[3] ?? ''
            if (!bgUrl) continue
            if (!(await isImageUrlStatic(bgUrl, svgDeadline))) return true
            if (!/^data:/i.test(bgUrl)) {
              try {
                const resolved = new URL(bgUrl, location.href).href
                if (performance.getEntriesByName(resolved, 'resource').length === 0) return true
              } catch {
                return true
              }
            }
          }
        }
      }
    }
    return false
  }
  const hasRunningAnimation = () => document.getAnimations().some(animation => {
    if (animation.playState !== 'running' && !animation.pending) return false
    const effect = animation.effect
    const target = effect instanceof KeyframeEffect ? effect.target : null
    return target instanceof Node && root.contains(target)
  })
  if (await hasDynamicDom() || hasRunningAnimation()) return false
  let mutated = false
  const observer = new MutationObserver(() => { mutated = true })
  observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
  try {
    await new Promise<number>(resolve => requestAnimationFrame(resolve))
    await new Promise<number>(resolve => requestAnimationFrame(resolve))
  } finally {
    observer.disconnect()
  }
  if (current !== generation) throw new Error('Playback reset')
  if (mutated || monitors.size > 0 || window.__slidevideoTimers?.hasPending() || window.__slidevideoTimers?.hasShadowHost(root) || await window.__slidevideoHasInFlightRequests?.() || await hasDynamicDom() || hasRunningAnimation()) return false
  return true
}
async function waitUntilSchedule(targetMs: number, current: number, plannedSkips: StaticSkip[], skipCursor: { index: number; startMs: number }) {
  while (scheduleNow() < targetMs) {
    if (current !== generation) throw new Error('Playback reset')
    if (state.failure) throw new Error(state.failure)
    const skip = plannedSkips[skipCursor.index]
    if (skip && skipCursor.startMs <= targetMs) {
      if (scheduleNow() < skipCursor.startMs) {
        await wait(skipCursor.startMs - scheduleNow())
        continue
      }
      const skipTarget = Math.min(skip.schedule_end_ms, targetMs)
      const svgBudgetMs = Math.max(0, skipTarget - scheduleNow() - 50)
      if (await isSlideStatic(current, svgBudgetMs)) {
        const remainingSkip = skipTarget - scheduleNow()
        if (remainingSkip > 0) {
          state.applied_skips.push({ record_at_ms: performance.now() - origin, skip_ms: remainingSkip })
          skippedMs += remainingSkip
        }
        if (skipTarget >= skip.schedule_end_ms) {
          skipCursor.index++
          skipCursor.startMs = plannedSkips[skipCursor.index]?.schedule_start_ms ?? Infinity
        } else {
          skipCursor.startMs = skipTarget
        }
        continue
      }
      skipCursor.index++
      skipCursor.startMs = plannedSkips[skipCursor.index]?.schedule_start_ms ?? Infinity
      continue
    }
    await wait(targetMs - scheduleNow())
  }
}
async function play(verifyTiming = false, plannedSkips: StaticSkip[] = []) {
  if (state.phase !== 'ready') throw new Error('Prepare playback first')
  const current = generation
  skippedMs = 0
  state.applied_skips = []
  const skips = verifyTiming ? [] : plannedSkips
  const skipCursor = { index: 0, startMs: skips[0]?.schedule_start_ms ?? Infinity }
  state.phase = 'recording'; origin = performance.now()
  try {
    await showMarker('#ff00ff', current)
    if (verifyTiming) await showMarker('#00ffff', current)
    await showMarker('#ffff00', current)
    marker.value = ''; await painted();
    const start = performance.now()
    for (const event of state.markers) { event.observed_ms -= start - origin; event.rendered_by_ms -= start - origin }
    origin = start
    const requests = geometryRequests(schedule)
    let liveCameraEffects: CameraEffect[] = []
    let liveCameraView: ViewTransform | undefined
    let cameraFrame = 0
    const hasCamera = Boolean(schedule.camera?.length)
    const updateCamera = () => {
      if (!hasCamera) return
      liveCameraView = activeViewTransform(liveCameraEffects, scheduleNow())
      applySlidevCamera(nav.currentSlideNo.value, liveCameraView)
    }
    const tickCamera = () => {
      if (current !== generation || state.phase !== 'recording') return
      updateCamera()
      cameraFrame = requestAnimationFrame(tickCamera)
    }
    if (hasCamera) cameraFrame = requestAnimationFrame(tickCamera)
    if (requests.length) {
      geometry = geometryCollector(
        requests,
        state.annotation_geometry,
        () => ({ slide: String(nav.currentSlideRoute.value.meta.slide.frontmatter.name ?? `slide-${nav.currentSlideNo.value}`), visit, click: nav.clicks.value, index: nav.currentSlideNo.value }),
        () => scheduleNow(),
        message => { state.failure = message },
        () => liveCameraView,
      )
    }
    const entries: (ReturnType<typeof playbackEntries>[number] | { at: number; order: number; type: 'media-end'; id: string })[] = playbackEntries(schedule)
    for (const item of schedule.actions) if (item.action.type === 'play') entries.push({ at: item.end_ms, order: 0, type: 'media-end', id: item.action.media })
    entries.sort((a, b) => a.at - b.at || a.order - b.order)
    try {
      for (const entry of entries) {
        await waitUntilSchedule(entry.at, current, skips, skipCursor)
        if (current !== generation) throw new Error('Playback reset')
        if (state.failure) throw new Error(state.failure)
        if (entry.type === 'geometry-start') {
          geometry!.start(entry.request)
          if (hasCamera) {
            liveCameraEffects = cameraEffects(schedule.camera ?? [], state.annotation_geometry, { capturedInBrowser: true })
            updateCamera()
          }
          continue
        }
        if (entry.type === 'geometry-end') { geometry!.end(entry.request); continue }
        if (entry.type === 'annotation-start' || entry.type === 'annotation-end') continue
        if (entry.type === 'media-end') {
          const element = document.getElementById(entry.id)
          if (element instanceof HTMLMediaElement) stopMedia(element, true)
          continue
        }
        const item = entry.item
        await apply(item)
        if (item.action.type === 'slide' && hasCamera) {
          liveCameraView = undefined
          applySlidevCamera(nav.currentSlideNo.value, undefined)
        }
        const observed_ms = scheduleNow()
        if (verifyTiming && observed_ms - item.start_ms > 100) throw new Error(`Late action ${item.id}: ${observed_ms - item.start_ms} ms`)
        state.events.push({ id: item.id, type: item.action.type, scheduled_ms: item.start_ms, observed_ms })
        if (item.action.type === 'play') {
          const action = item.action
          const element = media(action.media)
          const scheduleInterval = window.__slidevideoTimers ? window.__slidevideoTimers.setInternalInterval : (cb: () => void, delay: number) => window.setInterval(cb, delay)
          const monitor = scheduleInterval(() => {
            if (generation !== current) { stopMedia(element, false); return }
            const expected = (scheduleNow() - item.start_ms) * (action.rate ?? 1) + (action.trim_start_ms ?? 0)
            if (expected > (item.end_ms - item.start_ms) * (action.rate ?? 1) + (action.trim_start_ms ?? 0)) {
              stopMedia(element, true)
            } else if (Math.abs(element.currentTime * 1000 - expected) > 150) {
              state.failure = `Media stall ${item.id}`; stopMedia(element, false)
            }
          }, 50)
          monitors.set(element, { timer: monitor, item })
        }
      }
      await waitUntilSchedule(schedule.duration_ms, current, skips, skipCursor)
    } finally {
      cancelAnimationFrame(cameraFrame)
      applySlidevCamera(nav.currentSlideNo.value, undefined)
    }
    for (const element of monitors.keys()) stopMedia(element, true)
    if (state.failure) throw new Error(state.failure)
    geometry?.complete(); geometry?.stop(); geometry = undefined
    if (verifyTiming) { await showMarker('#00ff00', current); await showMarker('#ff0000', current); await showMarker('#0000ff', current) }
    state.phase = 'completed'
  } catch (error) { if (current !== generation) return; state.failure = String(error); state.phase = 'failed'; throw error }
  finally { if (current === generation) { geometry?.stop(); geometry = undefined; for (const element of monitors.keys()) stopMedia(element, false) } }
}
async function inspectTargets(): Promise<PresentationInspection['annotation_targets']> {
  const result: NonNullable<PresentationInspection['annotation_targets']> = []
  await document.fonts.ready
  for (const slide of nav.slides.value) {
    const targets = new Map<string, string>()
    await navigate(slide.no)
    for (let click = 0; click <= nav.clicksTotal.value; click++) {
      if (click) await navigate(slide.no, click)
      for (const target of inspectAudienceTargets(slide.no)) if (!targets.has(target.identity)) targets.set(target.identity, `click ${click}; ${target.description}`)
    }
    result.push({ slide: String(slide.meta.slide.frontmatter.name ?? `slide-${slide.no}`), clicks: nav.clicksTotal.value, targets: [...targets].map(([identity, description]) => ({ identity, description })) })
  }
  await navigate(1)
  return result
}
async function loadFontManifest(manifestUrl: string, fontsBaseUrl: string) {
  try {
    const fontResp = await fetch(manifestUrl)
    if (!fontResp.ok) return
    const specs = await fontResp.json() as { family: string; files: { file: string; style: string; unicodeRange: string }[] }[]
    const descriptors = specs.flatMap(spec => spec.files.map(entry => ({ family: spec.family, ...entry })))
    const loaded = await Promise.all(descriptors.map(async entry => {
      const face = new FontFace(entry.family, `url(${resolveBundleAssetUrl(fontsBaseUrl, entry.file)}) format('woff2')`, {
        weight: '400 800',
        style: entry.style,
        unicodeRange: entry.unicodeRange,
      })
      return face.load()
    }))
    for (const face of loaded) document.fonts.add(face)
  } catch {}
}

function handleStandaloneKeydown(event: KeyboardEvent) {
  if (!standaloneActive.value) return
  const target = event.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable || target.closest('[role="slider"], button, a, summary, [role="button"], [role="tab"]'))) return
  if (event.code === 'Space') {
    event.preventDefault()
    event.stopImmediatePropagation()
    onStandaloneTogglePlay()
    return
  }
  if (standaloneStatus.value === 'playing' && ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'PageDown', 'PageUp', 'Home', 'End'].includes(event.code)) {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
}

watch([() => nav.currentSlideNo.value, () => nav.clicks.value], () => {
  if (!standaloneActive.value || programmaticNavDepth > 0) return
  if (standaloneStatus.value === 'playing') {
    preview?.pause()
    standaloneAudio?.pause()
    standaloneManualPaused.value = true
  }
})

async function prepareStandalone(value: Schedule) {
  generation++; clearWaits()
  geometry?.stop(); geometry = undefined; visit = ''
  for (const element of monitors.keys()) stopMedia(element, false)
  state.phase = 'preparing'; state.events = []; state.markers = []; state.failure = ''; state.annotation_geometry = []; state.applied_skips = []; marker.value = ''
  schedule = value
  await document.fonts.ready
  let selected = nav.slides.value[0]
  for (const item of schedule.actions) {
    if (item.action.type === 'slide') selected = nav.slides.value[slideIndex(item.action.target) - 1]
    if (item.action.type === 'reveal' && selected && item.action.click > nav.getPrimaryClicks(selected).total) {
      throw new Error(`Unsupported reveal ${item.id}`)
    }
  }
  state.phase = 'ready'
}

async function ensureStandaloneReady() {
  const bundle = standaloneBundle.value
  if (!bundle) return
  if (!standaloneFontsLoaded && bundle.fonts) {
    standaloneFontsLoaded = true
    const manifestUrl = resolveBundleAssetUrl(standaloneBundleBase.value, bundle.fonts)
    const fontsBase = manifestUrl.slice(0, manifestUrl.lastIndexOf('/') + 1)
    await loadFontManifest(manifestUrl, fontsBase)
  }
  const flowManifestPaths = [...new Set(
    bundle.scenes
      .filter((scene): scene is Extract<PlayerBundle['scenes'][number], { kind: 'webapp-keyframes' }> => scene.kind === 'webapp-keyframes')
      .map(scene => scene.manifest),
  )]
  if (flowManifestPaths.length) {
    const loaded: Record<string, KeyframeFlowManifest> = { ...standaloneFlowManifests.value }
    await Promise.all(flowManifestPaths.map(async manifestPath => {
      if (loaded[manifestPath]) return
      const resp = await fetch(resolveBundleAssetUrl(standaloneBundleBase.value, manifestPath))
      if (!resp.ok) throw new Error(`Flow keyframe manifest unavailable: ${manifestPath}`)
      const manifest = await resp.json() as KeyframeFlowManifest
      loaded[manifestPath] = manifest
      const seen = new Set<string>()
      const imageLoads: Promise<void>[] = []
      for (const frame of manifest.frames) {
        if (seen.has(frame.src)) continue
        seen.add(frame.src)
        const src = resolveBundleAssetUrl(standaloneBundleBase.value, frame.src)
        imageLoads.push(new Promise<void>((resolveImg, rejectImg) => {
          const img = new Image()
          img.onload = () => {
            if (typeof img.decode === 'function') void img.decode().catch(() => {}).finally(resolveImg)
            else resolveImg()
          }
          img.onerror = () => rejectImg(new Error(`Keyframe image unavailable: ${frame.src}`))
          img.src = src
        }))
      }
      await Promise.all(imageLoads)
    }))
    standaloneFlowManifests.value = loaded
  }
  if (!standaloneAudio) {
    standaloneAudio = createAudioController(bundle.audio, standaloneBundleBase.value)
    standaloneAudio.setMuted(standaloneMuted.value)
  }
  await standaloneAudio.preload()
  if (!preview) {
    const { createPreview } = await import('./preview')
    preview = createPreview(
      filterSlidevSchedule(bundle),
      {},
      '',
      prepareStandalone,
      apply,
      async (slideTarget, visitId, click) => { visit = visitId; await navigate(slideIndex(slideTarget), click) },
      () => ({ slide: String(nav.currentSlideRoute.value.meta.slide.frontmatter.name ?? `slide-${nav.currentSlideNo.value}`), visit, click: nav.clicks.value, index: nav.currentSlideNo.value }),
      renderPreview,
      next => {
        standaloneStatus.value = next.status
        standaloneElapsedMs.value = next.elapsedMs
        standaloneRate.value = next.playbackRate
        standaloneError.value = next.message ?? ''
        standaloneAudio?.sync(next.elapsedMs, next.status === 'playing', next.playbackRate)
        postEmbedState(next.status !== 'playing')
      },
    )
    preview.setMuted(standaloneMuted.value)
  }
  if (!standaloneInitialized) {
    const desiredRate = standaloneRate.value
    standaloneInitialized = true
    await preview.initialize()
    if (desiredRate !== 1) preview.setRate(desiredRate)
  }
}

async function onStandaloneStart() {
  const session = ++standaloneSession
  const bundle = standaloneBundle.value
  if (bundle && !standaloneAudio) {
    standaloneAudio = createAudioController(bundle.audio, standaloneBundleBase.value)
    standaloneAudio.setMuted(standaloneMuted.value)
  }
  standaloneAudio?.unlock()
  standaloneActive.value = true
  standaloneManualPaused.value = false
  standaloneError.value = ''
  try {
    await ensureStandaloneReady()
    if (!standaloneActive.value || session !== standaloneSession) return
    await preview?.play()
  } catch (error) {
    if (session === standaloneSession) {
      standaloneError.value = error instanceof Error ? error.message : String(error)
    }
  }
}

function onStandaloneTogglePlay() {
  standaloneAudio?.unlock()
  if (!preview) { void onStandaloneStart(); return }
  if (standaloneStatus.value === 'playing') {
    standaloneSession++
    preview.pause()
    standaloneAudio?.pause()
  } else {
    const session = ++standaloneSession
    standaloneManualPaused.value = false
    standaloneAudio?.pause()
    void preview.seek(standaloneElapsedMs.value).then(() => {
      if (standaloneActive.value && session === standaloneSession) void preview?.play()
    })
  }
}

function onStandaloneRestart() {
  if (!preview) return
  const session = ++standaloneSession
  standaloneManualPaused.value = false
  standaloneAudio?.pause()
  void preview.restart().then(() => {
    if (standaloneActive.value && session === standaloneSession) void preview?.play()
  })
}

function onStandaloneSeek(ms: number) {
  if (!preview) return
  standaloneManualPaused.value = false
  standaloneElapsedMs.value = ms
  standaloneAudio?.pause()
  void preview.seek(ms)
}

function onStandaloneSetRate(rate: number) {
  standaloneRate.value = rate
  preview?.setRate(rate)
  standaloneAudio?.sync(standaloneElapsedMs.value, standaloneStatus.value === 'playing', rate)
}

function onStandaloneToggleMute() {
  standaloneMuted.value = !standaloneMuted.value
  standaloneAudio?.setMuted(standaloneMuted.value)
  preview?.setMuted(standaloneMuted.value)
}

function onStandaloneClose() {
  standaloneSession++
  preview?.pause()
  standaloneAudio?.pause()
  applySlidevCamera(nav.currentSlideNo.value, undefined)
  previewCanvases.splice(0).forEach(canvas => canvas.remove())
  standaloneActive.value = false
  standaloneManualPaused.value = false
}

onUnmounted(() => {
  generation++; clearWaits(); geometry?.stop(); preview?.dispose()
  standaloneAudio?.dispose()
  applySlidevCamera(nav.currentSlideNo.value, undefined)
  if (previewParentOrigin && lastPostedView !== '') {
    lastPostedView = ''
    window.parent.postMessage({ type: 'slidevideo-preview-view', view: null }, previewParentOrigin)
  }
  previewCanvases.splice(0).forEach(canvas => canvas.remove())
  for (const element of monitors.keys()) stopMedia(element, false)
  document.removeEventListener('play', silence, true); document.removeEventListener('volumechange', silence, true)
  for (const type of ['keydown', 'pointerdown', 'click', 'dblclick', 'wheel']) document.removeEventListener(type, preventNavigation, true)
  document.removeEventListener('keydown', handleStandaloneKeydown, true)
  window.removeEventListener('message', handleEmbedMessage)
  document.body.classList.remove('slidevideo-preview')
})
onMounted(async () => {
  if (enabled) Object.assign(window, { __slidevideo: { version: 1, state, prepare, play, apply, navigate, media, inspectTargets } })
  if (previewEnabled) {
    document.body.classList.add('slidevideo-preview')
    try {
      const response = await fetch('/__slidevideo_preview')
      if (!response.ok) throw new Error('Preview configuration is unavailable')
      const config = await response.json()
      const isLoopbackOrigin = (value: string) => {
        try {
          const { protocol, hostname } = new URL(value)
          return (protocol === 'http:' || protocol === 'https:') && (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]')
        } catch {
          return false
        }
      }
      const referrerOrigin = document.referrer ? (() => { try { return new URL(document.referrer).origin } catch { return '' } })() : ''
      const matchesWildcardHost = (candidate: string, configured: string) => {
        try {
          const c = new URL(candidate)
          const p = new URL(configured)
          return (p.hostname === '0.0.0.0' || p.hostname === '[::]') && c.protocol === p.protocol && c.port === p.port
        } catch {
          return false
        }
      }
      const effectiveParentOrigin = referrerOrigin && (isLoopbackOrigin(referrerOrigin) || matchesWildcardHost(referrerOrigin, config.parentOrigin)) ? referrerOrigin : config.parentOrigin
      previewParentOrigin = effectiveParentOrigin
      await loadFontManifest(`${effectiveParentOrigin}/fonts/manifest.json`, `${effectiveParentOrigin}/fonts/`)
      const { createPreview } = await import('./preview')
      preview = createPreview(config.schedule, config.mediaHashes, effectiveParentOrigin, prepare, apply, async (slideTarget, visitId, click) => { visit = visitId; await navigate(slideIndex(slideTarget), click) }, () => ({ slide: String(nav.currentSlideRoute.value.meta.slide.frontmatter.name ?? `slide-${nav.currentSlideNo.value}`), visit, click: nav.clicks.value, index: nav.currentSlideNo.value }), renderPreview)
      window.__slidevideo.preview = preview
      await preview.initialize()
    } catch (error) {
      state.failure = String(error); state.phase = 'failed'
      const parentOrigin = document.referrer ? new URL(document.referrer).origin : location.origin
      window.parent.postMessage({ type: 'slidevideo-preview-state', status: 'error', elapsedMs: 0, durationMs: 0, message: String(error) }, parentOrigin)
    }
    return
  }
  if (!enabled) {
    document.addEventListener('keydown', handleStandaloneKeydown, true)
    window.addEventListener('message', handleEmbedMessage)
    try {
      const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/')
      const fm = (nav.slides.value[0]?.meta?.slide?.frontmatter as Record<string, unknown> | undefined)?.slidevideo
      const configuredBundle = typeof fm === 'string'
        ? fm.trim()
        : fm && typeof fm === 'object' && typeof (fm as { bundle?: unknown }).bundle === 'string'
          ? (fm as { bundle: string }).bundle.trim()
          : ''
      const relativeBundle = configuredBundle
        ? (configuredBundle.endsWith('.json') ? configuredBundle : `${configuredBundle.replace(/\/+$/, '')}/bundle.json`)
        : 'slidevideo/bundle.json'
      const baseUrl = new URL(base, location.href)
      const bundleUrl = new URL(relativeBundle.replace(/^\/+/, ''), baseUrl)
      const response = await fetch(bundleUrl.toString())
      if (!response.ok) return
      const parsed = await response.json() as Partial<PlayerBundle>
      if (!parsed || parsed.version !== 1 || !parsed.schedule || !Array.isArray(parsed.scenes)) return
      const bundle = parsed as PlayerBundle
      const query = new URLSearchParams(location.search)
      const captionsParam = query.get('captions')
      if (captionsParam === '0' || captionsParam === 'false' || captionsParam === 'off') {
        standaloneInitialCaptions.value = false
      }
      const panelParam = query.get('panel') ?? query.get('transcript')
      if (panelParam === '1' || panelParam === 'true' || panelParam === 'open') {
        standaloneInitialTranscript.value = true
      } else if (panelParam === '0' || panelParam === 'false' || panelParam === 'closed') {
        standaloneInitialTranscript.value = false
      }
      const tabParam = (query.get('tab') ?? '').trim().toLowerCase()
      if (tabParam === 'chapters' || tabParam === 'code' || tabParam === 'links') {
        standaloneInitialTab.value = tabParam
      }
      if (query.get('muted') === '1' || query.get('muted') === 'true') {
        standaloneMuted.value = true
      }
      const rateParam = Number(query.get('rate'))
      if (Number.isFinite(rateParam) && rateParam >= 0.5 && rateParam <= 2) {
        standaloneRate.value = rateParam
      }
      standaloneBundleBase.value = new URL('./', bundleUrl).toString()
      standaloneBundle.value = bundle
      const liveSlides = nav.slides.value.map(slide => ({
        id: String(slide.meta.slide.frontmatter.name ?? `slide-${slide.no}`),
        clicks: nav.getPrimaryClicks(slide).total,
      }))
      standaloneDrift.value = validateBundleDrift(bundle, liveSlides)
      const requestedRate = standaloneRate.value
      const embedMode = query.get('embed') === '1' || query.get('embed') === 'true' || window.parent !== window
      const autoplayMode = query.get('autoplay') === '1' || query.get('autoplay') === 'true'
      const sceneParam = query.get('scene')
      const sceneTarget = sceneParam
        ? (bundle.chapters?.find(c => c.id === sceneParam) ?? bundle.scenes.find(s => s.id === sceneParam))
        : undefined
      const startRaw = query.get('t')
      const startSec = startRaw !== null && startRaw.trim() !== '' ? Number(startRaw) : NaN
      const initialSeekMs = Number.isFinite(startSec) && startSec >= 0
        ? Math.max(0, Math.min(bundle.duration_ms, startSec * 1000))
        : (sceneTarget ? sceneTarget.start_ms : 0)
      if (embedMode || autoplayMode || initialSeekMs > 0 || Boolean(sceneTarget)) {
        standaloneActive.value = true
        try {
          await ensureStandaloneReady()
          if (requestedRate !== 1) onStandaloneSetRate(requestedRate)
          if (initialSeekMs > 0) {
            standaloneElapsedMs.value = initialSeekMs
            await preview?.seek(initialSeekMs)
          }
          postEmbedState(true)
          if (autoplayMode) {
            await preview?.play()
          }
        } catch (error) {
          standaloneStatus.value = 'error'
          standaloneError.value = error instanceof Error ? error.message : String(error)
          postEmbedState(true)
        }
      }
    } catch {}
  }
})
</script>

<template>
  <Teleport to="body">
    <div v-if="enabled && marker" :style="{ position: 'fixed', inset: '0', zIndex: 999999, background: marker, pointerEvents: 'none' }" />
  </Teleport>
  <PlayerBar
    v-if="!enabled && standaloneBundle"
    :bundle="standaloneBundle"
    :bundle-base-url="standaloneBundleBase"
    :flow-manifests="standaloneFlowManifests"
    :active="standaloneActive"
    :status="standaloneStatus"
    :elapsed-ms="standaloneElapsedMs"
    :playback-rate="standaloneRate"
    :muted="standaloneMuted"
    :drift="standaloneDrift"
    :error-message="standaloneError"
    :manual-paused="standaloneManualPaused"
    :initial-captions-on="standaloneInitialCaptions"
    :initial-transcript-open="standaloneInitialTranscript"
    :initial-tab="standaloneInitialTab"
    @start="onStandaloneStart"
    @toggle-play="onStandaloneTogglePlay"
    @pause="() => { if (standaloneStatus === 'playing') onStandaloneTogglePlay() }"
    @restart="onStandaloneRestart"
    @seek="onStandaloneSeek"
    @set-rate="onStandaloneSetRate"
    @toggle-mute="onStandaloneToggleMute"
    @chapter="detail => postEmbedEvent('chapter', detail)"
    @copy="detail => postEmbedEvent('copy', detail)"
    @link="detail => postEmbedEvent('link', detail)"
    @close="onStandaloneClose"
  />
</template>

<style>
body.slidevideo-preview .slidev-nav-controls,
body.slidevideo-preview .slidev-nav { display: none !important; }
</style>
