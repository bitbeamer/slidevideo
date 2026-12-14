import { heroIcon, viewerBar, viewerCss } from './viewer.js';
import { playbackScript } from './playback.js';
import type { Viewport } from './contracts.js';

export const playerRuntimeFiles = ['annotation-paint.js', 'branding-paint.js', 'browser-stage.js', 'companion-ui.js'];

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

// Also serialized into the standalone player and the component. Keep this function self-contained.
export function webVideoUrls(target: URL) {
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
    throw new Error('Expected an HTTP or HTTPS video URL without credentials');
  }
  const page = new URL(target.href);
  const isManifest = page.pathname.endsWith('/webvideo.json');
  if (page.pathname.endsWith('.json') && !isManifest) throw new Error('Expected webvideo.json');
  if (isManifest) {
    page.pathname = page.pathname.slice(0, -'webvideo.json'.length) + 'index.html';
  } else if (!/\/index\.html?$/i.test(page.pathname)) {
    if (!page.pathname.endsWith('/')) page.pathname += '/';
    page.pathname += 'index.html';
  }
  const manifest = isManifest ? new URL(target.href) : new URL('webvideo.json', page);
  manifest.hash = '';
  return { page, manifest };
}

export function buildEmbedSnippets(viewport: Viewport, publicBaseDirUrl?: string): WebExportEmbedSnippets {
  const ratio = `${viewport.width} / ${viewport.height}`;
  const base = publicBaseDirUrl ? (publicBaseDirUrl.endsWith('/') ? publicBaseDirUrl : `${publicBaseDirUrl}/`) : './';
  const iframe = [
    `<iframe`,
    `  src="${base}index.html?embed=1"`,
    `  title="WebVideo interactive video"`,
    `  style="width:100%;aspect-ratio:${ratio};border:0;border-radius:12px;overflow:hidden;"`,
    `  allow="autoplay; fullscreen; clipboard-write"`,
    `  allowfullscreen`,
    `  loading="lazy"`,
    `></iframe>`,
  ].join('\n');
  const web_component = [
    `<script type="module" src="${base}embed.js"></script>`,
    `<webvideo-player src="${base}webvideo.json" aspect-ratio="${ratio}"></webvideo-player>`,
  ].join('\n');
  return { iframe, web_component };
}

export function buildEmbedScript(defaultViewport: Viewport): string {
  const defaultRatio = `${defaultViewport.width} / ${defaultViewport.height}`;
  return `// WebVideo embeddable Web Component (<webvideo-player>)
const DEFAULT_RATIO = ${JSON.stringify(defaultRatio)};
${webVideoUrls.toString()}

const WebVideoPlayerElement = typeof HTMLElement === 'undefined' ? undefined : class WebVideoPlayerElement extends HTMLElement {
  static playbackAttributes = [
    'autoplay',
    'muted',
    'loop',
    'controls',
    'background',
    'start',
    'scene',
    'rate',
    'volume',
    'theme',
    'accent',
    'captions',
    'transcript',
    'panel',
    'tab',
  ];

  static observedAttributes = ['src', 'player-src', 'aspect-ratio', 'title', ...this.playbackAttributes];

  #iframe = null;
  #targetOrigin = '';
  #readyDispatched = false;
  #lastStatus = '';
  #state = null;
  #onMessage = event => {
    if (!this.#iframe || event.source !== this.#iframe.contentWindow || event.origin !== this.#targetOrigin) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'webvideo-embed-event' && typeof data.event === 'string') {
      if (data.event === 'chapter' || data.event === 'copy' || data.event === 'link') {
        this.dispatchEvent(new CustomEvent(\`webvideo:\${data.event}\`, { detail: data.detail ?? {}, bubbles: true, composed: true }));
      }
      return;
    }
    if (data.type !== 'webvideo-embed-state') return;
    this.#state = data;
    this.dispatchEvent(new CustomEvent('webvideo:state', { detail: data, bubbles: true, composed: true }));
    if (!this.#readyDispatched && (data.status === 'ready' || data.status === 'playing' || data.status === 'paused' || data.status === 'ended')) {
      this.#readyDispatched = true;
      this.dispatchEvent(new CustomEvent('webvideo:ready', { detail: data, bubbles: true, composed: true }));
    }
    if (data.status === 'ended' && this.#lastStatus !== 'ended') {
      this.dispatchEvent(new CustomEvent('webvideo:ended', { detail: data, bubbles: true, composed: true }));
    }
    if (data.status === 'error' && this.#lastStatus !== 'error') {
      this.dispatchEvent(new CustomEvent('webvideo:error', { detail: data, bubbles: true, composed: true }));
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
    </style><div class="frame"><iframe sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" allow="autoplay; fullscreen; clipboard-write" allowfullscreen loading="lazy"></iframe></div>\`;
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
    const raw = (this.getAttribute('src') || 'webvideo.json').trim();
    const base = this.ownerDocument.baseURI;
    const { page, manifest } = webVideoUrls(new URL(raw, base));
    const override = this.getAttribute('player-src')?.trim();
    const url = override ? new URL(override, base) : page;
    if (override) {
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('Expected an HTTP or HTTPS player page without credentials');
      }
      for (const key of ['t', ...WebVideoPlayerElement.playbackAttributes]) {
        if (page.searchParams.has(key)) {
          url.searchParams.set(key, page.searchParams.get(key));
          manifest.searchParams.delete(key);
        }
      }
      url.searchParams.set('url', manifest.href);
    }
    const ratio = this.getAttribute('aspect-ratio')?.trim();
    if (ratio) url.searchParams.set('aspect', ratio);
    if (!url.searchParams.has('embed')) url.searchParams.set('embed', '1');
    if (this.hasAttribute('autoplay') && this.getAttribute('autoplay') !== 'false') {
      url.searchParams.set('autoplay', '1');
    }
    if (this.hasAttribute('muted') && this.getAttribute('muted') !== 'false') {
      url.searchParams.set('muted', '1');
    }
    if (this.hasAttribute('loop')) {
      const loop = this.getAttribute('loop');
      url.searchParams.set('loop', loop === 'false' || loop === '0' ? '0' : '1');
    }
    const start = this.getAttribute('start');
    if (start && start.trim()) url.searchParams.set('t', start.trim());
    const scene = this.getAttribute('scene');
    if (scene && scene.trim()) url.searchParams.set('scene', scene.trim());
    for (const key of ['rate', 'volume', 'theme', 'accent', 'controls', 'background']) {
      const value = this.getAttribute(key)?.trim();
      if (value) url.searchParams.set(key, value);
    }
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
    this.#iframe.title = this.getAttribute('title') || 'WebVideo interactive video';
    let url;
    try {
      url = this.#buildFrameUrl();
    } catch (error) {
      this.#targetOrigin = '';
      this.#iframe.removeAttribute('src');
      this.#state = { status: 'error', message: error.message };
      this.dispatchEvent(new CustomEvent('webvideo:error', { detail: this.#state, bubbles: true, composed: true }));
      return;
    }
    // A sandboxed ancestor can force its descendants into opaque origins.
    this.#targetOrigin = window.origin === 'null' ? 'null' : url.origin;
    if (frame) frame.style.background = url.searchParams.get('background') === 'transparent' ? 'transparent' : '';
    if (this.#iframe.src !== url.href) {
      this.#readyDispatched = false;
      this.#lastStatus = '';
      this.#state = null;
      this.#iframe.src = url.href;
    }
  }

  #send(action, payload = {}) {
    if (!this.#iframe?.contentWindow || !this.#targetOrigin) return;
    const target = this.#targetOrigin === 'null' ? '*' : this.#targetOrigin;
    this.#iframe.contentWindow.postMessage({ type: 'webvideo-embed-command', action, ...payload }, target);
  }

  play() { this.#send('play'); }
  pause() { this.#send('pause'); }
  restart() { this.#send('restart'); }
  seek(ms) { this.#send('seek', { ms: Number(ms) || 0 }); }
  setRate(rate) { this.#send('setRate', { rate: Number(rate) || 1 }); }
  setMuted(muted) { this.#send('setMuted', { muted: Boolean(muted) }); }
};

if (WebVideoPlayerElement && !customElements.get('webvideo-player')) {
  customElements.define('webvideo-player', WebVideoPlayerElement);
}

export { WebVideoPlayerElement };
`;
}

