import type { Viewport } from './contracts.js';

export type WebExportEmbedSnippets = {
  iframe: string;
  web_component: string;
};

export function buildEmbedSnippets(viewport: Viewport): WebExportEmbedSnippets {
  const ratio = `${viewport.width} / ${viewport.height}`;
  const iframe = [
    `<iframe`,
    `  src="./index.html?embed=1"`,
    `  title="SlideVideo interactive presentation"`,
    `  style="width:100%;aspect-ratio:${ratio};border:0;border-radius:12px;overflow:hidden;"`,
    `  allow="autoplay; fullscreen; clipboard-write"`,
    `  allowfullscreen`,
    `  loading="lazy"`,
    `></iframe>`,
  ].join('\n');
  const web_component = [
    `<script type="module" src="./embed.js"></script>`,
    `<slidevideo-player src="./index.html" aspect-ratio="${ratio}"></slidevideo-player>`,
  ].join('\n');
  return { iframe, web_component };
}

export function buildEmbedScript(defaultViewport: Viewport): string {
  const defaultRatio = `${defaultViewport.width} / ${defaultViewport.height}`;
  return `// SlideVideo embeddable Web Component (<slidevideo-player>)
const DEFAULT_RATIO = ${JSON.stringify(defaultRatio)};
const SCRIPT_BASE = new URL('./', import.meta.url).toString();

class SlideVideoPlayerElement extends HTMLElement {
  static observedAttributes = [
    'src',
    'aspect-ratio',
    'title',
    'autoplay',
    'muted',
    'start',
    'rate',
    'captions',
    'transcript',
  ];

  #iframe = null;
  #targetOrigin = '*';
  #readyDispatched = false;
  #lastStatus = '';
  #state = null;
  #onMessage = event => {
    if (!this.#iframe || event.source !== this.#iframe.contentWindow) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'slidevideo-embed-state') return;
    this.#state = data;
    this.dispatchEvent(new CustomEvent('slidevideo:state', { detail: data, bubbles: true, composed: true }));
    if (!this.#readyDispatched && (data.status === 'ready' || data.status === 'playing' || data.status === 'paused' || data.status === 'ended')) {
      this.#readyDispatched = true;
      this.dispatchEvent(new CustomEvent('slidevideo:ready', { detail: data, bubbles: true, composed: true }));
    }
    if (data.status === 'ended' && this.#lastStatus !== 'ended') {
      this.dispatchEvent(new CustomEvent('slidevideo:ended', { detail: data, bubbles: true, composed: true }));
    }
    if (data.status === 'error' && this.#lastStatus !== 'error') {
      this.dispatchEvent(new CustomEvent('slidevideo:error', { detail: data, bubbles: true, composed: true }));
    }
    this.#lastStatus = data.status || '';
  };

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: 'open' });
    shadow.innerHTML = \`<style>
      :host {
        display: block;
        width: 100%;
      }
      .frame {
        position: relative;
        width: 100%;
        aspect-ratio: var(--sv-aspect-ratio, \${DEFAULT_RATIO});
        border-radius: var(--sv-radius, 12px);
        overflow: hidden;
        background: #0b0f19;
      }
      iframe {
        display: block;
        width: 100%;
        height: 100%;
        border: 0;
      }
    </style><div class="frame"><iframe allow="autoplay; fullscreen; clipboard-write" allowfullscreen loading="lazy"></iframe></div>\`;
    this.#iframe = shadow.querySelector('iframe');
  }

  get state() {
    return this.#state;
  }

  connectedCallback() {
    window.addEventListener('message', this.#onMessage);
    this.#syncFrame();
  }

  disconnectedCallback() {
    window.removeEventListener('message', this.#onMessage);
  }

  attributeChangedCallback() {
    if (this.isConnected) this.#syncFrame();
  }

  #buildFrameUrl() {
    const raw = (this.getAttribute('src') || 'index.html').trim();
    const base = this.ownerDocument?.baseURI || SCRIPT_BASE;
    const url = new URL(raw, base);
    if (!url.searchParams.has('embed')) url.searchParams.set('embed', '1');
    if (this.hasAttribute('autoplay') && this.getAttribute('autoplay') !== 'false') {
      url.searchParams.set('autoplay', '1');
    }
    if (this.hasAttribute('muted') && this.getAttribute('muted') !== 'false') {
      url.searchParams.set('muted', '1');
    }
    const start = this.getAttribute('start');
    if (start && start.trim()) url.searchParams.set('t', start.trim());
    const rate = this.getAttribute('rate');
    if (rate && rate.trim()) url.searchParams.set('rate', rate.trim());
    const captions = this.getAttribute('captions');
    if (captions === 'off' || captions === '0' || captions === 'false') {
      url.searchParams.set('captions', '0');
    } else if (captions === 'on' || captions === '1' || captions === 'true') {
      url.searchParams.set('captions', '1');
    }
    const transcript = this.getAttribute('transcript');
    if (transcript === 'open' || transcript === '1' || transcript === 'true') {
      url.searchParams.set('transcript', '1');
    }
    return url;
  }

  #syncFrame() {
    if (!this.#iframe) return;
    const ratio = (this.getAttribute('aspect-ratio') || DEFAULT_RATIO).trim();
    const frame = this.shadowRoot?.querySelector('.frame');
    if (frame) frame.style.setProperty('--sv-aspect-ratio', ratio);
    this.#iframe.title = this.getAttribute('title') || 'SlideVideo interactive presentation';
    const url = this.#buildFrameUrl();
    this.#targetOrigin = url.origin && url.origin !== 'null' ? url.origin : '*';
    const nextSrc = url.toString();
    if (this.#iframe.src !== nextSrc) {
      this.#readyDispatched = false;
      this.#lastStatus = '';
      this.#iframe.src = nextSrc;
    }
  }

  #send(action, payload = {}) {
    if (!this.#iframe?.contentWindow) return;
    this.#iframe.contentWindow.postMessage({ type: 'slidevideo-embed-command', action, ...payload }, this.#targetOrigin);
  }

  play() { this.#send('play'); }
  pause() { this.#send('pause'); }
  restart() { this.#send('restart'); }
  seek(ms) { this.#send('seek', { ms: Number(ms) || 0 }); }
  setRate(rate) { this.#send('setRate', { rate: Number(rate) || 1 }); }
  setMuted(muted) { this.#send('setMuted', { muted: Boolean(muted) }); }
}

if (!customElements.get('slidevideo-player')) {
  customElements.define('slidevideo-player', SlideVideoPlayerElement);
}

export { SlideVideoPlayerElement };
`;
}

