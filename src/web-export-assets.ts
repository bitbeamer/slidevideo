import type { Viewport } from './contracts.js';
import { loadingSplashUri } from './preview/view.js';

export type WebExportEmbedSnippets = {
  iframe: string;
  web_component: string;
};

export function resolveScopedBundleUrl(rel: string, base: string): string {
  if (typeof rel !== 'string') throw new Error('Invalid bundle asset path');
  const cleaned = rel.replace(/[\u0000-\u0020]+/g, '');
  if (!cleaned) throw new Error('Empty bundle asset path');
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleaned) || cleaned.startsWith('//') || cleaned.startsWith('\\\\')) {
    throw new Error(`Disallowed absolute or scheme-prefixed bundle path: ${rel}`);
  }
  const trimmed = rel.trim();
  const baseObj = new URL(base);
  const resolved = new URL(trimmed.replace(/^\/+/, ''), baseObj);
  if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
    throw new Error(`Disallowed bundle asset protocol: ${resolved.protocol}`);
  }
  if (resolved.origin !== baseObj.origin) {
    throw new Error(`Disallowed cross-origin bundle asset path: ${rel}`);
  }
  const basePrefix = baseObj.pathname.endsWith('/') ? baseObj.pathname : `${baseObj.pathname}/`;
  if (!resolved.pathname.startsWith(basePrefix)) {
    throw new Error(`Bundle asset path escapes bundle root: ${rel}`);
  }
  return resolved.toString();
}

