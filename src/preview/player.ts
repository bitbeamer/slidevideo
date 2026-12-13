import { enableRecorder } from './recorder.js';
import { activeAt, activeKeyframeAt, bindControls, presentationTitles, viewerState, createPlayback, cursorStateAt, formatTime, sceneAt as activeScene, type PlaybackStatus as Status } from '../playback.js';
import { sceneEffectsAt, effectNeedsBaseFrames, activeViewTransform, annotationPaint, arrowPaint, arrowVisible, cameraPaint, hasActiveSpotlight, laserPaint, laserVisible, paintEffects, spotlightAperturesVisible, stampPaint, stampVisible, targetKey, underlineFragmentsVisible, type PaintableEffect, type ViewTransform } from '../annotation-paint.js';
import { brandingAtTime, computeStageLayout, paintBrandingChrome, paintCard } from '../branding-paint.js';
import { activeChapterAt, createCompanionPanel, createSegmentedScrubber, type CompanionPanelController, type CompanionTab, type SegmentedScrubberController } from '../companion-ui.js';
import type { AnnotationGeometry, KeyframeFlowManifest, PlayerChapter, Rectangle, ResolvedAnnotation, ResolvedBranding, ResolvedBrandingScene, ResolvedCamera } from '../contracts.js';
import type { NativeFrame, PlayerConfig, PreviewBrowserVoiceCue, PreviewMediaSlice, PreviewScene } from './contracts.js';

type Command = 'play' | 'pause' | 'restart' | 'seek';
type PlayerController = {
  play(): void;
  pause(): void;
  restart(): void;
  seek(positionMs: number, seekId: number): void;
};

const labels: Record<Status, string> = { loading: 'Loading presentation…', ready: 'Ready', playing: 'Playing', paused: 'Paused', ended: 'Finished', error: 'Playback failed' };
const workspace = document.querySelector<HTMLElement>('#workspace')!;
const stage = document.querySelector<HTMLElement>('#stage')!;
const companionHost = document.querySelector<HTMLElement>('#companion-host')!;
const timelineHost = document.querySelector<HTMLElement>('#timeline-host')!;
const panelToggle = document.querySelector<HTMLButtonElement>('#tr-btn')!;
const status = document.querySelector<HTMLElement>('#status')!;
const clock = document.querySelector<HTMLElement>('#time-label')!;
const play = document.querySelector<HTMLButtonElement>('#play-btn')!;
let pause: () => void;
play.disabled = true;
const restart = document.querySelector<HTMLButtonElement>('#restart-btn')!;
const prevChapterBtn = document.querySelector<HTMLButtonElement>('#prev-ch-btn')!;
const chapterPill = document.querySelector<HTMLButtonElement>('#chapter-pill')!;
const nextChapterBtn = document.querySelector<HTMLButtonElement>('#next-ch-btn')!;
const mute = document.querySelector<HTMLButtonElement>('#mute-btn')!;
const reload = document.querySelector<HTMLButtonElement>('#reload')!;

let durationMs = 1;
let activeSeekId = 0;
let confirmedSeekId = 0;
let forceAudioAlign = false;
let scenes: PreviewScene[] = [];
let chapters: PlayerChapter[] = [];
let mediaSlices: PreviewMediaSlice[] = [];
let scrubberUi: SegmentedScrubberController | undefined;
let companionUi: CompanionPanelController | undefined;
let renderComposite: (() => void) | undefined;
let audioCues: { start_ms: number; end_ms: number; src: string }[] = [];
let voiceCues: PreviewBrowserVoiceCue[] = [];
let voice: PreviewBrowserVoiceCue | undefined;
let pendingRestoreMs: number | undefined;
let onReadyRestore: ((ms: number) => void) | undefined;
let brandingSync: ((elapsedMs: number) => void) | undefined;
let overlaysSync: ((elapsedMs: number) => void) | undefined;
let captionsSync: ((elapsedMs: number) => void) | undefined;
let captionsOn = false;

let previewVoiceEnabled = false;
const ccToggle = document.getElementById('cc-btn') as HTMLButtonElement | null;
const previewVoiceBtn = document.getElementById('preview-voice') as HTMLButtonElement | null;
if (ccToggle) ccToggle.hidden = true;
let brandingLogoImage: HTMLImageElement | undefined;

const engine = createPlayback({
  get duration() { return durationMs; },
  get cues() { return audioCues; },
  get externalClock() { return !renderComposite; },
  source: src => new URL(src, location.href).href,
  onPlaybackBlocked: () => pause(),
  frame() {
    renderComposite?.();
    if (!seekPending()) updateScrubber(engine.elapsedMs);
  },
  browserVoice(ms, seek) {
    if (!('speechSynthesis' in window)) return;
    const cue = previewVoiceEnabled && ms !== undefined ? activeAt(voiceCues, ms) : undefined;
    if (voice === cue && !seek) return;
    if (voice) window.speechSynthesis.cancel();
    voice = cue;
    if (voice) {
      const speech = new SpeechSynthesisUtterance(voice.text);
      speech.volume = engine.volume;
      speech.rate = engine.rate;
      window.speechSynthesis.speak(speech);
    }
  },
});

const params = new URLSearchParams(location.search);
let updateDeckRate: (() => void) | undefined;
const viewer = viewerState(engine, params, () => {
  updateDeckRate?.();
  onMuteChanged?.();
});
captionsOn = viewer.captions;

function seekPending() {
  return confirmedSeekId < activeSeekId;
}

function mediaReadout(elapsedMs: number) {
  if (!mediaSlices.length) return '';
  for (const slice of mediaSlices) {
    if (slice.start_ms <= elapsedMs && elapsedMs < slice.end_ms) {
      const mediaMs = slice.trim_start_ms + (elapsedMs - slice.start_ms) * slice.rate;
      return ` · ${slice.media} ${(mediaMs / 1000).toFixed(2)}s`;
    }
  }
  const activeScene = scenes.find(scene => scene.start_ms <= elapsedMs + 1 && elapsedMs < scene.end_ms);
  if (activeScene) {
    let last: PreviewMediaSlice | undefined;
    for (const slice of mediaSlices) {
      if (slice.end_ms <= elapsedMs && slice.start_ms >= activeScene.start_ms) last = slice;
    }
    if (last) return ` · ${last.media} ${(last.trim_end_ms / 1000).toFixed(2)}s (frozen)`;
  }
  return '';
}

function updateScrubber(elapsed: number) {
  const clamped = Math.max(0, Math.min(durationMs, elapsed));
  viewer.update();
  scrubberUi?.update(clamped);
  companionUi?.update(clamped, engine.status === 'playing');
  clock.textContent = `${formatTime(clamped)} / ${formatTime(durationMs)}${mediaReadout(clamped)}`;
  if (chapters.length) {
    const active = activeChapterAt(chapters, clamped) ?? chapters[0];
    const idx = chapters.findIndex(c => c.id === active.id);
    chapterPill.textContent = `${String(active.index).padStart(2, '0')}/${String(chapters.length).padStart(2, '0')} · ${active.title} ▾`;
    prevChapterBtn.disabled = engine.status === 'loading' || idx <= 0;
    nextChapterBtn.disabled = engine.status === 'loading' || idx >= chapters.length - 1;
  }
  brandingSync?.(clamped);
  overlaysSync?.(clamped);
  captionsSync?.(clamped);
}

function hasNarration() {
  return audioCues.length > 0 || (previewVoiceEnabled && voiceCues.length > 0);
}

let standaloneAudioAvailable = false;
let onMuteChanged: (() => void) | undefined;

function updateMuteButton() {
  if (!hasNarration() && !standaloneAudioAvailable) {
    mute.disabled = true;
    mute.setAttribute('aria-label', 'No audio');
    mute.title = 'Run tts or build first (or pass --cache-dir) to listen to cached narration during preview';
    return;
  }
  mute.disabled = engine.status === 'loading';
  viewer.update();
}

