import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { activeViewTransform, cameraEffects, geometryRequests } from '../annotation-paint.js';
import type {
  AnnotationGeometry,
  ObservedEvent,
  PresentationInspection,
  ProductionOptions,
  ProgressReporter,
  Schedule,
  Storyboard,
  Viewport,
  VisualArtifact,
} from '../contracts.js';
import { resolveExcalidrawBundle, resolveMermaidBundle } from '../diagram-renderer.js';
import { ProductionError, requireCondition } from '../errors.js';
import { executable } from '../executables.js';
import { packagePath } from '../installation.js';
import { executionSignal } from '../media.js';
import { startCdpScreencast } from './cdp-recorder.js';

export const HTML_DECK_CAPABILITIES = [
  'camera:browser', 'camera:region', 'camera:element', 'camera:text', 'camera:slide',
  'highlight:region', 'highlight:element', 'highlight:text',
  'underline:region', 'underline:element', 'underline:text',
  'spotlight:region', 'spotlight:element', 'spotlight:text',
  'laser:path', 'laser:region', 'laser:element', 'laser:text',
  'stamp:point', 'stamp:region', 'stamp:element', 'stamp:text',
  'arrow:connector', 'arrow:region', 'arrow:element', 'arrow:text',
];

const RECURSIVE_ASSET_EXTS = new Set(['.css', '.js', '.mjs', '.html', '.htm', '.svg']);

export function discoverDeckAssetFiles(deckPath: string, content: string): string[] {
  const entry = resolve(deckPath);
  const entryDir = dirname(entry);
  const found = new Set<string>([entry]);
  const scanned = new Set<string>([entry]);
  const queue: { filePath: string; text: string }[] = [{ filePath: entry, text: content }];
  const patterns = [
    /\b(?:src|href|data-background-(?:image|video|iframe))\s*=\s*["']([^"']+)["']/gi,
    /\burl\(\s*["']?([^"')]+?)["']?\s*\)/gi,
    /@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?/gi,
    /\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["'](\.\.?\/[^"']+)["']/g,
    /\bimport\(\s*["'](\.\.?\/[^"']+)["']\s*\)/g,
    /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g,
  ];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const baseDir = dirname(current.filePath);
    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(current.text)) !== null) {
        const raw = (match[1] ?? '').trim();
        if (!raw || raw.startsWith('#') || raw.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
        const clean = raw.split(/[?#]/)[0];
        if (!clean) continue;
        const candidate = clean.startsWith('/')
          ? resolve(entryDir, clean.replace(/^\/+/, ''))
          : resolve(baseDir, clean);
        try {
          if (existsSync(candidate) && statSync(candidate).isFile()) {
            found.add(candidate);
            if (!scanned.has(candidate) && RECURSIVE_ASSET_EXTS.has(extname(candidate).toLowerCase())) {
              scanned.add(candidate);
              queue.push({ filePath: candidate, text: readFileSync(candidate, 'utf8') });
            }
          }
        } catch {
          // Ignore unreadable or invalid paths
        }
      }
    }
  }
  const [first, ...rest] = [...found];
  return [first, ...rest.sort()];
}

export function rebaseRootRelativeDeckUrls(text: string, fileRelPath: string, deckRootDir: string): string {
  const dirPart = dirname(fileRelPath);
  const depth = dirPart === '.' ? 0 : dirPart.split(/[/\\]/).filter(Boolean).length;
  const relPrefix = depth === 0 ? './' : '../'.repeat(depth);
  const rewrite = (raw: string): string => {
    if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/__slidevideo/')) return raw;
    const suffixIdx = raw.search(/[?#]/);
    const clean = suffixIdx >= 0 ? raw.slice(0, suffixIdx) : raw;
    const suffix = suffixIdx >= 0 ? raw.slice(suffixIdx) : '';
    const trimmed = clean.replace(/^\/+/, '');
    if (!trimmed) return raw;
    const candidate = resolve(deckRootDir, trimmed);
    const rel = relative(deckRootDir, candidate);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return raw;
    try {
      if (!existsSync(candidate) || !statSync(candidate).isFile()) return raw;
    } catch {
      return raw;
    }
    return `${relPrefix}${trimmed}${suffix}`;
  };
  return text
    .replace(/(\b(?:src|href|data-background-(?:image|video|iframe))\s*=\s*["'])(\/[^"']+)(["'])/gi, (_m, pre, url, post) => `${pre}${rewrite(url)}${post}`)
    .replace(/(\burl\(\s*["']?)(\/[^"')]+?)(["']?\s*\))/gi, (_m, pre, url, post) => `${pre}${rewrite(url)}${post}`)
    .replace(/(@import\s+(?:url\(\s*)?["'])(\/[^"']+)(["']\s*\)?)/gi, (_m, pre, url, post) => `${pre}${rewrite(url)}${post}`);
}

function mimeType(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case '.html': case '.htm': return 'text/html; charset=utf-8';
    case '.js': case '.mjs': return 'text/javascript; charset=utf-8';
    case '.css': return 'text/css; charset=utf-8';
    case '.svg': return 'image/svg+xml';
    case '.png': return 'image/png';
    case '.jpg': case '.jpeg': return 'image/jpeg';
    case '.webp': return 'image/webp';
    case '.woff2': return 'font/woff2';
    case '.json': case '.excalidraw': return 'application/json';
    default: return 'application/octet-stream';
  }
}

export type StaticHtmlDeckDiagramRuntime = {
  hasMermaid: boolean;
  mermaidIsModule: boolean;
  hasExcalidraw: boolean;
  excalidrawIsModule: boolean;
};

export function injectDiagramRuntime(
  html: string,
  hasMermaid: boolean,
  mermaidIsModule: boolean,
  hasExcalidraw: boolean,
  excalidrawIsModule: boolean,
  basePrefix = '/__slidevideo',
): string {
  const tags: string[] = [];
  if (hasMermaid) {
    tags.push(
      mermaidIsModule
        ? `<script type="module">import mermaid from '${basePrefix}/vendor/mermaid.js'; globalThis.mermaid = mermaid; globalThis.dispatchEvent(new Event('sv-vendor-ready'));</script>`
        : `<script src="${basePrefix}/vendor/mermaid.js"></script>`,
    );
  }
  if (hasExcalidraw) {
    tags.push(
      excalidrawIsModule
        ? `<script type="module">import * as ExcalidrawUtils from '${basePrefix}/vendor/excalidraw.js'; globalThis.ExcalidrawUtils = ExcalidrawUtils; globalThis.dispatchEvent(new Event('sv-vendor-ready'));</script>`
        : `<script src="${basePrefix}/vendor/excalidraw.js"></script>`,
    );
  }
  tags.push(`<script type="module" src="${basePrefix}/diagram-element.js"></script>`);
  const snippet = tags.join('\n');
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `${snippet}\n</head>`);
  return `${snippet}\n${html}`;
}