export function buildFlowWebPlayerHtml(title: string, viewport: Viewport): string {
  const escapedTitle = title
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
  const ratio = `${viewport.width} / ${viewport.height}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapedTitle}</title>
<style>
:root { color-scheme: dark; font: 14px/1.4 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #f8fafc; background: #0b0f19; }
* { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0f19; }
#stage-wrap { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: #0b0f19; overflow: hidden; }
#stage { position: relative; width: min(100vw, calc(100vh * (${ratio}))); max-height: 100vh; aspect-ratio: ${ratio}; overflow: hidden; background: #0b0f19; }
#stage-content { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: hidden; }
#zoom-layer { position: relative; width: 100%; height: 100%; transform-origin: 0 0; }
#frame-img { display: block; width: 100%; height: 100%; object-fit: contain; user-select: none; }
#card-canvas { display: none; position: absolute; inset: 0; width: 100%; height: 100%; }
#diagram-container { display: none; position: absolute; inset: 0; box-sizing: border-box; align-items: center; justify-content: center; }
#diagram-container svg { width: 100%; height: 100%; display: block; }
#overlay-canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
#cursor-wrap { position: absolute; pointer-events: none; z-index: 3; display: none; }
#cursor-ripple { position: absolute; left: 0; top: 0; width: 32px; height: 32px; border-radius: 999px; border: 3px solid #785cbe; pointer-events: none; display: none; }
#cursor-svg { display: block; transform: translate(-3px, -2px); filter: drop-shadow(0 2px 4px rgba(0,0,0,0.35)); }
#branding-canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 4; }
#overlays-layer { position: absolute; inset: 0; pointer-events: none; z-index: 5; }
.sv-overlay-item { position: absolute; object-fit: contain; pointer-events: none; }
#chrome { position: fixed; inset: 0; pointer-events: none; z-index: 10; }
#banner { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); max-width: min(720px, calc(100vw - 32px)); padding: 8px 14px; border-radius: 8px; background: rgba(127, 29, 29, 0.94); border: 1px solid rgba(252, 165, 165, 0.45); color: #fef2f2; font-size: 13px; pointer-events: auto; display: none; }
#captions { position: fixed; left: 50%; bottom: 78px; transform: translateX(-50%); max-width: min(820px, calc(100vw - 48px)); padding: 6px 14px; border-radius: 8px; background: rgba(15, 23, 42, 0.86); color: #f8fafc; font-size: 15px; line-height: 1.4; text-align: center; pointer-events: none; display: none; }
#transcript { position: fixed; right: 16px; bottom: 76px; width: min(360px, calc(100vw - 32px)); max-height: min(440px, calc(100vh - 130px)); display: none; flex-direction: column; border-radius: 12px; background: rgba(15, 23, 42, 0.95); border: 1px solid rgba(148, 163, 184, 0.25); box-shadow: 0 12px 32px rgba(0,0,0,0.45); pointer-events: auto; overflow: hidden; }
#transcript.open { display: flex; }
.tr-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid rgba(148, 163, 184, 0.18); }
.tr-search { flex: 1; min-width: 0; padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(148, 163, 184, 0.3); background: rgba(30, 41, 59, 0.9); color: #f8fafc; font-size: 12px; }
.tr-list { overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.tr-row { display: flex; align-items: baseline; gap: 10px; width: 100%; padding: 6px 8px; border: 0; border-radius: 6px; background: transparent; color: #e2e8f0; text-align: left; font: inherit; font-size: 13px; cursor: pointer; }
.tr-row:hover { background: rgba(148, 163, 184, 0.15); }
.tr-row.active { background: rgba(59, 130, 246, 0.28); color: #ffffff; }
.tr-time { flex: none; font-size: 11px; font-variant-numeric: tabular-nums; color: #94a3b8; }
#bar { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; width: min(920px, calc(100vw - 24px)); padding: 8px 12px; border-radius: 12px; background: rgba(15, 23, 42, 0.94); border: 1px solid rgba(148, 163, 184, 0.28); box-shadow: 0 8px 28px rgba(0,0,0,0.42); backdrop-filter: blur(8px); pointer-events: auto; }
.sv-btn, .sv-select { border: 1px solid rgba(148, 163, 184, 0.28); border-radius: 7px; background: rgba(30, 41, 59, 0.9); color: #f8fafc; font: inherit; font-size: 12px; font-weight: 600; padding: 5px 9px; cursor: pointer; }
.sv-btn:hover, .sv-select:hover { background: rgba(51, 65, 85, 0.95); }
.sv-btn-primary { background: #2563eb; border-color: #3b82f6; min-width: 34px; }
.sv-btn-on { background: rgba(37, 99, 235, 0.35); border-color: #60a5fa; }
#time-label { font-size: 12px; font-variant-numeric: tabular-nums; color: #cbd5e1; white-space: nowrap; }
#scrubber-wrap { position: relative; flex: 1; min-width: 80px; display: flex; align-items: center; }
#scrubber { width: 100%; accent-color: #3b82f6; cursor: pointer; }
#ticks { position: absolute; inset: 0 7px; pointer-events: none; }
.sv-tick { position: absolute; top: 50%; width: 2px; height: 10px; background: rgba(248, 250, 252, 0.55); transform: translate(-50%, -50%); border-radius: 1px; }
</style>
</head>
<body>
<div id="stage-wrap">
  <div id="stage">
    <div id="stage-content">
      <div id="zoom-layer">
        <img id="frame-img" alt="">
        <canvas id="card-canvas"></canvas>
        <div id="diagram-container"></div>
        <canvas id="overlay-canvas"></canvas>
        <div id="cursor-wrap" aria-hidden="true">
          <span id="cursor-ripple"></span>
          <svg id="cursor-svg" width="24" height="24" viewBox="0 0 24 24">
            <path id="cursor-path" d="M4 2 L4 19 L9.2 14.4 L12.8 21 L15.4 19.6 L11.8 13 L18.5 13 Z" fill="#785cbe" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>
          </svg>
        </div>
      </div>
    </div>
    <canvas id="branding-canvas" aria-hidden="true"></canvas>
    <div id="overlays-layer" aria-hidden="true"></div>
  </div>
</div>
<div id="chrome">
  <div id="banner" role="status"></div>
  <div id="captions" role="region" aria-live="polite" aria-label="Captions"></div>
  <aside id="transcript" aria-label="Transcript">
    <div class="tr-head">
      <strong>Transcript</strong>
      <input id="tr-search" type="search" class="tr-search" placeholder="Search transcript..." aria-label="Search transcript">
      <button id="tr-close" type="button" class="sv-btn" aria-label="Close transcript">✕</button>
    </div>
    <div id="tr-list" class="tr-list"></div>
  </aside>
  <div id="bar" role="region" aria-label="SlideVideo playback controls">
    <button id="play-btn" type="button" class="sv-btn sv-btn-primary" aria-label="Play">▶</button>
    <button id="restart-btn" type="button" class="sv-btn" aria-label="Restart" title="Restart">↺</button>
    <span id="time-label">0:00 / 0:00</span>
    <div id="scrubber-wrap">
      <input id="scrubber" type="range" min="0" max="1000" step="50" value="0" aria-label="Playback timeline">
      <div id="ticks" aria-hidden="true"></div>
    </div>
    <select id="scene-select" class="sv-select" aria-label="Jump to scene"></select>
    <select id="rate-select" class="sv-select" aria-label="Playback speed">
      <option value="0.75">0.75×</option>
      <option value="1" selected>1×</option>
      <option value="1.25">1.25×</option>
      <option value="1.5">1.5×</option>
      <option value="2">2×</option>
    </select>
    <button id="cc-btn" type="button" class="sv-btn sv-btn-on" aria-pressed="true" title="Toggle captions">CC</button>
    <button id="tr-btn" type="button" class="sv-btn" aria-pressed="false" title="Toggle transcript">Transcript</button>
    <button id="mute-btn" type="button" class="sv-btn" aria-label="Mute" title="Mute">🔊</button>
  </div>
</div>
<script type="module" src="./player.js"></script>
</body>
</html>
`;
}