function display(state: Status, elapsed: number, message?: string, seekId?: number) {
  let seekJustConfirmed = false;
  if (typeof seekId === 'number' && seekId > confirmedSeekId) {
    confirmedSeekId = seekId;
    if (confirmedSeekId >= activeSeekId) seekJustConfirmed = true;
  }
  if (seekPending() && state !== 'error') return;
  if (state === 'error') confirmedSeekId = activeSeekId;
  const forceAlign = seekJustConfirmed || (state === 'playing' && forceAudioAlign);
  if (state === 'playing') forceAudioAlign = false;
  engine.report(state, elapsed, forceAlign);
  const label = message || labels[state];
  if (status.textContent !== label) status.textContent = label;
  document.body.toggleAttribute('data-error', state === 'error');
  updateScrubber(engine.elapsedMs);
  const interactive = state !== 'loading';
  stage.dataset.loading = String(state === 'loading');
  stage.dataset.clickable = String(state !== 'loading' && state !== 'error');
  scrubberUi?.setDisabled(!interactive);
  chapterPill.disabled = !interactive || chapters.length === 0;
  play.disabled = !interactive || state === 'error';
  restart.disabled = state === 'loading' || (state === 'ready' && engine.elapsedMs === 0);
  updateMuteButton();
  if (pendingRestoreMs !== undefined && state === 'ready' && onReadyRestore) {
    const restoreTo = pendingRestoreMs;
    pendingRestoreMs = undefined;
    onReadyRestore(restoreTo);
    return;
  }
}

function failed(error: unknown) {
  display('error', engine.elapsedMs, error instanceof Error ? error.message : String(error));
}

async function request<T>(path: string, method = 'GET'): Promise<T> {
  const response = await fetch(path, { method });
  if (!response.ok) throw new Error(await response.text() || `Preview server returned ${response.status}`);
  return response.json();
}

type StateReporter = (state: Status, elapsed: number, message?: string, seekId?: number) => void;

function slidevPlayer(url: string, width: number, height: number, reportState: StateReporter = display): PlayerController {
  const viewport = document.createElement('div');
  viewport.style.position = 'relative';
  viewport.style.width = '100%';
  viewport.style.height = '100%';
  viewport.style.overflow = 'hidden';
  const frame = document.createElement('iframe');
  frame.title = 'Slide presentation';
  frame.tabIndex = -1;
  frame.allow = "screen-wake-lock; autoplay 'none'; microphone 'none'; camera 'none'";
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  frame.style.transformOrigin = 'top left';
  let currentView: ViewTransform | null = null;
  const applyTransform = () => {
    const baseScale = (viewport.clientWidth || stage.clientWidth) / width;
    if (currentView) {
      const { content: c, source: s, scale } = currentView;
      frame.style.transform = `scale(${baseScale}) translate(${c.x}px, ${c.y}px) scale(${scale}) translate(${-s.x}px, ${-s.y}px)`;
      const topPct = (c.y / height) * 100;
      const leftPct = (c.x / width) * 100;
      const rightPct = ((width - (c.x + c.width)) / width) * 100;
      const bottomPct = ((height - (c.y + c.height)) / height) * 100;
      viewport.style.clipPath = topPct > 0.01 || leftPct > 0.01 || rightPct > 0.01 || bottomPct > 0.01
        ? `inset(${topPct}% ${rightPct}% ${bottomPct}% ${leftPct}%)`
        : '';
    } else {
      frame.style.transform = `scale(${baseScale})`;
      viewport.style.clipPath = '';
    }
  };
  new ResizeObserver(applyTransform).observe(viewport);
  applyTransform();
  const origin = new URL(url).origin;
  const send = (action: Command | 'hello', positionMs?: number, seekId?: number) => {
    frame.contentWindow?.postMessage({ type: 'slidevideo-preview', action, ...(positionMs !== undefined ? { positionMs } : {}), ...(seekId !== undefined ? { seekId } : {}) }, origin);
  };
  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return;
    const data = event.data;
    if (data?.type === 'slidevideo-preview-view') {
      currentView = data.view ?? null;
      applyTransform();
      return;
    }
    if (data?.type === 'slidevideo-preview-state' && Object.hasOwn(labels, data.status)) {
      if (data.status === 'ready') updateDeckRate?.();
      reportState(data.status, data.elapsedMs, data.message, typeof data.seekId === 'number' ? data.seekId : undefined);
    }
  });
  updateDeckRate = () => frame.contentWindow?.postMessage({ type: 'slidevideo-preview', action: 'rate', rate: engine.rate }, origin);
  frame.addEventListener('load', () => send('hello'));
  frame.src = url;
  viewport.append(frame);
  stage.append(viewport);
  return {
    play: () => send('play'),
    pause: () => send('pause'),
    restart: () => send('restart'),
    seek: (positionMs, seekId) => send('seek', positionMs, seekId),
  };
}