export function injectStaticHtmlDeckBridge(
  html: string,
  adapter: 'reveal' | 'marp',
  diagramRuntime?: StaticHtmlDeckDiagramRuntime,
): string {
  const bridge = `<script type="module">
import { measureHtmlDeckRequests } from '../runtime/browser-stage.js';
(() => {
  const adapter = ${JSON.stringify(adapter)};
  let currentSlideIndex = 1;
  let currentClick = 0;
  function applyStep(idx, frag) {
    currentSlideIndex = idx;
    currentClick = frag;
    if (adapter === 'marp') {
      const slides = Array.from(document.querySelectorAll('.marpit > svg[data-marpit-svg], .marpit > section'));
      const targetIdx = Math.max(0, Math.min(slides.length - 1, idx - 1));
      slides.forEach((el, i) => el.classList.toggle('sv-active', i === targetIdx));
      return;
    }
    const w = window;
    const topSections = Array.from(document.querySelectorAll('.reveal .slides > section'));
    const coords = [];
    if (topSections.length) {
      topSections.forEach((sec, h) => {
        const children = Array.from(sec.querySelectorAll(':scope > section'));
        if (children.length) children.forEach((child, v) => coords.push({ el: child, h, v }));
        else coords.push({ el: sec, h, v: 0 });
      });
    } else {
      Array.from(document.querySelectorAll('section'))
        .filter(s => !s.querySelector('section'))
        .forEach((el, h) => coords.push({ el, h, v: 0 }));
    }
    const targetIdx = Math.max(0, Math.min(coords.length - 1, idx - 1));
    const target = coords[targetIdx];
    if (w.Reveal && typeof w.Reveal.slide === 'function' && target) {
      w.Reveal.slide(target.h, target.v, frag > 0 ? frag - 1 : -1);
    } else {
      coords.forEach(({ el: sec }, i) => {
        const active = i === targetIdx;
        sec.classList.toggle('present', active);
        sec.style.display = active ? '' : 'none';
        if (active) {
          const frags = Array.from(sec.querySelectorAll('.fragment'));
          frags.forEach((f, fi) => {
            f.classList.toggle('visible', fi < frag);
            f.classList.toggle('current-fragment', fi === frag - 1);
            f.style.visibility = fi < frag ? 'visible' : 'hidden';
          });
        }
      });
    }
  }
  function notifyApplied(idx, frag) {
    if (window.parent && window.parent !== window) {
      requestAnimationFrame(() => {
        window.parent.postMessage({ type: 'slidevideo-html-deck-step-applied', index: idx, click: frag }, '*');
      });
    }
  }
  let mediaAudioCtx = null;
  const mediaGainNodes = new WeakMap();
  let lastDeckMedia = null;
  let deckPlaying = false;
  const pausedDeckAnimations = new Set();
  function syncDeckAnimations(playing) {
    deckPlaying = playing;
    for (const anim of Array.from(pausedDeckAnimations)) {
      const target = anim.effect && anim.effect.target;
      if (anim.playState === 'finished' || anim.playState === 'idle' || (target instanceof Node && !target.isConnected)) {
        pausedDeckAnimations.delete(anim);
      }
    }
    if (playing) {
      for (const anim of pausedDeckAnimations) {
        try { anim.play(); } catch {}
      }
      pausedDeckAnimations.clear();
      return;
    }
    if (typeof document.getAnimations !== 'function') return;
    for (const anim of document.getAnimations()) {
      if (anim.playState === 'running' || anim.pending) {
        try {
          anim.pause();
          pausedDeckAnimations.add(anim);
        } catch {}
      }
    }
  }
  function reconstructDeckAnimations(elapsedSinceVisualMs, shouldPlay) {
    deckPlaying = shouldPlay;
    if (typeof document.getAnimations !== 'function') return;
    const elapsed = Math.max(0, elapsedSinceVisualMs);
    const seen = new Set();
    for (const anim of [...document.getAnimations(), ...pausedDeckAnimations]) {
      if (seen.has(anim)) continue;
      seen.add(anim);
      const target = anim.effect && anim.effect.target;
      if (target instanceof Node && !target.isConnected) {
        pausedDeckAnimations.delete(anim);
        continue;
      }
      if (anim.playState === 'idle') {
        pausedDeckAnimations.delete(anim);
        continue;
      }
      const timing = anim.effect && typeof anim.effect.getComputedTiming === 'function' ? anim.effect.getComputedTiming() : null;
      const endTime = timing && typeof timing.endTime === 'number' ? timing.endTime : Infinity;
      if (Number.isFinite(endTime) && elapsed >= endTime) {
        try { anim.finish(); } catch {}
        pausedDeckAnimations.delete(anim);
      } else {
        try { anim.currentTime = elapsed; } catch {}
        if (shouldPlay) {
          try { anim.play(); } catch {}
          pausedDeckAnimations.delete(anim);
        } else {
          try {
            anim.pause();
            pausedDeckAnimations.add(anim);
          } catch {}
        }
      }
    }
  }
  function applyMediaAudio(el, shouldMute, volume) {
    const wantAudio = !shouldMute && volume > 0;
    el.muted = !wantAudio;
    const existing = mediaGainNodes.get(el);
    if (!wantAudio) { if (existing) existing.gain.value = 0; return; }
    if (volume > 1 || existing) {
      let node = existing;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!node && AudioCtx) {
        try {
          mediaAudioCtx = mediaAudioCtx || new AudioCtx();
          const src = mediaAudioCtx.createMediaElementSource(el);
          node = mediaAudioCtx.createGain();
          src.connect(node);
          node.connect(mediaAudioCtx.destination);
          mediaGainNodes.set(el, node);
        } catch {}
      }
      if (node) {
        if (mediaAudioCtx && mediaAudioCtx.state === 'suspended') mediaAudioCtx.resume().catch(() => {});
        el.volume = 1;
        node.gain.value = volume;
        return;
      }
    }
    el.volume = Math.max(0, Math.min(1, volume));
  }
  function applyDeckMediaElements(playing, items) {
    for (const item of items) {
      if (!item || typeof item.id !== 'string') continue;
      const el = document.getElementById(item.id);
      if (!(el instanceof HTMLMediaElement)) continue;
      const rate = Number.isFinite(item.rate) && item.rate > 0 ? item.rate : 1;
      if (Math.abs(el.playbackRate - rate) > 0.01) el.playbackRate = rate;
      const wantPlay = Boolean(playing && item.active);
      applyMediaAudio(el, Boolean(item.muted || !wantPlay), Number.isFinite(item.volume) ? item.volume : 1);
      const sec = Math.max(0, Number(item.sourceSec) || 0);
      const thresh = wantPlay && !el.paused ? 0.3 : 0.05;
      if (el.readyState >= 1) {
        if (Math.abs(el.currentTime - sec) > thresh) { try { el.currentTime = sec; } catch {} }
      } else {
        el.addEventListener('loadedmetadata', () => { try { el.currentTime = sec; } catch {} }, { once: true });
      }
      if (wantPlay) { if (el.paused) el.play().catch(() => {}); }
      else if (!el.paused) { el.pause(); }
    }
  }
  function applyDeckMedia(playing, items) {
    lastDeckMedia = { playing, items };
    syncDeckAnimations(playing);
    applyDeckMediaElements(playing, items);
  }
  window.addEventListener('message', event => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'slidevideo-html-deck-step') {
      const idx = Number(data.index) || 1;
      const frag = Math.max(0, Number(data.click) || 0);
      const isSeek = Boolean(data.seek);
      const elapsedMs = Math.max(0, Number(data.elapsedSinceVisualMs) || 0);
      if (typeof data.playing === 'boolean') deckPlaying = data.playing;
      applyStep(idx, frag);
      if (lastDeckMedia) applyDeckMediaElements(lastDeckMedia.playing, lastDeckMedia.items);
      if (isSeek || elapsedMs >= 50) reconstructDeckAnimations(elapsedMs, deckPlaying);
      else syncDeckAnimations(deckPlaying);
      notifyApplied(idx, frag);
    } else if (data.type === 'slidevideo-html-deck-media') {
      applyDeckMedia(Boolean(data.playing), Array.isArray(data.media) ? data.media : []);
    } else if (data.type === 'slidevideo-html-deck-measure' && window.parent && window.parent !== window) {
      const idx = Math.max(1, Number(data.index) || currentSlideIndex || 1);
      const vp = data.viewport && Number(data.viewport.width) > 0 && Number(data.viewport.height) > 0
        ? { width: Number(data.viewport.width), height: Number(data.viewport.height) }
        : { width: 1920, height: 1080 };
      const reqs = Array.isArray(data.requests) ? data.requests : [];
      window.parent.postMessage({
        type: 'slidevideo-html-deck-geometry',
        requestKey: String(data.requestKey || ''),
        ...(typeof data.generation === 'number' ? { generation: data.generation } : {}),
        geometry: measureHtmlDeckRequests(document, adapter, idx, vp, reqs),
      }, '*');
    }
  });
  window.addEventListener('slidevideo-diagram:ready', () => {
    notifyApplied(currentSlideIndex, currentClick);
  });
  if (window.parent && window.parent !== window) {
    const guardNav = event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === 'keydown' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        window.parent.postMessage({ type: 'slidevideo-html-deck-key', key: event.key, code: event.code }, '*');
      }
    };
    for (const type of ['keydown', 'pointerdown', 'click', 'dblclick', 'wheel', 'touchstart']) {
      document.addEventListener(type, guardNav, { capture: true, passive: false });
    }
  }
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', () => {
      applyStep(1, 0);
      notifyApplied(1, 0);
    }, { once: true });
  } else {
    applyStep(1, 0);
    notifyApplied(1, 0);
  }
})();
</script>`;
  const withDiagrams = diagramRuntime
    ? injectDiagramRuntime(
        html,
        diagramRuntime.hasMermaid,
        diagramRuntime.mermaidIsModule,
        diagramRuntime.hasExcalidraw,
        diagramRuntime.excalidrawIsModule,
        '../runtime',
      )
    : html;
  if (/<\/head>/i.test(withDiagrams)) return withDiagrams.replace(/<\/head>/i, `${bridge}\n</head>`);
  return `${bridge}\n${withDiagrams}`;
}

