<script setup lang="ts">
import { computed, onUnmounted, ref, watch, watchEffect } from 'vue'
import type { KeyframeFlowManifest, PlayerBundle, PlayerChapter, ResolvedOverlay } from './runtime/contracts.js'
import {
  activeChapterAt,
  createCompanionPanel,
  createSegmentedScrubber,
  type CompanionPanelController,
  type CompanionTab,
  type SegmentedScrubberController,
} from './runtime/companion-ui.js'
import {
  activeViewTransform,
  groupEffectsByBlend,
  hasActiveArrow,
  hasActiveLaser,
  hasActiveSpotlight,
  hasActiveStamp,
  paintArrows,
  paintLasers,
  paintPrimitives,
  paintSpotlightMask,
  paintStamps,
} from './runtime/annotation-paint.js'
import {
  brandingAtTime,
  computeStageLayout,
  paintBrandingChrome,
  paintCard,
} from './runtime/branding-paint.js'
import type { PreviewStatus } from './preview'
import {
  activeCaptionAt,
  activeKeyframeAt,
  activeSceneAt,
  cardEffectsAt,
  cursorStateAt,
  diagramEffectsAt,
  filterTranscriptCues,
  flowEffectsAt,
  formatPlaybackTime,
  overlayOpacityAt,
  resolveBundleAssetUrl,
  type BundleDriftReport,
} from './standalone-player'

const props = defineProps<{
  bundle: PlayerBundle
  bundleBaseUrl: string
  flowManifests: Record<string, KeyframeFlowManifest>
  active: boolean
  status: PreviewStatus
  elapsedMs: number
  playbackRate: number
  muted: boolean
  drift: BundleDriftReport
  errorMessage: string
  manualPaused: boolean
  initialCaptionsOn?: boolean
  initialTranscriptOpen?: boolean
  initialTab?: CompanionTab
}>()

const emit = defineEmits<{
  start: []
  togglePlay: []
  pause: []
  restart: []
  seek: [ms: number]
  setRate: [rate: number]
  toggleMute: []
  chapter: [detail: { sceneId: string; index: number; title: string; startMs: number }]
  copy: [detail: { sceneId: string; language?: string; kind: 'terminal' | 'code' }]
  link: [detail: { sceneId: string; url: string; label: string }]
  close: []
}>()

const captionsOn = ref(props.initialCaptionsOn ?? true)
const panelOpen = ref(props.initialTranscriptOpen ?? false)
const timelineHost = ref<HTMLElement | null>(null)
const companionHost = ref<HTMLElement | null>(null)
let scrubberUi: SegmentedScrubberController | undefined
let companionUi: CompanionPanelController | undefined
let lastEmittedChapterId = ''

const rates = [0.75, 1, 1.25, 1.5, 2]

const durationMs = computed(() => Math.max(1, props.bundle.duration_ms))
const currentScene = computed(() => activeSceneAt(props.bundle, props.elapsedMs))
const currentCaption = computed(() => (props.active && captionsOn.value ? activeCaptionAt(props.bundle, props.elapsedMs) : undefined))

const chapters = computed<PlayerChapter[]>(() => {
  if (props.bundle.chapters?.length) return props.bundle.chapters
  return props.bundle.scenes.map((scene, idx) => ({
    id: scene.id,
    index: idx + 1,
    title: scene.title ?? (scene.kind === 'card' ? scene.card.title : scene.id),
    kind: scene.kind === 'webapp-keyframes' ? 'flow' : (scene.kind === 'slidev' ? 'slide' : scene.kind),
    start_ms: scene.start_ms,
    end_ms: scene.end_ms,
    transcript: [],
    links: [],
    snippets: [],
  }))
})

const currentChapter = computed(() => activeChapterAt(chapters.value, props.elapsedMs))
const currentChapterIdx = computed(() => {
  const ch = currentChapter.value
  return ch ? chapters.value.findIndex(item => item.id === ch.id) : 0
})