function nativePlayer(annotations: ResolvedAnnotation[], cameras: ResolvedCamera[] = [], reportState: StateReporter = display): PlayerController {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'PowerPoint presentation');
  const context = canvas.getContext('2d')!;
  let maskCanvas: HTMLCanvasElement | undefined;
  let maskContext: CanvasRenderingContext2D | undefined;
  const ensureSpotlightScratch = () => {
    maskCanvas ??= document.createElement('canvas');
    if (maskCanvas.width !== canvas.width) maskCanvas.width = canvas.width;
    if (maskCanvas.height !== canvas.height) maskCanvas.height = canvas.height;
    maskContext ??= maskCanvas.getContext('2d')!;
    return {
      context: maskContext,
      drawTo: (target: CanvasRenderingContext2D, { x, y, width, height }: { x: number; y: number; width: number; height: number }) => {
        target.drawImage(maskCanvas!, x, y, width, height, x, y, width, height);
      },
    };
  };
  stage.append(canvas);
  let refreshTimer: number;
  let revision = 0;
  const resolvedCameraSources = new Map<string, Rectangle>();
  const orderedCameras = [...cameras].sort((a, b) => a.start_ms - b.start_ms || a.end_ms - b.end_ms);
  async function refresh(current: number, seekId?: number) {
    const frame = await request<NativeFrame>('/native/frame');
    const image = new Image();
    image.src = frame.image;
    await image.decode();
    if (current !== revision) return;
    if (canvas.width !== frame.viewport.width) canvas.width = frame.viewport.width;
    if (canvas.height !== frame.viewport.height) canvas.height = frame.viewport.height;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const targets = new Map(frame.targets.map(item => [item.key, item.fragments]));
    const activeEffects: PaintableEffect[] = [];
    const prevSourceByVisit = new Map<string, Rectangle>();
    for (let i = 0; i < orderedCameras.length; i++) {
      const cam = orderedCameras[i];
      const visitKey = `${cam.scene}\0${cam.visit}`;
      const cacheKey = `${cam.id}@${frame.viewport.width}x${frame.viewport.height}`;
      const nextInVisit = orderedCameras.slice(i + 1).find(other => other.scene === cam.scene && other.visit === cam.visit);
      const holdEnd = nextInVisit && nextInVisit.start_ms > cam.end_ms ? nextInVisit.start_ms : cam.end_ms;
      const fragments = cam.target.type === 'slide'
        ? []
        : targets.get(targetKey(cam.target))
          ?? (cam.target.type === 'region' ? [{ x: cam.target.x, y: cam.target.y, width: cam.target.width, height: cam.target.height }] : undefined);
      if (!fragments) {
        const cached = resolvedCameraSources.get(cacheKey);
        if (cached) {
          prevSourceByVisit.set(visitKey, cached);
          if (frame.position_ms >= cam.start_ms && frame.position_ms < holdEnd) {
            activeEffects.push({
              effect: 'camera',
              start_ms: cam.start_ms,
              transition_ms: 0,
              end_ms: holdEnd,
              easing: cam.easing ?? 'ease-in-out',
              slide_bounds: frame.content,
              from_source: cached,
              to_source: cached,
            });
          }
        }
        continue;
      }
      const painted = cameraPaint({ ...cam, end_ms: holdEnd }, { viewport: frame.viewport, content: frame.content, fragments }, { fromSource: prevSourceByVisit.get(visitKey), clampToSlide: true });
      resolvedCameraSources.set(cacheKey, painted.to_source);
      prevSourceByVisit.set(visitKey, painted.to_source);
      if (frame.position_ms >= cam.start_ms && frame.position_ms < holdEnd) {
        activeEffects.push(painted);
      }
    }
    for (const marker of annotations) {
      if (frame.position_ms < marker.start_ms || frame.position_ms >= marker.end_ms) continue;
      switch (marker.effect) {
        case 'highlight':
        case 'underline':
        case 'spotlight': {
          const fragments = targets.get(targetKey(marker.target));
          if (!fragments) throw new Error(`Missing native target geometry for ${marker.id}`);
          const painted = annotationPaint(marker, { viewport: frame.viewport, content: frame.content, fragments });
          if (painted.effect === 'underline' && !underlineFragmentsVisible(painted)) {
            throw new Error(`Annotation ${marker.id}: underline is clipped outside the slide-content rectangle`);
          }
          if (painted.effect === 'spotlight' && !spotlightAperturesVisible(painted)) {
            throw new Error(`Annotation ${marker.id}: spotlight aperture is clipped outside the slide-content rectangle`);
          }
          activeEffects.push(painted);
          break;
        }
        case 'laser': {
          const painted = laserPaint(marker, { viewport: frame.viewport, content: frame.content }, target => targets.get(targetKey(target)));
          if (!laserVisible(painted)) {
            throw new Error(`Annotation ${marker.id}: laser path has no visible pointer inside the slide-content rectangle`);
          }
          activeEffects.push(painted);
          break;
        }
        case 'stamp': {
          const fragments = marker.target.type === 'point' ? [] : targets.get(targetKey(marker.target));
          if (!fragments) throw new Error(`Missing native target geometry for ${marker.id}`);
          const painted = stampPaint(marker, { viewport: frame.viewport, content: frame.content, fragments }, (font, text) => {
            context.save();
            context.font = font;
            const width = context.measureText(text).width;
            context.restore();
            return width;
          });
          if (painted.overflow_error) throw new Error(`Annotation ${marker.id}: ${painted.overflow_error}`);
          if (!stampVisible(painted)) {
            throw new Error(`Annotation ${marker.id}: stamp is clipped outside the slide-content rectangle`);
          }
          activeEffects.push(painted);
          break;
        }
        case 'arrow': {
          const painted = arrowPaint(marker, { viewport: frame.viewport, content: frame.content }, target => targets.get(targetKey(target)));
          if (!arrowVisible(painted)) {
            throw new Error(`Annotation ${marker.id}: ${painted.degenerate_reason ?? 'arrow is clipped outside the slide-content rectangle'}`);
          }
          activeEffects.push(painted);
          break;
        }
      }
    }
    const view = activeViewTransform(activeEffects, frame.position_ms);
    if (view) {
      const { content: c, source: s, scale } = view;
      context.save();
      context.beginPath();
      context.rect(c.x, c.y, c.width, c.height);
      context.clip();
      context.translate(c.x, c.y);
      context.scale(scale, scale);
      context.translate(-s.x, -s.y);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      paintEffects(context, activeEffects, frame.position_ms, {
        backdrop: true,
        spotlightScratch: hasActiveSpotlight(activeEffects, frame.position_ms) ? ensureSpotlightScratch() : undefined,
      });
      context.restore();
    } else {
      paintEffects(context, activeEffects, frame.position_ms, {
        backdrop: true,
        spotlightScratch: hasActiveSpotlight(activeEffects, frame.position_ms) ? ensureSpotlightScratch() : undefined,
      });
    }
    reportState(frame.status, frame.position_ms, undefined, seekId);
    refreshTimer = window.setTimeout(() => refresh(current).catch(failed), frame.status === 'playing' ? 16 : 500);
  }
  void refresh(revision).catch(failed);
  type NativeOp =
    | { type: 'command'; path: string; isRestart?: boolean }
    | { type: 'seek'; positionMs: number; seekId: number };
  let controlLoop: Promise<void> | undefined;
  const controlQueue: NativeOp[] = [];
  let pendingConfirmSeekId: number | undefined;

  function enqueueNative(op: NativeOp) {
    clearTimeout(refreshTimer);
    revision++;
    if (op.type === 'command' && op.isRestart) {
      controlQueue.length = 0;
      pendingConfirmSeekId = undefined;
      controlQueue.push(op);
    } else if (op.type === 'seek' && controlQueue.at(-1)?.type === 'seek') {
      controlQueue[controlQueue.length - 1] = op;
    } else {
      controlQueue.push(op);
    }
    if (controlLoop) return;
    controlLoop = (async () => {
      while (controlQueue.length) {
        const next = controlQueue.shift()!;
        let path: string;
        if (next.type === 'seek') {
          pendingConfirmSeekId = next.seekId;
          path = `/native/control?command=seek&position_ms=${Math.round(next.positionMs)}`;
        } else {
          if (next.isRestart) pendingConfirmSeekId = undefined;
          path = next.path;
        }
        const current = ++revision;
        try {
          await request(path, 'POST');
          if (!controlQueue.length && current === revision) {
            const confirmed = pendingConfirmSeekId;
            pendingConfirmSeekId = undefined;
            await refresh(current, confirmed);
          }
        } catch (error) {
          controlQueue.length = 0;
          pendingConfirmSeekId = undefined;
          failed(error);
          return;
        }
      }
    })().finally(() => { controlLoop = undefined; });
  }

  return {
    play: () => enqueueNative({ type: 'command', path: '/native/control?command=play' }),
    pause: () => enqueueNative({ type: 'command', path: '/native/control?command=pause' }),
    restart: () => enqueueNative({ type: 'command', path: '/native/control?command=restart', isRestart: true }),
    seek: (positionMs, seekId) => enqueueNative({ type: 'seek', positionMs, seekId }),
  };
}

function fallbackChaptersFromScenes(list: readonly PreviewScene[]): PlayerChapter[] {
  return list.map((scene, index) => ({
    id: scene.id,
    index: index + 1,
    title: scene.title ?? scene.card?.title ?? scene.id,
    kind: scene.kind ?? 'slide',
    start_ms: scene.start_ms,
    end_ms: scene.end_ms,
    transcript: [],
    links: [],
    snippets: [],
  }));
}

function setupCompanionAndChapters(
  config: PlayerConfig,
  onSeek: (ms: number) => void,
  onPauseForLink: () => void,
  initialPanelOpen: boolean,
  initialTab: CompanionTab,
) {
  scenes = config.scenes;
  chapters = config.chapters?.length ? config.chapters : fallbackChaptersFromScenes(scenes);
  let panelOpen = initialPanelOpen;
  const setPanelOpen = (open: boolean) => {
    panelOpen = open;
    workspace.classList.toggle('panel-open', open);
    panelToggle.setAttribute('aria-pressed', String(open));
  };
  setPanelOpen(panelOpen);

  scrubberUi?.dispose();
  const thumbnail = (chapter: PlayerChapter) => {
    const scene = activeScene(scenes, chapter.start_ms);
    if (!scene) return;
    if (scene.flow) {
      const manifest = config.flows?.[scene.flow];
      return manifest ? activeKeyframeAt(manifest, chapter.start_ms)?.src : undefined;
    }
    if (scene.diagram_svg_url) return scene.diagram_svg_url;
    if (scene.card) {
      const canvas = document.createElement('canvas');
      canvas.width = config.width;
      canvas.height = config.height;
      paintCard(canvas.getContext('2d')!, config, scene.card, config.branding, brandingLogoImage);
      return canvas;
    }
    if ((scene.kind ?? 'slide') === 'slide' && 'url' in config.stage) {
      return { url: config.stage.url, width: config.width, height: config.height,
        message: { type: 'slidevideo-preview', action: 'seek', positionMs: (scene.deck_start_ms ?? scene.start_ms) + chapter.start_ms - scene.start_ms } };
    }
  };
  scrubberUi = createSegmentedScrubber(timelineHost, {
    durationMs,
    chapters,
    thumbnail,
    onSeek: ms => {
      if (engine.status !== 'loading') onSeek(ms);
    },
  });
  scrubberUi.setDisabled(engine.status === 'loading');

  companionUi?.dispose();
  companionUi = createCompanionPanel(companionHost, {
    thumbnail,
    chapters,
    initialTab,
    onSeek: ms => {
      if (engine.status !== 'loading') onSeek(ms);
    },
    onClose: () => panelToggle.click(),
    onLinkClick: () => {
      if (engine.status === 'playing') onPauseForLink();
    },
  });

  const jumpChapter = (delta: -1 | 1) => {
    if (!chapters.length || engine.status === 'loading') return;
    const active = activeChapterAt(chapters, engine.elapsedMs) ?? chapters[0];
    const idx = chapters.findIndex(c => c.id === active.id);
    const nextIdx = Math.max(0, Math.min(chapters.length - 1, idx + delta));
    if (nextIdx !== idx) onSeek(chapters[nextIdx].start_ms);
  };

  prevChapterBtn.onclick = () => jumpChapter(-1);
  nextChapterBtn.onclick = () => jumpChapter(1);
  chapterPill.onclick = () => {
    setPanelOpen(true);
    companionUi?.setTab('chapters');
  };
  panelToggle.onclick = () => setPanelOpen(!panelOpen);

  updateScrubber(engine.elapsedMs);
  return {
    isPanelOpen: () => panelOpen,
    setPanelOpen,
    jumpChapter,
  };
}