export type HtmlDeckServer = {
  origin: string;
  close(): Promise<void>;
};

export async function startHtmlDeckServer(deckPath: string, renderIndexHtml: () => Promise<string>, bindHost = '127.0.0.1'): Promise<HtmlDeckServer> {
  const rootDir = dirname(resolve(deckPath));
  const diagramElementJs = await readFile(packagePath('dist', 'diagram-element.js'));
  const browserStageJs = await readFile(packagePath('dist', 'browser-stage.js'));
  const annotationPaintJs = await readFile(packagePath('dist', 'annotation-paint.js'));

  let mermaidPath: string | undefined;
  let excalidrawBundle: { path: string; isModule: boolean } | undefined;
  try { mermaidPath = resolveMermaidBundle(rootDir); } catch {}
  try { excalidrawBundle = resolveExcalidrawBundle(rootDir); } catch {}
  const mermaidBytes = mermaidPath ? await readFile(mermaidPath) : undefined;
  const excalidrawBytes = excalidrawBundle ? await readFile(excalidrawBundle.path) : undefined;

  const indexHtml = injectDiagramRuntime(
    await renderIndexHtml(),
    Boolean(mermaidBytes),
    Boolean(mermaidPath?.endsWith('.mjs')),
    Boolean(excalidrawBytes),
    Boolean(excalidrawBundle?.isModule),
  );

  const server: Server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
      if (pathname === '/' || pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(indexHtml);
        return;
      }
      if (pathname === '/__slidevideo/diagram-element.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
        res.end(diagramElementJs);
        return;
      }
      if (pathname === '/__slidevideo/browser-stage.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
        res.end(browserStageJs);
        return;
      }
      if (pathname === '/__slidevideo/annotation-paint.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
        res.end(annotationPaintJs);
        return;
      }
      if (pathname === '/__slidevideo/vendor/mermaid.js' && mermaidBytes) {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
        res.end(mermaidBytes);
        return;
      }
      if (pathname === '/__slidevideo/vendor/excalidraw.js' && excalidrawBytes) {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
        res.end(excalidrawBytes);
        return;
      }
      let decodedPath: string;
      try {
        decodedPath = decodeURIComponent(pathname);
      } catch {
        res.writeHead(400);
        res.end('Bad request');
        return;
      }
      const target = resolve(rootDir, decodedPath.replace(/^\/+/, ''));
      const rel = relative(rootDir, target);
      if (rel.startsWith('..') || isAbsolute(rel) || !existsSync(target) || !statSync(target).isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': mimeType(target) });
      res.end(await readFile(target));
    } catch (error) {
      res.writeHead(500);
      res.end(error instanceof Error ? error.message : String(error));
    }
  });

  const rawBindHost = bindHost.startsWith('[') && bindHost.endsWith(']') ? bindHost.slice(1, -1) : bindHost;
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, rawBindHost, resolveListen);
  });
  const addr = server.address();
  if (!addr || typeof addr !== 'object') throw new ProductionError('DECK_SERVER', 'Failed to bind HTML deck server', 3);
  const displayHost = rawBindHost === '0.0.0.0' ? '127.0.0.1' : rawBindHost === '::' ? '::1' : rawBindHost;
  const urlHost = displayHost.includes(':') ? `[${displayHost}]` : displayHost;
  return {
    origin: `http://${urlHost}:${addr.port}`,
    close: () => new Promise<void>(resolveClose => { server.closeAllConnections(); server.close(() => resolveClose()); }),
  };
}