const isFullscreen = ref(false)
const stageOnlyFullscreen = ref(false)
const canFullscreen = typeof document !== 'undefined' && Boolean(
  document.fullscreenEnabled
  || (document as unknown as { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled
  || document.documentElement.requestFullscreen
  || (document.documentElement as unknown as { webkitRequestFullscreen?: () => Promise<void> | void }).webkitRequestFullscreen,
)
function syncFullscreen() {
  if (typeof document === 'undefined') return
  const active = Boolean(document.fullscreenElement || (document as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement)
  isFullscreen.value = active
  if (!active) stageOnlyFullscreen.value = false
}
async function toggleFullscreen(stageOnly = false) {
  if (!canFullscreen || typeof document === 'undefined') return
  try {
    const active = Boolean(document.fullscreenElement || (document as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement)
    if (active && stageOnlyFullscreen.value === stageOnly) {
      stageOnlyFullscreen.value = false
      if (document.exitFullscreen) await document.exitFullscreen()
      else (document as unknown as { webkitExitFullscreen?: () => void }).webkitExitFullscreen?.()
    } else {
      stageOnlyFullscreen.value = stageOnly
      if (!active) {
        const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }
        if (root.requestFullscreen) await root.requestFullscreen()
        else await root.webkitRequestFullscreen?.()
      }
    }
  } catch {}
  syncFullscreen()
}
if (typeof document !== 'undefined') {
  document.addEventListener('fullscreenchange', syncFullscreen)
  document.addEventListener('webkitfullscreenchange', syncFullscreen)
}

const isDesktopViewport = ref(typeof window === 'undefined' ? true : window.innerWidth >= 960)
const desktopMediaQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(min-width: 960px)')
  : null
function syncDesktopViewport() {
  if (desktopMediaQuery) isDesktopViewport.value = desktopMediaQuery.matches
  else if (typeof window !== 'undefined') isDesktopViewport.value = window.innerWidth >= 960
}
if (desktopMediaQuery) {
  isDesktopViewport.value = desktopMediaQuery.matches
  desktopMediaQuery.addEventListener('change', syncDesktopViewport)
} else if (typeof window !== 'undefined') {
  window.addEventListener('resize', syncDesktopViewport)
}

const dockedDesktopPanel = computed(() => props.active && panelOpen.value && !stageOnlyFullscreen.value && isDesktopViewport.value)

watch(
  [() => props.active, timelineHost, durationMs, chapters],
  ([active, host, totalMs, chapterList], _prev, onCleanup) => {
    if (!active || !host) return
    scrubberUi = createSegmentedScrubber(host, {
      durationMs: totalMs,
      chapters: chapterList,
      onSeek: ms => emit('seek', ms),
    })
    scrubberUi.update(props.elapsedMs)
    onCleanup(() => {
      scrubberUi?.dispose()
      scrubberUi = undefined
    })
  },
  { immediate: true, flush: 'post' },
)

watch(
  [() => props.active, panelOpen, stageOnlyFullscreen, companionHost, chapters],
  ([active, open, stageOnly, host, chapterList], _prev, onCleanup) => {
    if (!active || !open || stageOnly || !host) return
    companionUi = createCompanionPanel(host, {
      chapters: chapterList,
      initialTab: props.initialTab ?? 'all',
      onSeek: ms => emit('seek', ms),
      onClose: () => { panelOpen.value = false },
      onCopy: detail => emit('copy', detail),
      onLinkClick: detail => {
        if (props.status === 'playing') emit('pause')
        emit('link', detail)
      },
    })
    companionUi.update(props.elapsedMs, props.status === 'playing')
    onCleanup(() => {
      companionUi?.dispose()
      companionUi = undefined
    })
  },
  { immediate: true, flush: 'post' },
)

watch([() => props.elapsedMs, () => props.status], ([ms, st]) => {
  scrubberUi?.update(ms)
  companionUi?.update(ms, st === 'playing')
  const ch = currentChapter.value
  if (props.active && ch && ch.id !== lastEmittedChapterId) {
    lastEmittedChapterId = ch.id
    emit('chapter', { sceneId: ch.id, index: ch.index, title: ch.title, startMs: ch.start_ms })
  }
})

watchEffect(onCleanup => {
  if (!dockedDesktopPanel.value) return
  const pageRoot = document.querySelector('#page-root') as HTMLElement | null
  if (!pageRoot) return
  const prevWidth = pageRoot.style.width
  pageRoot.style.width = 'calc(100% - 380px)'
  onCleanup(() => {
    pageRoot.style.width = prevWidth
  })
})

onUnmounted(() => {
  scrubberUi?.dispose()
  companionUi?.dispose()
  if (desktopMediaQuery) desktopMediaQuery.removeEventListener('change', syncDesktopViewport)
  else if (typeof window !== 'undefined') window.removeEventListener('resize', syncDesktopViewport)
  if (typeof document !== 'undefined') {
    document.removeEventListener('fullscreenchange', syncFullscreen)
    document.removeEventListener('webkitfullscreenchange', syncFullscreen)
  }
})

const shareCopied = ref(false)
async function copyDeepLink() {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  const ch = currentChapter.value
  if (ch) url.searchParams.set('scene', ch.id)
  url.searchParams.set('t', String(Math.floor(props.elapsedMs / 1000)))
  const text = url.toString()
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text)
    else {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.append(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    shareCopied.value = true
    window.setTimeout(() => { shareCopied.value = false }, 1400)
  } catch {}
}

function jumpChapter(delta: -1 | 1) {
  const list = chapters.value
  if (!list.length) return
  const idx = Math.max(0, currentChapterIdx.value)
  const nextIdx = Math.max(0, Math.min(list.length - 1, idx + delta))
  if (nextIdx !== idx) emit('seek', list[nextIdx].start_ms)
}

function openChaptersTab() {
  panelOpen.value = true
  window.setTimeout(() => companionUi?.setTab('chapters'), 0)
}

const activeFlowManifest = computed(() => {
  if (!props.active) return undefined
  const scene = currentScene.value
  if (!scene || scene.kind !== 'webapp-keyframes') return undefined
  return props.flowManifests[scene.manifest]
})

const activeKeyframeUrl = computed(() => {
  const manifest = activeFlowManifest.value
  if (!manifest) return ''
  const frame = activeKeyframeAt(manifest, props.elapsedMs)
  return frame ? resolveBundleAssetUrl(props.bundleBaseUrl, frame.src) : ''
})

const activeCursor = computed(() => {
  const manifest = activeFlowManifest.value
  if (!manifest) return undefined
  return cursorStateAt(manifest, props.elapsedMs)
})

const flowCanvas = ref<HTMLCanvasElement | null>(null)
let flowMeasureCtx: CanvasRenderingContext2D | null = null
const measureFlowText = (font: string, text: string) => {
  flowMeasureCtx ??= document.createElement('canvas').getContext('2d')
  if (!flowMeasureCtx) return text.length * 12
  flowMeasureCtx.font = font
  return flowMeasureCtx.measureText(text).width
}

const activeFlowEffects = computed(() => {
  const manifest = activeFlowManifest.value
  const scene = currentScene.value
  if (!manifest || !scene || scene.kind !== 'webapp-keyframes') return []
  return flowEffectsAt(props.bundle, manifest, scene.id, props.elapsedMs, measureFlowText)
})

const flowZoomStyle = computed(() => {
  const manifest = activeFlowManifest.value
  const view = activeViewTransform(activeFlowEffects.value, props.elapsedMs)
  if (!manifest || !view) return {}
  const { content: c, source: s, scale } = view
  const w = manifest.viewport.width
  const h = manifest.viewport.height
  return {
    transformOrigin: '0 0',
    transform: `translate(${(c.x / w) * 100}%, ${(c.y / h) * 100}%) scale(${scale}) translate(${(-s.x / w) * 100}%, ${(-s.y / h) * 100}%)`,
  }
})

watchEffect(() => {
  const canvas = flowCanvas.value
  const manifest = activeFlowManifest.value
  const effects = activeFlowEffects.value
  const timeMs = props.elapsedMs
  if (!canvas || !manifest) return
  const width = manifest.viewport.width
  const height = manifest.viewport.height
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, width, height)
  if (!effects.length) return
  if (hasActiveSpotlight(effects, timeMs)) paintSpotlightMask(ctx, effects, timeMs)
  for (const group of groupEffectsByBlend(effects, timeMs)) {
    ctx.save()
    ctx.globalCompositeOperation = group.blend === 'darken' ? 'darken' : 'source-over'
    paintPrimitives(ctx, group.primitives, { backdrop: false })
    ctx.restore()
  }
  if (hasActiveArrow(effects, timeMs)) paintArrows(ctx, effects, timeMs)
  if (hasActiveStamp(effects, timeMs)) paintStamps(ctx, effects, timeMs)
  if (hasActiveLaser(effects, timeMs)) paintLasers(ctx, effects, timeMs)
})

const activeCardScene = computed(() => {
  if (!props.active) return undefined
  const scene = currentScene.value
  return scene && scene.kind === 'card' ? scene : undefined
})

const activeDiagramScene = computed(() => {
  if (!props.active) return undefined
  const scene = currentScene.value
  return scene && scene.kind === 'diagram' ? scene : undefined
})

const diagramHost = ref<HTMLElement | null>(null)
const diagramCanvas = ref<HTMLCanvasElement | null>(null)
const diagramSvgCache = new Map<string, string>()
let activeDiagramUrl = ''

const activeDiagramEffects = computed(() => {
  const scene = activeDiagramScene.value
  if (!scene) return []
  return diagramEffectsAt(props.bundle, scene, props.elapsedMs, measureFlowText)
})

const diagramZoomStyle = computed(() => {
  const scene = activeDiagramScene.value
  const view = activeViewTransform(activeDiagramEffects.value, props.elapsedMs)
  if (!scene || !view) return {}
  const { content: c, source: s, scale } = view
  const w = props.bundle.viewport.width
  const h = props.bundle.viewport.height
  return {
    transformOrigin: '0 0',
    transform: `translate(${(c.x / w) * 100}%, ${(c.y / h) * 100}%) scale(${scale}) translate(${(-s.x / w) * 100}%, ${(-s.y / h) * 100}%)`,
  }
})

watchEffect(() => {
  const host = diagramHost.value
  const scene = activeDiagramScene.value
  if (!host || !scene) {
    activeDiagramUrl = ''
    return
  }
  const url = resolveBundleAssetUrl(props.bundleBaseUrl, scene.svg)
  if (activeDiagramUrl === url && host.childElementCount > 0) return
  activeDiagramUrl = url
  const mountSvg = (markup: string) => {
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
    const svg = doc.documentElement
    if (svg && svg.tagName.toLowerCase() === 'svg') {
      const adopted = document.importNode(svg, true) as unknown as SVGSVGElement
      adopted.style.width = '100%'
      adopted.style.height = '100%'
      adopted.style.display = 'block'
      host.replaceChildren(adopted)
    }
  }
  const cached = diagramSvgCache.get(url)
  if (cached) {
    mountSvg(cached)
    return
  }
  host.replaceChildren()
  void fetch(url).then(res => (res.ok ? res.text() : '')).then(markup => {
    if (!markup) return
    diagramSvgCache.set(url, markup)
    if (activeDiagramUrl === url && diagramHost.value) mountSvg(markup)
  }).catch(() => {})
})

watchEffect(() => {
  const canvas = diagramCanvas.value
  const scene = activeDiagramScene.value
  const effects = activeDiagramEffects.value
  const timeMs = props.elapsedMs
  if (!canvas || !scene) return
  const width = props.bundle.viewport.width
  const height = props.bundle.viewport.height
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, width, height)
  if (!effects.length) return
  if (hasActiveSpotlight(effects, timeMs)) paintSpotlightMask(ctx, effects, timeMs)
  for (const group of groupEffectsByBlend(effects, timeMs)) {
    ctx.save()
    ctx.globalCompositeOperation = group.blend === 'darken' ? 'darken' : 'source-over'
    paintPrimitives(ctx, group.primitives, { backdrop: false })
    ctx.restore()
  }
  if (hasActiveArrow(effects, timeMs)) paintArrows(ctx, effects, timeMs)
  if (hasActiveStamp(effects, timeMs)) paintStamps(ctx, effects, timeMs)
  if (hasActiveLaser(effects, timeMs)) paintLasers(ctx, effects, timeMs)
})

const activeBrandingScene = computed(() => {
  if (!props.active || !props.bundle.branding) return undefined
  return brandingAtTime(props.bundle.branding, props.elapsedMs)
})

const activeStageLayout = computed(() => computeStageLayout(props.bundle.viewport, activeBrandingScene.value))

const stageInsetStyle = computed(() => {
  const layout = activeStageLayout.value
  if (!layout.framed) return {}
  const vp = props.bundle.viewport
  return {
    position: 'absolute' as const,
    left: `${(layout.content.x / vp.width) * 100}%`,
    top: `${(layout.content.y / vp.height) * 100}%`,
    width: `${(layout.content.width / vp.width) * 100}%`,
    height: `${(layout.content.height / vp.height) * 100}%`,
    borderRadius: `${(layout.radiusPx / vp.height) * 100}%`,
    boxShadow: '0 18px 48px rgba(0, 0, 0, 0.45)',
    overflow: 'hidden',
  }
})

const activeCardEffects = computed(() => {
  const scene = activeCardScene.value
  if (!scene) return []
  return cardEffectsAt(props.bundle, scene.id, props.elapsedMs, measureFlowText)
})

const cardCanvas = ref<HTMLCanvasElement | null>(null)
const brandingCanvas = ref<HTMLCanvasElement | null>(null)
const brandingLogo = ref<HTMLImageElement | undefined>(undefined)
let cardMaskCanvas: HTMLCanvasElement | undefined
let cardMaskCtx: CanvasRenderingContext2D | null = null
const ensureCardSpotlightScratch = (width: number, height: number) => {
  cardMaskCanvas ??= document.createElement('canvas')
  if (cardMaskCanvas.width !== width) cardMaskCanvas.width = width
  if (cardMaskCanvas.height !== height) cardMaskCanvas.height = height
  cardMaskCtx ??= cardMaskCanvas.getContext('2d')
  return cardMaskCtx
    ? {
        context: cardMaskCtx,
        drawTo: (target: CanvasRenderingContext2D, { x, y, width: w, height: h }: { x: number; y: number; width: number; height: number }) => {
          target.drawImage(cardMaskCanvas!, x, y, w, h, x, y, w, h)
        },
      }
    : undefined
}

watchEffect(onCleanup => {
  const brandingScene = activeBrandingScene.value
  const layout = activeStageLayout.value
  const isSlideScene = props.active && !activeFlowManifest.value && !activeCardScene.value && !activeDiagramScene.value
  if (!isSlideScene || !layout.framed || !brandingScene) return
  const host = (document.querySelector('#slide-container') ?? document.querySelector('#page-root')) as HTMLElement | null
  if (!host) return
  const contentEl = document.querySelector('#slide-container > #slide-content') as HTMLElement | null
  const radiusTarget = contentEl ?? host
  const vp = props.bundle.viewport
  const prevDocBg = document.documentElement.style.background
  const prevBodyBg = document.body.style.background
  const prevOrigin = host.style.transformOrigin
  const prevTransform = host.style.transform
  const prevRadius = radiusTarget.style.borderRadius
  const prevOverflow = radiusTarget.style.overflow
  const prevShadow = radiusTarget.style.boxShadow
  const scaleX = layout.content.width / vp.width
  const scaleY = layout.content.height / vp.height
  document.documentElement.style.background = brandingScene.background
  document.body.style.background = brandingScene.background
  host.style.transformOrigin = '0 0'
  host.style.transform = `translate(${(layout.content.x / vp.width) * 100}%, ${(layout.content.y / vp.height) * 100}%) scale(${scaleX}, ${scaleY})`
  radiusTarget.style.borderRadius = `${layout.radiusPx}px`
  radiusTarget.style.overflow = 'hidden'
  radiusTarget.style.boxShadow = '0 18px 48px rgba(0, 0, 0, 0.45)'
  onCleanup(() => {
    document.documentElement.style.background = prevDocBg
    document.body.style.background = prevBodyBg
    host.style.transformOrigin = prevOrigin
    host.style.transform = prevTransform
    radiusTarget.style.borderRadius = prevRadius
    radiusTarget.style.overflow = prevOverflow
    radiusTarget.style.boxShadow = prevShadow
  })
})

watchEffect(() => {
  const logoRel = props.bundle.branding?.logo
  if (!logoRel) {
    brandingLogo.value = undefined
    return
  }
  const img = new Image()
  img.src = resolveBundleAssetUrl(props.bundleBaseUrl, logoRel)
  img.onload = () => { brandingLogo.value = img }
})

watchEffect(() => {
  const canvas = cardCanvas.value
  const scene = activeCardScene.value
  const effects = activeCardEffects.value
  const timeMs = props.elapsedMs
  if (!canvas || !scene) return
  const vp = props.bundle.viewport
  if (canvas.width !== vp.width) canvas.width = vp.width
  if (canvas.height !== vp.height) canvas.height = vp.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, vp.width, vp.height)
  const view = activeViewTransform(effects, timeMs)
  ctx.save()
  if (view) {
    const { content: c, source: s, scale } = view
    ctx.beginPath()
    ctx.rect(c.x, c.y, c.width, c.height)
    ctx.clip()
    ctx.translate(c.x, c.y)
    ctx.scale(scale, scale)
    ctx.translate(-s.x, -s.y)
  }
  paintCard(ctx, vp, scene.card, props.bundle.branding, brandingLogo.value, measureFlowText)
  if (effects.length) {
    if (hasActiveSpotlight(effects, timeMs)) paintSpotlightMask(ctx, effects, timeMs, ensureCardSpotlightScratch(vp.width, vp.height))
    for (const group of groupEffectsByBlend(effects, timeMs)) {
      ctx.save()
      ctx.globalCompositeOperation = group.blend === 'darken' ? 'darken' : 'source-over'
      paintPrimitives(ctx, group.primitives, { backdrop: true })
      ctx.restore()
    }
    if (hasActiveArrow(effects, timeMs)) paintArrows(ctx, effects, timeMs)
    if (hasActiveStamp(effects, timeMs)) paintStamps(ctx, effects, timeMs)
    if (hasActiveLaser(effects, timeMs)) paintLasers(ctx, effects, timeMs)
  }
  ctx.restore()
})