function standaloneCompositePlayer(
  config: PlayerConfig,
  createInner: ((reportState: StateReporter) => PlayerController) | undefined,
): PlayerController {
  let inner: PlayerController | undefined;
  let innerReady = !createInner;
  const mediaLayer = document.createElement('div');
  mediaLayer.style.position = 'absolute';
  mediaLayer.style.inset = '0';
  mediaLayer.style.background = '#000';
  mediaLayer.style.display = 'none';
  const videoEl = document.createElement('video');
  videoEl.playsInline = true;
  videoEl.preload = 'auto';
  videoEl.style.width = '100%';
  videoEl.style.height = '100%';
  videoEl.style.objectFit = 'contain';
  videoEl.style.display = 'block';
  const overlay = document.createElement('canvas');
  overlay.width = config.width;
  overlay.height = config.height;
  overlay.style.position = 'absolute';
  overlay.style.inset = '0';
  overlay.style.pointerEvents = 'none';
  mediaLayer.append(videoEl, overlay);

  const flowLayer = document.createElement('div');
  flowLayer.style.position = 'absolute';
  flowLayer.style.inset = '0';
  flowLayer.style.background = '#090b0d';
  flowLayer.style.overflow = 'hidden';
  flowLayer.style.display = 'none';
  const flowImg = document.createElement('img');
  flowImg.alt = '';
  flowImg.style.width = '100%';
  flowImg.style.height = '100%';
  flowImg.style.objectFit = 'contain';
  flowImg.style.display = 'block';
  flowImg.style.userSelect = 'none';
  const flowOverlay = document.createElement('canvas');
  flowOverlay.width = config.width;
  flowOverlay.height = config.height;
  flowOverlay.style.position = 'absolute';
  flowOverlay.style.inset = '0';
  flowOverlay.style.width = '100%';
  flowOverlay.style.height = '100%';
  flowOverlay.style.pointerEvents = 'none';
  const flowCursorWrap = document.createElement('div');
  flowCursorWrap.style.position = 'absolute';
  flowCursorWrap.style.pointerEvents = 'none';
  flowCursorWrap.style.display = 'none';
  const flowRipple = document.createElement('span');
  flowRipple.style.position = 'absolute';
  flowRipple.style.left = '0';
  flowRipple.style.top = '0';
  flowRipple.style.width = '32px';
  flowRipple.style.height = '32px';
  flowRipple.style.borderRadius = '999px';
  flowRipple.style.border = '3px solid #785cbe';
  flowRipple.style.display = 'none';
  const flowPointer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  flowPointer.setAttribute('width', '24');
  flowPointer.setAttribute('height', '24');
  flowPointer.setAttribute('viewBox', '0 0 24 24');
  flowPointer.style.display = 'block';
  flowPointer.style.filter = 'drop-shadow(0 2px 4px rgba(0, 0, 0, 0.35))';
  const flowPointerPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  flowPointerPath.setAttribute('d', 'M4 2 L4 19 L9.2 14.4 L12.8 21 L15.4 19.6 L11.8 13 L18.5 13 Z');
  flowPointerPath.setAttribute('fill', '#785cbe');
  flowPointerPath.setAttribute('stroke', '#ffffff');
  flowPointerPath.setAttribute('stroke-width', '1.6');
  flowPointerPath.setAttribute('stroke-linejoin', 'round');
  flowPointer.append(flowPointerPath);
  flowCursorWrap.append(flowRipple, flowPointer);
  flowLayer.append(flowImg, flowOverlay, flowCursorWrap);
  const flowCtx = flowOverlay.getContext('2d');

  const cardLayer = document.createElement('div');
  cardLayer.style.position = 'absolute';
  cardLayer.style.inset = '0';
  cardLayer.style.background = '#0f172a';
  cardLayer.style.display = 'none';
  const cardCanvas = document.createElement('canvas');
  cardCanvas.width = config.width;
  cardCanvas.height = config.height;
  cardCanvas.style.width = '100%';
  cardCanvas.style.height = '100%';
  cardCanvas.style.display = 'block';
  cardLayer.append(cardCanvas);
  const cardCtx = cardCanvas.getContext('2d');
  const diagramLayer = document.createElement('div');
  diagramLayer.style.position = 'absolute';
  diagramLayer.style.inset = '0';
  diagramLayer.style.overflow = 'hidden';
  diagramLayer.style.display = 'none';
  const diagramZoom = document.createElement('div');
  diagramZoom.style.position = 'absolute';
  diagramZoom.style.inset = '0';
  diagramZoom.style.display = 'flex';
  diagramZoom.style.alignItems = 'center';
  diagramZoom.style.justifyContent = 'center';
  diagramZoom.style.boxSizing = 'border-box';
  diagramZoom.style.transformOrigin = '0 0';
  const diagramSvgHost = document.createElement('div');
  diagramSvgHost.style.width = '100%';
  diagramSvgHost.style.height = '100%';
  diagramSvgHost.style.display = 'flex';
  diagramSvgHost.style.alignItems = 'center';
  diagramSvgHost.style.justifyContent = 'center';
  const diagramOverlay = document.createElement('canvas');
  diagramOverlay.width = config.width;
  diagramOverlay.height = config.height;
  diagramOverlay.style.position = 'absolute';
  diagramOverlay.style.inset = '0';
  diagramOverlay.style.width = '100%';
  diagramOverlay.style.height = '100%';
  diagramOverlay.style.pointerEvents = 'none';
  diagramZoom.append(diagramSvgHost);
  diagramLayer.append(diagramZoom, diagramOverlay);
  const diagramCtx = diagramOverlay.getContext('2d');
  const diagramSvgCache = new Map<string, string>();
  let activeDiagramUrl = '';
  let cardMaskCanvas: HTMLCanvasElement | undefined;
  let cardMaskCtx: CanvasRenderingContext2D | null = null;
  const ensureCardSpotlightScratch = () => {
    cardMaskCanvas ??= document.createElement('canvas');
    if (cardMaskCanvas.width !== cardCanvas.width) cardMaskCanvas.width = cardCanvas.width;
    if (cardMaskCanvas.height !== cardCanvas.height) cardMaskCanvas.height = cardCanvas.height;
    cardMaskCtx ??= cardMaskCanvas.getContext('2d');
    return cardMaskCtx
      ? {
          context: cardMaskCtx,
          drawTo: (target: CanvasRenderingContext2D, { x, y, width, height }: Rectangle) => {
            target.drawImage(cardMaskCanvas!, x, y, width, height, x, y, width, height);
          },
        }
      : undefined;
  };
  const flowManifests = config.flows ?? {};
  for (const manifest of Object.values(flowManifests)) {
    const seen = new Set<string>();
    for (const frame of manifest.frames) {
      if (seen.has(frame.src)) continue;
      seen.add(frame.src);
      const pre = new Image();
      pre.src = frame.src;
    }
  }
  let activeFlowSrc = '';

  const ctx = overlay.getContext('2d');
  const standaloneAnns = config.standalone_annotations ?? [];
  const mediaSceneList = config.scenes.filter(scene => scene.kind === 'media');
  let activeSrc = '';
  let activeDeckSceneId = '';
  let deckPlaying = false;
  let deckChild: HTMLElement | null = null;
  let measureCtx: CanvasRenderingContext2D | null = null;
  const measureText = (font: string, text: string) => {
    measureCtx ??= document.createElement('canvas').getContext('2d');
    if (!measureCtx) return text.length * 12;
    measureCtx.font = font;
    return measureCtx.measureText(text).width;
  };

  const sceneAt = (ms: number) => activeScene(config.scenes, ms);

  const viewport = { width: config.width, height: config.height };
  const effectsAt = (scene: string, ms: number, geometry?: AnnotationGeometry[]) =>
    sceneEffectsAt(scene, ms, viewport, standaloneAnns, config.camera ?? [], measureText, geometry);

  function drawContainedVideoFrame(targetCtx: CanvasRenderingContext2D) {
    if (videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) return false;
    const scale = Math.min(overlay.width / videoEl.videoWidth, overlay.height / videoEl.videoHeight);
    const dw = videoEl.videoWidth * scale;
    const dh = videoEl.videoHeight * scale;
    const dx = (overlay.width - dw) / 2;
    const dy = (overlay.height - dh) / 2;
    targetCtx.fillStyle = '#000';
    targetCtx.fillRect(0, 0, overlay.width, overlay.height);
    targetCtx.drawImage(videoEl, dx, dy, dw, dh);
    return true;
  }

  function paintStandaloneAnnotations(ms: number) {
    if (!ctx) return;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (!standaloneAnns.length && !(config.camera?.length)) return;
    const scene = sceneAt(ms);
    if (!scene) return;
    const output = effectsAt(scene.id, ms);
    if (!output.length) return;
    const view = activeViewTransform(output, ms);
    if (effectNeedsBaseFrames(output, ms)) {
      ctx.save();
      if (view) {
        const { content: c, source: s, scale } = view;
        ctx.beginPath();
        ctx.rect(c.x, c.y, c.width, c.height);
        ctx.clip();
        ctx.translate(c.x, c.y);
        ctx.scale(scale, scale);
        ctx.translate(-s.x, -s.y);
      }
      drawContainedVideoFrame(ctx);
      paintEffects(ctx, output, ms);
      ctx.restore();
      return;
    }
    paintEffects(ctx, output, ms);
  }
  videoEl.addEventListener('seeked', () => {
    const ms = engine.elapsedMs;
    if (sceneAt(ms)?.kind === 'media') paintStandaloneAnnotations(ms);
  });

  let audioCtx: AudioContext | undefined;
  let gainNode: GainNode | undefined;
  function ensureGainNode() {
    if (gainNode) return gainNode;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return undefined;
    audioCtx = new Ctor();
    const source = audioCtx.createMediaElementSource(videoEl);
    gainNode = audioCtx.createGain();
    source.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    return gainNode;
  }

  function applyMediaAudio(slice: PreviewMediaSlice | undefined) {
    const wantAudio = Boolean(engine.status === 'playing' && slice && slice.audio === 'source' && !engine.muted);
    const gain = wantAudio ? engine.volume * Math.max(0, slice?.volume ?? 1) : 0;
    videoEl.muted = !wantAudio;
    if (gain > 1 || gainNode) {
      const node = ensureGainNode();
      if (node) {
        if (wantAudio && audioCtx?.state === 'suspended') void audioCtx.resume().catch(() => {});
        videoEl.volume = 1;
        node.gain.value = gain;
        return;
      }
    }
    videoEl.volume = Math.min(1, gain);
  }

  function syncMediaScene(scene: PreviewScene, ms: number, forceSeek: boolean) {
    if (deckChild) deckChild.style.display = 'none';
    flowLayer.style.display = 'none';
    cardLayer.style.display = 'none';
    diagramLayer.style.display = 'none';
    mediaLayer.style.display = 'block';
    if (inner && deckPlaying) { inner.pause(); deckPlaying = false; }
    const url = scene.media_url ?? '';
    if (url && activeSrc !== url) {
      activeSrc = url;
      videoEl.src = url;
    }
    const slices = mediaSlices.filter(s => s.scene === scene.id);
    const activeSlice = slices.find(s => s.start_ms <= ms && ms < s.end_ms);
    if (activeSlice) {
      const expectedSec = (activeSlice.trim_start_ms + (ms - activeSlice.start_ms) * activeSlice.rate) / 1000;
      videoEl.playbackRate = Math.min(4, Math.max(.25, activeSlice.rate * engine.rate));
      applyMediaAudio(activeSlice);
      if (forceSeek || Math.abs(videoEl.currentTime - expectedSec) > 0.25) {
        if (videoEl.readyState >= 1) videoEl.currentTime = expectedSec;
        else videoEl.addEventListener('loadedmetadata', () => { videoEl.currentTime = expectedSec; }, { once: true });
      }
      if (engine.status === 'playing' && videoEl.paused) void videoEl.play().catch(() => {});
      else if (engine.status !== 'playing' && !videoEl.paused) videoEl.pause();
    } else {
      let last: PreviewMediaSlice | undefined;
      for (const s of slices) if (s.end_ms <= ms) last = s;
      const holdSec = (last ? last.trim_end_ms : (slices[0]?.trim_start_ms ?? 0)) / 1000;
      applyMediaAudio(undefined);
      if (!videoEl.paused) videoEl.pause();
      if (forceSeek || Math.abs(videoEl.currentTime - holdSec) > 0.05) {
        if (videoEl.readyState >= 1) videoEl.currentTime = holdSec;
        else videoEl.addEventListener('loadedmetadata', () => { videoEl.currentTime = holdSec; }, { once: true });
      }
    }
    paintStandaloneAnnotations(ms);
  }

  function paintFlowAnnotations(manifest: KeyframeFlowManifest, sceneId: string, ms: number) {
    if (!flowCtx) return;
    const effects = effectsAt(sceneId, ms, manifest.annotation_geometry);
    const view = activeViewTransform(effects, ms);
    if (view) {
      const { content: c, source: s, scale } = view;
      const w = manifest.viewport.width;
      const h = manifest.viewport.height;
      flowLayer.style.transformOrigin = '0 0';
      flowLayer.style.transform = `translate(${(c.x / w) * 100}%, ${(c.y / h) * 100}%) scale(${scale}) translate(${(-s.x / w) * 100}%, ${(-s.y / h) * 100}%)`;
    } else {
      flowLayer.style.transformOrigin = '';
      flowLayer.style.transform = '';
    }
    flowCtx.clearRect(0, 0, flowOverlay.width, flowOverlay.height);
    if (effects.length) paintEffects(flowCtx, effects, ms);
  }

  function syncFlowScene(scene: PreviewScene, ms: number) {
    if (deckChild) deckChild.style.display = 'none';
    mediaLayer.style.display = 'none';
    cardLayer.style.display = 'none';
    diagramLayer.style.display = 'none';
    if (!videoEl.paused) videoEl.pause();
    videoEl.muted = true;
    if (inner && deckPlaying) { inner.pause(); deckPlaying = false; }
    flowLayer.style.display = 'block';
    const manifest = scene.flow ? flowManifests[scene.flow] : undefined;
    if (!manifest) return;

    const frame = activeKeyframeAt(manifest, ms);
    if (frame && activeFlowSrc !== frame.src) {
      activeFlowSrc = frame.src;
      flowImg.src = frame.src;
    }

    const color = manifest.cursor_color ?? '#785cbe';
    flowPointerPath.setAttribute('fill', color);
    flowRipple.style.borderColor = color;
    const cursor = cursorStateAt(manifest, ms);
    if (cursor) {
      const { x, y, clicking, rippleProgress: ripple } = cursor;
      flowCursorWrap.style.display = 'block';
      flowCursorWrap.style.left = `${x * 100}%`;
      flowCursorWrap.style.top = `${y * 100}%`;
      flowPointer.style.transform = clicking ? 'translate(-3px, -2px) scale(0.88)' : 'translate(-3px, -2px)';
      if (ripple > 0) {
        flowRipple.style.display = 'block';
        flowRipple.style.transform = `translate(-50%, -50%) scale(${0.4 + ripple * 1.8})`;
        flowRipple.style.opacity = String(Math.max(0, 1 - ripple));
      } else {
        flowRipple.style.display = 'none';
      }
    } else {
      flowCursorWrap.style.display = 'none';
    }

    paintFlowAnnotations(manifest, scene.id, ms);
  }

  function syncCardScene(scene: PreviewScene, ms: number) {
    if (deckChild) deckChild.style.display = 'none';
    mediaLayer.style.display = 'none';
    flowLayer.style.display = 'none';
    diagramLayer.style.display = 'none';
    if (!videoEl.paused) videoEl.pause();
    videoEl.muted = true;
    if (inner && deckPlaying) { inner.pause(); deckPlaying = false; }
    cardLayer.style.display = 'block';
    if (!cardCtx || !scene.card) return;
    cardCtx.clearRect(0, 0, cardCanvas.width, cardCanvas.height);
    const output = effectsAt(scene.id, ms);
    const view = activeViewTransform(output, ms);
    cardCtx.save();
    if (view) {
      const { content: c, source: s, scale } = view;
      cardCtx.beginPath();
      cardCtx.rect(c.x, c.y, c.width, c.height);
      cardCtx.clip();
      cardCtx.translate(c.x, c.y);
      cardCtx.scale(scale, scale);
      cardCtx.translate(-s.x, -s.y);
    }
    paintCard(cardCtx, viewport, scene.card, config.branding, brandingLogoImage, measureText);
    if (output.length) {
      paintEffects(cardCtx, output, ms, {
        backdrop: true,
        spotlightScratch: hasActiveSpotlight(output, ms) ? ensureCardSpotlightScratch() : undefined,
      });
    }
    cardCtx.restore();
  }

  function applyDiagramSvg(svgMarkup: string) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgMarkup, 'image/svg+xml');
    const svg = doc.documentElement;
    if (svg && svg.tagName.toLowerCase() === 'svg') {
      const adopted = document.importNode(svg, true);
      (adopted as unknown as SVGSVGElement).style.width = '100%';
      (adopted as unknown as SVGSVGElement).style.height = '100%';
      (adopted as unknown as SVGSVGElement).style.display = 'block';
      diagramSvgHost.replaceChildren(adopted);
    }
  }

  function syncDiagramScene(scene: PreviewScene, ms: number) {
    if (deckChild) deckChild.style.display = 'none';
    mediaLayer.style.display = 'none';
    flowLayer.style.display = 'none';
    cardLayer.style.display = 'none';
    if (!videoEl.paused) videoEl.pause();
    videoEl.muted = true;
    if (inner && deckPlaying) { inner.pause(); deckPlaying = false; }
    diagramLayer.style.display = 'block';
    diagramLayer.style.background = scene.diagram_theme === 'dark' ? '#121212' : '#ffffff';
    const url = scene.diagram_svg_url ?? '';
    if (url && activeDiagramUrl !== url) {
      activeDiagramUrl = url;
      const cached = diagramSvgCache.get(url);
      if (cached) {
        applyDiagramSvg(cached);
      } else {
        diagramSvgHost.replaceChildren();
        void fetch(url).then(res => res.ok ? res.text() : '').then(markup => {
          if (!markup) return;
          diagramSvgCache.set(url, markup);
          if (activeDiagramUrl === url) applyDiagramSvg(markup);
        }).catch(() => {});
      }
    }
    if (!diagramCtx) return;
    const effects = effectsAt(scene.id, ms, scene.diagram_geometry ?? []);
    const view = activeViewTransform(effects, ms);
    if (view) {
      const { content: c, source: s, scale } = view;
      diagramZoom.style.transform = `translate(${(c.x / config.width) * 100}%, ${(c.y / config.height) * 100}%) scale(${scale}) translate(${(-s.x / config.width) * 100}%, ${(-s.y / config.height) * 100}%)`;
    } else {
      diagramZoom.style.transform = '';
    }
    diagramCtx.clearRect(0, 0, diagramOverlay.width, diagramOverlay.height);
    if (effects.length) {
      diagramCtx.save();
      if (view) {
        const { content: c, source: s, scale } = view;
        diagramCtx.beginPath();
        diagramCtx.rect(c.x, c.y, c.width, c.height);
        diagramCtx.clip();
        diagramCtx.translate(c.x, c.y);
        diagramCtx.scale(scale, scale);
        diagramCtx.translate(-s.x, -s.y);
      }
      paintEffects(diagramCtx, effects, ms);
      diagramCtx.restore();
    }
  }

  let waitingForInnerSeek = 0;

  function syncSlideScene(scene: PreviewScene, ms: number, forceSeek: boolean, seekId = 0): boolean {
    mediaLayer.style.display = 'none';
    flowLayer.style.display = 'none';
    cardLayer.style.display = 'none';
    diagramLayer.style.display = 'none';
    if (!videoEl.paused) videoEl.pause();
    videoEl.muted = true;
    if (deckChild) deckChild.style.display = '';
    if (!inner || !innerReady) return false;
    const deckMs = (scene.deck_start_ms ?? 0) + (ms - scene.start_ms);
    if (forceSeek || activeDeckSceneId !== scene.id) {
      activeDeckSceneId = scene.id;
      const effectiveSeekId = seekId > 0 ? seekId : (engine.status === 'playing' ? ++activeSeekId : 0);
      if (effectiveSeekId > 0) {
        waitingForInnerSeek = effectiveSeekId;
        engine.hold(true);
        if (deckPlaying) { inner.pause(); deckPlaying = false; }
        inner.seek(deckMs, effectiveSeekId);
        return true;
      }
      inner.seek(deckMs, 0);
      inner.pause();
      deckPlaying = false;
      return false;
    }
    if (engine.status === 'playing' && !deckPlaying) {
      inner.play();
      deckPlaying = true;
    } else if (engine.status !== 'playing' && deckPlaying) {
      inner.pause();
      deckPlaying = false;
    }
    return false;
  }

  function syncAt(ms: number, forceSeek: boolean, seekId = 0): boolean {
    const scene = sceneAt(ms);
    if (!scene) return false;
    if (scene.kind === 'media') {
      syncMediaScene(scene, ms, forceSeek);
      return false;
    }
    if (scene.kind === 'flow') {
      syncFlowScene(scene, ms);
      return false;
    }
    if (scene.kind === 'card') {
      syncCardScene(scene, ms);
      return false;
    }
    if (scene.kind === 'diagram') {
      syncDiagramScene(scene, ms);
      return false;
    }
    return syncSlideScene(scene, ms, forceSeek, seekId);
  }

  renderComposite = () => {
    if (engine.status === 'ended') {
      videoEl.pause();
      if (inner && deckPlaying) { inner.pause(); deckPlaying = false; }
      display('ended', config.duration);
    } else {
      syncAt(engine.elapsedMs, false);
    }
  };

  onMuteChanged = () => {
    const elapsed = engine.elapsedMs;
    const scene = sceneAt(elapsed);
    if (scene?.kind === 'media') {
      const slice = mediaSlices.find(s => s.scene === scene.id && s.start_ms <= elapsed && elapsed < s.end_ms);
      applyMediaAudio(slice);
    }
  };

  if (mediaSceneList.length) {
    standaloneAudioAvailable = mediaSlices.some(s => mediaSceneList.some(m => m.id === s.scene) && s.audio === 'source');
  }
  if (createInner) {
    inner = createInner((innerStatus, _innerElapsed, innerMessage, innerSeekId) => {
      if (innerStatus === 'error') {
        waitingForInnerSeek = 0;
        videoEl.pause();
        display('error', engine.elapsedMs, innerMessage);
        return;
      }
      if (!innerReady && innerStatus !== 'loading') {
        innerReady = true;
        syncAt(engine.elapsedMs, true);
        display('ready', engine.elapsedMs);
        return;
      }
      if (typeof innerSeekId === 'number' && innerSeekId > 0) {
        if (waitingForInnerSeek === 0 || innerSeekId !== waitingForInnerSeek) return;
        waitingForInnerSeek = 0;
        if (engine.status === 'playing') {
          inner?.play();
          deckPlaying = true;
          display('playing', engine.elapsedMs, undefined, innerSeekId);
        } else {
          inner?.pause();
          deckPlaying = false;
          display('paused', engine.elapsedMs, undefined, innerSeekId);
        }
      }
    });
    deckChild = stage.firstElementChild as HTMLElement | null;
    stage.append(mediaLayer, flowLayer, cardLayer, diagramLayer);
  } else {
    stage.append(mediaLayer, flowLayer, cardLayer, diagramLayer);
    syncAt(0, true);
    display('ready', 0);
  }

  function move(state: 'ready' | 'paused' | 'playing', ms: number, seekId?: number) {
    engine.prepare(state, ms);
    waitingForInnerSeek = 0;
    activeDeckSceneId = '';
    if (!syncAt(engine.elapsedMs, true, state === 'ready' ? 0 : seekId)) {
      display(state, engine.elapsedMs, undefined, seekId);
    }
  }

  return {
    play() {
      move('playing', engine.elapsedMs >= config.duration ? 0 : engine.elapsedMs);
    },
    pause() {
      const canceledSeekId = waitingForInnerSeek || undefined;
      waitingForInnerSeek = 0;
      videoEl.pause();
      if (inner && deckPlaying) { inner.pause(); deckPlaying = false; }
      display('paused', engine.elapsedMs, undefined, canceledSeekId);
    },
    restart() {
      move('ready', 0, waitingForInnerSeek || undefined);
    },
    seek(positionMs: number, seekId: number) {
      move(engine.status === 'playing' ? 'playing' : 'paused', positionMs, seekId);
    },
  };
}