export type WebPlayerHtmlOptions = {
  offline?: boolean;
  ogTitle?: string;
  description?: string;
  canonicalUrl?: string;
  posterUrl?: string;
  posterWidth?: number;
  posterHeight?: number;
  bundleUrl?: string;
  playerScriptUrl?: string;
  initScriptUrl?: string;
};

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function buildFlowWebPlayerHtml(title: string, viewport: Viewport, options?: WebPlayerHtmlOptions): string {
  const escapedTitle = escapeHtmlAttr(title);
  const ogTitle = escapeHtmlAttr(options?.ogTitle?.trim() || title);
  const description = options?.description?.trim() ? escapeHtmlAttr(options.description.trim()) : '';
  const canonicalUrl = options?.canonicalUrl?.trim() ? escapeHtmlAttr(options.canonicalUrl.trim()) : '';
  const posterUrl = options?.posterUrl?.trim() ? escapeHtmlAttr(options.posterUrl.trim()) : '';
  const posterWidth = options?.posterWidth ?? viewport.width;
  const posterHeight = options?.posterHeight ?? viewport.height;
  const ratio = `${viewport.width} / ${viewport.height}`;
  const bundleAttr = options?.bundleUrl?.trim() ? ` data-bundle="${escapeHtmlAttr(options.bundleUrl.trim())}"` : '';
  const initScript = options?.initScriptUrl?.trim()
    ? `<script src="${escapeHtmlAttr(options.initScriptUrl.trim())}"></script>`
    : `<script>if (new URLSearchParams(location.search).get('background') === 'transparent') document.documentElement.classList.add('sv-transparent');</script>`;
  const loaderScript = options?.playerScriptUrl?.trim()
    ? `<script type="module" src="${escapeHtmlAttr(options.playerScriptUrl.trim())}"></script>`
    : options?.offline
      ? `<script type="module" src="./player.js"></script>`
      : `<script type="module">
const mode = new URLSearchParams(location.search).get('player');
const isLocalHost = location.hostname === '127.0.0.1' || location.hostname === 'localhost' || location.hostname === '[::1]';
if (mode === 'local' || (isLocalHost && mode !== 'live')) {
  await import('./player.js');
} else {
  await import('https://webvideo.dev/player/v1/player.js').catch(() => import('./player.js'));
}
</script>`;
  const socialTags = [
    description ? `<meta name="description" content="${description}">` : '',
    canonicalUrl ? `<link rel="canonical" href="${canonicalUrl}">` : '',
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${ogTitle}">`,
    description ? `<meta property="og:description" content="${description}">` : '',
    canonicalUrl ? `<meta property="og:url" content="${canonicalUrl}">` : '',
    posterUrl ? `<meta property="og:image" content="${posterUrl}">` : '',
    posterUrl ? `<meta property="og:image:type" content="image/jpeg">` : '',
    posterUrl ? `<meta property="og:image:width" content="${posterWidth}">` : '',
    posterUrl ? `<meta property="og:image:height" content="${posterHeight}">` : '',
    posterUrl ? `<meta property="og:image:alt" content="${ogTitle}">` : '',
    `<meta name="twitter:card" content="${posterUrl ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${ogTitle}">`,
    description ? `<meta name="twitter:description" content="${description}">` : '',
    posterUrl ? `<meta name="twitter:image" content="${posterUrl}">` : '',
  ].filter(Boolean).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapedTitle}</title>