watchEffect(() => {
  const canvas = brandingCanvas.value
  const brandingScene = activeBrandingScene.value
  if (!canvas) return
  const vp = props.bundle.viewport
  if (canvas.width !== vp.width) canvas.width = vp.width
  if (canvas.height !== vp.height) canvas.height = vp.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, vp.width, vp.height)
  if (brandingScene?.visible) {
    paintBrandingChrome(ctx, vp, brandingScene, brandingLogo.value, measureFlowText)
  }
})

const visibleOverlays = computed(() => {
  if (!props.active || !props.bundle.overlays.length) return []
  const items: { overlay: ResolvedOverlay; opacity: number; url: string }[] = []
  for (const overlay of props.bundle.overlays) {
    const opacity = overlayOpacityAt(overlay, props.elapsedMs)
    if (opacity > 0.001) {
      items.push({
        overlay,
        opacity,
        url: resolveBundleAssetUrl(props.bundleBaseUrl, overlay.src),
      })
    }
  }
  return items
})

function onScrub(event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  if (Number.isFinite(value)) emit('seek', value)
}

function onSceneSelect(event: Event) {
  const id = (event.target as HTMLSelectElement).value
  const scene = props.bundle.scenes.find(item => item.id === id)
  if (scene) emit('seek', scene.start_ms)
}