// A media element already accounts for playback speed and output latency.
// Advancing by the animation clock during speech can skip words on slow devices.
export function narrationTime(
  elapsedMs: number, cue: { start_ms: number; end_ms: number },
  audio: Pick<HTMLAudioElement, 'currentTime' | 'ended' | 'seeking'>,
): number {
  if (audio.seeking) return elapsedMs;
  if (audio.ended) return cue.end_ms;
  return Math.max(elapsedMs, Math.min(cue.end_ms, cue.start_ms + audio.currentTime * 1000));
}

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
    'scene',
    'rate',
    'captions',
    'transcript',
    'panel',
    'tab',
  ];

  #iframe = null;
  #targetOrigin = '*';
  #readyDispatched = false;
  #lastStatus = '';
  #state = null;
  #onMessage = event => {
    if (!this.#iframe || event.source !== this.#iframe.contentWindow) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'slidevideo-embed-event' && typeof data.event === 'string') {
      if (data.event === 'chapter' || data.event === 'copy' || data.event === 'link') {
        this.dispatchEvent(new CustomEvent(\`slidevideo:\${data.event}\`, { detail: data.detail ?? {}, bubbles: true, composed: true }));
      }
      return;
    }
    if (data.type !== 'slidevideo-embed-state') return;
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
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(\`Unsupported SlideVideo embed protocol: \${url.protocol}\`);
    }
    if (!url.searchParams.has('embed')) url.searchParams.set('embed', '1');
    if (this.hasAttribute('autoplay') && this.getAttribute('autoplay') !== 'false') {
      url.searchParams.set('autoplay', '1');
    }
    if (this.hasAttribute('muted') && this.getAttribute('muted') !== 'false') {
      url.searchParams.set('muted', '1');
    }
    const start = this.getAttribute('start');
    if (start && start.trim()) url.searchParams.set('t', start.trim());
    const scene = this.getAttribute('scene');
    if (scene && scene.trim()) url.searchParams.set('scene', scene.trim());
    const rate = this.getAttribute('rate');
    if (rate && rate.trim()) url.searchParams.set('rate', rate.trim());
    const captions = this.getAttribute('captions');
    if (captions === 'off' || captions === '0' || captions === 'false') {
      url.searchParams.set('captions', '0');
    } else if (captions === 'on' || captions === '1' || captions === 'true') {
      url.searchParams.set('captions', '1');
    }
    const panel = this.getAttribute('panel');
    if (panel === 'open' || panel === '1' || panel === 'true') {
      url.searchParams.set('panel', '1');
    } else if (panel === 'closed' || panel === '0' || panel === 'false') {
      url.searchParams.set('panel', '0');
    }
    const tab = this.getAttribute('tab');
    if (tab && tab.trim()) url.searchParams.set('tab', tab.trim());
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
    let url;
    try {
      url = this.#buildFrameUrl();
    } catch {
      return;
    }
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

export type WebPlayerHtmlOptions = {
  offline?: boolean;
};

export function buildFlowWebPlayerHtml(title: string, viewport: Viewport, options?: WebPlayerHtmlOptions): string {
  const escapedTitle = title
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
  const ratio = `${viewport.width} / ${viewport.height}`;
  const loaderScript = options?.offline
    ? `<script type="module" src="./player.js"></script>`
    : `<script type="module">
const mode = new URLSearchParams(location.search).get('player');
const isLocalHost = location.hostname === '127.0.0.1' || location.hostname === 'localhost' || location.hostname === '[::1]';
if (mode === 'local' || (isLocalHost && mode !== 'live')) {
  await import('./player.js');
} else {
  await import('https://slidevideo.dev/player/v1/player.js').catch(() => import('./player.js'));
}
</script>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapedTitle}</title>
<style>
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0f19; color: #f8fafc; color-scheme: dark; }
#slidevideo-root { width: 100%; height: 100%; display: grid; grid-template-rows: minmax(0, 1fr) auto; }
</style>
</head>
<body>
<div id="slidevideo-root" data-aspect="${ratio}"></div>
${loaderScript}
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
  geometryRequests,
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
import { extractNormalizedText, measureHtmlDeckRequests } from './runtime/browser-stage.js';
import {
  activeChapterAt,
  createCompanionPanel,
  createSegmentedScrubber,
} from './runtime/companion-ui.js';

function mountPlayerShell() {
  let root = document.getElementById('slidevideo-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'slidevideo-root';
    document.body.replaceChildren(root);
  }
  const initialRatio = (root.getAttribute('data-aspect') || '1920 / 1080').trim();
  if (!document.getElementById('sv-player-styles')) {
    const style = document.createElement('style');
    style.id = 'sv-player-styles';
    style.textContent = \`:root { color-scheme: dark; font: 14px/1.4 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #f8fafc; background: #0b0f19; --svc-accent: #60a5fa; --sv-stage-ratio: \${initialRatio}; }
* { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0f19; }
#slidevideo-root { width: 100%; height: 100%; display: grid; grid-template-rows: minmax(0, 1fr) auto; }
#workspace { display: grid; grid-template-columns: minmax(0, 1fr); min-height: 0; min-width: 0; overflow: hidden; }
#workspace.panel-open { grid-template-columns: minmax(0, 1fr) 380px; }
#stage-wrap { position: relative; display: grid; place-items: center; min-height: 0; min-width: 0; background: #0b0f19; overflow: hidden; container-type: size; }
#stage { position: relative; width: min(100cqi, calc(100cqb * (var(--sv-stage-ratio)))); max-height: 100cqb; aspect-ratio: var(--sv-stage-ratio); overflow: hidden; background: #0b0f19; }
#stage[data-loading="true"]::after { content: ""; position: absolute; inset: 0; background: url("${loadingSplashUri}") center / min(360px, 72%) no-repeat, radial-gradient(circle at 50% 45%, #16212c 0%, #090b0d 72%); z-index: 20; pointer-events: none; }
#stage:fullscreen, #stage:-webkit-full-screen { width: min(100vw, calc(100vh * (var(--sv-stage-ratio)))); height: min(100vh, calc(100vw / (var(--sv-stage-ratio)))); max-height: 100vh; margin: auto; }
#stage-content { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: hidden; }
#zoom-layer { position: relative; width: 100%; height: 100%; transform-origin: 0 0; }
#frame-img { display: block; width: 100%; height: 100%; object-fit: contain; user-select: none; }
#media-video { display: none; position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #000; }
#deck-frame { display: none; position: absolute; inset: 0; width: 100%; height: 100%; border: 0; pointer-events: none; background: #000; }
#card-canvas { display: none; position: absolute; inset: 0; width: 100%; height: 100%; }
#hero-play { position: absolute; inset: 0; z-index: 10; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 14px; border: 0; background: radial-gradient(circle at center, rgba(15, 23, 42, 0.62) 0%, rgba(15, 23, 42, 0.28) 70%); color: #f8fafc; cursor: pointer; padding: 24px; transition: background 0.16s ease; }
#hero-play:hover { background: radial-gradient(circle at center, rgba(15, 23, 42, 0.72) 0%, rgba(15, 23, 42, 0.35) 70%); }
#hero-play .hero-circle { width: 72px; height: 72px; border-radius: 50%; display: grid; place-items: center; background: #2563eb; color: #ffffff; font-size: 28px; padding-left: 4px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45); transition: transform 0.14s ease; }
#hero-play:hover .hero-circle { transform: scale(1.06); }
#hero-play .hero-meta { display: flex; flex-direction: column; align-items: center; gap: 4px; text-shadow: 0 2px 10px rgba(0, 0, 0, 0.65); }
#hero-title { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
#hero-dur { font-size: 12px; font-weight: 600; color: #cbd5e1; background: rgba(15, 23, 42, 0.78); padding: 2px 10px; border-radius: 999px; border: 1px solid rgba(148, 163, 184, 0.25); }
#diagram-container { display: none; position: absolute; inset: 0; box-sizing: border-box; align-items: center; justify-content: center; }
#diagram-container svg, #diagram-container img { object-fit: contain; width: 100%; height: 100%; display: block; }
#overlay-spotlight-canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
#overlay-blend-layers { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
#overlay-blend-layers canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
#overlay-canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
#cursor-wrap { position: absolute; pointer-events: none; z-index: 3; display: none; }
#cursor-ripple { position: absolute; left: 0; top: 0; width: 32px; height: 32px; border-radius: 999px; border: 3px solid #785cbe; pointer-events: none; display: none; }
#cursor-svg { display: block; transform: translate(-3px, -2px); filter: drop-shadow(0 2px 4px rgba(0,0,0,0.35)); }
#branding-canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 4; }
#overlays-layer { position: absolute; inset: 0; pointer-events: none; z-index: 5; }
.sv-overlay-item { position: absolute; object-fit: contain; pointer-events: none; }
#banner { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); max-width: min(720px, calc(100% - 32px)); padding: 8px 14px; border-radius: 8px; background: rgba(127, 29, 29, 0.94); border: 1px solid rgba(252, 165, 165, 0.45); color: #fef2f2; font-size: 13px; display: none; z-index: 12; }
#banner { width: max-content; overflow-wrap: anywhere; max-height: calc(100% - 28px); overflow: auto; }
#banner a { color: inherit; }
#banner input { width: 100%; margin-top: 8px; padding: 6px; font: 12px monospace; }
#captions { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); max-width: min(820px, calc(100% - 32px)); padding: 6px 14px; border-radius: 8px; background: rgba(15, 23, 42, 0.88); color: #f8fafc; font-size: 15px; line-height: 1.4; text-align: center; pointer-events: none; display: none; z-index: 11; }
#companion-host { display: none; min-height: 0; min-width: 0; border-left: 1px solid rgba(148, 163, 184, 0.22); overflow: hidden; }
#workspace.panel-open #companion-host { display: block; }
#footer { background: rgba(15, 23, 42, 0.96); border-top: 1px solid rgba(148, 163, 184, 0.22); padding: 8px 14px 10px; display: flex; flex-direction: column; gap: 6px; z-index: 15; }
#bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sv-btn, .sv-select { border: 1px solid rgba(148, 163, 184, 0.28); border-radius: 7px; background: rgba(30, 41, 59, 0.9); color: #f8fafc; font: inherit; font-size: 12px; font-weight: 600; padding: 5px 9px; cursor: pointer; text-decoration: none; }
.sv-btn:hover:not(:disabled), .sv-select:hover { background: rgba(51, 65, 85, 0.95); }
.sv-btn:disabled { opacity: 0.42; cursor: default; }
.sv-btn-primary { background: #2563eb; border-color: #3b82f6; min-width: 34px; }
.sv-btn-on { background: rgba(37, 99, 235, 0.35); border-color: #60a5fa; }
.sv-source-pill { color: #93c5fd; border-color: rgba(96, 165, 250, 0.38); font-weight: 500; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#chapter-pill { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
#time-label { font-size: 12px; font-variant-numeric: tabular-nums; color: #cbd5e1; white-space: nowrap; }
.sv-spacer { flex: 1; min-width: 8px; }
@media (max-width: 960px) {
  #workspace.panel-open { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(200px, 48vh) minmax(0, 1fr); }
  #companion-host { border-left: 0; border-top: 1px solid rgba(148, 163, 184, 0.22); }
}\`;
    document.head.appendChild(style);
  }
  if (!document.getElementById('stage')) {
    root.innerHTML = \`<div id="workspace">
  <div id="stage-wrap">
    <div id="stage" data-loading="true">
      <div id="stage-content">
        <div id="zoom-layer">
          <img id="frame-img" alt="">
          <video id="media-video" playsinline preload="metadata"></video>
          <iframe id="deck-frame" tabindex="-1" title="Presentation slides" sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer"></iframe>
          <canvas id="card-canvas"></canvas>
          <div id="diagram-container"></div>
          <canvas id="overlay-spotlight-canvas"></canvas>
          <div id="overlay-blend-layers"></div>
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
      <button id="hero-play" type="button" aria-label="Play presentation"><span class="hero-circle" aria-hidden="true">▶</span><span class="hero-meta"><strong id="hero-title"></strong><span id="hero-dur"></span></span></button>
    </div>
    <div id="banner" role="status"></div>
    <div id="captions" role="region" aria-live="polite" aria-label="Captions"></div>
  </div>
  <div id="companion-host"></div>
</div>
<footer id="footer">
  <div id="timeline-host"></div>
  <div id="bar" role="region" aria-label="SlideVideo playback controls">
    <button id="play-btn" type="button" class="sv-btn sv-btn-primary" aria-label="Play">▶</button>
    <button id="restart-btn" type="button" class="sv-btn" aria-label="Restart" title="Restart">↺</button>
    <button id="prev-ch-btn" type="button" class="sv-btn" aria-label="Previous chapter" title="Previous chapter ([)">⏮</button>
    <button id="chapter-pill" type="button" class="sv-btn" title="Open chapters">Chapters</button>
    <button id="next-ch-btn" type="button" class="sv-btn" aria-label="Next chapter" title="Next chapter (])">⏭</button>
    <span id="time-label">0:00 / 0:00</span>
    <a id="source-pill" class="sv-btn sv-source-pill" target="_blank" rel="noopener noreferrer" hidden></a>
    <span class="sv-spacer"></span>
    <select id="rate-select" class="sv-select" aria-label="Playback speed">
      <option value="0.75">0.75×</option>
      <option value="1" selected>1×</option>
      <option value="1.25">1.25×</option>
      <option value="1.5">1.5×</option>
      <option value="2">2×</option>
    </select>
    <button id="cc-btn" type="button" class="sv-btn sv-btn-on" aria-pressed="true" title="Toggle captions">CC</button>
    <button id="tr-btn" type="button" class="sv-btn" aria-pressed="false" title="Toggle companion panel (T)">Companion</button>
    <button id="mute-btn" type="button" class="sv-btn" aria-label="Mute" title="Mute (M)">🔊</button>
    <button id="share-btn" type="button" class="sv-btn" aria-label="Copy timestamped link" title="Copy timestamped link">🔗</button>
    <button id="fs-stage-btn" type="button" class="sv-btn" aria-label="Slides-only fullscreen" aria-pressed="false" title="Slides-only fullscreen (S)">⛶ Slides</button>
    <button id="fs-btn" type="button" class="sv-btn" aria-label="Fullscreen player and companion" aria-pressed="false" title="Fullscreen player &amp; companion (F)">⛶ Full</button>
  </div>
</footer>\`;
  }
}

mountPlayerShell();

const params = new URLSearchParams(location.search);
function resolveBundleEndpoints(rawTargetUrl) {
  if (!rawTargetUrl || !rawTargetUrl.trim()) {
    const bUrl = new URL('./slidevideo/bundle.json', location.href);
    return {
      rootBase: new URL('./', location.href).toString(),
      bundleUrl: bUrl,
      bundleBase: new URL('./', bUrl).toString(),
      externalHost: '',
    };
  }
  let parsed;
  try {
    parsed = new URL(rawTargetUrl.trim());
  } catch {
    throw new Error('Invalid bundle URL');
  }
  if (parsed.username || parsed.password) throw new Error('Use a public bundle URL without credentials.');
  const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('External bundle URLs must use https:// (or http://localhost for local development).');
  }
  let bUrl;
  let rBase;
  if (/\\/bundle\\.json$/i.test(parsed.pathname)) {
    bUrl = parsed;
    const bDir = new URL('./', parsed);
    rBase = /\\/slidevideo\\/$/i.test(bDir.pathname) ? new URL('../', bDir).toString() : bDir.toString();
  } else {
    const clean = new URL(parsed.toString());
    clean.search = '';
    clean.hash = '';
    if (/\\/index\\.html?$/i.test(clean.pathname)) {
      rBase = new URL('./', clean).toString();
    } else {
      if (!clean.pathname.endsWith('/')) clean.pathname += '/';
      rBase = clean.toString();
    }
    bUrl = new URL('slidevideo/bundle.json', rBase);
  }
  const externalHost = bUrl.origin !== location.origin ? bUrl.host : '';
  return {
    rootBase: rBase,
    bundleUrl: bUrl,
    bundleBase: new URL('./', bUrl).toString(),
    externalHost,
  };
}

let endpointError = '';
let rootBase = new URL('./', location.href).toString();
let bundleUrl = new URL('./slidevideo/bundle.json', location.href);
let bundleBase = new URL('./', bundleUrl).toString();
let externalHost = '';
try {
  const resolved = resolveBundleEndpoints(params.get('url'));
  rootBase = resolved.rootBase;
  bundleUrl = resolved.bundleUrl;
  bundleBase = resolved.bundleBase;
  externalHost = resolved.externalHost;
} catch (err) {
  endpointError = err instanceof Error ? err.message : String(err);
}

const stageEl = document.getElementById('stage');
const stageContent = document.getElementById('stage-content');
const frameImg = document.getElementById('frame-img');
const mediaVideo = document.getElementById('media-video');
const deckFrame = document.getElementById('deck-frame');
const heroPlayBtn = document.getElementById('hero-play');
const heroTitleEl = document.getElementById('hero-title');
const heroDurEl = document.getElementById('hero-dur');
const shareBtn = document.getElementById('share-btn');
const sourcePill = document.getElementById('source-pill');
const cardCanvas = document.getElementById('card-canvas');
if (externalHost && sourcePill) {
  sourcePill.textContent = \`Source: \${externalHost}\`;
  sourcePill.href = rootBase;
  sourcePill.title = \`External bundle loaded from \${rootBase}\`;
  sourcePill.hidden = false;
}
let activeMediaSrc = '';
let pendingMediaSeekSec = null;
let bufferingMedia = false;
let mediaLoadFailed = false;
let mediaAudioCtx = null;
let mediaGainNode = null;
let activeDeckSrc = '';
let lastDeckStepKey = '';
let pendingDeckSeek = false;
let deckFrameLoaded = false;
let hasInteracted = false;
const audioPromises = new Map();
const prefetchedFrames = new Set();
let lastPrefetchSceneId = '';

function resumeFromMediaBuffer() {
  if (bufferingMedia && (mediaLoadFailed || (mediaVideo.readyState >= 3 && !mediaVideo.seeking))) {
    bufferingMedia = false;
    lastTick = performance.now();
    if (status === 'playing') syncAudio(true);
  }
  if (bundle) render();
}

mediaVideo.addEventListener('loadedmetadata', () => {
  if (pendingMediaSeekSec !== null && mediaVideo.readyState >= 1) {
    mediaVideo.currentTime = pendingMediaSeekSec;
    pendingMediaSeekSec = null;
  }
  resumeFromMediaBuffer();
});
mediaVideo.addEventListener('loadeddata', resumeFromMediaBuffer);
mediaVideo.addEventListener('canplay', resumeFromMediaBuffer);
mediaVideo.addEventListener('playing', resumeFromMediaBuffer);
mediaVideo.addEventListener('seeked', resumeFromMediaBuffer);
mediaVideo.addEventListener('waiting', () => {
  if (status !== 'playing' || mediaLoadFailed || !bundle) return;
  const sc = activeSceneAt(elapsedMs);
  if (sc?.kind !== 'media') return;
  const ps = mediaPlayAt(sc.id, elapsedMs);
  if (ps && !ps.frozen) {
    bufferingMedia = true;
    syncAudio(true);
  }
});
mediaVideo.addEventListener('error', () => {
  mediaLoadFailed = true;
  resumeFromMediaBuffer();
});

function setMediaAudioGain(shouldMute, vol) {
  const targetGain = shouldMute ? 0 : Math.max(0, vol);
  if (targetGain > 1 && !mediaGainNode) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      try {
        mediaAudioCtx = new AudioCtx();
        const source = mediaAudioCtx.createMediaElementSource(mediaVideo);
        mediaGainNode = mediaAudioCtx.createGain();
        source.connect(mediaGainNode);
        mediaGainNode.connect(mediaAudioCtx.destination);
      } catch {
        mediaAudioCtx = null;
        mediaGainNode = null;
      }
    }
  }
  if (mediaGainNode) {
    if (mediaAudioCtx?.state === 'suspended' && !shouldMute) mediaAudioCtx.resume().catch(() => {});
    mediaVideo.muted = shouldMute;
    mediaVideo.volume = 1;
    mediaGainNode.gain.value = targetGain;
  } else {
    mediaVideo.muted = shouldMute;
    mediaVideo.volume = Math.max(0, Math.min(1, targetGain));
  }
}

const remoteDeckGeometryCache = new Map();
const pendingRemoteDeckGeometry = new Set();
let remoteDeckGeometryGeneration = 0;
function invalidateRemoteDeckGeometry() {
  remoteDeckGeometryGeneration += 1;
  remoteDeckGeometryCache.clear();
  pendingRemoteDeckGeometry.clear();
}

function sanitizeSvgElement(svg) {
  const forbiddenTags = 'script, iframe, frame, frameset, object, embed, applet, base, meta, link, form, input, button, select, textarea, audio, video, portal';
  for (const forbidden of Array.from(svg.querySelectorAll(forbiddenTags))) {
    forbidden.remove();
  }
  if (externalHost) {
    // Locally generated diagrams can use HTML labels. Never mount remote HTML in the player.
    for (const node of svg.querySelectorAll('*')) {
      if (node.localName.toLowerCase() === 'foreignobject') node.remove();
    }
  }
  const nodes = [svg, ...Array.from(svg.querySelectorAll('*'))];
  for (const el of nodes) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc') {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === 'href' || name === 'xlink:href' || name === 'src' || name === 'action' || name === 'formaction' || name === 'data' || name === 'poster') {
        const val = attr.value.replace(/[\\u0000-\\u0020]+/g, '').toLowerCase();
        if (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html')) {
          el.removeAttribute(attr.name);
        }
      } else if (name === 'style') {
        if (/expression\\s*\\(|javascript\\s*:|vbscript\\s*:|data\\s*:\\s*text\\/html|@import/i.test(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    }
    if (el.tagName.toLowerCase() === 'style' && el.textContent) {
      if (/expression\\s*\\(|javascript\\s*:|vbscript\\s*:|data\\s*:\\s*text\\/html|@import/i.test(el.textContent)) {
        el.textContent = '';
      }
    }
  }
  return svg;
}

function baseDeckSceneId(sceneId) {
  return typeof sceneId === 'string' && sceneId.includes(' · ') ? sceneId.split(' · ')[0] : sceneId;
}

function measureHtmlDeckGeometry(scene, ms) {
  if (!bundle) return [];
  const win = deckFrame.contentWindow;
  if (!win) return [];
  const st = deckStateAt(ms);
  const rawSceneId = baseDeckSceneId(scene.id);
  const requests = geometryRequests({
    annotations: (bundle.schedule?.annotations ?? []).filter(a => a.scene === rawSceneId),
    camera: (bundle.schedule?.camera ?? []).filter(c => c.scene === rawSceneId),
  });
  if (!requests.length) return [];
  let doc = null;
  try {
    doc = deckFrame.contentDocument;
  } catch {
    doc = null;
  }
  if (!doc) {
    const geomKey = \`\${rawSceneId}:\${st.index}:\${st.click}\`;
    if (!remoteDeckGeometryCache.has(geomKey) && !pendingRemoteDeckGeometry.has(geomKey)) {
      pendingRemoteDeckGeometry.add(geomKey);
      win.postMessage({
        type: 'slidevideo-html-deck-measure',
        requestKey: geomKey,
        generation: remoteDeckGeometryGeneration,
        index: st.index,
        click: st.click,
        viewport: bundle.viewport,
        requests,
      }, new URL(rootBase).origin);
    }
    return remoteDeckGeometryCache.get(geomKey) || [];
  }
  return measureHtmlDeckRequests(doc, scene.adapter, st.index, bundle.viewport, requests);
}

let lastDeckMediaSignature = '';
let lastDeckMediaPostAt = 0;

function deckMediaStatesAt(ms) {
  if (!bundle?.schedule?.actions) return [];
  const standaloneMediaSceneIds = new Set(
    (bundle.scenes ?? []).filter(s => s.kind === 'media').map(s => s.id),
  );
  const byMediaId = new Map();
  for (const item of bundle.schedule.actions) {
    if (item.action.type !== 'play' || standaloneMediaSceneIds.has(item.scene)) continue;
    const mediaId = item.action.media;
    const rate = item.action.rate ?? 1;
    const trimStartMs = item.action.trim_start_ms ?? 0;
    const trimEndMs = item.action.trim_end_ms ?? (trimStartMs + (item.end_ms - item.start_ms) * rate);
    if (ms >= item.start_ms && ms < item.end_ms) {
      const sourceSec = (trimStartMs + (ms - item.start_ms) * rate) / 1000;
      byMediaId.set(mediaId, {
        id: mediaId,
        active: true,
        sourceSec,
        rate: Math.max(0.25, Math.min(4, rate * playbackRate)),
        muted: Boolean(muted || item.action.audio === 'muted'),
        volume: Math.max(0, item.action.volume ?? 1),
      });
    } else if (!byMediaId.has(mediaId) || !byMediaId.get(mediaId).active) {
      if (ms >= item.end_ms) {
        byMediaId.set(mediaId, {
          id: mediaId,
          active: false,
          sourceSec: trimEndMs / 1000,
          rate: 1,
          muted: true,
          volume: 0,
        });
      } else if (!byMediaId.has(mediaId)) {
        byMediaId.set(mediaId, {
          id: mediaId,
          active: false,
          sourceSec: trimStartMs / 1000,
          rate: 1,
          muted: true,
          volume: 0,
        });
      }
    }
  }
  return Array.from(byMediaId.values());
}

function syncHtmlDeckMedia(deckVisible, force = false) {
  if (!deckFrameLoaded || !deckFrame.contentWindow) return;
  const media = deckMediaStatesAt(elapsedMs);
  const playing = Boolean(deckVisible && status === 'playing' && !bufferingAudio && !bufferingMedia);
  const anyActive = media.some(m => m.active);
  const sig = JSON.stringify({
    playing,
    items: media.map(m => ({
      id: m.id,
      active: m.active,
      rate: m.rate,
      muted: m.muted,
      volume: m.volume,
      secBucket: playing && m.active ? 0 : Math.round(m.sourceSec * 20),
    })),
  });
  const now = performance.now();
  if (!force && sig === lastDeckMediaSignature && !(playing && anyActive && now - lastDeckMediaPostAt >= 250)) {
    return;
  }
  lastDeckMediaSignature = sig;
  lastDeckMediaPostAt = now;
  deckFrame.contentWindow.postMessage({ type: 'slidevideo-html-deck-media', playing, media }, new URL(rootBase).origin);
}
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
const spotlightCanvas = document.getElementById('overlay-spotlight-canvas');
const spotlightCtx = spotlightCanvas.getContext('2d');
const blendLayersHost = document.getElementById('overlay-blend-layers');
const blendLayerPool = [];
const canvas = document.getElementById('overlay-canvas');
const ctx = canvas.getContext('2d');
function resetOverlayCanvases(w, h) {
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx.clearRect(0, 0, w, h);
  if (spotlightCanvas.width !== w) spotlightCanvas.width = w;
  if (spotlightCanvas.height !== h) spotlightCanvas.height = h;
  spotlightCtx.clearRect(0, 0, w, h);
  for (const layer of blendLayerPool) {
    layer.canvas.style.display = 'none';
  }
}
function paintOverlayEffects(effects, ms) {
  const w = canvas.width;
  const h = canvas.height;
  if (hasActiveSpotlight(effects, ms)) paintSpotlightMask(spotlightCtx, effects, ms);
  const groups = groupEffectsByBlend(effects, ms);
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    let layer = blendLayerPool[i];
    if (!layer) {
      const layerCanvas = document.createElement('canvas');
      blendLayersHost.appendChild(layerCanvas);
      layer = { canvas: layerCanvas, ctx: layerCanvas.getContext('2d') };
      blendLayerPool.push(layer);
    }
    if (layer.canvas.width !== w) layer.canvas.width = w;
    if (layer.canvas.height !== h) layer.canvas.height = h;
    layer.ctx.clearRect(0, 0, w, h);
    layer.canvas.style.mixBlendMode = group.blend === 'darken' ? 'darken' : 'normal';
    layer.canvas.style.display = 'block';
    layer.ctx.save();
    paintPrimitives(layer.ctx, group.primitives, { backdrop: false });
    layer.ctx.restore();
  }
  if (hasActiveArrow(effects, ms)) paintArrows(ctx, effects, ms);
  if (hasActiveStamp(effects, ms)) paintStamps(ctx, effects, ms);
  if (hasActiveLaser(effects, ms)) paintLasers(ctx, effects, ms);
}
const cursorWrap = document.getElementById('cursor-wrap');
const cursorRipple = document.getElementById('cursor-ripple');
const cursorPath = document.getElementById('cursor-path');
const overlaysLayer = document.getElementById('overlays-layer');
const workspaceEl = document.getElementById('workspace');
const companionHost = document.getElementById('companion-host');
const timelineHost = document.getElementById('timeline-host');
const banner = document.getElementById('banner');
const captionsEl = document.getElementById('captions');
const playBtn = document.getElementById('play-btn');
const restartBtn = document.getElementById('restart-btn');
const prevChBtn = document.getElementById('prev-ch-btn');
const chapterPill = document.getElementById('chapter-pill');
const nextChBtn = document.getElementById('next-ch-btn');
const timeLabel = document.getElementById('time-label');
const rateSelect = document.getElementById('rate-select');
const ccBtn = document.getElementById('cc-btn');
const trBtn = document.getElementById('tr-btn');
const muteBtn = document.getElementById('mute-btn');
const fsStageBtn = document.getElementById('fs-stage-btn');
const fsBtn = document.getElementById('fs-btn');

let bundle = null;
let chapters = [];
let scrubberUi = null;
let companionUi = null;
let lastChapterId = '';
let brandingLogo = undefined;
let lastBrandingScene = undefined;
const flowManifests = new Map();
const audioUrls = new Map();
const narration = new Audio();
let narrationCue = null;
const failedAudio = new Set();
const overlayNodes = new Map();
let status = 'loading';
let bufferingAudio = false;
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
const embedMode = params.get('embed') === '1' || params.get('embed') === 'true' || window.parent !== window;
const panelParam = params.get('panel') ?? params.get('transcript');
let panelOpen = panelParam === '1' || panelParam === 'true' || panelParam === 'open'
  ? true
  : (panelParam === '0' || panelParam === 'false' || panelParam === 'closed' ? false : !embedMode);
const rawTab = (params.get('tab') || '').trim().toLowerCase();
const initialTab = rawTab === 'chapters' || rawTab === 'code' || rawTab === 'links' ? rawTab : 'all';
let rafId = 0;
let lastTick = 0;
let lastPostedMs = -1;
let lastPostedStatus = '';

function formatTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? \`\${h}:\${String(m).padStart(2, '0')}:\${String(s).padStart(2, '0')}\` : \`\${m}:\${String(s).padStart(2, '0')}\`;
}

${resolveScopedBundleUrl.toString()}
${narrationTime.toString()}

function assetUrl(rel) {
  return resolveScopedBundleUrl(rel, bundleBase);
}

function deckSceneUrl(rel) {
  return resolveScopedBundleUrl(rel, rootBase);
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

function syncAudio(playing, seekRequested = false) {
  if (!bundle) return;
  const cue = playing && !bufferingMedia
    ? bundle.audio.find(item => elapsedMs >= item.start_ms && elapsedMs < item.end_ms)
    : null;
  if (!cue || failedAudio.has(cue.src)) {
    bufferingAudio = false;
    if (!narration.paused) narration.pause();
    narrationCue = null;
    return;
  }

  const url = audioUrls.get(cue.src);
  if (!url) {
    bufferingAudio = true;
    if (!narration.paused) narration.pause();
    narrationCue = null;
    ensureAudioCue(cue.src).catch(() => failedAudio.add(cue.src)).then(() => {
      if (status === 'playing') syncAudio(true);
    });
    return;
  }
  if (bufferingAudio) {
    bufferingAudio = false;
    lastTick = performance.now();
  }

  // Reuse the element started by the user's play gesture across chapter changes.
  const changed = narrationCue !== cue;
  narrationCue = cue;
  if (narration.src !== url) narration.src = url;
  if (narration.muted !== muted) narration.muted = muted;
  if (narration.playbackRate !== playbackRate) narration.playbackRate = playbackRate;
  if (!changed && !seekRequested) return;
  const target = (elapsedMs - cue.start_ms) / 1000;
  if (narration.currentTime !== target) narration.currentTime = target;
  if (narration.paused) {
    narration.play().catch(error => {
      if (narrationCue !== cue || error.name === 'AbortError') return;
      narrationCue = null;
      failedAudio.add(cue.src);
    });
  }
}

function ensureAudioCue(src) {
  if (audioUrls.has(src)) return Promise.resolve(audioUrls.get(src));
  let pending = audioPromises.get(src);
  if (!pending) {
    pending = fetch(assetUrl(src))
      .then(res => {
        if (!res.ok) throw new Error(\`Narration audio unavailable: \${src}\`);
        return res.blob();
      })
      .then(blob => {
        const blobUrl = URL.createObjectURL(blob);
        audioUrls.set(src, blobUrl);
        return blobUrl;
      })
      .catch(err => {
        audioPromises.delete(src);
        throw err;
      });
    audioPromises.set(src, pending);
  }
  return pending;
}

function ensureFrameImage(src) {
  if (prefetchedFrames.has(src)) return Promise.resolve();
  prefetchedFrames.add(src);
  return new Promise(resolveImg => {
    const img = new Image();
    img.onload = () => {
      if (typeof img.decode === 'function') img.decode().catch(() => {}).finally(resolveImg);
      else resolveImg();
    };
    img.onerror = () => resolveImg();
    img.src = assetUrl(src);
  });
}

function prefetchAround(ms) {
  if (!bundle?.scenes?.length) return;
  const active = activeSceneAt(ms);
  const activeIdx = active ? bundle.scenes.findIndex(s => s.id === active.id) : 0;
  const startIdx = Math.max(0, activeIdx);
  const endIdx = Math.min(bundle.scenes.length - 1, startIdx + 2);
  const windowStart = bundle.scenes[startIdx].start_ms;
  const windowEnd = bundle.scenes[endIdx].end_ms;
  for (const cue of bundle.audio ?? []) {
    if (cue.end_ms >= windowStart && cue.start_ms <= windowEnd) {
      ensureAudioCue(cue.src).catch(() => {});
    }
  }
  for (let i = startIdx; i <= endIdx; i++) {
    const sc = bundle.scenes[i];
    if (sc.kind === 'webapp-keyframes') {
      const manifest = flowManifests.get(sc.manifest);
      if (manifest) {
        for (const frame of manifest.frames ?? []) {
          if (frame.at_ms >= sc.start_ms && frame.at_ms <= sc.end_ms) {
            void ensureFrameImage(frame.src);
          }
        }
      }
    }
  }
}

function deckStateAt(ms) {
  const slides = bundle?.deck?.slides ?? [];
  const slideIndexById = new Map(slides.map(s => [s.id, s.index]));
  let slideIdx = 1;
  let click = 0;
  let lastVisualStartMs = 0;
  for (const item of bundle?.schedule?.actions ?? []) {
    if (item.start_ms > ms) break;
    if (item.action.type === 'slide') {
      const target = item.action.target;
      slideIdx = slideIndexById.get(target) ?? (Number(target.replace(/^slide-/, '')) || slideIdx);
      click = 0;
      lastVisualStartMs = item.start_ms;
    } else if (item.action.type === 'reveal') {
      click = item.action.click;
      lastVisualStartMs = item.start_ms;
    }
  }
  return { index: slideIdx, click, elapsedSinceVisualMs: Math.max(0, ms - lastVisualStartMs) };
}

function mediaPlayAt(sceneId, ms) {
  let active = null;
  let first = null;
  for (const item of bundle?.schedule?.actions ?? []) {
    if (item.scene !== sceneId || item.action.type !== 'play') continue;
    if (!first) first = item;
    if (ms >= item.start_ms && ms <= item.end_ms) {
      active = item;
      break;
    }
    if (item.start_ms <= ms) active = item;
  }
  const chosen = active ?? first;
  if (!chosen) return null;
  const rate = chosen.action.rate ?? 1;
  const trimStart = chosen.action.trim_start_ms ?? 0;
  const offset = Math.max(0, Math.min(ms, chosen.end_ms) - chosen.start_ms);
  const frozen = ms < chosen.start_ms || ms > chosen.end_ms;
  return {
    sourceSec: (trimStart + offset * rate) / 1000,
    rate,
    audio: chosen.action.audio ?? 'source',
    volume: chosen.action.volume ?? 1,
    frozen,
  };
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

function postEvent(eventName, detail) {
  if (window.parent === window) return;
  window.parent.postMessage({ type: 'slidevideo-embed-event', event: eventName, detail }, '*');
}

let resizeRenderRaf = 0;
function scheduleLayoutRender() {
  if (!bundle) return;
  invalidateRemoteDeckGeometry();
  if (resizeRenderRaf) cancelAnimationFrame(resizeRenderRaf);
  resizeRenderRaf = requestAnimationFrame(() => {
    resizeRenderRaf = 0;
    if (bundle) render();
  });
}
if (typeof ResizeObserver === 'function') {
  new ResizeObserver(scheduleLayoutRender).observe(stageEl);
}
window.addEventListener('resize', scheduleLayoutRender);

function setPanelOpen(next) {
  panelOpen = Boolean(next);
  workspaceEl.classList.toggle('panel-open', panelOpen);
  trBtn.classList.toggle('sv-btn-on', panelOpen);
  trBtn.setAttribute('aria-pressed', String(panelOpen));
  scheduleLayoutRender();
}

function jumpChapter(delta) {
  if (!chapters.length) return;
  const active = activeChapterAt(chapters, elapsedMs) ?? chapters[0];
  const idx = chapters.findIndex(c => c.id === active.id);
  const nextIdx = Math.max(0, Math.min(chapters.length - 1, idx + delta));
  if (nextIdx !== idx) seek(chapters[nextIdx].start_ms);
}

function render() {
  if (!bundle) return;
  timeLabel.textContent = \`\${formatTime(elapsedMs)} / \${formatTime(bundle.duration_ms)}\`;
  scrubberUi?.update(elapsedMs);
  companionUi?.update(elapsedMs, status === 'playing');
  playBtn.textContent = status === 'playing' ? '❚❚' : '▶';
  playBtn.setAttribute('aria-label', status === 'playing' ? 'Pause' : 'Play');
  muteBtn.textContent = muted ? '🔇' : '🔊';
  ccBtn.classList.toggle('sv-btn-on', captionsOn);
  ccBtn.setAttribute('aria-pressed', String(captionsOn));
  trBtn.classList.toggle('sv-btn-on', panelOpen);
  trBtn.setAttribute('aria-pressed', String(panelOpen));

  const scene = activeSceneAt(elapsedMs);
  if (scene && scene.id !== lastPrefetchSceneId) {
    lastPrefetchSceneId = scene.id;
    prefetchAround(elapsedMs);
  }
  const showHero = status === 'ready' && !hasInteracted && elapsedMs === 0;
  if (heroPlayBtn) heroPlayBtn.style.display = showHero ? 'flex' : 'none';
  if (!scene || scene.kind !== 'media') {
    mediaVideo.style.display = 'none';
    if (!mediaVideo.paused) mediaVideo.pause();
    if (bufferingMedia) {
      bufferingMedia = false;
      lastTick = performance.now();
      if (status === 'playing') syncAudio(true);
    }
  }
  if (!scene || scene.kind !== 'html-deck') {
    deckFrame.style.display = 'none';
    syncHtmlDeckMedia(false);
  }
  const activeCh = activeChapterAt(chapters, elapsedMs);
  if (activeCh) {
    const idx = chapters.findIndex(c => c.id === activeCh.id);
    chapterPill.textContent = \`\${String(activeCh.index).padStart(2, '0')}/\${String(chapters.length).padStart(2, '0')} · \${activeCh.title} ▾\`;
    prevChBtn.disabled = idx <= 0;
    nextChBtn.disabled = idx >= chapters.length - 1;
    if (activeCh.id !== lastChapterId) {
      lastChapterId = activeCh.id;
      postEvent('chapter', { sceneId: activeCh.id, index: activeCh.index, title: activeCh.title, startMs: activeCh.start_ms });
    }
  }

  const caption = captionsOn ? activeCaptionAt(elapsedMs) : undefined;
  if (caption) {
    captionsEl.textContent = caption.text;
    captionsEl.style.display = 'block';
  } else {
    captionsEl.style.display = 'none';
  }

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
    resetOverlayCanvases(w, h);
    cardCtx.clearRect(0, 0, w, h);
    paintCard(cardCtx, bundle.viewport, scene.card, bundle.branding, brandingLogo, measureText);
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
  } else if (scene && scene.kind === 'media') {
    frameImg.style.display = 'none';
    cardCanvas.style.display = 'none';
    diagramContainer.style.display = 'none';
    cursorWrap.style.display = 'none';
    mediaVideo.style.display = 'block';
    const mediaUrl = assetUrl(scene.src);
    if (activeMediaSrc !== mediaUrl) {
      activeMediaSrc = mediaUrl;
      mediaLoadFailed = false;
      bufferingMedia = false;
      mediaVideo.src = mediaUrl;
    }
    const playState = mediaPlayAt(scene.id, elapsedMs);
    if (playState) {
      const targetRate = Math.max(0.25, Math.min(4, playState.rate * playbackRate));
      if (Math.abs(mediaVideo.playbackRate - targetRate) > 0.01) mediaVideo.playbackRate = targetRate;
      const shouldMute = muted || playState.audio === 'muted' || playState.frozen;
      setMediaAudioGain(shouldMute, playState.volume);
      if (mediaVideo.readyState >= 1) {
        pendingMediaSeekSec = null;
        if (Math.abs(mediaVideo.currentTime - playState.sourceSec) > (status === 'playing' && !playState.frozen ? 0.3 : 0.06)) {
          mediaVideo.currentTime = playState.sourceSec;
        }
      } else {
        pendingMediaSeekSec = playState.sourceSec;
      }
      const needVideoBuffer = status === 'playing' && !playState.frozen && !mediaLoadFailed && (mediaVideo.readyState < 3 || mediaVideo.seeking);
      if (needVideoBuffer) {
        if (!bufferingMedia) {
          bufferingMedia = true;
          syncAudio(true);
        }
        if (!mediaVideo.paused) mediaVideo.pause();
      } else {
        if (bufferingMedia) {
          bufferingMedia = false;
          lastTick = performance.now();
          if (status === 'playing') syncAudio(true);
        }
        if (status === 'playing' && !bufferingAudio && !playState.frozen) {
          if (mediaVideo.paused) mediaVideo.play().catch(() => {});
        } else if (!mediaVideo.paused) {
          mediaVideo.pause();
        }
      }
    } else {
      bufferingMedia = false;
      if (!mediaVideo.paused) mediaVideo.pause();
    }
    const w = bundle.viewport.width;
    const h = bundle.viewport.height;
    resetOverlayCanvases(w, h);
    const effects = cardEffectsAt(scene.id, elapsedMs);
    const view = activeViewTransform(effects, elapsedMs);
    if (view) {
      const { content: c, source: s, scale } = view;
      zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
    } else {
      zoomLayer.style.transform = '';
    }
    if (effects.length) {
      const needsDarkenBackdrop = effects.some(
        eff => (eff.effect === 'highlight' || eff.effect === 'underline') && eff.appearance?.blend === 'darken',
      );
      let hasBackdrop = false;
      if (needsDarkenBackdrop && mediaVideo.readyState >= 2 && mediaVideo.videoWidth > 0 && mediaVideo.videoHeight > 0) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);
        const fitScale = Math.min(w / mediaVideo.videoWidth, h / mediaVideo.videoHeight);
        const dw = mediaVideo.videoWidth * fitScale;
        const dh = mediaVideo.videoHeight * fitScale;
        ctx.drawImage(mediaVideo, (w - dw) / 2, (h - dh) / 2, dw, dh);
        hasBackdrop = true;
      }
      if (hasActiveSpotlight(effects, elapsedMs)) paintSpotlightMask(ctx, effects, elapsedMs);
      for (const group of groupEffectsByBlend(effects, elapsedMs)) {
        ctx.save();
        ctx.globalCompositeOperation = group.blend === 'darken' ? 'darken' : 'source-over';
        paintPrimitives(ctx, group.primitives, { backdrop: hasBackdrop });
        ctx.restore();
      }
      if (hasActiveArrow(effects, elapsedMs)) paintArrows(ctx, effects, elapsedMs);
      if (hasActiveStamp(effects, elapsedMs)) paintStamps(ctx, effects, elapsedMs);
      if (hasActiveLaser(effects, elapsedMs)) paintLasers(ctx, effects, elapsedMs);
    }
  } else if (scene && scene.kind === 'html-deck') {
    frameImg.style.display = 'none';
    cardCanvas.style.display = 'none';
    diagramContainer.style.display = 'none';
    cursorWrap.style.display = 'none';
    let deckUrl;
    try {
      deckUrl = deckSceneUrl(scene.src);
    } catch (err) {
      deckFrame.style.display = 'none';
      status = 'error';
      cancelAnimationFrame(rafId);
      syncAudio(false);
      banner.textContent = err instanceof Error ? err.message : String(err);
      banner.style.display = 'block';
      postState(true);
      return;
    }
    deckFrame.style.display = 'block';
    if (activeDeckSrc !== deckUrl) {
      activeDeckSrc = deckUrl;
      deckFrameLoaded = false;
      lastDeckStepKey = '';
      pendingDeckSeek = false;
      lastDeckMediaSignature = '';
      invalidateRemoteDeckGeometry();
      deckFrame.onload = () => {
        deckFrameLoaded = true;
        const st = deckStateAt(elapsedMs);
        const isPlaying = Boolean(status === 'playing' && !bufferingAudio && !bufferingMedia);
        lastDeckStepKey = \`\${st.index}:\${st.click}\`;
        pendingDeckSeek = false;
        deckFrame.contentWindow?.postMessage({
          type: 'slidevideo-html-deck-step',
          index: st.index,
          click: st.click,
          seek: elapsedMs > 0,
          elapsedSinceVisualMs: st.elapsedSinceVisualMs,
          playing: isPlaying,
        }, new URL(rootBase).origin);
        syncHtmlDeckMedia(true, true);
        render();
      };
      deckFrame.src = deckUrl;
    } else if (deckFrameLoaded) {
      const st = deckStateAt(elapsedMs);
      const key = \`\${st.index}:\${st.click}\`;
      if (key !== lastDeckStepKey || pendingDeckSeek) {
        const isSeek = pendingDeckSeek;
        const isPlaying = Boolean(status === 'playing' && !bufferingAudio && !bufferingMedia);
        lastDeckStepKey = key;
        pendingDeckSeek = false;
        deckFrame.contentWindow?.postMessage({
          type: 'slidevideo-html-deck-step',
          index: st.index,
          click: st.click,
          seek: isSeek,
          elapsedSinceVisualMs: st.elapsedSinceVisualMs,
          playing: isPlaying,
        }, new URL(rootBase).origin);
      }
      syncHtmlDeckMedia(true);
    }
    const w = bundle.viewport.width;
    const h = bundle.viewport.height;
    const rawSceneId = baseDeckSceneId(scene.id);
    resetOverlayCanvases(w, h);
    const htmlGeometry = deckFrameLoaded ? measureHtmlDeckGeometry(scene, elapsedMs) : [];
    const effects = htmlGeometry.length
      ? flowEffectsAt({ viewport: bundle.viewport, annotation_geometry: htmlGeometry }, rawSceneId, elapsedMs)
      : cardEffectsAt(rawSceneId, elapsedMs);
    const view = activeViewTransform(effects, elapsedMs);
    if (view) {
      const { content: c, source: s, scale } = view;
      zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
    } else {
      zoomLayer.style.transform = '';
    }
    if (effects.length) paintOverlayEffects(effects, elapsedMs);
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
          const adopted = sanitizeSvgElement(document.importNode(svg, true));
          if (externalHost) {
            // An image document also keeps remote SVG styles out of the player UI.
            const image = new Image();
            image.alt = scene.title || 'Diagram';
            image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(adopted));
            diagramContainer.replaceChildren(image);
          } else {
            diagramContainer.replaceChildren(adopted);
          }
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
    resetOverlayCanvases(w, h);
    const geometry = scene.annotation_geometry || [];
    const effects = flowEffectsAt({ viewport: bundle.viewport, annotation_geometry: geometry }, scene.id, elapsedMs);
    const view = activeViewTransform(effects, elapsedMs);
    if (view) {
      const { content: c, source: s, scale } = view;
      zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
    } else {
      zoomLayer.style.transform = '';
    }
    if (effects.length) paintOverlayEffects(effects, elapsedMs);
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
      resetOverlayCanvases(w, h);
      const effects = flowEffectsAt(manifest, scene.id, elapsedMs);
      const view = activeViewTransform(effects, elapsedMs);
      if (view) {
        const { content: c, source: s, scale } = view;
        zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
      } else {
        zoomLayer.style.transform = '';
      }
      if (effects.length) paintOverlayEffects(effects, elapsedMs);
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
  if (bufferingAudio || bufferingMedia) {
    lastTick = now;
    rafId = requestAnimationFrame(tick);
    return;
  }
  const delta = Math.max(0, now - lastTick) * playbackRate;
  lastTick = now;
  if (narrationCue && !narration.error) {
    elapsedMs = narrationTime(elapsedMs, narrationCue, narration);
  } else {
    // Stop at the next cue even when a delayed frame spans its opening syllables.
    const next = bundle.audio.find(cue => cue.start_ms > elapsedMs);
    elapsedMs = Math.min(next?.start_ms ?? bundle.duration_ms, elapsedMs + delta);
  }
  if (elapsedMs >= bundle.duration_ms) {
    status = 'ended';
    bufferingAudio = false;
    bufferingMedia = false;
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
  hasInteracted = true;
  if (status === 'ended' || elapsedMs >= bundle.duration_ms) {
    elapsedMs = 0;
    pendingDeckSeek = true;
  }
  status = 'playing';
  lastTick = performance.now();
  prefetchAround(elapsedMs);
  syncAudio(true);
  render();
  postState(true);
  cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(tick);
}

function pause() {
  if (status !== 'playing') return;
  status = 'paused';
  bufferingMedia = false;
  cancelAnimationFrame(rafId);
  syncAudio(false);
  render();
  postState(true);
}

function seek(ms) {
  if (!bundle) return;
  hasInteracted = true;
  elapsedMs = Math.max(0, Math.min(bundle.duration_ms, Number(ms) || 0));
  pendingDeckSeek = true;
  if (status === 'ended' && elapsedMs < bundle.duration_ms) status = 'paused';
  prefetchAround(elapsedMs);
  lastTick = performance.now();
  syncAudio(status === 'playing', true);
  render();
  postState(true);
}

function restart() {
  seek(0);
  play();
}

playBtn.addEventListener('click', () => (status === 'playing' ? pause() : play()));
restartBtn.addEventListener('click', restart);
prevChBtn.addEventListener('click', () => jumpChapter(-1));
nextChBtn.addEventListener('click', () => jumpChapter(1));
chapterPill.addEventListener('click', () => {
  setPanelOpen(true);
  companionUi?.setTab('chapters');
});
rateSelect.addEventListener('change', () => {
  playbackRate = Number(rateSelect.value) || 1;
  syncAudio(status === 'playing');
  const sc = activeSceneAt(elapsedMs);
  syncHtmlDeckMedia(Boolean(sc && sc.kind === 'html-deck'), true);
  postState(true);
});
ccBtn.addEventListener('click', () => { captionsOn = !captionsOn; render(); });
trBtn.addEventListener('click', () => setPanelOpen(!panelOpen));
muteBtn.addEventListener('click', () => { muted = !muted; syncAudio(status === 'playing'); render(); postState(true); });
const getFsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
const canFs = Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled || document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
function syncFsBtn() {
  const fsEl = getFsEl();
  if (fsBtn) {
    if (!canFs) { fsBtn.hidden = true; }
    else {
      const active = fsEl === document.documentElement;
      fsBtn.classList.toggle('sv-btn-on', active);
      fsBtn.setAttribute('aria-pressed', String(active));
      fsBtn.title = active ? 'Exit fullscreen (F)' : 'Fullscreen player & companion (F)';
    }
  }
  if (fsStageBtn) {
    if (!canFs) { fsStageBtn.hidden = true; }
    else {
      const active = fsEl === stageEl;
      fsStageBtn.classList.toggle('sv-btn-on', active);
      fsStageBtn.setAttribute('aria-pressed', String(active));
      fsStageBtn.title = active ? 'Exit slides-only fullscreen (S)' : 'Slides-only fullscreen (S)';
    }
  }
}
async function toggleFullscreenTarget(targetEl) {
  if (!canFs) return;
  try {
    const current = getFsEl();
    if (current === targetEl) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else document.webkitExitFullscreen?.();
    } else {
      if (current) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else document.webkitExitFullscreen?.();
      }
      if (targetEl.requestFullscreen) await targetEl.requestFullscreen();
      else await targetEl.webkitRequestFullscreen?.();
    }
  } catch {}
  syncFsBtn();
}
syncFsBtn();
fsBtn?.addEventListener('click', () => { void toggleFullscreenTarget(document.documentElement); });
fsStageBtn?.addEventListener('click', () => { void toggleFullscreenTarget(stageEl); });
document.addEventListener('fullscreenchange', syncFsBtn);
document.addEventListener('webkitfullscreenchange', syncFsBtn);
heroPlayBtn?.addEventListener('click', () => play());
shareBtn?.addEventListener('click', async () => {
  const url = new URL(location.href);
  const activeCh = activeChapterAt(chapters, elapsedMs);
  if (activeCh) url.searchParams.set('scene', activeCh.id);
  url.searchParams.set('t', String(Math.floor(elapsedMs / 1000)));
  const text = url.toString();
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    const prev = shareBtn.textContent;
    shareBtn.textContent = '✓';
    setTimeout(() => { shareBtn.textContent = prev || '🔗'; }, 1400);
  } catch {}
});
function applyPlayerShortcut(key, code) {
  if (code === 'Space') { status === 'playing' ? pause() : play(); return true; }
  if (key === 'ArrowLeft') { seek(elapsedMs - 5000); return true; }
  if (key === 'ArrowRight') { seek(elapsedMs + 5000); return true; }
  if (key === 'c' || key === 'C') { captionsOn = !captionsOn; render(); return true; }
  if (key === 'm' || key === 'M') { muted = !muted; syncAudio(status === 'playing'); render(); postState(true); return true; }
  if (key === 'f' || key === 'F') { void toggleFullscreenTarget(document.documentElement); return true; }
  if (key === 's' || key === 'S') { void toggleFullscreenTarget(stageEl); return true; }
  if (key === 't' || key === 'T') { setPanelOpen(!panelOpen); return true; }
  if (key === '[') { jumpChapter(-1); return true; }
  if (key === ']') { jumpChapter(1); return true; }
  if (key === '/') { setPanelOpen(true); companionUi?.focusSearch(); return true; }
  return false;
}
window.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
  if (event.code === 'Space' && target?.closest?.('button, a, summary, [role="button"], [role="tab"]')) return;
  if (applyPlayerShortcut(event.key, event.code)) event.preventDefault();
});

window.addEventListener('message', event => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (event.source === deckFrame.contentWindow && event.origin !== new URL(rootBase).origin) return;
  if (data.type === 'slidevideo-html-deck-key' && event.source === deckFrame.contentWindow) {
    applyPlayerShortcut(typeof data.key === 'string' ? data.key : '', typeof data.code === 'string' ? data.code : '');
    return;
  }
  if (data.type === 'slidevideo-html-deck-step-applied' && event.source === deckFrame.contentWindow) {
    invalidateRemoteDeckGeometry();
    if (bundle) {
      const sc = activeSceneAt(elapsedMs);
      syncHtmlDeckMedia(Boolean(sc && sc.kind === 'html-deck'), true);
      render();
    }
    return;
  }
  if (data.type === 'slidevideo-html-deck-geometry' && event.source === deckFrame.contentWindow) {
    if (typeof data.generation === 'number' && data.generation !== remoteDeckGeometryGeneration) return;
    const reqKey = typeof data.requestKey === 'string' ? data.requestKey : '';
    if (reqKey) {
      pendingRemoteDeckGeometry.delete(reqKey);
      remoteDeckGeometryCache.set(reqKey, Array.isArray(data.geometry) ? data.geometry : []);
      if (bundle) render();
    }
    return;
  }
  if (data.type !== 'slidevideo-embed-command' || event.source !== window.parent) return;
  if (data.action === 'play') play();
  else if (data.action === 'pause') pause();
  else if (data.action === 'restart') restart();
  else if (data.action === 'seek') seek(data.ms);
  else if (data.action === 'setRate' && applyPlaybackRate(data.rate)) {
    syncAudio(status === 'playing');
    const sc = activeSceneAt(elapsedMs);
    syncHtmlDeckMedia(Boolean(sc && sc.kind === 'html-deck'), true);
    postState(true);
  } else if (data.action === 'setMuted') {
    muted = Boolean(data.muted);
    syncAudio(status === 'playing');
    render();
    postState(true);
  }
});

function offerDirectPlayback() {
  const link = document.createElement('a');
  link.href = rootBase;
  link.rel = 'noopener noreferrer';
  link.target = '_blank';
  link.textContent = 'Open on ' + externalHost;
  const command = document.createElement('input');
  command.readOnly = true;
  command.setAttribute('aria-label', 'Local playback command');
  command.value = "npx @slidevideo/cli play '" + rootBase.replaceAll("'", '%27') + "'";
  command.addEventListener('focus', () => command.select());
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy command';
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(command.value);
      copy.textContent = 'Copied';
    } catch {
      command.select();
    }
  };
  banner.append(document.createElement('br'), link, ' or run this command locally.', command, copy);
}

async function init() {
  let remoteFetchFailed = false;
  try {
    if (endpointError) throw new Error(endpointError);
    let res;
    try {
      res = await fetch(bundleUrl.toString());
    } catch {
      remoteFetchFailed = Boolean(externalHost);
      throw new Error(externalHost
        ? 'Could not load the presentation. Check the URL and the host’s CORS settings.'
        : \`Failed to fetch \${bundleUrl}\`);
    }
    if (!res.ok) throw new Error(\`Failed to load bundle.json (\${res.status})\`);
    bundle = await res.json();
    for (const sc of bundle?.scenes ?? []) {
      if (sc.kind === 'html-deck') deckSceneUrl(sc.src);
      else if (sc.kind === 'media') assetUrl(sc.src);
      else if (sc.kind === 'diagram') assetUrl(sc.svg);
      else if (sc.kind === 'webapp-keyframes') assetUrl(sc.manifest);
    }
    for (const cue of bundle?.audio ?? []) assetUrl(cue.src);
    for (const ov of bundle?.overlays ?? []) assetUrl(ov.src);
    if (bundle?.branding?.logo) assetUrl(bundle.branding.logo);
    if (bundle?.fonts) assetUrl(bundle.fonts);
    if (bundle?.viewport?.width > 0 && bundle?.viewport?.height > 0) {
      document.documentElement.style.setProperty('--sv-stage-ratio', \`\${bundle.viewport.width} / \${bundle.viewport.height}\`);
    }
    chapters = bundle.chapters?.length
      ? bundle.chapters
      : (bundle.scenes ?? []).map((s, idx) => ({
          id: s.id,
          index: idx + 1,
          title: s.title || (s.kind === 'card' ? s.card?.title : s.id) || s.id,
          kind: s.kind === 'webapp-keyframes' ? 'flow' : (s.kind === 'slidev' ? 'slide' : s.kind),
          start_ms: s.start_ms,
          end_ms: s.end_ms,
          transcript: [],
          links: [],
          snippets: [],
        }));
    scrubberUi = createSegmentedScrubber(timelineHost, {
      durationMs: Math.max(1, bundle.duration_ms),
      chapters,
      onSeek: seek,
    });
    companionUi = createCompanionPanel(companionHost, {
      chapters,
      initialTab,
      onSeek: seek,
      onClose: () => setPanelOpen(false),
      onCopy: detail => postEvent('copy', detail),
      onLinkClick: detail => {
        if (status === 'playing') pause();
        postEvent('link', detail);
      },
    });
    setPanelOpen(panelOpen);
    if (!bundle.captions?.cues?.length) {
      ccBtn.style.display = 'none';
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
            const fontFileUrl = resolveScopedBundleUrl(file.file, fontBase);
            const face = new FontFace(spec.family, \`url("\${fontFileUrl.replace(/["\\\\]/g, '\\\\$&')}")\`, descriptors);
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
    for (const scene of bundle.scenes) {
      if (scene.kind === 'webapp-keyframes' && !flowManifests.has(scene.manifest)) {
        const mRes = await fetch(assetUrl(scene.manifest));
        if (!mRes.ok) throw new Error(\`Failed to load flow manifest \${scene.manifest}\`);
        const manifest = await mRes.json();
        for (const fr of manifest.frames ?? []) assetUrl(fr.src);
        flowManifests.set(scene.manifest, manifest);
      }
    }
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
    const sceneParam = params.get('scene');
    const startParam = params.get('t');
    if (startParam !== null && startParam.trim() !== '' && Number.isFinite(Number(startParam))) {
      elapsedMs = Math.max(0, Math.min(bundle.duration_ms, Number(startParam) * 1000));
    } else if (sceneParam) {
      const targetCh = chapters.find(c => c.id === sceneParam);
      if (targetCh) elapsedMs = targetCh.start_ms;
    }
    const initialScene = activeSceneAt(elapsedMs);
    const startupTasks = [];
    if (initialScene?.kind === 'webapp-keyframes') {
      const manifest = flowManifests.get(initialScene.manifest);
      const firstFrame = manifest ? activeKeyframeAt(manifest, elapsedMs) : null;
      if (firstFrame) startupTasks.push(ensureFrameImage(firstFrame.src));
    }
    const firstAudio = (bundle.audio ?? []).find(cue => cue.end_ms >= elapsedMs);
    if (firstAudio) startupTasks.push(ensureAudioCue(firstAudio.src).catch(() => {}));
    await Promise.all(startupTasks);
    if (params.has('url') && chapters[0]?.title) document.title = chapters[0].title;
    if (heroTitleEl) heroTitleEl.textContent = document.title || chapters[0]?.title || 'SlideVideo';
    if (heroDurEl) heroDurEl.textContent = formatTime(bundle.duration_ms);
    status = 'ready';
    stageEl.dataset.loading = 'false';
    prefetchAround(elapsedMs);
    render();
    postState(true);
    if (params.get('autoplay') === '1' || params.get('autoplay') === 'true') {
      play();
    }
  } catch (error) {
    status = 'error';
    stageEl.dataset.loading = 'false';
    banner.textContent = error instanceof Error ? error.message : String(error);
    if (remoteFetchFailed) offerDirectPlayback();
    banner.style.display = 'block';
    postState(true);
  }
}

void init();
`;
}