${socialTags}
${initScript}
<style>
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0f19; color: #f8fafc; color-scheme: dark; }
html.sv-transparent, .sv-transparent body { background: transparent; color-scheme: normal; }
#webvideo-root { width: 100%; height: 100%; display: grid; grid-template-rows: minmax(0, 1fr) auto; }
</style>
</head>
<body>
<div id="webvideo-root" data-aspect="${ratio}"${bundleAttr}></div>
${loaderScript}
</body>
</html>
`;
}

export function buildFlowWebPlayerScript(): string {
  return `import {
  activeViewTransform,
  sceneEffectsAt,
  geometryRequests,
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

const params = new URLSearchParams(location.search);
function mountPlayerShell() {
  let root = document.getElementById('webvideo-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'webvideo-root';
    document.body.replaceChildren(root);
  }
  const ratio = params.get('aspect')?.split('/').map(Number);
  if (ratio?.length === 2 && ratio.every(value => Number.isFinite(value) && value > 0)) {
    root.dataset.aspect = ratio.join(' / ');
  }
  const initialRatio = (root.getAttribute('data-aspect') || '1920 / 1080').trim();
  if (!document.getElementById('sv-player-styles')) {
    const style = document.createElement('style');
    style.id = 'sv-player-styles';
    style.textContent = \`:root { color-scheme: dark; font: 14px/1.4 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #f8fafc; background: #0b0f19; --svc-accent: #60a5fa; --sv-stage-ratio: \${initialRatio}; }
* { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0f19; }
#webvideo-root { width: 100%; height: 100%; display: grid; grid-template-rows: minmax(0, 1fr) auto; }
#workspace { display: grid; grid-template-columns: minmax(0, 1fr); min-height: 0; min-width: 0; overflow: hidden; }
#stage-wrap { position: relative; display: grid; place-items: center; min-height: 0; min-width: 0; background: #0b0f19; overflow: hidden; container-type: size; }
#stage { position: relative; width: min(100cqi, calc(100cqb * (var(--sv-stage-ratio)))); max-height: 100cqb; aspect-ratio: var(--sv-stage-ratio); overflow: hidden; background: #0b0f19; }
#stage[data-loading="true"]::after { content: ""; position: absolute; inset: 0; background: radial-gradient(circle at 50% 45%, #16212c 0%, #090b0d 72%); z-index: 20; pointer-events: none; }
#stage:fullscreen, #stage:-webkit-full-screen { width: min(100vw, calc(100vh * (var(--sv-stage-ratio)))); height: min(100vh, calc(100vw / (var(--sv-stage-ratio)))); max-height: 100vh; margin: auto; }
#stage-content { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: hidden; }
#zoom-layer { position: relative; width: 100%; height: 100%; transform-origin: 0 0; }
#frame-img { display: block; width: 100%; height: 100%; object-fit: contain; user-select: none; }
#media-video { display: none; position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #000; }
#deck-frame { visibility: hidden; position: absolute; inset: 0; width: 100%; height: 100%; border: 0; pointer-events: none; background: #000; }
#card-canvas { display: none; position: absolute; inset: 0; width: 100%; height: 100%; }
#hero-play { position: absolute; inset: 0; z-index: 10; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 14px; border: 0; background: radial-gradient(circle at center, rgba(15, 23, 42, 0.62) 0%, rgba(15, 23, 42, 0.28) 70%); color: #f8fafc; cursor: pointer; padding: 24px; transition: background 0.16s ease; }
#hero-play:hover { background: radial-gradient(circle at center, rgba(15, 23, 42, 0.72) 0%, rgba(15, 23, 42, 0.35) 70%); }
#hero-play .hero-circle { width: 72px; height: 72px; border-radius: 50%; display: grid; place-items: center; background: var(--svc-accent); color: var(--accent-ink); font-size: 28px; padding-left: 4px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45); transition: transform 0.14s ease; }
#hero-play:hover .hero-circle { transform: scale(1.06); }
#hero-play .hero-meta { display: flex; flex-direction: column; align-items: center; gap: 4px; text-shadow: 0 2px 10px rgba(0, 0, 0, 0.65); }
#hero-title { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
#hero-dur { text-align: center; max-width: 90%; font-size: 12px; font-weight: 600; color: #cbd5e1; background: rgba(15, 23, 42, 0.78); padding: 2px 10px; border-radius: 999px; border: 1px solid rgba(148, 163, 184, 0.25); }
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
#footer #music-btn { font-size:18px; line-height:1 }
#music-panel { inset:auto 12px 72px auto; margin:0; color:var(--ink,#f8fafc); background:var(--surface,#151d28); border:1px solid #8996aa42; border-radius:12px; box-shadow:0 10px 40px #0005; padding:14px; font-size:14px }
#music-panel label { display:flex; align-items:center; gap:10px; cursor:pointer }
#music-panel label + label { margin-top:12px }
#music-panel input { accent-color:var(--svc-accent,#adedd6) }
#banner { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); max-width: min(720px, calc(100% - 32px)); padding: 8px 14px; border-radius: 8px; background: rgba(127, 29, 29, 0.94); border: 1px solid rgba(252, 165, 165, 0.45); color: #fef2f2; font-size: 13px; display: none; z-index: 12; }
#banner { width: max-content; overflow-wrap: anywhere; max-height: calc(100% - 28px); overflow: auto; }
#banner a { color: inherit; }
#banner input { width: 100%; margin-top: 8px; padding: 6px; font: 12px monospace; }
#captions { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); max-width: min(820px, calc(100% - 32px)); padding: 6px 14px; border-radius: 8px; background: rgba(15, 23, 42, 0.88); color: #f8fafc; font-size: 15px; line-height: 1.4; text-align: center; pointer-events: none; display: none; z-index: 11; }
#companion-host { display: none; min-height: 0; min-width: 0; border-left: 1px solid rgba(148, 163, 184, 0.22); overflow: hidden; }
#workspace.panel-open #companion-host { display: block; }
${viewerCss}
html.sv-transparent, .sv-transparent body, .sv-transparent #workspace, .sv-transparent #workspace #stage-wrap,
.sv-transparent #stage, .sv-transparent #media-video, .sv-transparent #deck-frame { background: transparent; }
html.sv-transparent { color-scheme: normal; }
.sv-transparent #stage[data-loading="true"]::after { background: none; }\`;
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
      <button id="hero-play" type="button" aria-label="Play video"><span class="hero-circle" aria-hidden="true">${heroIcon}</span><span class="hero-meta"><strong id="hero-title"></strong><span id="hero-dur"></span></span></button>
    </div>
    <div id="banner" role="status"></div>
    <div id="captions" role="region" aria-live="polite" aria-label="Captions"></div>
  </div>
  <div id="companion-host"></div>
</div>
${viewerBar(false)}\`;
  }
}

mountPlayerShell();

const controlsHidden = params.get('controls') === 'hidden';
const loop = params.get('loop') === '1' || params.get('loop') === 'true';
document.documentElement.classList.toggle('sv-transparent', params.get('background') === 'transparent');
if (controlsHidden) {
  document.getElementById('footer').hidden = true;
  document.getElementById('shortcuts').disabled = true;
  if (!params.has('panel') && !params.has('transcript')) params.set('panel', '0');
}
${webVideoUrls.toString()}
function resolveBundleEndpoints(rawTargetUrl) {
  let bundleUrl;
  if (rawTargetUrl?.trim()) {
    bundleUrl = webVideoUrls(new URL(rawTargetUrl.trim())).manifest;
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(bundleUrl.hostname);
    if (bundleUrl.protocol === 'http:' && bundleUrl.origin !== window.origin && !loopback) {
      throw new Error('External video URLs must use https:// (or http://localhost for local development).');
    }
  } else {
    const configured = document.getElementById('webvideo-root')?.dataset?.bundle?.trim() || './webvideo.json';
    bundleUrl = new URL(configured, location.href);
  }
  return {
    rootBase: new URL('./', bundleUrl).href,
    bundleUrl,
    externalHost: bundleUrl.origin !== window.origin ? bundleUrl.host : '',
  };
}

let endpointError = '';
let rootBase = '';
let bundleUrl;
let externalHost = '';
try {
  const resolved = resolveBundleEndpoints(params.get('url'));
  rootBase = resolved.rootBase;
  bundleUrl = resolved.bundleUrl;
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
const shareMenu = document.getElementById('share-menu');
const shareOptTime = document.getElementById('share-opt-time');
const shareTimeText = document.getElementById('share-time-text');
const shareOptCompanion = document.getElementById('share-opt-companion');
const shareCompanionText = document.getElementById('share-companion-text');
const shareOptCaptionsRow = document.getElementById('share-opt-captions-row');
const shareOptCaptions = document.getElementById('share-opt-captions');
const shareCaptionsText = document.getElementById('share-captions-text');
const shareUrlInput = document.getElementById('share-url');
const shareCopyBtn = document.getElementById('share-copy-btn');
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

let mediaLoadFailed = false;
let mediaAudioCtx = null;
let mediaGainNode = null;
let activeMediaAction = '';
let activeDeckSrc = '';
let lastDeckStepKey = '';
let appliedDeckStepKey = '';
let initialDeckSynced = false;
let initialDeckRevealTimer = 0;
let pendingDeckSeek = false;
let deckFrameLoaded = false;
let hasInteracted = false;
const audioPromises = new Map();
const prefetchedFrames = new Set();
let lastPrefetchSceneId = '';

function resumeFromMediaBuffer() {
  // render checks the latest seek target before releasing the narration hold.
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
  if (engine.status !== 'playing' || mediaLoadFailed || !bundle) return;
  const sc = activeSceneAt(engine.elapsedMs);
  if (sc?.kind !== 'media') return;
  const ps = mediaPlayAt(sc.id, engine.elapsedMs);
  if (ps && !ps.frozen) {
    engine.hold(true);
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
        rate: Math.max(0.25, Math.min(4, rate * engine.rate)),
        muted: Boolean(engine.muted || item.action.audio === 'muted'),
        volume: engine.volume * Math.max(0, item.action.volume ?? 1),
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
  const media = deckMediaStatesAt(engine.elapsedMs);
  const playing = Boolean(deckVisible && engine.status === 'playing' && !engine.bufferingAudio && !engine.held);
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
const diagramSvgPromises = new Map();
const diagramImageCache = new Map();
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
const overlayNodes = new Map();
const engine = createPlayback({
  get duration() { return bundle?.duration_ms ?? 0; },
  get cues() { return bundle?.audio ?? []; },
  source: src => audioUrls.get(src) ?? ensureAudioCue(src),
  mediaAt: ms => activeSceneAt(ms)?.kind === 'media',
  mediaTime(ms) {
    const scene = activeSceneAt(ms);
    if (scene?.kind !== 'media' || mediaLoadFailed || mediaVideo.seeking) return;
    const state = mediaPlayAt(scene.id, ms);
    if (!state || state.frozen || state.audio !== 'source') return;
    if (mediaVideo.ended) return state.endMs;
    if (mediaVideo.paused) return;
    // Let source audio start at its own pace. Chasing wall time can seek into a spoken word.
    return Math.min(state.endMs, ms + (mediaVideo.currentTime - state.sourceSec) * 1000 / state.rate);
  },
  onPlaybackBlocked() {
    pendingDeckSeek = true;
    activeMediaAction = '';
    render();
    postState(true);
  },
  frame() {
    // Re-enter through play so a deck seek and media buffering precede narration.
    if (loop && engine.status === 'ended' && bundle.duration_ms > 0) return play();
    render();
    if (engine.status === 'ended') postState(true);
  },
});
const viewer = viewerState(engine, params, () => {
  const sc = activeSceneAt(engine.elapsedMs);
  syncHtmlDeckMedia(Boolean(sc && sc.kind === 'html-deck'), true);
  render();
  postState(true);
});
engine.setMuted(params.get('muted') === '1' || params.get('muted') === 'true');
let captionsOn = viewer.captions;
let panelOpen = viewer.panel;
const rawTab = (params.get('tab') || '').trim().toLowerCase();
const initialTab = rawTab === 'chapters' || rawTab === 'code' || rawTab === 'links' ? rawTab : 'all';
let lastPostedMs = -1;
let lastPostedStatus = '';

${resolveScopedBundleUrl.toString()}
${playbackScript()}

function assetUrl(rel) {
  return resolveScopedBundleUrl(rel, rootBase);
}

function activeSceneAt(ms) {
  return sceneAt(bundle?.scenes ?? [], ms);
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

function effectsAt(sceneId, geometry) {
  return sceneEffectsAt(sceneId, engine.elapsedMs, bundle.viewport, bundle.schedule.annotations,
    bundle.schedule.camera ?? [], measureText, geometry);
}

function installSoundtrack(track) {
  engine.setSoundtrack({ ...track, src: assetUrl(track.src) });
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sv-btn';
  button.id = 'music-btn';
  button.textContent = '♫';
  button.title = 'Background music';
  button.setAttribute('aria-label', button.title);
  const panel = document.createElement('div');
  panel.id = 'music-panel';
  panel.popover = 'auto';
  panel.innerHTML = '<label>Music volume <input type="range" min="0" max="1" step="0.001" id="music-volume"></label><label><input type="checkbox" id="music-mute"> Mute music</label>';
  button.popoverTargetElement = panel;
  muteBtn.before(button);
  document.getElementById('footer').append(panel);
  const volume = panel.querySelector('#music-volume');
  const mute = panel.querySelector('#music-mute');
  volume.value = String(track.volume);
  volume.oninput = () => {
    engine.setMusicVolume(volume.valueAsNumber);
    if (volume.valueAsNumber && mute.checked) mute.click();
  };
  mute.onchange = () => engine.setMusicMuted(mute.checked);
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

function buildDiagramSvgElement(markup) {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.tagName.toLowerCase() !== 'svg') return null;
  return sanitizeSvgElement(document.importNode(svg, true));
}

function ensureDiagramImage(svgUrl, markup, title) {
  const existing = diagramImageCache.get(svgUrl);
  if (existing) return Promise.resolve(existing);
  const adopted = buildDiagramSvgElement(markup);
  if (!adopted) return Promise.resolve(null);
  // An image document also keeps remote SVG styles out of the player UI.
  const image = new Image();
  image.alt = title || 'Diagram';
  const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(adopted));
  return new Promise(resolveImg => {
    const finish = () => {
      diagramImageCache.set(svgUrl, image);
      resolveImg(image);
    };
    image.onload = () => {
      if (typeof image.decode === 'function') image.decode().catch(() => {}).finally(finish);
      else finish();
    };
    image.onerror = () => resolveImg(null);
    image.src = src;
  });
}

function ensureDiagramSvg(svgUrl, title) {
  const cached = diagramSvgCache.get(svgUrl);
  if (cached) {
    return externalHost
      ? ensureDiagramImage(svgUrl, cached, title).then(() => cached)
      : Promise.resolve(cached);
  }
  const existing = diagramSvgPromises.get(svgUrl);
  if (existing) return existing;
  const pending = fetch(svgUrl)
    .then(res => (res.ok ? res.text() : ''))
    .then(async markup => {
      if (!markup) {
        diagramSvgPromises.delete(svgUrl);
        return '';
      }
      diagramSvgCache.set(svgUrl, markup);
      if (externalHost) await ensureDiagramImage(svgUrl, markup, title);
      diagramSvgPromises.delete(svgUrl);
      return markup;
    })
    .catch(() => {
      diagramSvgPromises.delete(svgUrl);
      return '';
    });
  diagramSvgPromises.set(svgUrl, pending);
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

function loadDeck(deckUrl) {
  // Keep the hidden frame laid out so the browser fetches CSS background images.
  if (activeDeckSrc === deckUrl) return;
  activeDeckSrc = deckUrl;
  deckFrameLoaded = false;
  lastDeckStepKey = '';
  appliedDeckStepKey = '';
  initialDeckSynced = false;
  clearTimeout(initialDeckRevealTimer);
  lastDeckMediaSignature = '';
  invalidateRemoteDeckGeometry();
  deckFrame.onload = () => {
    deckFrameLoaded = true;
    clearTimeout(initialDeckRevealTimer);
    initialDeckRevealTimer = window.setTimeout(() => {
      if (!initialDeckSynced) {
        initialDeckSynced = true;
        if (bundle) render();
      }
    }, 600);
    // A prefetched deck stays paused until its first scene becomes visible.
    if (activeSceneAt(engine.elapsedMs)?.kind !== 'html-deck') return;
    pendingDeckSeek = engine.elapsedMs > 0;
    render();
  };
  deckFrame.src = deckUrl;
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
    if (sc.kind === 'html-deck' && !activeDeckSrc && active?.kind !== 'html-deck') {
      loadDeck(assetUrl(sc.src));
    }
    if (sc.kind === 'diagram') {
      void ensureDiagramSvg(assetUrl(sc.svg), sc.title);
    }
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
    if (ms >= item.start_ms && ms < item.end_ms) {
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
  const frozen = ms < chosen.start_ms || ms >= chosen.end_ms;
  return {
    id: chosen.id,
    endMs: chosen.end_ms,
    sourceSec: (trimStart + offset * rate) / 1000,
    rate,
    audio: chosen.action.audio ?? 'source',
    volume: chosen.action.volume ?? 1,
    frozen,
  };
}

function postState(force = false) {
  if (window.parent === window) return;
  if (!force && engine.status === lastPostedStatus && Math.abs(engine.elapsedMs - lastPostedMs) < 150) return;
  lastPostedStatus = engine.status;
  lastPostedMs = engine.elapsedMs;
  const scene = activeSceneAt(engine.elapsedMs);
  window.parent.postMessage({
    type: 'webvideo-embed-state',
    status: engine.status,
    elapsedMs: Math.round(engine.elapsedMs),
    durationMs: bundle?.duration_ms ?? 0,
    sceneId: scene?.id ?? '',
    playbackRate: engine.rate,
    muted: engine.muted,
  }, '*');
}

function postEvent(eventName, detail) {
  if (window.parent === window) return;
  window.parent.postMessage({ type: 'webvideo-embed-event', event: eventName, detail }, '*');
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
  trBtn.setAttribute('aria-pressed', String(panelOpen));
  scheduleLayoutRender();
}

function jumpChapter(delta) {
  if (!chapters.length) return;
  const active = activeChapterAt(chapters, engine.elapsedMs) ?? chapters[0];
  const idx = chapters.findIndex(c => c.id === active.id);
  const nextIdx = Math.max(0, Math.min(chapters.length - 1, idx + delta));
  if (nextIdx !== idx) seek(chapters[nextIdx].start_ms);
}

function render() {
  if (!bundle) return;
  timeLabel.textContent = \`\${formatTime(engine.elapsedMs)} / \${formatTime(bundle.duration_ms)}\`;
  scrubberUi?.update(engine.elapsedMs);
  companionUi?.update(engine.elapsedMs, engine.status === 'playing');
  viewer.update();
  ccBtn.setAttribute('aria-pressed', String(captionsOn));
  trBtn.setAttribute('aria-pressed', String(panelOpen));
  if (shareMenu && !shareMenu.hidden) refreshShareMenu();

  const scene = activeSceneAt(engine.elapsedMs);
  if (scene && scene.id !== lastPrefetchSceneId) {
    lastPrefetchSceneId = scene.id;
    prefetchAround(engine.elapsedMs);
  }
  if (controlsHidden && stageEl.ariaLabel !== playBtn.ariaLabel) stageEl.ariaLabel = playBtn.ariaLabel;
  const showHero = !controlsHidden && !hasInteracted && (engine.status === 'ready' || engine.blocked);
  if (heroPlayBtn) heroPlayBtn.style.display = showHero ? 'flex' : 'none';
  if (!scene || scene.kind !== 'media') {
    activeMediaAction = '';
    mediaVideo.style.display = 'none';
    if (!mediaVideo.paused) mediaVideo.pause();
    engine.hold(false);
  }
  if (!scene || scene.kind !== 'html-deck') {
    deckFrame.style.visibility = 'hidden';
    syncHtmlDeckMedia(false);
  }
  const activeCh = activeChapterAt(chapters, engine.elapsedMs);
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

  const caption = captionsOn ? activeAt(bundle.captions?.cues ?? [], engine.elapsedMs) : undefined;
  if (caption) {
    captionsEl.textContent = caption.text;
    captionsEl.style.display = 'block';
  } else {
    captionsEl.style.display = 'none';
  }

  for (const overlay of bundle.overlays ?? []) {
    const node = overlayNodes.get(overlay.id);
    if (!node) continue;
    const opacity = overlayOpacityAt(overlay, engine.elapsedMs);
    node.style.opacity = String(opacity);
    node.style.display = opacity > 0.001 ? 'block' : 'none';
  }

  if (bundle.branding) {
    const activeBranding = brandingAtTime(bundle.branding, engine.elapsedMs);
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
    const effects = effectsAt(scene.id);
    const view = activeViewTransform(effects, engine.elapsedMs);
    if (view) {
      const { content: c, source: s, scale } = view;
      zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
    } else {
      zoomLayer.style.transform = '';
    }
    if (effects.length) {
      if (hasActiveSpotlight(effects, engine.elapsedMs)) paintSpotlightMask(cardCtx, effects, engine.elapsedMs, ensureCardSpotlightScratch(w, h));
      for (const group of groupEffectsByBlend(effects, engine.elapsedMs)) {
        cardCtx.save();
        cardCtx.globalCompositeOperation = group.blend === 'darken' ? 'darken' : 'source-over';
        paintPrimitives(cardCtx, group.primitives, { backdrop: true });
        cardCtx.restore();
      }
      if (hasActiveArrow(effects, engine.elapsedMs)) paintArrows(cardCtx, effects, engine.elapsedMs);
      if (hasActiveStamp(effects, engine.elapsedMs)) paintStamps(cardCtx, effects, engine.elapsedMs);
      if (hasActiveLaser(effects, engine.elapsedMs)) paintLasers(cardCtx, effects, engine.elapsedMs);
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
      pendingMediaSeekSec = null;
      mediaVideo.src = mediaUrl;
    }
    const playState = mediaPlayAt(scene.id, engine.elapsedMs);
    if (playState) {
      const targetRate = Math.max(0.25, Math.min(4, playState.rate * engine.rate));
      if (Math.abs(mediaVideo.playbackRate - targetRate) > 0.01) mediaVideo.playbackRate = targetRate;
      const shouldMute = engine.muted || playState.audio === 'muted' || playState.frozen;
      setMediaAudioGain(shouldMute, playState.volume * engine.volume);
      const continuing = activeMediaAction === playState.id && engine.status === 'playing' && !playState.frozen;
      activeMediaAction = playState.id;
      if (mediaVideo.readyState >= 1) {
        pendingMediaSeekSec = null;
        if (Math.abs(mediaVideo.currentTime - playState.sourceSec) > (continuing ? 0.3 : 0.06)) {
          mediaVideo.currentTime = playState.sourceSec;
        }
      } else {
        pendingMediaSeekSec = playState.sourceSec;
      }
      const needVideoBuffer = engine.status === 'playing' && !playState.frozen && !mediaLoadFailed && (mediaVideo.readyState < 3 || mediaVideo.seeking);
      engine.hold(needVideoBuffer);
      if (!needVideoBuffer && engine.status === 'playing' && !engine.bufferingAudio && !playState.frozen) {
        if (mediaVideo.paused) mediaVideo.play().catch(err => {
          if (err?.name === 'NotAllowedError' && !shouldMute) engine.block();
        });
      } else if (!mediaVideo.paused) {
        mediaVideo.pause();
      }
    } else {
      engine.hold(false);
      if (!mediaVideo.paused) mediaVideo.pause();
    }
    const w = bundle.viewport.width;
    const h = bundle.viewport.height;
    resetOverlayCanvases(w, h);
    const effects = effectsAt(scene.id);
    const view = activeViewTransform(effects, engine.elapsedMs);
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
      if (hasActiveSpotlight(effects, engine.elapsedMs)) paintSpotlightMask(ctx, effects, engine.elapsedMs);
      for (const group of groupEffectsByBlend(effects, engine.elapsedMs)) {
        ctx.save();
        ctx.globalCompositeOperation = group.blend === 'darken' ? 'darken' : 'source-over';
        paintPrimitives(ctx, group.primitives, { backdrop: hasBackdrop });
        ctx.restore();
      }
      if (hasActiveArrow(effects, engine.elapsedMs)) paintArrows(ctx, effects, engine.elapsedMs);
      if (hasActiveStamp(effects, engine.elapsedMs)) paintStamps(ctx, effects, engine.elapsedMs);
      if (hasActiveLaser(effects, engine.elapsedMs)) paintLasers(ctx, effects, engine.elapsedMs);
    }
  } else if (scene && scene.kind === 'html-deck') {
    frameImg.style.display = 'none';
    cardCanvas.style.display = 'none';
    diagramContainer.style.display = 'none';
    cursorWrap.style.display = 'none';
    let deckUrl;
    try {
      deckUrl = assetUrl(scene.src);
    } catch (err) {
      deckFrame.style.visibility = 'hidden';
      engine.report('error', engine.elapsedMs);
      banner.textContent = err instanceof Error ? err.message : String(err);
      banner.style.display = 'block';
      postState(true);
      return;
    }
    loadDeck(deckUrl);
    const st = deckStateAt(engine.elapsedMs);
    const key = \`\${st.index}:\${st.click}\`;
    if (key === '1:0' && deckFrameLoaded) {
      initialDeckSynced = true;
      clearTimeout(initialDeckRevealTimer);
    }
    deckFrame.style.visibility = initialDeckSynced ? 'visible' : 'hidden';
    if (deckFrameLoaded) {
      if (key !== lastDeckStepKey || pendingDeckSeek) {
        const isSeek = pendingDeckSeek;
        const isPlaying = Boolean(engine.status === 'playing' && !engine.bufferingAudio && !engine.held);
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
    const htmlGeometry = deckFrameLoaded ? measureHtmlDeckGeometry(scene, engine.elapsedMs) : [];
    const effects = effectsAt(rawSceneId, htmlGeometry);
    const view = activeViewTransform(effects, engine.elapsedMs);
    if (view) {
      const { content: c, source: s, scale } = view;
      zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
    } else {
      zoomLayer.style.transform = '';
    }
    if (effects.length) paintOverlayEffects(effects, engine.elapsedMs);
  } else if (scene && scene.kind === 'diagram') {
    frameImg.style.display = 'none';
    cardCanvas.style.display = 'none';
    cursorWrap.style.display = 'none';
    diagramContainer.style.display = 'flex';
    const diagramBg = scene.theme === 'dark' ? '#121212' : '#ffffff';
    const svgUrl = assetUrl(scene.svg);
    if (activeDiagramSvg !== svgUrl) {
      activeDiagramSvg = svgUrl;
      const mountSvg = markup => {
        diagramContainer.style.background = diagramBg;
        if (externalHost) {
          const cachedImg = diagramImageCache.get(svgUrl);
          if (cachedImg) {
            diagramContainer.replaceChildren(cachedImg);
            return;
          }
          void ensureDiagramImage(svgUrl, markup, scene.title).then(img => {
            if (img && activeDiagramSvg === svgUrl) {
              diagramContainer.style.background = diagramBg;
              diagramContainer.replaceChildren(img);
            }
          });
          return;
        }
        const adopted = buildDiagramSvgElement(markup);
        if (adopted) diagramContainer.replaceChildren(adopted);
      };
      const cached = diagramSvgCache.get(svgUrl);
      if (cached) {
        mountSvg(cached);
      } else {
        if (!diagramContainer.childElementCount) diagramContainer.style.background = diagramBg;
        void ensureDiagramSvg(svgUrl, scene.title).then(markup => {
          if (markup && activeDiagramSvg === svgUrl) mountSvg(markup);
        });
      }
    } else {
      diagramContainer.style.background = diagramBg;
    }
    const w = bundle.viewport.width;
    const h = bundle.viewport.height;
    resetOverlayCanvases(w, h);
    const geometry = scene.annotation_geometry || [];
    const effects = effectsAt(scene.id, geometry);
    const view = activeViewTransform(effects, engine.elapsedMs);
    if (view) {
      const { content: c, source: s, scale } = view;
      zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
    } else {
      zoomLayer.style.transform = '';
    }
    if (effects.length) paintOverlayEffects(effects, engine.elapsedMs);
  } else if (scene && scene.kind === 'webapp-keyframes') {
    frameImg.style.display = 'block';
    cardCanvas.style.display = 'none';
    diagramContainer.style.display = 'none';
    const manifest = flowManifests.get(scene.manifest);
    if (manifest) {
      const frame = activeKeyframeAt(manifest, engine.elapsedMs);
      if (frame) {
        const src = assetUrl(frame.src);
        if (frameImg.src !== src) frameImg.src = src;
      }
      const w = manifest.viewport.width;
      const h = manifest.viewport.height;
      resetOverlayCanvases(w, h);
      const effects = effectsAt(scene.id, manifest.annotation_geometry);
      const view = activeViewTransform(effects, engine.elapsedMs);
      if (view) {
        const { content: c, source: s, scale } = view;
        zoomLayer.style.transform = \`translate(\${(c.x / w) * 100}%, \${(c.y / h) * 100}%) scale(\${scale}) translate(\${(-s.x / w) * 100}%, \${(-s.y / h) * 100}%)\`;
      } else {
        zoomLayer.style.transform = '';
      }
      if (effects.length) paintOverlayEffects(effects, engine.elapsedMs);
      const cursor = cursorStateAt(manifest, engine.elapsedMs);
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

function play(auto = false) {
  if (!bundle) return;
  if (!auto) hasInteracted = true;
  if (engine.elapsedMs >= bundle.duration_ms) pendingDeckSeek = true;
  engine.play(auto ? { auto: true } : undefined);
  prefetchAround(engine.elapsedMs);
  render();
  postState(true);
}

function pause() {
  if (engine.status !== 'playing') return;
  engine.pause();
  render();
  postState(true);
}

function seek(ms) {
  if (!bundle) return;
  hasInteracted = true;
  pendingDeckSeek = true;
  activeMediaAction = '';
  engine.seek(ms);
  prefetchAround(engine.elapsedMs);
  render();
  postState(true);
}

function restart() {
  seek(0);
  play();
}

playBtn.addEventListener('click', () => (engine.status === 'playing' ? pause() : play()));
restartBtn.addEventListener('click', restart);
prevChBtn.addEventListener('click', () => jumpChapter(-1));
nextChBtn.addEventListener('click', () => jumpChapter(1));
chapterPill.addEventListener('click', () => {
  setPanelOpen(true);
  companionUi?.setTab('chapters');
});
ccBtn.addEventListener('click', () => { captionsOn = !captionsOn; render(); });
trBtn.addEventListener('click', () => setPanelOpen(!panelOpen));
muteBtn.addEventListener('click', () => { engine.setMuted(!engine.muted); render(); postState(true); });
const applyPlayerShortcut = bindControls({
  showPanel: () => setPanelOpen(true),
  stage: stageEl, full: fsBtn, slides: fsStageBtn,
  toggle: () => playBtn.click(),
  skip: delta => seek(engine.elapsedMs + delta),
  chapter: jumpChapter,
  captions: () => ccBtn.click(),
  mute: () => muteBtn.click(),
  panel: () => trBtn.click(),
  search() { setPanelOpen(true); companionUi?.focusSearch(); },
});
if (controlsHidden) {
  stageEl.tabIndex = 0;
  stageEl.setAttribute('role', 'button');
  stageEl.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.code === 'Space') {
      event.preventDefault();
      playBtn.click();
    }
  });
}
stageEl.addEventListener('click', () => playBtn.click());
const SHARE_TAB_LABELS = { all: 'Transcript', chapters: 'Chapters', code: 'Code', links: 'Links' };
function refreshShareMenu() {
  if (!shareMenu || shareMenu.hidden || !bundle) return;
  const hasCaptions = Boolean(bundle.captions?.cues?.length);
  if (shareOptCaptionsRow) shareOptCaptionsRow.hidden = !hasCaptions;
  const tab = companionUi?.getTab?.() || initialTab;
  const tabName = SHARE_TAB_LABELS[tab] || 'Transcript';
  if (shareTimeText) shareTimeText.textContent = \`Start at \${formatTime(engine.elapsedMs)}\`;
  if (shareCompanionText) shareCompanionText.textContent = panelOpen ? \`Companion (Open · \${tabName})\` : 'Companion (Closed)';
  if (shareCaptionsText) shareCaptionsText.textContent = \`Captions (\${captionsOn ? 'On' : 'Off'})\`;
  const activeCh = activeChapterAt(chapters, engine.elapsedMs);
  if (shareUrlInput) {
    shareUrlInput.value = buildShareUrl(
      location.href,
      {
        elapsedMs: engine.elapsedMs,
        chapterId: activeCh?.id,
        chapterStartMs: activeCh?.start_ms,
        panelOpen,
        tab,
        captionsOn,
        hasCaptions,
      },
      {
        includeTime: Boolean(shareOptTime?.checked),
        includeCompanion: Boolean(shareOptCompanion?.checked),
        includeCaptions: Boolean(shareOptCaptions?.checked),
      },
    );
  }
}
viewer.onShare(() => {
  if (shareOptTime) shareOptTime.checked = Math.floor(engine.elapsedMs / 1000) > 0;
  if (shareOptCompanion) shareOptCompanion.checked = true;
  refreshShareMenu();
});
for (const checkbox of [shareOptTime, shareOptCompanion, shareOptCaptions]) {
  checkbox?.addEventListener('change', refreshShareMenu);
}
shareUrlInput?.addEventListener('click', () => shareUrlInput.select());
let shareCopyTimer = 0;
shareCopyBtn?.addEventListener('click', async () => {
  refreshShareMenu();
  const text = shareUrlInput?.value || location.href;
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
    clearTimeout(shareCopyTimer);
    shareCopyBtn.textContent = '✓ Link copied';
    shareCopyTimer = setTimeout(() => { shareCopyBtn.textContent = 'Copy link'; }, 1500);
  } catch {}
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
    const appliedIdx = Number(data.index);
    const appliedClk = Number(data.click);
    if (Number.isFinite(appliedIdx) && Number.isFinite(appliedClk)) {
      appliedDeckStepKey = \`\${appliedIdx}:\${appliedClk}\`;
      if (bundle) {
        const st = deckStateAt(engine.elapsedMs);
        const desiredKey = \`\${st.index}:\${st.click}\`;
        if (appliedDeckStepKey === desiredKey) {
          initialDeckSynced = true;
          clearTimeout(initialDeckRevealTimer);
        } else {
          // A deck SPA (such as Slidev) can finish mounting its step listener after
          // deckFrame.onload and emit its initial 1:0 step; re-dispatch the target step.
          lastDeckStepKey = '';
          pendingDeckSeek = true;
        }
      }
    }
    invalidateRemoteDeckGeometry();
    if (bundle) {
      const sc = activeSceneAt(engine.elapsedMs);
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
  if (data.type !== 'webvideo-embed-command' || event.source !== window.parent) return;
  if (data.action === 'play') play();
  else if (data.action === 'pause') pause();
  else if (data.action === 'restart') restart();
  else if (data.action === 'seek') seek(data.ms);
  else if (data.action === 'setRate' && viewer.setRate(data.rate)) {
    const sc = activeSceneAt(engine.elapsedMs);
    syncHtmlDeckMedia(Boolean(sc && sc.kind === 'html-deck'), true);
    postState(true);
  } else if (data.action === 'setMuted') {
    engine.setMuted(Boolean(data.muted));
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
  command.value = "npx @webvideo/play '" + bundleUrl.href.replaceAll("'", '%27') + "'";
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
        ? 'Could not load the video. Check the URL and the host’s CORS settings.'
        : \`Failed to fetch \${bundleUrl}\`);
    }
    if (!res.ok) throw new Error(\`Failed to load webvideo.json (\${res.status})\`);
    bundle = await res.json();
    if (bundle?.version !== 1 || bundle.format !== 'web' || !Array.isArray(bundle.scenes)) {
      throw new Error('Expected a WebVideo v1 manifest');
    }
    for (const sc of bundle?.scenes ?? []) {
      if (sc.kind === 'html-deck') assetUrl(sc.src);
      else if (sc.kind === 'media') assetUrl(sc.src);
      else if (sc.kind === 'diagram') assetUrl(sc.svg);
      else if (sc.kind === 'webapp-keyframes') assetUrl(sc.manifest);
    }
    for (const cue of bundle?.audio ?? []) assetUrl(cue.src);
    if (bundle.soundtrack) installSoundtrack(bundle.soundtrack);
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
      viewer.logo(logoImg.src);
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
    const thumbnail = chapter => {
      const scene = activeSceneAt(chapter.start_ms);
      if (!scene) return;
      if (scene.kind === 'html-deck') {
        return { url: assetUrl(scene.src), ...bundle.viewport,
          message: { type: 'slidevideo-html-deck-step', ...deckStateAt(chapter.start_ms), seek: true, playing: false } };
      }
      if (scene.kind === 'diagram') return assetUrl(scene.svg);
      if (scene.kind === 'webapp-keyframes') {
        const manifest = flowManifests.get(scene.manifest);
        const frame = manifest && activeKeyframeAt(manifest, chapter.start_ms);
        if (frame) return assetUrl(frame.src);
      }
      if (scene.kind === 'card') {
        const canvas = document.createElement('canvas');
        canvas.width = bundle.viewport.width;
        canvas.height = bundle.viewport.height;
        paintCard(canvas.getContext('2d'), bundle.viewport, scene.card, bundle.branding, brandingLogo);
        return canvas;
      }
    };
    scrubberUi = createSegmentedScrubber(timelineHost, {
      durationMs: Math.max(1, bundle.duration_ms),
      thumbnail,
      chapters,
      onSeek: seek,
    });
    companionUi = createCompanionPanel(companionHost, {
      thumbnail,
      chapters,
      initialTab,
      onSeek: seek,
      onClose: () => trBtn.click(),
      onCopy: detail => postEvent('copy', detail),
      onLinkClick: detail => {
        if (engine.status === 'playing') pause();
        postEvent('link', detail);
      },
      onTabChange: () => refreshShareMenu(),
    });
    setPanelOpen(panelOpen);
    if (!bundle.captions?.cues?.length) {
      ccBtn.style.display = 'none';
    }
    const initialMs = viewer.restore(rootBase, chapters, bundle.duration_ms);
    const initialScene = activeSceneAt(initialMs);
    const startupTasks = [];
    if (initialScene?.kind === 'diagram') {
      startupTasks.push(ensureDiagramSvg(assetUrl(initialScene.svg), initialScene.title));
    }
    if (initialScene?.kind === 'webapp-keyframes') {
      const manifest = flowManifests.get(initialScene.manifest);
      const firstFrame = manifest ? activeKeyframeAt(manifest, initialMs) : null;
      if (firstFrame) startupTasks.push(ensureFrameImage(firstFrame.src));
    }
    const firstAudio = (bundle.audio ?? []).find(cue => cue.end_ms >= initialMs);
    if (firstAudio) startupTasks.push(ensureAudioCue(firstAudio.src).catch(() => {}));
    await Promise.all(startupTasks);
    const titles = presentationTitles(bundle);
    document.title = titles.page;
    if (heroTitleEl) heroTitleEl.textContent = titles.label;
    const features = [];
    if (chapters.length > 1) features.push(chapters.length + ' chapters [ / ]');
    if (chapters.some(ch => ch.transcript?.length)) features.push('Search transcript (/)');
    const resources = [];
    if (chapters.some(ch => ch.snippets?.length)) resources.push('Copy code');
    if (chapters.some(ch => ch.links?.length)) resources.push('Links');
    if (resources.length) trBtn.dataset.resources = resources.join(' · ');
    features.push(...resources);
    if (heroDurEl) heroDurEl.textContent = [formatTime(bundle.duration_ms), ...features].join(' · ');
    if (features.length) {
      trBtn.title = 'Companion (T) · ' + features.join(' · ');
      trBtn.setAttribute('aria-label', trBtn.title);
    }
    engine.report('ready', initialMs);
    stageEl.dataset.loading = 'false';
    prefetchAround(engine.elapsedMs);
    render();
    postState(true);
    if (params.get('autoplay') === '1' || params.get('autoplay') === 'true') {
      play(true);
    }
  } catch (error) {
    engine.report('error', engine.elapsedMs);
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