function onRateSelect(event: Event) {
  const rate = Number((event.target as HTMLSelectElement).value)
  if (Number.isFinite(rate)) emit('setRate', rate)
}
</script>

<template>
  <Teleport to="body">
    <!-- Video-free keyframe + cursor replay stage for Playwright web app flow scenes -->
    <div
      v-if="activeFlowManifest && activeKeyframeUrl"
      class="sv-keyframe-stage"
      :class="{ 'sv-stage-docked': dockedDesktopPanel }"
      :style="activeStageLayout.framed && activeBrandingScene ? { background: activeBrandingScene.background } : {}"
      aria-label="Web app demo replay"
    >
      <div
        class="sv-keyframe-frame"
        :style="{
          aspectRatio: `${activeFlowManifest.viewport.width} / ${activeFlowManifest.viewport.height}`,
          '--sv-ratio': String(activeFlowManifest.viewport.width / activeFlowManifest.viewport.height),
        }"
      >
        <div
          class="sv-keyframe-content"
          :style="stageInsetStyle"
        >
          <div class="sv-keyframe-zoom" :style="flowZoomStyle">
            <img :src="activeKeyframeUrl" alt="" class="sv-keyframe-img">
            <canvas ref="flowCanvas" class="sv-keyframe-canvas" />
            <div
              v-if="activeCursor"
              class="sv-cursor-wrap"
              :style="{ left: `${activeCursor.x * 100}%`, top: `${activeCursor.y * 100}%` }"
              aria-hidden="true"
            >
              <span
                v-if="activeCursor.rippleProgress > 0"
                class="sv-cursor-ripple"
                :style="{
                  borderColor: activeFlowManifest.cursor_color ?? '#785cbe',
                  transform: `translate(-50%, -50%) scale(${0.4 + activeCursor.rippleProgress * 1.8})`,
                  opacity: Math.max(0, 1 - activeCursor.rippleProgress),
                }"
              />
              <svg
                class="sv-cursor-pointer"
                :class="{ clicking: activeCursor.clicking }"
                width="24"
                height="24"
                viewBox="0 0 24 24"
              >
                <path
                  d="M4 2 L4 19 L9.2 14.4 L12.8 21 L15.4 19.6 L11.8 13 L18.5 13 Z"
                  :fill="activeFlowManifest.cursor_color ?? '#785cbe'"
                  stroke="#ffffff"
                  stroke-width="1.6"
                  stroke-linejoin="round"
                />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Deck-free title / section / outro card stage -->
    <div
      v-if="activeCardScene"
      class="sv-keyframe-stage"
      :class="{ 'sv-stage-docked': dockedDesktopPanel }"
      :style="activeStageLayout.framed && activeBrandingScene ? { background: activeBrandingScene.background } : {}"
      aria-label="Title card"
    >
      <div
        class="sv-keyframe-frame"
        :style="{
          aspectRatio: `${bundle.viewport.width} / ${bundle.viewport.height}`,
          '--sv-ratio': String(bundle.viewport.width / bundle.viewport.height),
        }"
      >
        <div class="sv-keyframe-content" :style="stageInsetStyle">
          <canvas ref="cardCanvas" class="sv-keyframe-canvas" />
        </div>
      </div>
    </div>

    <!-- Standalone vector diagram stage (.excalidraw / .mmd / .svg) -->
    <div
      v-if="activeDiagramScene"
      class="sv-keyframe-stage"
      :class="{ 'sv-stage-docked': dockedDesktopPanel }"
      :style="activeStageLayout.framed && activeBrandingScene ? { background: activeBrandingScene.background } : {}"
      aria-label="Diagram scene"
    >
      <div
        class="sv-keyframe-frame"
        :style="{
          aspectRatio: `${bundle.viewport.width} / ${bundle.viewport.height}`,
          '--sv-ratio': String(bundle.viewport.width / bundle.viewport.height),
        }"
      >
        <div
          class="sv-keyframe-content"
          :style="[stageInsetStyle, { background: activeDiagramScene.theme === 'dark' ? '#121212' : '#ffffff' }]"
        >
          <div class="sv-keyframe-zoom" :style="diagramZoomStyle">
            <div
              ref="diagramHost"
              style="position:absolute;inset:0;box-sizing:border-box;display:flex;align-items:center;justify-content:center;"
            />
            <canvas ref="diagramCanvas" class="sv-keyframe-canvas" />
          </div>
        </div>
      </div>
    </div>

    <!-- Frame-fixed storyboard branding chrome -->
    <div v-if="activeBrandingScene?.visible" class="sv-overlay-layer" :class="{ 'sv-stage-docked': dockedDesktopPanel }" aria-hidden="true">
      <div
        class="sv-overlay-frame"
        :style="{
          aspectRatio: `${bundle.viewport.width} / ${bundle.viewport.height}`,
          '--sv-ratio': String(bundle.viewport.width / bundle.viewport.height),
        }"
      >
        <canvas ref="brandingCanvas" class="sv-keyframe-canvas" />
      </div>
    </div>

    <!-- Bundle image overlays anchored to presentation aspect-ratio bounds above annotation canvases -->
    <div v-if="visibleOverlays.length" class="sv-overlay-layer" :class="{ 'sv-stage-docked': dockedDesktopPanel }" aria-hidden="true">
      <div
        class="sv-overlay-frame"
        :style="{
          aspectRatio: `${bundle.viewport.width} / ${bundle.viewport.height}`,
          '--sv-ratio': String(bundle.viewport.width / bundle.viewport.height),
        }"
      >
        <img
          v-for="item in visibleOverlays"
          :key="item.overlay.id"
          :src="item.url"
          alt=""
          class="sv-overlay-item"
          :style="{
            left: `${item.overlay.box.x * 100}%`,
            top: `${item.overlay.box.y * 100}%`,
            width: `${item.overlay.box.width * 100}%`,
            height: `${item.overlay.box.height * 100}%`,
            opacity: item.opacity,
          }"
        >
      </div>
    </div>

    <!-- Opt-in collapsed trigger when narrated playback is idle -->
    <div v-if="!active" class="sv-launcher" data-slidevideo-ui>
      <button
        type="button"
        class="sv-launch-btn"
        :title="drift.ok ? 'Start narrated playback' : drift.messages.join(' ')"
        @click="emit('start')"
      >
        <span class="sv-play-icon" aria-hidden="true">▶</span>
        <span>Narrate</span>
        <span class="sv-duration">{{ formatPlaybackTime(bundle.duration_ms) }}</span>
        <span v-if="!drift.ok" class="sv-warn-dot" aria-label="Bundle drift detected" />
      </button>
    </div>

    <!-- Expanded narrated playback chrome -->
    <div v-else class="sv-player-root" :class="{ 'sv-panel-open': panelOpen && !stageOnlyFullscreen }" data-slidevideo-ui>
      <!-- Drift or playback error banner -->
      <div v-if="(!drift.ok || errorMessage || manualPaused) && !stageOnlyFullscreen" class="sv-banner" role="status">
        <span v-if="errorMessage">{{ errorMessage }}</span>
        <span v-else-if="manualPaused">Narration paused after manual slide navigation. Click Play to resume.</span>
        <span v-else>{{ drift.messages[0] }}</span>
      </div>

      <!-- Live captions -->
      <div v-if="currentCaption" class="sv-captions" role="region" aria-live="polite" aria-label="Captions">
        <span>{{ currentCaption.text }}</span>
      </div>

      <!-- Docked companion panel -->
      <div v-if="panelOpen && !stageOnlyFullscreen" ref="companionHost" class="sv-companion-dock" />

      <!-- Main control bar -->
      <div v-show="!stageOnlyFullscreen" class="sv-bar-wrap" role="region" aria-label="SlideVideo narration controls">
        <div ref="timelineHost" class="sv-timeline-host" />
        <div class="sv-bar">
          <button
            type="button"
            class="sv-btn sv-btn-primary"
            :aria-label="status === 'playing' ? 'Pause narration' : 'Play narration'"
            @click="emit('togglePlay')"
          >
            {{ status === 'playing' ? '❚❚' : '▶' }}
          </button>
          <button type="button" class="sv-btn" aria-label="Restart narration" title="Restart" @click="emit('restart')">↺</button>
          <button
            type="button"
            class="sv-btn"
            aria-label="Previous chapter"
            title="Previous chapter"
            :disabled="currentChapterIdx <= 0"
            @click="jumpChapter(-1)"
          >⏮</button>
          <button
            v-if="currentChapter"
            type="button"
            class="sv-btn sv-chapter-pill"
            title="Open chapters"
            @click="openChaptersTab"
          >{{ String(currentChapter.index).padStart(2, '0') }}/{{ String(chapters.length).padStart(2, '0') }} · {{ currentChapter.title }} ▾</button>
          <button
            type="button"
            class="sv-btn"
            aria-label="Next chapter"
            title="Next chapter"
            :disabled="currentChapterIdx >= chapters.length - 1"
            @click="jumpChapter(1)"
          >⏭</button>

          <span class="sv-time">{{ formatPlaybackTime(elapsedMs) }} / {{ formatPlaybackTime(bundle.duration_ms) }}</span>

          <span class="sv-spacer" />

          <select class="sv-select sv-rate" aria-label="Playback speed" :value="playbackRate" @change="onRateSelect">
            <option v-for="rate in rates" :key="rate" :value="rate">{{ rate }}×</option>
          </select>

          <button
            v-if="bundle.captions.cues.length"
            type="button"
            class="sv-btn"
            :class="{ 'sv-btn-on': captionsOn }"
            :aria-pressed="captionsOn"
            title="Toggle captions"
            @click="captionsOn = !captionsOn"
          >CC</button>

          <button
            type="button"
            class="sv-btn"
            :class="{ 'sv-btn-on': panelOpen }"
            :aria-pressed="panelOpen"
            title="Toggle companion panel"
            @click="panelOpen = !panelOpen"
          >Companion</button>

          <button
            type="button"
            class="sv-btn"
            :aria-label="muted ? 'Unmute narration' : 'Mute narration'"
            :title="muted ? 'Unmute' : 'Mute'"
            @click="emit('toggleMute')"
          >{{ muted ? '🔇' : '🔊' }}</button>

          <button
            type="button"
            class="sv-btn"
            aria-label="Copy timestamped link"
            title="Copy timestamped link"
            @click="copyDeepLink"
          >{{ shareCopied ? '✓' : '🔗' }}</button>

          <button
            v-if="canFullscreen"
            type="button"
            class="sv-btn"
            :class="{ 'sv-btn-on': isFullscreen && stageOnlyFullscreen }"
            :aria-pressed="isFullscreen && stageOnlyFullscreen"
            aria-label="Slides-only fullscreen"
            title="Slides-only fullscreen"
            @click="toggleFullscreen(true)"
          >⛶ Slides</button>

          <button
            v-if="canFullscreen"
            type="button"
            class="sv-btn"
            :class="{ 'sv-btn-on': isFullscreen && !stageOnlyFullscreen }"
            :aria-pressed="isFullscreen && !stageOnlyFullscreen"
            :aria-label="isFullscreen && !stageOnlyFullscreen ? 'Exit fullscreen' : 'Fullscreen player and companion'"
            :title="isFullscreen && !stageOnlyFullscreen ? 'Exit fullscreen' : 'Fullscreen player & companion'"
            @click="toggleFullscreen(false)"
          >⛶ Full</button>

          <button type="button" class="sv-btn" aria-label="Exit narration mode" title="Exit narration mode" @click="emit('close')">✕</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.sv-keyframe-stage {
  position: fixed;
  inset: 0;
  z-index: 999985;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #0b0f19;
  overflow: hidden;
  pointer-events: none;
}
.sv-keyframe-frame {
  position: relative;
  width: min(100vw, calc(100vh * var(--sv-ratio, 1.7778)));
  max-height: 100vh;
  overflow: hidden;
}
.sv-keyframe-content,
.sv-keyframe-zoom {
  position: relative;
  width: 100%;
  height: 100%;
}
.sv-keyframe-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  user-select: none;
}
.sv-keyframe-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.sv-cursor-wrap {
  position: absolute;
  pointer-events: none;
  z-index: 2;
}
.sv-cursor-ripple {
  position: absolute;
  left: 0;
  top: 0;
  width: 32px;
  height: 32px;
  border-radius: 999px;
  border: 3px solid #785cbe;
  pointer-events: none;
}
.sv-cursor-pointer {
  display: block;
  transform: translate(-3px, -2px);
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.35));
  transition: transform 0.08s ease-out;
}
.sv-cursor-pointer.clicking {
  transform: translate(-3px, -2px) scale(0.88);
}
.sv-overlay-layer {
  position: fixed;
  inset: 0;
  z-index: 999999;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.sv-overlay-frame {
  position: relative;
  width: min(100vw, calc(100vh * var(--sv-ratio, 1.7778)));
  max-height: 100vh;
  pointer-events: none;
}
.sv-overlay-item {
  position: absolute;
  object-fit: contain;
  pointer-events: none;
}
@media (min-width: 960px) {
  .sv-keyframe-stage.sv-stage-docked,
  .sv-overlay-layer.sv-stage-docked {
    right: 380px;
  }
  .sv-keyframe-stage.sv-stage-docked .sv-keyframe-frame,
  .sv-overlay-layer.sv-stage-docked .sv-overlay-frame {
    width: min(calc(100vw - 380px), calc(100vh * var(--sv-ratio, 1.7778)));
  }
}
.sv-launcher {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 1000000;
  pointer-events: auto;
}
.sv-launch-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(15, 23, 42, 0.88);
  color: #f8fafc;
  font: 500 13px/1 system-ui, -apple-system, sans-serif;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
  backdrop-filter: blur(10px);
}
.sv-launch-btn:hover {
  background: rgba(30, 41, 59, 0.95);
}
.sv-play-icon {
  color: #a3e635;
  font-size: 11px;
}
.sv-duration {
  opacity: 0.72;
  font-variant-numeric: tabular-nums;
}
.sv-warn-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #f59e0b;
}
.sv-player-root {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 14px;
  z-index: 1000000;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
  font-family: system-ui, -apple-system, sans-serif;
}
.sv-banner {
  pointer-events: auto;
  max-width: min(760px, 92vw);
  padding: 6px 12px;
  border-radius: 8px;
  background: rgba(180, 83, 9, 0.92);
  color: #fffbeb;
  font-size: 12px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
}
.sv-captions {
  pointer-events: none;
  max-width: min(720px, 86vw);
  text-align: center;
}
.sv-captions span {
  display: inline-block;
  padding: 6px 12px;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.86);
  color: #f8fafc;
  font-size: 15px;
  line-height: 1.4;
  white-space: pre-line;
}
.sv-player-root.sv-panel-open {
  right: 380px;
}
.sv-companion-dock {
  pointer-events: auto;
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: 380px;
  border-left: 1px solid rgba(255, 255, 255, 0.14);
  background: #121720;
  box-shadow: -8px 0 28px rgba(0, 0, 0, 0.36);
  z-index: 1000001;
  --svc-accent: #a3e635;
}
.sv-bar-wrap {
  pointer-events: auto;
  width: min(920px, calc(100% - 24px));
  padding: 8px 12px 10px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(15, 23, 42, 0.92);
  color: #f8fafc;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.34);
  backdrop-filter: blur(12px);
  display: flex;
  flex-direction: column;
  gap: 6px;
  --svc-accent: #a3e635;
}
.sv-timeline-host {
  width: 100%;
}
.sv-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.sv-btn {
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 7px;
  background: rgba(30, 41, 59, 0.75);
  color: #f8fafc;
  padding: 5px 9px;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.sv-btn:hover:not(:disabled) {
  background: rgba(51, 65, 85, 0.9);
}
.sv-btn:disabled {
  opacity: 0.42;
  cursor: default;
}
.sv-btn-primary {
  background: #a3e635;
  border-color: #a3e635;
  color: #0f172a;
  font-weight: 700;
}
.sv-btn-primary:hover:not(:disabled) {
  background: #bef264;
}
.sv-btn-on {
  border-color: #a3e635;
  color: #a3e635;
}
.sv-chapter-pill {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sv-time {
  font-size: 12px;
  white-space: nowrap;
  color: #cbd5e1;
  font-variant-numeric: tabular-nums;
}
.sv-spacer {
  flex: 1;
  min-width: 8px;
}
.sv-select {
  max-width: 180px;
  padding: 4px 6px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(30, 41, 59, 0.9);
  color: #f8fafc;
  font-size: 12px;
}
.sv-rate {
  max-width: 68px;
}
@media (max-width: 960px) {
  .sv-player-root.sv-panel-open {
    right: 0;
  }
  .sv-companion-dock {
    top: auto;
    left: 0;
    width: 100%;
    height: min(46vh, 360px);
    bottom: 92px;
    border-left: 0;
    border-top: 1px solid rgba(255, 255, 255, 0.14);
  }
}
</style>