export async function waitForEmbeddedDiagrams(page: Page): Promise<void> {
  try {
    await page.waitForFunction(() => {
      const els = Array.from(document.querySelectorAll('slidevideo-diagram'));
      return els.every(el => (el as HTMLElement).dataset.rendered === '1' || Boolean((el as HTMLElement).dataset.error));
    }, { timeout: 15000 });
  } catch {
    throw new ProductionError('DIAGRAM_RENDER', 'Timed out waiting for embedded <slidevideo-diagram> elements to render', 5);
  }
  const errors = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('slidevideo-diagram'))
      .map(el => el.dataset.error)
      .filter((msg): msg is string => Boolean(msg)),
  );
  if (errors.length) {
    throw new ProductionError('DIAGRAM_RENDER', `Embedded diagram failed to render: ${errors.join('; ')}`, 5);
  }
}

export function validateHtmlDeck(
  adapterId: string,
  story: Storyboard,
  inspection: PresentationInspection,
  options?: { viewport?: Viewport; schedule?: Schedule },
): void {
  const byId = new Map(inspection.slides.map(slide => [slide.id, slide]));
  const slideSceneIds = new Set<string>();
  const slideSegmentIds = new Set<string>();
  for (const scene of story.scenes) {
    if (!('slide' in scene) || scene.slide === undefined) continue;
    slideSceneIds.add(scene.id);
    const found = byId.get(scene.slide);
    requireCondition(found, 'SLIDE_REFERENCE', `${adapterId}: unknown slide ${scene.slide}`);
    for (const action of scene.actions) {
      if (action.type === 'speak') slideSegmentIds.add(action.segment);
      if (action.type === 'play') {
        throw new ProductionError('MEDIA_CAPABILITY', `${adapterId}: embedded media play actions are not supported; use a standalone media scene instead`, 3);
      }
      if (action.type === 'reveal') {
        requireCondition(action.click <= found.clicks, 'REVEAL_RANGE', `${adapterId}: slide ${scene.slide} has ${found.clicks} fragments, cannot reveal click ${action.click}`);
      }
    }
  }
  for (const cue of story.cues) {
    if (cue.action.type === 'play' && 'segment' in cue.at && slideSegmentIds.has(cue.at.segment)) {
      throw new ProductionError('MEDIA_CAPABILITY', `${adapterId}: embedded media play cues are not supported; use a standalone media scene instead`, 3);
    }
  }
  if (options?.schedule) {
    for (const item of options.schedule.actions) {
      if (item.action.type === 'play' && slideSceneIds.has(item.scene)) {
        throw new ProductionError('MEDIA_CAPABILITY', `${adapterId}: embedded media play actions are not supported; use a standalone media scene instead`, 3);
      }
      if (item.action.type === 'slide' && slideSceneIds.has(item.scene)) {
        requireCondition(byId.has(item.action.target), 'SLIDE_REFERENCE', `${adapterId}: unknown slide ${item.action.target}`);
      }
    }
  }
}

export type HtmlDeckDriver = {
  adapterId: string;
  version: string;
  navigate(page: Page, slideIndex: number, click: number): Promise<void>;
  stageSelectorExpr: string;
};