try {
  const config = await request<PlayerConfig>('/config.json');
  document.title = presentationTitles(config).page + ' preview';
  document.getElementById('deck')!.textContent = config.deck;
  stage.style.setProperty('--ratio', String(config.width / config.height));
  durationMs = Math.max(1, config.duration);
  if (config.approximate.length) {
    const pacing = document.getElementById('pacing')!;
    const cues = config.approximate_cues ?? [];
    pacing.textContent = cues.length
      ? `Estimated preview timing (150 words/min, uncached): ${config.approximate.join(', ')} · Approximate phrase cues (not synthesized alignment): ${cues.join(', ')}`
      : `Estimated narration timing (150 words/min): ${config.approximate.join(', ')}`;
    pacing.hidden = false;
  }
  mediaSlices = config.media ?? [];
  const reloadStateKey = `slidevideo-preview-reload:${location.origin}`;
  let restoredMute = false;
  let restoredPanelOpen = viewer.panel;
  pendingRestoreMs = viewer.restore(config.source_hash ?? config.deck, config.chapters ?? config.scenes, durationMs) || undefined;
  if ('annotations' in config.stage) {
    engine.setRate(1);
    document.getElementById('rate-select')!.hidden = true;
  }
  let restoredTab: CompanionTab = 'all';
  try {
    const savedRaw = sessionStorage.getItem(reloadStateKey);
    if (savedRaw) {
      sessionStorage.removeItem(reloadStateKey);
      const saved = JSON.parse(savedRaw) as { elapsedMs?: number; muted?: boolean; panelOpen?: boolean; tab?: CompanionTab };
      if (!params.has('scene') && !params.has('t') && typeof saved.elapsedMs === 'number' && Number.isFinite(saved.elapsedMs) && saved.elapsedMs > 0) {
        pendingRestoreMs = Math.min(durationMs, saved.elapsedMs);
      }
      if (typeof saved.muted === 'boolean') restoredMute = saved.muted;
      if (!params.has('panel') && typeof saved.panelOpen === 'boolean') restoredPanelOpen = saved.panelOpen;
      if (saved.tab === 'all' || saved.tab === 'chapters' || saved.tab === 'code' || saved.tab === 'links') restoredTab = saved.tab;
    }
  } catch {}
  audioCues = (config.audio ?? []).map(({ start_ms, end_ms, url }) => ({ start_ms, end_ms, src: url }));
  voiceCues = config.browser_voice_cues ?? [];
  if (previewVoiceBtn) {
    const canBrowserVoice = Boolean(config.browser_voice_cues?.length) && typeof window !== 'undefined' && 'speechSynthesis' in window;
    previewVoiceBtn.hidden = !canBrowserVoice;
    previewVoiceBtn.setAttribute('aria-pressed', String(previewVoiceEnabled));
    previewVoiceBtn.classList.toggle('sv-btn-on', previewVoiceEnabled);
    previewVoiceBtn.onclick = () => {
      previewVoiceEnabled = !previewVoiceEnabled;
      previewVoiceBtn.setAttribute('aria-pressed', String(previewVoiceEnabled));
      previewVoiceBtn.classList.toggle('sv-btn-on', previewVoiceEnabled);
      if (previewVoiceEnabled && engine.muted) {
        engine.setMuted(false);
      }
      updateMuteButton();
      engine.syncVoice();
    };
  }
  window.addEventListener('beforeunload', () => { engine.hold(true); }, { once: true });
  if (restoredMute) engine.setMuted(true);
  const stampAnnotations = [
    ...('annotations' in config.stage ? config.stage.annotations : []),
    ...(config.standalone_annotations ?? []),
  ];
  const needsFonts = stampAnnotations.some(a => a.effect === 'stamp' && a.appearance.text !== undefined)
    || Boolean(config.branding)
    || (config.scenes ?? []).some(scene => scene.kind === 'card');
  if (needsFonts) {
    const specs = await request<{ family: string; files: { file: string; style: string; unicodeRange: string }[] }[]>('/fonts/manifest.json');
    const descriptors = specs.flatMap(spec => spec.files.map(entry => ({ family: spec.family, ...entry })));
    const loaded = await Promise.all(descriptors.map(entry =>
      new FontFace(entry.family, `url(/fonts/${entry.file}) format('woff2')`, {
        weight: '400 800',
        style: entry.style,
        unicodeRange: entry.unicodeRange,
      }).load(),
    ));
    for (const face of loaded) document.fonts.add(face);
    await document.fonts.ready;
  }
  if (config.branding?.logo) {
    const logoImg = new Image();
    logoImg.src = config.branding.logo;
    viewer.logo(logoImg.src);
    await logoImg.decode().catch(() => {});
    if (logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) brandingLogoImage = logoImg;
  }
  const hasStandaloneScenes = (config.scenes ?? []).some(scene => scene.kind === 'media' || scene.kind === 'flow' || scene.kind === 'card' || scene.kind === 'diagram');
  const createInnerController = 'standalone' in config.stage
    ? undefined
    : 'url' in config.stage
      ? (reportState: StateReporter) => slidevPlayer((config.stage as { url: string }).url, config.width, config.height, reportState)
      : (reportState: StateReporter) => nativePlayer((config.stage as { annotations: ResolvedAnnotation[]; camera?: ResolvedCamera[] }).annotations, (config.stage as { annotations: ResolvedAnnotation[]; camera?: ResolvedCamera[] }).camera ?? [], reportState);
  const controller = hasStandaloneScenes
    ? standaloneCompositePlayer(config, createInnerController)
    : createInnerController!(display);
  if (config.branding) {
    const contentWrap = document.createElement('div');
    contentWrap.style.position = 'absolute';
    contentWrap.style.left = '0';
    contentWrap.style.top = '0';
    contentWrap.style.width = '100%';
    contentWrap.style.height = '100%';
    contentWrap.style.overflow = 'hidden';
    while (stage.firstChild) contentWrap.append(stage.firstChild);
    const brandingCanvas = document.createElement('canvas');
    brandingCanvas.width = config.width;
    brandingCanvas.height = config.height;
    brandingCanvas.style.position = 'absolute';
    brandingCanvas.style.inset = '0';
    brandingCanvas.style.width = '100%';
    brandingCanvas.style.height = '100%';
    brandingCanvas.style.pointerEvents = 'none';
    brandingCanvas.style.zIndex = '20';
    stage.append(contentWrap, brandingCanvas);
    const brandingCtx = brandingCanvas.getContext('2d');
    const brandingConfig: ResolvedBranding = config.branding;
    let lastScene: ResolvedBrandingScene | undefined;
    const viewport = { width: config.width, height: config.height };
    brandingSync = (elapsedMs: number) => {
      const active = brandingAtTime(brandingConfig, elapsedMs);
      if (active === lastScene) return;
      lastScene = active;
      const layout = computeStageLayout(viewport, active);
      if (layout.framed && active) {
        stage.style.background = active.background;
        contentWrap.style.left = `${(layout.content.x / viewport.width) * 100}%`;
        contentWrap.style.top = `${(layout.content.y / viewport.height) * 100}%`;
        contentWrap.style.width = `${(layout.content.width / viewport.width) * 100}%`;
        contentWrap.style.height = `${(layout.content.height / viewport.height) * 100}%`;
        contentWrap.style.borderRadius = `${(layout.radiusPx / viewport.height) * 100}%`;
        contentWrap.style.boxShadow = '0 18px 48px rgba(0, 0, 0, 0.45)';
      } else {
        stage.style.background = '';
        contentWrap.style.left = '0';
        contentWrap.style.top = '0';
        contentWrap.style.width = '100%';
        contentWrap.style.height = '100%';
        contentWrap.style.borderRadius = '';
        contentWrap.style.boxShadow = '';
      }
      if (brandingCtx) {
        brandingCtx.clearRect(0, 0, brandingCanvas.width, brandingCanvas.height);
        if (active?.visible) paintBrandingChrome(brandingCtx, viewport, active, brandingLogoImage);
      }
    };
    brandingSync(0);
  }
  if (config.overlays?.length) {
    const overlaysWrap = document.createElement('div');
    overlaysWrap.style.position = 'absolute';
    overlaysWrap.style.inset = '0';
    overlaysWrap.style.pointerEvents = 'none';
    overlaysWrap.style.zIndex = '22';
    const overlayItems = config.overlays.map(ov => {
      const img = document.createElement('img');
      img.alt = '';
      img.src = ov.src;
      img.style.position = 'absolute';
      img.style.left = `${ov.box.x * 100}%`;
      img.style.top = `${ov.box.y * 100}%`;
      img.style.width = `${ov.box.width * 100}%`;
      img.style.height = `${ov.box.height * 100}%`;
      img.style.objectFit = 'contain';
      img.style.display = 'none';
      overlaysWrap.append(img);
      return { ov, img };
    });
    stage.append(overlaysWrap);
    overlaysSync = (elapsedMs: number) => {
      for (const { ov, img } of overlayItems) {
        const isHidden = ov.hidden.some(h => elapsedMs >= h.start_ms && elapsedMs < h.end_ms);
        const iv = isHidden ? undefined : ov.visible.find(w => elapsedMs >= w.start_ms && elapsedMs < w.end_ms);
        if (!iv) {
          img.style.display = 'none';
          continue;
        }
        let fade = 1;
        if (iv.fade_in_ms > 0 && elapsedMs < iv.start_ms + iv.fade_in_ms) {
          fade = Math.max(0, Math.min(1, (elapsedMs - iv.start_ms) / iv.fade_in_ms));
        }
        if (iv.fade_out_ms > 0 && elapsedMs > iv.end_ms - iv.fade_out_ms) {
          fade = Math.min(fade, Math.max(0, Math.min(1, (iv.end_ms - elapsedMs) / iv.fade_out_ms)));
        }
        img.style.display = 'block';
        img.style.opacity = String(ov.opacity * fade);
      }
    };
    overlaysSync(0);
  }
  if (config.captions?.length) {
    const captionEl = document.createElement('div');
    captionEl.id = 'preview-captions';
    captionEl.setAttribute('role', 'region');
    captionEl.setAttribute('aria-live', 'polite');
    captionEl.setAttribute('aria-label', 'Captions');
    stage.append(captionEl);
    if (ccToggle) {
      ccToggle.hidden = false;
      ccToggle.setAttribute('aria-pressed', String(captionsOn));
      ccToggle.onclick = () => {
        captionsOn = !captionsOn;
        ccToggle.setAttribute('aria-pressed', String(captionsOn));
        captionsSync?.(engine.elapsedMs);
      };
    }
    const cues = config.captions;
    captionsSync = (elapsedMs: number) => {
      if (!captionsOn) {
        captionEl.style.display = 'none';
        return;
      }
      const cue = activeAt(cues, elapsedMs);
      if (cue) {
        captionEl.textContent = cue.text;
        captionEl.style.display = 'block';
      } else {
        captionEl.style.display = 'none';
      }
    };
    captionsSync(0);
  }
  updateMuteButton();
  const performSeek = (ms: number) => {
    const clamped = Math.max(0, Math.min(durationMs, ms));
    const seekId = ++activeSeekId;
    engine.hold(true);
    updateScrubber(clamped);
    if (engine.status !== 'loading') restart.disabled = engine.status === 'ready' && clamped === 0;
    controller.seek(clamped, seekId);
  };
  onReadyRestore = performSeek;
  if (pendingRestoreMs !== undefined && (engine.status as Status) === 'ready') {
    const restoreTo = pendingRestoreMs;
    pendingRestoreMs = undefined;
    performSeek(restoreTo);
  }
  const companionState = setupCompanionAndChapters(
    config,
    performSeek,
    () => pause(),
    restoredPanelOpen,
    restoredTab,
  );
  play.onclick = () => {
    if (engine.status === 'playing') return pause();
    // A deck acknowledgement may arrive after transient activation expires.
    // Retry blocked narration directly in the user gesture.
    forceAudioAlign = !engine.blocked;
    if (engine.blocked) engine.play();
    controller.play();
  };
  pause = () => {
    forceAudioAlign = false;
    engine.hold(true);
    controller.pause();
  };
  restart.onclick = () => {
    confirmedSeekId = activeSeekId;
    forceAudioAlign = true;
    engine.hold(true);
    controller.restart();
  };
  mute.onclick = () => {
    if (!hasNarration() && !standaloneAudioAvailable) return;
    engine.setMuted(!engine.muted);
    onMuteChanged?.();
    updateMuteButton();
  };
  stage.addEventListener('click', () => play.click());
  let reloading = false;
  const triggerReload = async () => {
    if (reloading) return;
    reloading = true;
    reload.disabled = true;
    const prevStatus = status.textContent ?? '';
    const hadError = document.body.hasAttribute('data-error');
    status.textContent = 'Reloading storyboard…';
    document.body.removeAttribute('data-error');
    try {
      await request<{ ok: true }>('/reload', 'POST');
      try {
        sessionStorage.setItem(reloadStateKey, JSON.stringify({
          elapsedMs: engine.elapsedMs,
          muted: engine.muted,
          panelOpen: companionState.isPanelOpen(),
          tab: companionUi?.getTab() ?? 'all',
        }));
      } catch {}
      location.reload();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : String(error);
      document.body.setAttribute('data-error', '');
      if (!status.textContent) {
        status.textContent = prevStatus;
        document.body.toggleAttribute('data-error', hadError);
      }
      reloading = false;
      reload.disabled = false;
    }
  };
  const fullscreenBtn = document.getElementById('fs-btn') as HTMLButtonElement | null;
  const fullscreenStageBtn = document.getElementById('fs-stage-btn') as HTMLButtonElement | null;
  enableRecorder(config, () => pause(), triggerReload);
  reload.onclick = () => { void triggerReload(); };
  bindControls({
    stage, full: fullscreenBtn, slides: fullscreenStageBtn, showPanel: () => companionState.setPanelOpen(true),
    toggle: () => play.click(),
    skip(delta) {
      if (engine.status !== 'loading' && engine.status !== 'error') performSeek(engine.elapsedMs + delta);
    },
    captions: () => { if (!ccToggle?.hidden) ccToggle?.click(); },
    mute: () => mute.click(),
    panel: () => panelToggle.click(),
    chapter: companionState.jumpChapter,
    search() { companionState.setPanelOpen(true); companionUi?.focusSearch(); },
    reload: () => void triggerReload(),
  });
} catch (error) { failed(error); }