export function buildFlowWebPlayerScript(): string {
  return `import {
  activeViewTransform,
  annotationPaint,
  arrowPaint,
  arrowVisible,
  cameraEffects,
  cameraPaint,
  findTargetGeometry,
  groupEffectsByBlend,
  hasActiveArrow,
  hasActiveLaser,
  hasActiveSpotlight,
  hasActiveStamp,
  laserPaint,
  laserVisible,
  paintArrows,
  paintLasers,
  paintPrimitives,
  paintSpotlightMask,
  paintStamps,
  spotlightAperturesVisible,
  stampPaint,
  stampVisible,
  underlineFragmentsVisible,
} from './runtime/annotation-paint.js';
import {
  brandingAtTime,
  computeStageLayout,
  paintBrandingChrome,
  paintCard,
} from './runtime/branding-paint.js';

const params = new URLSearchParams(location.search);
const bundleUrl = new URL('./slidevideo/bundle.json', location.href);
const bundleBase = new URL('./', bundleUrl).toString();

const stageEl = document.getElementById('stage');
const stageContent = document.getElementById('stage-content');
const frameImg = document.getElementById('frame-img');
const cardCanvas = document.getElementById('card-canvas');
const cardCtx = cardCanvas.getContext('2d');
const diagramContainer = document.getElementById('diagram-container');
const diagramSvgCache = new Map();
let activeDiagramSvg = '';
let cardMaskCanvas = null;
let cardMaskCtx = null;
function ensureCardSpotlightScratch(w, h) {
  if (!cardMaskCanvas) cardMaskCanvas = document.createElement('canvas');
  if (cardMaskCanvas.width !== w) cardMaskCanvas.width = w;
  if (cardMaskCanvas.height !== h) cardMaskCanvas.height = h;
  if (!cardMaskCtx) cardMaskCtx = cardMaskCanvas.getContext('2d');
  return {
    context: cardMaskCtx,
    drawTo(target, rect) {
      target.drawImage(cardMaskCanvas, rect.x, rect.y, rect.width, rect.height, rect.x, rect.y, rect.width, rect.height);
    },
  };
}
const brandingCanvas = document.getElementById('branding-canvas');
const brandingCtx = brandingCanvas.getContext('2d');
const zoomLayer = document.getElementById('zoom-layer');
const canvas = document.getElementById('overlay-canvas');
const ctx = canvas.getContext('2d');
const cursorWrap = document.getElementById('cursor-wrap');
const cursorRipple = document.getElementById('cursor-ripple');
const cursorPath = document.getElementById('cursor-path');
const overlaysLayer = document.getElementById('overlays-layer');
const banner = document.getElementById('banner');
const captionsEl = document.getElementById('captions');
const transcriptEl = document.getElementById('transcript');
const trSearch = document.getElementById('tr-search');
const trClose = document.getElementById('tr-close');
const trList = document.getElementById('tr-list');
const playBtn = document.getElementById('play-btn');
const restartBtn = document.getElementById('restart-btn');
const timeLabel = document.getElementById('time-label');
const scrubber = document.getElementById('scrubber');
const ticksEl = document.getElementById('ticks');
const sceneSelect = document.getElementById('scene-select');
const rateSelect = document.getElementById('rate-select');
const ccBtn = document.getElementById('cc-btn');
const trBtn = document.getElementById('tr-btn');
const muteBtn = document.getElementById('mute-btn');

let bundle = null;
let brandingLogo = undefined;
let lastBrandingScene = undefined;
const flowManifests = new Map();
const audioElements = new Map();
const overlayNodes = new Map();
let status = 'loading';
let elapsedMs = 0;
function applyPlaybackRate(raw) {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0.5 || parsed > 2) return false;
  playbackRate = parsed;
  const valueStr = String(parsed);
  let option = Array.from(rateSelect.options).find(opt => Number(opt.value) === parsed);
  if (!option) {
    option = document.createElement('option');
    option.value = valueStr;
    option.textContent = \`\${parsed}×\`;
    rateSelect.appendChild(option);
  }
  rateSelect.value = option.value;
  return true;
}
let playbackRate = 1;
applyPlaybackRate(params.get('rate'));
let muted = params.get('muted') === '1' || params.get('muted') === 'true';
let captionsOn = !(params.get('captions') === '0' || params.get('captions') === 'false' || params.get('captions') === 'off');
let transcriptOpen = params.get('transcript') === '1' || params.get('transcript') === 'true' || params.get('transcript') === 'open';
let rafId = 0;
let lastTick = 0;
let lastPostedMs = -1;
let lastPostedStatus = '';
let lastActiveCueIndex = -1;

function formatTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? \`\${h}:\${String(m).padStart(2, '0')}:\${String(s).padStart(2, '0')}\` : \`\${m}:\${String(s).padStart(2, '0')}\`;
}

function assetUrl(rel) {
  return new URL(rel.replace(/^\\/+/, ''), bundleBase).toString();
}

function activeSceneAt(ms) {
  if (!bundle?.scenes?.length) return undefined;
  for (let i = bundle.scenes.length - 1; i >= 0; i--) {
    const s = bundle.scenes[i];
    if (ms >= s.start_ms && ms <= s.end_ms) return s;
  }
  return bundle.scenes[0];
}

function activeCaptionAt(ms) {
  if (!bundle?.captions?.cues) return undefined;
  for (const cue of bundle.captions.cues) {
    if (ms >= cue.start_ms && ms < cue.end_ms) return cue;
  }
  return undefined;
}

function activeKeyframeAt(manifest, ms) {
  if (!manifest.frames.length) return undefined;
  let chosen = manifest.frames[0];
  for (const frame of manifest.frames) {
    if (frame.at_ms <= ms) chosen = frame;
    else break;
  }
  return chosen;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function cursorStateAt(manifest, ms) {
  const events = manifest.cursor;
  if (!events.length) return undefined;
  let prevIndex = -1;
  for (let i = 0; i < events.length; i++) {
    if (events[i].at_ms <= ms) prevIndex = i;
    else break;
  }
  const next = events[prevIndex + 1];
  const prev = prevIndex >= 0 ? events[prevIndex] : undefined;
  const GLIDE_MS = 280;
  const RIPPLE_MS = 420;
  let x;
  let y;
  if (!prev && next) {
    if (next.at_ms - ms > GLIDE_MS * 2) return undefined;
    x = next.x;
    y = next.y;
  } else if (prev && next) {
    const glideStart = Math.max(prev.at_ms, next.at_ms - GLIDE_MS);
    if (ms >= glideStart && next.at_ms > glideStart) {
      const t = easeInOutCubic((ms - glideStart) / (next.at_ms - glideStart));
      x = prev.x + (next.x - prev.x) * t;
      y = prev.y + (next.y - prev.y) * t;
    } else {
      x = prev.x;
      y = prev.y;
    }
  } else if (prev) {
    x = prev.x;
    y = prev.y;
  } else {
    return undefined;
  }
  let clicking = false;
  let rippleProgress = 0;
  for (let i = prevIndex; i >= 0; i--) {
    const ev = events[i];
    if (ev.kind !== 'click') continue;
    const dt = ms - ev.at_ms;
    if (dt >= 0 && dt <= RIPPLE_MS) {
      rippleProgress = dt / RIPPLE_MS;
      clicking = dt <= 140;
    }
    break;
  }
  return { x, y, clicking, rippleProgress };
}

function overlayOpacityAt(overlay, ms) {
  for (const hidden of overlay.hidden) {
    if (ms >= hidden.start_ms && ms < hidden.end_ms) return 0;
  }
  let factor = 0;
  for (const interval of overlay.visible) {
    if (ms < interval.start_ms || ms >= interval.end_ms) continue;
    let alpha = 1;
    if (interval.fade_in_ms > 0 && ms - interval.start_ms < interval.fade_in_ms) {
      alpha = Math.min(alpha, Math.max(0, (ms - interval.start_ms) / interval.fade_in_ms));
    }
    if (interval.fade_out_ms > 0 && interval.end_ms - ms < interval.fade_out_ms) {
      alpha = Math.min(alpha, Math.max(0, (interval.end_ms - ms) / interval.fade_out_ms));
    }
    if (alpha > factor) factor = alpha;
  }
  return factor * overlay.opacity;
}

function measureText(font, text) {
  ctx.font = font;
  return ctx.measureText(text).width;
}

function flowEffectsAt(manifest, sceneId, ms) {
  const geometry = manifest.annotation_geometry;
  const effects = [
    ...cameraEffects((bundle.schedule.camera ?? []).filter(cam => cam.scene === sceneId), geometry),
  ];
  for (const annotation of bundle.schedule.annotations) {
    if (annotation.scene !== sceneId) continue;
    if (ms < annotation.start_ms || ms >= annotation.end_ms) continue;
    switch (annotation.effect) {
      case 'highlight':
      case 'underline':
      case 'spotlight': {
        const record = findTargetGeometry(geometry, annotation, annotation.target);
        if (!record) continue;
        const painted = annotationPaint(annotation, record);
        if (painted.effect === 'underline' && !underlineFragmentsVisible(painted)) continue;
        if (painted.effect === 'spotlight' && !spotlightAperturesVisible(painted)) continue;
        effects.push(painted);
        break;
      }
      case 'laser': {
        const slideRecord = findTargetGeometry(geometry, annotation, { type: 'slide' });
        if (!slideRecord) continue;
        const painted = laserPaint(annotation, slideRecord, target => findTargetGeometry(geometry, annotation, target)?.fragments);
        if (laserVisible(painted)) effects.push(painted);
        break;
      }
      case 'stamp': {
        const target = annotation.target.type === 'point' ? { type: 'slide' } : annotation.target;
        const record = findTargetGeometry(geometry, annotation, target);
        if (!record) continue;
        const painted = stampPaint(annotation, record, measureText);
        if (!painted.overflow_error && stampVisible(painted)) effects.push(painted);
        break;
      }
      case 'arrow': {
        const slideRecord = findTargetGeometry(geometry, annotation, { type: 'slide' });
        if (!slideRecord) continue;
        const painted = arrowPaint(annotation, slideRecord, target => findTargetGeometry(geometry, annotation, target)?.fragments);
        if (arrowVisible(painted)) effects.push(painted);
        break;
      }
    }
  }
  return effects;
}

function cardEffectsAt(sceneId, ms) {
  const vp = bundle.viewport;
  const baseGeometry = { viewport: vp, content: { x: 0, y: 0, width: vp.width, height: vp.height } };
  const targetFragments = target =>
    target.type === 'region' && typeof target.x === 'number' && typeof target.y === 'number' && typeof target.width === 'number' && typeof target.height === 'number'
      ? [{ x: target.x, y: target.y, width: target.width, height: target.height }]
      : [];
  const effects = [];
  const prevSourceByVisit = new Map();
  for (const cam of bundle.schedule.camera ?? []) {
    if (cam.scene !== sceneId) continue;
    const fragments = cam.target.type === 'region'
      ? [{ x: cam.target.x, y: cam.target.y, width: cam.target.width, height: cam.target.height }]
      : [];
    const visitKey = \`\${cam.scene}\\0\${cam.visit}\`;
    const painted = cameraPaint(cam, { ...baseGeometry, fragments }, { fromSource: prevSourceByVisit.get(visitKey), clampToSlide: true });
    prevSourceByVisit.set(visitKey, painted.to_source);
    if (ms >= cam.start_ms && ms < cam.end_ms) effects.push(painted);
  }
  for (const annotation of bundle.schedule.annotations) {
    if (annotation.scene !== sceneId) continue;
    if (ms < annotation.start_ms || ms >= annotation.end_ms) continue;
    switch (annotation.effect) {
      case 'highlight':
      case 'underline':
      case 'spotlight': {
        const painted = annotationPaint(annotation, { ...baseGeometry, fragments: targetFragments(annotation.target) });
        if (painted.effect === 'underline' && !underlineFragmentsVisible(painted)) continue;
        if (painted.effect === 'spotlight' && !spotlightAperturesVisible(painted)) continue;
        effects.push(painted);
        break;
      }
      case 'laser': {
        const painted = laserPaint(annotation, baseGeometry, target => targetFragments(target));
        if (laserVisible(painted)) effects.push(painted);
        break;
      }
      case 'stamp': {
        const painted = stampPaint(annotation, { ...baseGeometry, fragments: targetFragments(annotation.target) }, measureText);
        if (!painted.overflow_error && stampVisible(painted)) effects.push(painted);
        break;
      }
      case 'arrow': {
        const painted = arrowPaint(annotation, baseGeometry, target => targetFragments(target));
        if (arrowVisible(painted)) effects.push(painted);
        break;
      }
    }
  }
  return effects;
}

function syncAudio(playing) {
  if (!bundle) return;
  for (const cue of bundle.audio) {
    const el = audioElements.get(cue.src);
    if (!el) continue;
    const active = playing && elapsedMs >= cue.start_ms && elapsedMs < cue.end_ms;
    el.muted = muted;
    el.playbackRate = playbackRate;
    if (active) {
      const targetSec = Math.max(0, (elapsedMs - cue.start_ms) / 1000);
      if (el.paused) {
        if (Math.abs(el.currentTime - targetSec) > 0.15) el.currentTime = targetSec;
        el.play().catch(() => {});
      } else if (Math.abs(el.currentTime - targetSec) > 0.25) {
        el.currentTime = targetSec;
      }
    } else if (!el.paused) {
      el.pause();
    }
  }
}

function postState(force = false) {
  if (window.parent === window) return;
  if (!force && status === lastPostedStatus && Math.abs(elapsedMs - lastPostedMs) < 150) return;
  lastPostedStatus = status;
  lastPostedMs = elapsedMs;
  const scene = activeSceneAt(elapsedMs);
  window.parent.postMessage({
    type: 'slidevideo-embed-state',
    status,
    elapsedMs: Math.round(elapsedMs),
    durationMs: bundle?.duration_ms ?? 0,
    sceneId: scene?.id ?? '',
    playbackRate,
    muted,
  }, '*');
}

function renderTranscript() {
  const query = trSearch.value.trim().toLowerCase();
  const cues = bundle?.captions?.cues ?? [];
  const filtered = query ? cues.filter(c => c.text.toLowerCase().includes(query)) : cues;
  const active = activeCaptionAt(elapsedMs);
  lastActiveCueIndex = active?.index ?? -1;
  trList.innerHTML = '';
  for (const cue of filtered) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.cueIndex = String(cue.index);
    btn.className = 'tr-row' + (active && active.index === cue.index ? ' active' : '');
    btn.innerHTML = \`<span class="tr-time">\${formatTime(cue.start_ms)}</span><span></span>\`;
    btn.lastElementChild.textContent = cue.text;
    btn.addEventListener('click', () => seek(cue.start_ms));
    trList.appendChild(btn);
  }
}

function syncTranscriptActive() {
  const activeIndex = activeCaptionAt(elapsedMs)?.index ?? -1;
  if (activeIndex === lastActiveCueIndex) return;
  lastActiveCueIndex = activeIndex;
  for (const row of trList.children) {
    row.classList.toggle('active', Number(row.dataset.cueIndex) === activeIndex);
  }
}

function render() {
  if (!bundle) return;
  const duration = Math.max(1, bundle.duration_ms);
  timeLabel.textContent = \`\${formatTime(elapsedMs)} / \${formatTime(bundle.duration_ms)}\`;
  scrubber.value = String(Math.round(elapsedMs));
  playBtn.textContent = status === 'playing' ? '❚❚' : '▶';
  playBtn.setAttribute('aria-label', status === 'playing' ? 'Pause' : 'Play');
  muteBtn.textContent = muted ? '🔇' : '🔊';
  ccBtn.classList.toggle('sv-btn-on', captionsOn);
  ccBtn.setAttribute('aria-pressed', String(captionsOn));
  trBtn.classList.toggle('sv-btn-on', transcriptOpen);
  trBtn.setAttribute('aria-pressed', String(transcriptOpen));
  transcriptEl.classList.toggle('open', transcriptOpen);

  const scene = activeSceneAt(elapsedMs);
  if (scene && sceneSelect.value !== scene.id) sceneSelect.value = scene.id;

  const caption = captionsOn ? activeCaptionAt(elapsedMs) : undefined;
  if (caption) {
    captionsEl.textContent = caption.text;
    captionsEl.style.display = 'block';
  } else {
    captionsEl.style.display = 'none';
  }
  if (transcriptOpen) syncTranscriptActive();

  for (const overlay of bundle.overlays ?? []) {
    const node = overlayNodes.get(overlay.id);
    if (!node) continue;
    const opacity = overlayOpacityAt(overlay, elapsedMs);
    node.style.opacity = String(opacity);
    node.style.display = opacity > 0.001 ? 'block' : 'none';
  }

  if (bundle.branding) {
    const activeBranding = brandingAtTime(bundle.branding, elapsedMs);
    if (activeBranding !== lastBrandingScene) {
      lastBrandingScene = activeBranding;
      const vp = bundle.viewport;
      const layout = computeStageLayout(vp, activeBranding);
      if (layout.framed && activeBranding) {
        stageEl.style.background = activeBranding.background;
        stageContent.style.left = \`\${(layout.content.x / vp.width) * 100}%\`;
        stageContent.style.top = \`\${(layout.content.y / vp.height) * 100}%\`;
        stageContent.style.width = \`\${(layout.content.width / vp.width) * 100}%\`;
        stageContent.style.height = \`\${(layout.content.height / vp.height) * 100}%\`;
        stageContent.style.borderRadius = \`\${(layout.radiusPx / vp.height) * 100}%\`;
        stageContent.style.boxShadow = '0 18px 48px rgba(0, 0, 0, 0.45)';
      } else {
        stageEl.style.background = '';
        stageContent.style.left = '0';
        stageContent.style.top = '0';
        stageContent.style.width = '100%';
        stageContent.style.height = '100%';
        stageContent.style.borderRadius = '';
        stageContent.style.boxShadow = '';
      }
      if (brandingCanvas.width !== vp.width) brandingCanvas.width = vp.width;
      if (brandingCanvas.height !== vp.height) brandingCanvas.height = vp.height;
      brandingCtx.clearRect(0, 0, vp.width, vp.height);
      if (activeBranding?.visible) paintBrandingChrome(brandingCtx, vp, activeBranding, brandingLogo, measureText);
    }
  }

  if (scene && scene.kind === 'card') {
    frameImg.style.display = 'none';
    cursorWrap.style.display = 'none';
    diagramContainer.style.display = 'none';
    cardCanvas.style.display = 'block';
    const w = bundle.viewport.width;
    const h = bundle.viewport.height;
    if (cardCanvas.width !== w) cardCanvas.width = w;
    if (cardCanvas.height !== h) cardCanvas.height = h;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    cardCtx.clearRect(0, 0, w, h);
    paintCard(cardCtx, bundle.viewport, scene.card, bundle.branding, brandingLogo, measureText);
    ctx.clearRect(0, 0, w, h);
    const effects = cardEffectsAt(scene.id, elapsedMs);
    const view = activeViewTransform(effects, elapsedMs);
    if (view) {
      const { content: c, source: s, scale } = view;
      zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
    } else {
      zoomLayer.style.transform = '';
    }
    if (effects.length) {
      if (hasActiveSpotlight(effects, elapsedMs)) paintSpotlightMask(cardCtx, effects, elapsedMs, ensureCardSpotlightScratch(w, h));
      for (const group of groupEffectsByBlend(effects, elapsedMs)) {
        cardCtx.save();
        cardCtx.globalCompositeOperation = group.blend === 'darken' ? 'darken' : 'source-over';
        paintPrimitives(cardCtx, group.primitives, { backdrop: true });
        cardCtx.restore();
      }
      if (hasActiveArrow(effects, elapsedMs)) paintArrows(cardCtx, effects, elapsedMs);
      if (hasActiveStamp(effects, elapsedMs)) paintStamps(cardCtx, effects, elapsedMs);
      if (hasActiveLaser(effects, elapsedMs)) paintLasers(cardCtx, effects, elapsedMs);
    }
  } else if (scene && scene.kind === 'diagram') {
    frameImg.style.display = 'none';
    cardCanvas.style.display = 'none';
    cursorWrap.style.display = 'none';
    diagramContainer.style.display = 'flex';
    diagramContainer.style.background = scene.theme === 'dark' ? '#121212' : '#ffffff';
    const svgUrl = assetUrl(scene.svg);
    if (activeDiagramSvg !== svgUrl) {
      activeDiagramSvg = svgUrl;
      const mountSvg = markup => {
        const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
        const svg = doc.documentElement;
        if (svg && svg.tagName.toLowerCase() === 'svg') {
          const adopted = document.importNode(svg, true);
          diagramContainer.replaceChildren(adopted);
        }
      };
      const cached = diagramSvgCache.get(svgUrl);
      if (cached) {
        mountSvg(cached);
      } else {
        diagramContainer.replaceChildren();
        fetch(svgUrl).then(res => res.ok ? res.text() : '').then(markup => {
          if (!markup) return;
          diagramSvgCache.set(svgUrl, markup);
          if (activeDiagramSvg === svgUrl) mountSvg(markup);
        }).catch(() => {});
      }
    }
    const w = bundle.viewport.width;
    const h = bundle.viewport.height;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    const geometry = scene.annotation_geometry || [];
    const effects = flowEffectsAt({ viewport: bundle.viewport, annotation_geometry: geometry }, scene.id, elapsedMs);
    const view = activeViewTransform(effects, elapsedMs);
    if (view) {
      const { content: c, source: s, scale } = view;
      zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
    } else {
      zoomLayer.style.transform = '';
    }
    if (effects.length) {
      if (hasActiveSpotlight(effects, elapsedMs)) paintSpotlightMask(ctx, effects, elapsedMs);
      for (const group of groupEffectsByBlend(effects, elapsedMs)) {
        ctx.save();
        ctx.globalCompositeOperation = group.blend === 'darken' ? 'darken' : 'source-over';
        paintPrimitives(ctx, group.primitives, { backdrop: false });
        ctx.restore();
      }
      if (hasActiveArrow(effects, elapsedMs)) paintArrows(ctx, effects, elapsedMs);
      if (hasActiveStamp(effects, elapsedMs)) paintStamps(ctx, effects, elapsedMs);
      if (hasActiveLaser(effects, elapsedMs)) paintLasers(ctx, effects, elapsedMs);
    }
  } else if (scene && scene.kind === 'webapp-keyframes') {
    frameImg.style.display = 'block';
    cardCanvas.style.display = 'none';
    diagramContainer.style.display = 'none';
    const manifest = flowManifests.get(scene.manifest);
    if (manifest) {
      const frame = activeKeyframeAt(manifest, elapsedMs);
      if (frame) {
        const src = assetUrl(frame.src);
        if (frameImg.src !== src) frameImg.src = src;
      }
      const w = manifest.viewport.width;
      const h = manifest.viewport.height;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      const effects = flowEffectsAt(manifest, scene.id, elapsedMs);
      const view = activeViewTransform(effects, elapsedMs);
      if (view) {
        const { content: c, source: s, scale } = view;
        zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
      } else {
        zoomLayer.style.transform = '';
      }
      if (effects.length) {
        if (hasActiveSpotlight(effects, elapsedMs)) paintSpotlightMask(ctx, effects, elapsedMs);
        for (const group of groupEffectsByBlend(effects, elapsedMs)) {
          ctx.save();
          ctx.globalCompositeOperation = group.blend === 'darken' ? 'darken' : 'source-over';
          paintPrimitives(ctx, group.primitives, { backdrop: false });
          ctx.restore();
        }
        if (hasActiveArrow(effects, elapsedMs)) paintArrows(ctx, effects, elapsedMs);
        if (hasActiveStamp(effects, elapsedMs)) paintStamps(ctx, effects, elapsedMs);
        if (hasActiveLaser(effects, elapsedMs)) paintLasers(ctx, effects, elapsedMs);
      }
      const cursor = cursorStateAt(manifest, elapsedMs);
      if (cursor) {
        cursorWrap.style.display = 'block';
        cursorWrap.style.left = \`\${cursor.x * 100}%\`;
        cursorWrap.style.top = \`\${cursor.y * 100}%\`;
        cursorPath.setAttribute('fill', manifest.cursor_color || '#785cbe');
        if (cursor.rippleProgress > 0) {
          cursorRipple.style.display = 'block';
          cursorRipple.style.borderColor = manifest.cursor_color || '#785cbe';
          cursorRipple.style.transform = \`translate(-50%, -50%) scale(\${0.4 + cursor.rippleProgress * 1.8})\`;
          cursorRipple.style.opacity = String(Math.max(0, 1 - cursor.rippleProgress));
        } else {
          cursorRipple.style.display = 'none';
        }
      } else {
        cursorWrap.style.display = 'none';
      }
    }
  }
  postState(false);
}

function tick(now) {
  if (status !== 'playing') return;
  const delta = Math.max(0, now - lastTick) * playbackRate;
  lastTick = now;
  elapsedMs = Math.min(bundle.duration_ms, elapsedMs + delta);
  if (elapsedMs >= bundle.duration_ms) {
    status = 'ended';
    syncAudio(false);
    render();
    postState(true);
    return;
  }
  syncAudio(true);
  render();
  rafId = requestAnimationFrame(tick);
}

function play() {
  if (!bundle) return;
  if (status === 'ended' || elapsedMs >= bundle.duration_ms) elapsedMs = 0;
  status = 'playing';
  lastTick = performance.now();
  syncAudio(true);
  render();
  postState(true);
  cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(tick);
}

function pause() {
  if (status !== 'playing') return;
  status = 'paused';
  cancelAnimationFrame(rafId);
  syncAudio(false);
  render();
  postState(true);
}

function seek(ms) {
  if (!bundle) return;
  elapsedMs = Math.max(0, Math.min(bundle.duration_ms, Number(ms) || 0));
  if (status === 'ended' && elapsedMs < bundle.duration_ms) status = 'paused';
  syncAudio(status === 'playing');
  render();
  if (transcriptOpen) renderTranscript();
  postState(true);
}

function restart() {
  seek(0);
  play();
}

playBtn.addEventListener('click', () => (status === 'playing' ? pause() : play()));
restartBtn.addEventListener('click', restart);
scrubber.addEventListener('input', () => seek(Number(scrubber.value)));
sceneSelect.addEventListener('change', () => {
  const target = bundle?.scenes?.find(s => s.id === sceneSelect.value);
  if (target) seek(target.start_ms);
});
rateSelect.addEventListener('change', () => {
  playbackRate = Number(rateSelect.value) || 1;
  syncAudio(status === 'playing');
  postState(true);
});
ccBtn.addEventListener('click', () => { captionsOn = !captionsOn; render(); });
trBtn.addEventListener('click', () => { transcriptOpen = !transcriptOpen; if (transcriptOpen) renderTranscript(); render(); });
trClose.addEventListener('click', () => { transcriptOpen = false; render(); });
trSearch.addEventListener('input', renderTranscript);
muteBtn.addEventListener('click', () => { muted = !muted; syncAudio(status === 'playing'); render(); postState(true); });

window.addEventListener('message', event => {
  const data = event.data;
  if (!data || typeof data !== 'object' || data.type !== 'slidevideo-embed-command') return;
  if (data.action === 'play') play();
  else if (data.action === 'pause') pause();
  else if (data.action === 'restart') restart();
  else if (data.action === 'seek') seek(data.ms);
  else if (data.action === 'setRate' && applyPlaybackRate(data.rate)) {
    syncAudio(status === 'playing');
    postState(true);
  } else if (data.action === 'setMuted') {
    muted = Boolean(data.muted);
    syncAudio(status === 'playing');
    render();
    postState(true);
  }
});

async function init() {
  try {
    const res = await fetch(bundleUrl.toString());
    if (!res.ok) throw new Error(\`Failed to load bundle.json (\${res.status})\`);
    bundle = await res.json();
    scrubber.max = String(Math.max(1, bundle.duration_ms));
    sceneSelect.innerHTML = '';
    ticksEl.innerHTML = '';
    for (const scene of bundle.scenes) {
      const opt = document.createElement('option');
      opt.value = scene.id;
      opt.textContent = \`\${scene.title || scene.id} (\${formatTime(scene.start_ms)})\`;
      sceneSelect.appendChild(opt);
      const tickEl = document.createElement('span');
      tickEl.className = 'sv-tick';
      tickEl.style.left = \`\${(scene.start_ms / Math.max(1, bundle.duration_ms)) * 100}%\`;
      ticksEl.appendChild(tickEl);
    }
    if (bundle.scenes.length <= 1) sceneSelect.style.display = 'none';
    if (!bundle.captions?.cues?.length) {
      ccBtn.style.display = 'none';
      trBtn.style.display = 'none';
    }
    if (bundle.fonts) {
      const fontRes = await fetch(assetUrl(bundle.fonts));
      if (fontRes.ok) {
        const specs = await fontRes.json();
        const fontBase = new URL('./', assetUrl(bundle.fonts)).toString();
        for (const spec of specs) {
          for (const file of spec.files) {
            const descriptors = { weight: '400 800', style: file.style || 'normal' };
            if (file.unicodeRange) descriptors.unicodeRange = file.unicodeRange;
            const face = new FontFace(spec.family, \`url(\${new URL(file.file, fontBase).toString()})\`, descriptors);
            document.fonts.add(await face.load());
          }
        }
      }
    }
    if (bundle.branding?.logo) {
      const logoImg = new Image();
      logoImg.src = assetUrl(bundle.branding.logo);
      await logoImg.decode().catch(() => {});
      if (logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) brandingLogo = logoImg;
    }
    const preloadedFrames = new Set();
    const framePreloads = [];
    for (const scene of bundle.scenes) {
      if (scene.kind === 'webapp-keyframes' && !flowManifests.has(scene.manifest)) {
        const mRes = await fetch(assetUrl(scene.manifest));
        if (!mRes.ok) throw new Error(\`Failed to load flow manifest \${scene.manifest}\`);
        const manifest = await mRes.json();
        flowManifests.set(scene.manifest, manifest);
        for (const frame of manifest.frames ?? []) {
          if (preloadedFrames.has(frame.src)) continue;
          preloadedFrames.add(frame.src);
          const src = assetUrl(frame.src);
          framePreloads.push(new Promise((resolveImg, rejectImg) => {
            const img = new Image();
            img.onload = () => {
              if (typeof img.decode === 'function') img.decode().catch(() => {}).finally(resolveImg);
              else resolveImg();
            };
            img.onerror = () => rejectImg(new Error(\`Keyframe image unavailable: \${frame.src}\`));
            img.src = src;
          }));
        }
      }
    }
    await Promise.all(framePreloads);
    const uniqueAudioSrcs = [...new Set((bundle.audio ?? []).map(cue => cue.src))];
    await Promise.all(uniqueAudioSrcs.map(async src => {
      const res = await fetch(assetUrl(src));
      if (!res.ok) throw new Error(\`Narration audio unavailable: \${src}\`);
      const blobUrl = URL.createObjectURL(await res.blob());
      const audio = new Audio(blobUrl);
      audio.preload = 'auto';
      audioElements.set(src, audio);
    }));
    const overlayPreloads = [];
    for (const overlay of bundle.overlays ?? []) {
      const img = document.createElement('img');
      img.alt = '';
      img.className = 'sv-overlay-item';
      img.style.left = \`\${overlay.box.x * 100}%\`;
      img.style.top = \`\${overlay.box.y * 100}%\`;
      img.style.width = \`\${overlay.box.width * 100}%\`;
      img.style.height = \`\${overlay.box.height * 100}%\`;
      img.style.display = 'none';
      overlaysLayer.appendChild(img);
      overlayNodes.set(overlay.id, img);
      overlayPreloads.push(new Promise((resolveImg, rejectImg) => {
        img.onload = () => {
          if (typeof img.decode === 'function') img.decode().catch(() => {}).finally(resolveImg);
          else resolveImg();
        };
        img.onerror = () => rejectImg(new Error(\`Overlay image unavailable: \${overlay.src}\`));
        img.src = assetUrl(overlay.src);
      }));
    }
    await Promise.all(overlayPreloads);
    const startParam = params.get('t');
    if (startParam && Number.isFinite(Number(startParam))) {
      elapsedMs = Math.max(0, Math.min(bundle.duration_ms, Number(startParam) * 1000));
    }
    status = 'ready';
    renderTranscript();
    render();
    postState(true);
    if (params.get('autoplay') === '1' || params.get('autoplay') === 'true') {
      play();
    }
  } catch (error) {
    status = 'error';
    banner.textContent = error instanceof Error ? error.message : String(error);
    banner.style.display = 'block';
    postState(true);
  }
}

void init();
`;
}