export async function executeHtmlDeckCapture(
  driver: HtmlDeckDriver,
  origin: string,
  inspection: PresentationInspection,
  schedule: Schedule,
  directory: string,
  options: ProductionOptions,
  progress?: ProgressReporter,
): Promise<VisualArtifact> {
  const signal = executionSignal();
  signal?.throwIfAborted();
  await mkdir(directory, { recursive: true });
  const browser: Browser = await chromium.launch({ headless: true, executablePath: executable('browser') });
  try {
    const { width, height } = options.viewBox ?? options.output;
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: options.output.width / width });
    const page = await context.newPage();
    await page.goto(origin, { waitUntil: 'load' });
    await waitForEmbeddedDiagrams(page);

    const slideIndexById = new Map(inspection.slides.map(s => [s.id, s.index]));
    const slideIdByIndex = new Map(inspection.slides.map(s => [s.index, s.id]));
    const requests = geometryRequests(schedule);
    const events: ObservedEvent[] = [];

    const measureRequestOnPage = async (req: (typeof requests)[number], slideIndex: number) =>
      page.evaluate(async ({ request, idx, stageExpr }: { request: (typeof requests)[number]; idx: number; stageExpr: string }) => {
        const { measureStageRequest } = await import('/__slidevideo/browser-stage.js' as string);
        const stageFn = new Function('index', `return (${stageExpr})(index);`);
        const host = { getStage: (i: number) => stageFn(i) };
        return measureStageRequest(host, request, { slide: request.slide, visit: request.visit, click: request.click, index: idx });
      }, { request: req, idx: slideIndex, stageExpr: driver.stageSelectorExpr });

    // Pre-measure camera target requests so browser-side camera transforms have untransformed slide-space bounds
    const cameraGeometry: AnnotationGeometry[] = [];
    if (schedule.camera?.length) {
      const cameraKeys = new Set(schedule.camera.map(c => `${c.scene}\0${c.slide}\0${c.visit}\0${c.click}`));
      let currentStateKey = '';
      for (const req of requests) {
        if (!cameraKeys.has(`${req.scene}\0${req.slide}\0${req.visit}\0${req.click}`)) continue;
        const stateKey = `${req.slide}\0${req.click}`;
        const slideIndex = slideIndexById.get(req.slide) ?? 1;
        if (stateKey !== currentStateKey) {
          await driver.navigate(page, slideIndex, req.click);
          await waitForEmbeddedDiagrams(page);
          currentStateKey = stateKey;
        }
        const m = await measureRequestOnPage(req, slideIndex);
        cameraGeometry.push({
          key: req.key,
          target: req.target,
          scene: req.scene,
          slide: req.slide,
          visit: req.visit,
          click: req.click,
          start_ms: req.start_ms,
          end_ms: req.end_ms,
          observed_start_ms: req.start_ms,
          observed_end_ms: req.end_ms,
          viewport: m.viewport,
          content: m.content,
          fragments: m.fragments,
          samples: 1,
        });
      }
    }

    const cameras = cameraEffects(schedule.camera ?? [], cameraGeometry);
    const firstSlideAction = schedule.actions.find(a => a.action.type === 'slide');
    const initialSlideIndex = firstSlideAction && firstSlideAction.action.type === 'slide'
      ? (slideIndexById.get(firstSlideAction.action.target) ?? 1)
      : 1;
    await driver.navigate(page, initialSlideIndex, 0);
    await waitForEmbeddedDiagrams(page);

    type LiveObservation = {
      request: (typeof requests)[number];
      viewport: Viewport;
      content: AnnotationGeometry['content'];
      fragments: AnnotationGeometry['fragments'];
      observed_start_ms: number;
      observed_end_ms: number;
      samples: number;
      closed: boolean;
    };
    const observations = new Map<number, LiveObservation>();
    const rectClose = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }, eps = 0.005) =>
      Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps && Math.abs(a.width - b.width) <= eps && Math.abs(a.height - b.height) <= eps;

    const sampleActiveRequests = async (
      elapsed: number,
      slideIdx: number,
      click: number,
      forceClosing = false,
    ) => {
      const activeSlideId = slideIdByIndex.get(slideIdx);
      if (!activeSlideId) return;
      const cameraActive = Boolean(cameras.length && activeViewTransform(cameras, elapsed));
      for (let i = 0; i < requests.length; i++) {
        const req = requests[i];
        if (req.slide !== activeSlideId || req.click !== click) continue;
        const obs = observations.get(i);
        if (obs?.closed) continue;
        const inWindow = elapsed >= req.start_ms && elapsed < req.end_ms;
        const atOrPastEnd = elapsed >= req.end_ms;
        const isClosingSample = Boolean(obs && (atOrPastEnd || (forceClosing && elapsed >= req.start_ms)));
        const shouldSample = (!obs && inWindow) || isClosingSample;
        if (!shouldSample) continue;
        // Skip sampling while browser camera CSS transform is distorting DOM bounding boxes
        if (cameraActive && obs) {
          obs.observed_end_ms = elapsed;
          obs.samples++;
          if (isClosingSample) obs.closed = true;
          continue;
        }
        const m = await measureRequestOnPage(req, slideIdx);
        if (!obs) {
          observations.set(i, {
            request: req,
            viewport: m.viewport,
            content: m.content,
            fragments: m.fragments,
            observed_start_ms: elapsed,
            observed_end_ms: elapsed,
            samples: 1,
            closed: false,
          });
        } else {
          if (!cameraActive) {
            const moved = obs.fragments.length !== m.fragments.length
              || !rectClose(obs.content, m.content, 2)
              || obs.fragments.some((frag, idx) => !rectClose(frag, m.fragments[idx]));
            if (moved) {
              throw new ProductionError(
                'ANNOTATION_TARGET_MOVED',
                `${driver.adapterId}: target ${req.key} moved during scene ${req.scene} on slide ${req.slide}`,
                5,
              );
            }
          }
          obs.observed_end_ms = elapsed;
          obs.samples++;
          if (isClosingSample) obs.closed = true;
        }
      }
    };

    const outFile = join(directory, 'capture.mp4');
    progress?.(`Recording ${driver.adapterId} presentation`);
    const visualActions = schedule.actions
      .filter(a => a.action.type === 'slide' || a.action.type === 'reveal')
      .sort((a, b) => a.start_ms - b.start_ms);

    const screencast = await startCdpScreencast(page, outFile, options.output);
    try {
      const startTime = screencast.startMs;
      let actionIdx = 0;
      let currentSlideIdx = initialSlideIndex;
      let currentClick = 0;
      while (true) {
        signal?.throwIfAborted();
        const elapsed = performance.now() - startTime;
        while (actionIdx < visualActions.length && visualActions[actionIdx].start_ms <= elapsed) {
          await sampleActiveRequests(elapsed, currentSlideIdx, currentClick, true);
          const item = visualActions[actionIdx++];
          if (item.action.type === 'slide') {
            currentSlideIdx = slideIndexById.get(item.action.target) ?? 1;
            currentClick = 0;
            await driver.navigate(page, currentSlideIdx, 0);
            events.push({ id: item.id, type: 'slide', scheduled_ms: item.start_ms, observed_ms: performance.now() - startTime });
          } else if (item.action.type === 'reveal') {
            currentClick = item.action.click;
            await driver.navigate(page, currentSlideIdx, currentClick);
            events.push({ id: item.id, type: 'reveal', scheduled_ms: item.start_ms, observed_ms: performance.now() - startTime });
          }
        }
        await sampleActiveRequests(elapsed, currentSlideIdx, currentClick, false);
        if (cameras.length) {
          await page.evaluate(async ({ cams, t, idx, stageExpr }: { cams: typeof cameras; t: number; idx: number; stageExpr: string }) => {
            const { activeViewTransform } = await import('/__slidevideo/annotation-paint.js' as string);
            const { applyStageCamera } = await import('/__slidevideo/browser-stage.js' as string);
            const stageFn = new Function('index', `return (${stageExpr})(index);`);
            const elements = stageFn(idx);
            applyStageCamera(elements, activeViewTransform(cams, t));
          }, { cams: cameras, t: elapsed, idx: currentSlideIdx, stageExpr: driver.stageSelectorExpr });
        }
        if (elapsed >= schedule.duration_ms) {
          await sampleActiveRequests(elapsed, currentSlideIdx, currentClick, true);
          break;
        }
        await new Promise(resolve => setTimeout(resolve, Math.min(33, Math.max(5, schedule.duration_ms - elapsed))));
      }
    } finally {
      await screencast.stop();
    }

    const geometry: AnnotationGeometry[] = requests.map((req, idx) => {
      const obs = observations.get(idx);
      const fallback = cameraGeometry.find(g => g.key === req.key && g.scene === req.scene && g.slide === req.slide && g.visit === req.visit && g.click === req.click);
      const chosen = obs ?? fallback;
      requireCondition(chosen, 'ANNOTATION_GEOMETRY', `${driver.adapterId}: target ${req.key} was never observed during playback`, 5);
      return {
        key: req.key,
        target: req.target,
        scene: req.scene,
        slide: req.slide,
        visit: req.visit,
        click: req.click,
        start_ms: req.start_ms,
        end_ms: req.end_ms,
        observed_start_ms: obs ? obs.observed_start_ms : req.start_ms,
        observed_end_ms: obs ? obs.observed_end_ms : req.end_ms,
        viewport: chosen.viewport,
        content: chosen.content,
        fragments: chosen.fragments,
        samples: obs ? obs.samples : 1,
      };
    });

    const mapping = { offset_ms: 0, rate: 1, trim_start_ms: 0, trim_end_ms: schedule.duration_ms };
    return {
      version: 1,
      file: outFile,
      properties: { width: options.output.width, height: options.output.height, duration_ms: schedule.duration_ms, fps: options.output.fps, has_audio: false },
      events,
      origin: { method: 'opening_markers', uncertainty_ms: 0, mapping },
      timing: { version: 1, status: 'not_evaluated', target_ms: 100, uncertainty_ms: 0, mapping, checks: [], coverage: [], gaps: [`${driver.adapterId} capture leaves timing unevaluated unless verified.`] },
      ...(geometry.length ? { annotation_geometry: geometry } : {}),
      camera_mode: 'browser',
      provenance: { adapter: driver.adapterId, version: driver.version },
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

export async function inspectHtmlDeckTargets(
  driver: HtmlDeckDriver,
  origin: string,
  inspection: PresentationInspection,
  viewport: Viewport,
): Promise<NonNullable<PresentationInspection['annotation_targets']>> {
  const browser = await chromium.launch({ headless: true, executablePath: executable('browser') });
  try {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.goto(origin, { waitUntil: 'load' });
    await waitForEmbeddedDiagrams(page);
    const results: NonNullable<PresentationInspection['annotation_targets']> = [];
    for (const slide of inspection.slides) {
      await driver.navigate(page, slide.index, 0);
      await waitForEmbeddedDiagrams(page);
      const targets = await page.evaluate(async ({ idx, stageExpr }: { idx: number; stageExpr: string }) => {
        const { inspectStageTargets } = await import('/__slidevideo/browser-stage.js' as string);
        const stageFn = new Function('index', `return (${stageExpr})(index);`);
        const host = { getStage: (i: number) => stageFn(i) };
        return inspectStageTargets(host, idx) as { identity: string; description: string }[];
      }, { idx: slide.index, stageExpr: driver.stageSelectorExpr });
      results.push({ slide: slide.id, clicks: slide.clicks, targets });
    }
    return results;
  } finally {
    await browser.close().catch(() => {});
  }
}

function buildHtmlDeckPreviewBridge(options: {
  adapterId: string;
  stageSelectorExpr: string;
  parentOrigin: string;
  schedule: Schedule;
  slides: PresentationInspection['slides'];
}): string {
  const payload = JSON.stringify({
    adapterId: options.adapterId,
    parentOrigin: options.parentOrigin,
    schedule: options.schedule,
    slides: options.slides,
  }).replace(/</g, '\\u003c');
  return `<script type="module">
import {
  activeViewTransform,
  annotationPaint,
  arrowPaint,
  arrowVisible,
  cameraEffects,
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
} from '/__slidevideo/annotation-paint.js';
import { applyStageCamera, measureStageRequest } from '/__slidevideo/browser-stage.js';

const cfg = ${payload};
const stageFn = (${options.stageSelectorExpr});
const host = { getStage: idx => stageFn(idx) };
const slideIndexById = new Map(cfg.slides.map(s => [s.id, s.index]));
const navActions = cfg.schedule.actions
  .filter(a => a.action.type === 'slide' || a.action.type === 'reveal')
  .sort((a, b) => a.start_ms - b.start_ms);

const previewCanvases = [];
let measureCtx = null;
const measureText = (font, text) => {
  measureCtx ||= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 12;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
};

function navigateTo(slideIndex, click) {
  if (cfg.adapterId === 'reveal') {
    const topSections = Array.from(document.querySelectorAll('.reveal .slides > section'));
    const coords = [];
    if (topSections.length) {
      topSections.forEach((sec, h) => {
        const children = Array.from(sec.querySelectorAll(':scope > section'));
        if (children.length) children.forEach((child, v) => coords.push({ el: child, h, v }));
        else coords.push({ el: sec, h, v: 0 });
      });
    } else {
      Array.from(document.querySelectorAll('section'))
        .filter(s => !s.querySelector('section'))
        .forEach((el, h) => coords.push({ el, h, v: 0 }));
    }
    const targetIndex = Math.max(0, Math.min(coords.length - 1, slideIndex - 1));
    const target = coords[targetIndex];
    if (window.Reveal && typeof window.Reveal.slide === 'function' && target) {
      window.Reveal.slide(target.h, target.v, click > 0 ? click - 1 : -1);
    } else {
      coords.forEach(({ el: sec }, i) => {
        const active = i === targetIndex;
        sec.classList.toggle('present', active);
        sec.style.display = active ? '' : 'none';
        if (active) {
          Array.from(sec.querySelectorAll('.fragment')).forEach((el, fi) => {
            el.classList.toggle('visible', fi < click);
            el.style.visibility = fi < click ? 'visible' : 'hidden';
          });
        }
      });
    }
  } else {
    const slides = Array.from(document.querySelectorAll('.marpit > svg[data-marpit-svg], .marpit > section'));
    slides.forEach((el, i) => el.classList.toggle('sv-active', i === slideIndex - 1));
  }
}

function stateAt(ms) {
  let slideId = cfg.slides[0]?.id ?? '';
  let click = 0;
  for (const item of navActions) {
    if (item.start_ms > ms + 0.5) break;
    if (item.action.type === 'slide') {
      slideId = item.action.target;
      click = 0;
    } else if (item.action.type === 'reveal') {
      click = item.action.click;
    }
  }
  return { slideId, slideIndex: slideIndexById.get(slideId) ?? 1, click };
}

async function settleNavigation(slideIndex) {
  await new Promise(resolve => requestAnimationFrame(() => resolve()));
  try {
    const { stage } = stageFn(slideIndex);
    const targets = [stage, stage?.parentElement].filter(Boolean);
    const anims = targets.flatMap(el => (typeof el.getAnimations === 'function' ? el.getAnimations() : []));
    if (anims.length) {
      await Promise.race([
        Promise.all(anims.map(a => a.finished.catch(() => {}))),
        new Promise(resolve => setTimeout(resolve, 2000)),
      ]);
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
    }
  } catch {}
}

function waitForDiagrams() {
  return Promise.race([
    new Promise(resolve => {
      const check = () => {
        const els = Array.from(document.querySelectorAll('slidevideo-diagram'));
        if (els.every(el => el.dataset.rendered === '1' || el.dataset.error)) resolve();
        else setTimeout(check, 40);
      };
      check();
    }),
    new Promise(resolve => setTimeout(resolve, 5000)),
  ]);
}

const requests = geometryRequests(cfg.schedule);
const measuredGeometry = [];
const measuredIndices = new Set();
let geometryPromise = null;
let geometryAttempts = 0;
const MAX_GEOMETRY_ATTEMPTS = 2;
const diagramsReady = waitForDiagrams();

let activeSlideKey = '';
let status = 'ready';
let elapsedMs = 0;
let playOrigin = 0;
let playbackRate = 1;
let playOffset = 0;
let rafId = 0;

function currentPlaybackMs() {
  if (status === 'playing') {
    return Math.min(cfg.schedule.duration_ms, playOffset + (performance.now() - playOrigin) * playbackRate);
  }
  return playOffset;
}

let stampFontsLoaded = false;
let stampFontsPromise = null;
function ensureStampFonts() {
  if (stampFontsLoaded) return Promise.resolve();
  if (stampFontsPromise) return stampFontsPromise;
  const needsFonts = (cfg.schedule.annotations ?? []).some(ann => ann.effect === 'stamp' && ann.appearance?.text !== undefined);
  if (!needsFonts) {
    stampFontsLoaded = true;
    return Promise.resolve();
  }
  stampFontsPromise = (async () => {
    try {
      const origin = activeParentOrigin;
      const res = await fetch(\`\${origin}/fonts/manifest.json\`);
      if (!res.ok) return;
      const specs = await res.json();
      const descriptors = specs.flatMap(spec => spec.files.map(entry => ({ family: spec.family, ...entry })));
      const loaded = await Promise.all(descriptors.map(entry =>
        new FontFace(entry.family, \`url(\${origin}/fonts/\${entry.file}) format('woff2')\`, {
          weight: '400 800',
          style: entry.style,
          unicodeRange: entry.unicodeRange,
        }).load(),
      ));
      for (const face of loaded) document.fonts.add(face);
      await document.fonts.ready;
      stampFontsLoaded = true;
    } catch {}
  })().finally(() => { stampFontsPromise = null; });
  return stampFontsPromise;
}

async function ensureGeometry() {
  await diagramsReady;
  await ensureStampFonts();
  if (measuredIndices.size >= requests.length) return;
  if (geometryPromise) {
    await geometryPromise;
    return;
  }
  if (geometryAttempts >= MAX_GEOMETRY_ATTEMPTS) return;
  geometryAttempts += 1;
  let navigated = false;
  geometryPromise = (async () => {
    let lastKey = '';
    for (let i = 0; i < requests.length; i++) {
      if (measuredIndices.has(i)) continue;
      const req = requests[i];
      const slideIndex = slideIndexById.get(req.slide) ?? 1;
      const key = req.slide + '\\0' + req.click;
      if (key !== lastKey) {
        activeSlideKey = '';
        navigated = true;
        navigateTo(slideIndex, req.click);
        await settleNavigation(slideIndex);
        lastKey = key;
      }
      try {
        const m = measureStageRequest(host, req, { slide: req.slide, visit: req.visit, click: req.click, index: slideIndex });
        measuredGeometry.push({
          key: req.key,
          target: req.target,
          scene: req.scene,
          slide: req.slide,
          visit: req.visit,
          click: req.click,
          start_ms: req.start_ms,
          end_ms: req.end_ms,
          observed_start_ms: req.start_ms,
          observed_end_ms: req.end_ms,
          viewport: m.viewport,
          content: m.content,
          fragments: m.fragments,
          samples: 2,
        });
        measuredIndices.add(i);
      } catch {}
    }
  })().finally(() => {
    geometryPromise = null;
    if (navigated) {
      activeSlideKey = '';
      renderAt(currentPlaybackMs());
    }
  });
  await geometryPromise;
}

function renderAt(ms) {
  if (geometryPromise) return;
  if (measuredIndices.size < requests.length && geometryAttempts < MAX_GEOMETRY_ATTEMPTS) {
    void ensureGeometry();
    return;
  }
  const { slideId, slideIndex, click } = stateAt(ms);
  const key = slideId + '\\0' + click;
  if (key !== activeSlideKey) {
    navigateTo(slideIndex, click);
    activeSlideKey = key;
  }
  const cameras = cameraEffects(cfg.schedule.camera ?? [], measuredGeometry);
  const view = activeViewTransform(cameras, ms);
  try {
    applyStageCamera(stageFn(slideIndex), view);
  } catch {}
  const w = window.innerWidth || 1920;
  const h = window.innerHeight || 1080;
  const effects = [...cameras];
  for (const ann of cfg.schedule.annotations ?? []) {
    if (ms < ann.start_ms || ms >= ann.end_ms) continue;
    const allowOffscreen = (cfg.schedule.camera ?? []).some(
      cam => cam.scene === ann.scene && cam.visit === ann.visit && cam.start_ms < ann.end_ms && cam.end_ms > ann.start_ms,
    );
    if (ann.effect === 'highlight' || ann.effect === 'underline' || ann.effect === 'spotlight') {
      const rec = findTargetGeometry(measuredGeometry, ann, ann.target);
      if (!rec) continue;
      const p = annotationPaint(ann, rec, { allowOffscreen });
      if (p.effect === 'underline' && !underlineFragmentsVisible(p)) continue;
      if (p.effect === 'spotlight' && !allowOffscreen && !spotlightAperturesVisible(p)) continue;
      effects.push(p);
    } else if (ann.effect === 'laser') {
      const slideRec = findTargetGeometry(measuredGeometry, ann, { type: 'slide' });
      if (!slideRec) continue;
      const p = laserPaint(ann, slideRec, t => findTargetGeometry(measuredGeometry, ann, t)?.fragments, { allowOffscreen });
      if (allowOffscreen || laserVisible(p)) effects.push(p);
    } else if (ann.effect === 'stamp') {
      const t = ann.target.type === 'point' ? { type: 'slide' } : ann.target;
      const rec = findTargetGeometry(measuredGeometry, ann, t);
      if (!rec) continue;
      const p = stampPaint(ann, rec, measureText, { allowOffscreen });
      if (!p.overflow_error && (allowOffscreen || stampVisible(p))) effects.push(p);
    } else if (ann.effect === 'arrow') {
      const slideRec = findTargetGeometry(measuredGeometry, ann, { type: 'slide' });
      if (!slideRec) continue;
      const p = arrowPaint(ann, slideRec, t => findTargetGeometry(measuredGeometry, ann, t)?.fragments, { allowOffscreen });
      if (!p.degenerate_reason && (allowOffscreen || arrowVisible(p))) effects.push(p);
    }
  }
  const spotlightActive = hasActiveSpotlight(effects, ms);
  const arrowActive = hasActiveArrow(effects, ms);
  const stampActive = hasActiveStamp(effects, ms);
  const laserActive = hasActiveLaser(effects, ms);
  const groups = groupEffectsByBlend(effects, ms);
  const planeCount = (spotlightActive ? 1 : 0) + groups.length + (arrowActive ? 1 : 0) + (stampActive ? 1 : 0) + (laserActive ? 1 : 0);
  while (previewCanvases.length > planeCount) previewCanvases.pop().remove();
  const paintPlane = (index, blend, draw) => {
    let canvas = previewCanvases[index];
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.dataset.slidevideoCanvas = String(index);
      canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:999999;';
      document.body.appendChild(canvas);
      previewCanvases.push(canvas);
    }
    if (canvas.style.mixBlendMode !== blend) canvas.style.mixBlendMode = blend;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, w, h);
    if (view) {
      const { content: c, source: s, scale } = view;
      context.save();
      context.beginPath();
      context.rect(c.x, c.y, c.width, c.height);
      context.clip();
      context.translate(c.x, c.y);
      context.scale(scale, scale);
      context.translate(-s.x, -s.y);
      draw(context);
      context.restore();
    } else {
      draw(context);
    }
  };
  let offset = 0;
  if (spotlightActive) {
    paintPlane(0, 'normal', context => { paintSpotlightMask(context, effects, ms); });
    offset = 1;
  }
  for (const [index, group] of groups.entries()) {
    paintPlane(offset + index, group.blend === 'darken' ? 'darken' : 'normal', context => {
      paintPrimitives(context, group.primitives, { backdrop: false });
    });
  }
  let topOffset = offset + groups.length;
  if (arrowActive) {
    paintPlane(topOffset, 'normal', context => { paintArrows(context, effects, ms); });
    topOffset += 1;
  }
  if (stampActive) {
    paintPlane(topOffset, 'normal', context => { paintStamps(context, effects, ms); });
    topOffset += 1;
  }
  if (laserActive) {
    paintPlane(topOffset, 'normal', context => { paintLasers(context, effects, ms); });
  }
}

const parentUrl = new URL(cfg.parentOrigin);
const allowAnyHost = parentUrl.hostname === '0.0.0.0' || parentUrl.hostname === '[::]';
let activeParentOrigin = allowAnyHost
  ? (document.referrer ? new URL(document.referrer).origin : \`\${location.protocol}//\${location.hostname}:\${parentUrl.port}\`)
  : cfg.parentOrigin;
function isTrustedParentOrigin(origin) {
  if (origin === activeParentOrigin) return true;
  if (!allowAnyHost) return false;
  try {
    const u = new URL(origin);
    return u.protocol === parentUrl.protocol && u.port === parentUrl.port;
  } catch {
    return false;
  }
}

function post(nextStatus, ms, seekId) {
  status = nextStatus;
  elapsedMs = ms;
  window.parent.postMessage({
    type: 'slidevideo-preview-state',
    status,
    elapsedMs,
    ...(typeof seekId === 'number' ? { seekId } : {}),
  }, activeParentOrigin);
}

function tick() {
  if (status !== 'playing') return;
  const now = currentPlaybackMs();
  renderAt(now);
  if (now >= cfg.schedule.duration_ms) {
    playOffset = cfg.schedule.duration_ms;
    post('ended', now);
    return;
  }
  elapsedMs = now;
  rafId = requestAnimationFrame(tick);
}

window.addEventListener('message', event => {
  if (!isTrustedParentOrigin(event.origin)) return;
  activeParentOrigin = event.origin;
  const msg = event.data;
  if (!msg || msg.type !== 'slidevideo-preview') return;
  if (msg.action === 'hello') {
    void ensureGeometry().then(() => {
      renderAt(0);
      post('ready', 0);
    });
  } else if (msg.action === 'rate' && Number.isFinite(msg.rate)) {
    if (status === 'playing') {
      playOffset = currentPlaybackMs();
      playOrigin = performance.now();
    }
    playbackRate = Math.max(.5, Math.min(2, msg.rate));
  } else if (msg.action === 'play') {
    if (playOffset >= cfg.schedule.duration_ms) playOffset = 0;
    playOrigin = performance.now();
    post('playing', playOffset);
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(tick);
  } else if (msg.action === 'pause') {
    if (status === 'playing') playOffset = currentPlaybackMs();
    cancelAnimationFrame(rafId);
    renderAt(playOffset);
    post('paused', playOffset);
  } else if (msg.action === 'restart') {
    cancelAnimationFrame(rafId);
    playOffset = 0;
    activeSlideKey = '';
    renderAt(0);
    post('ready', 0);
  } else if (msg.action === 'seek') {
    cancelAnimationFrame(rafId);
    playOffset = Math.max(0, Math.min(cfg.schedule.duration_ms, Number(msg.positionMs) || 0));
    playOrigin = performance.now();
    renderAt(playOffset);
    const nextStatus = status === 'playing' ? 'playing' : 'paused';
    post(nextStatus, playOffset, msg.seekId);
    if (nextStatus === 'playing') rafId = requestAnimationFrame(tick);
  }
});

// Wait for embedded <slidevideo-diagram> elements and settled geometry before announcing ready
void ensureGeometry().then(() => {
  renderAt(0);
  post('ready', 0);
});
</script>`;
}

export async function startHtmlDeckPreview(
  deckPath: string,
  driver: HtmlDeckDriver,
  inspection: PresentationInspection,
  schedule: Schedule,
  parentOrigin: string,
  getHtml: () => Promise<string>,
): Promise<{ server: HtmlDeckServer; url: string }> {
  const bridge = buildHtmlDeckPreviewBridge({
    adapterId: driver.adapterId,
    stageSelectorExpr: driver.stageSelectorExpr,
    parentOrigin,
    schedule,
    slides: inspection.slides,
  });
  const bindHost = (() => {
    try {
      return new URL(parentOrigin).hostname;
    } catch {
      return '127.0.0.1';
    }
  })();
  const server = await startHtmlDeckServer(deckPath, async () => {
    const html = await getHtml();
    return html.includes('</body>') ? html.replace('</body>', `${bridge}\n</body>`) : `${html}\n${bridge}`;
  }, bindHost);
  return { server, url: `${server.origin}/` };
}
