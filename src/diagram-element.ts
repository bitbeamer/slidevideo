// Browser-safe <slidevideo-diagram> Web Component for .svg, .mmd (Mermaid), and .excalidraw files.
// Zero Node imports so it can run in Chromium (DiagramAdapter, Slidev, Reveal.js, Marp) and static web exports.

const SVG_NS = 'http://www.w3.org/2000/svg';

type ExcalidrawElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  name?: string | null;
  groupIds?: string[];
  isDeleted?: boolean;
};

type ExcalidrawFile = {
  elements?: ExcalidrawElement[];
  appState?: Record<string, unknown>;
  files?: Record<string, unknown>;
};

function inferKind(src: string, explicit?: string | null): 'svg' | 'mermaid' | 'excalidraw' {
  if (explicit === 'svg' || explicit === 'mermaid' || explicit === 'excalidraw') return explicit;
  const clean = src.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.excalidraw')) return 'excalidraw';
  if (clean.endsWith('.mmd') || clean.endsWith('.mermaid')) return 'mermaid';
  return 'svg';
}

function attachExcalidrawAnchors(svg: SVGSVGElement, elements: readonly ExcalidrawElement[], padding = 24): void {
  const visible = elements.filter(el => !el.isDeleted && Number.isFinite(el.x) && Number.isFinite(el.y));
  if (!visible.length) return;
  let minX = Infinity;
  let minY = Infinity;
  for (const el of visible) {
    const x0 = Math.min(el.x, el.x + (el.width || 0));
    const y0 = Math.min(el.y, el.y + (el.height || 0));
    if (x0 < minX) minX = x0;
    if (y0 < minY) minY = y0;
  }
  const offsetX = padding - minX;
  const offsetY = padding - minY;
  const anchorLayer = document.createElementNS(SVG_NS, 'g');
  anchorLayer.setAttribute('data-slidevideo-anchors', 'excalidraw');
  anchorLayer.setAttribute('pointer-events', 'none');

  const groupBounds = new Map<string, { x0: number; y0: number; x1: number; y1: number }>();
  for (const el of visible) {
    const x0 = Math.min(el.x, el.x + (el.width || 0)) + offsetX;
    const y0 = Math.min(el.y, el.y + (el.height || 0)) + offsetY;
    const x1 = Math.max(el.x, el.x + (el.width || 0)) + offsetX;
    const y1 = Math.max(el.y, el.y + (el.height || 0)) + offsetY;
    const w = Math.max(1, x1 - x0);
    const h = Math.max(1, y1 - y0);

    if (el.id && !svg.getElementById(el.id)) {
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('id', el.id);
      rect.setAttribute('data-excalidraw-id', el.id);
      if (el.type === 'frame' && el.name) rect.setAttribute('data-frame', el.name);
      rect.setAttribute('x', String(x0));
      rect.setAttribute('y', String(y0));
      rect.setAttribute('width', String(w));
      rect.setAttribute('height', String(h));
      rect.setAttribute('fill', 'transparent');
      rect.setAttribute('stroke', 'none');
      anchorLayer.appendChild(rect);
    }
    for (const gid of el.groupIds ?? []) {
      const cur = groupBounds.get(gid);
      if (!cur) groupBounds.set(gid, { x0, y0, x1, y1 });
      else {
        cur.x0 = Math.min(cur.x0, x0);
        cur.y0 = Math.min(cur.y0, y0);
        cur.x1 = Math.max(cur.x1, x1);
        cur.y1 = Math.max(cur.y1, y1);
      }
    }
  }
  for (const [gid, bounds] of groupBounds) {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('data-group', gid);
    rect.setAttribute('x', String(bounds.x0));
    rect.setAttribute('y', String(bounds.y0));
    rect.setAttribute('width', String(Math.max(1, bounds.x1 - bounds.x0)));
    rect.setAttribute('height', String(Math.max(1, bounds.y1 - bounds.y0)));
    rect.setAttribute('fill', 'transparent');
    rect.setAttribute('stroke', 'none');
    anchorLayer.appendChild(rect);
  }
  svg.appendChild(anchorLayer);
}

async function waitForGlobal<T>(getter: () => T | undefined, timeoutMs = 8000): Promise<T | undefined> {
  const immediate = getter();
  if (immediate) return immediate;
  return new Promise(resolve => {
    const start = performance.now();
    const check = () => {
      const val = getter();
      if (val) { cleanup(); resolve(val); return; }
      if (performance.now() - start >= timeoutMs) { cleanup(); resolve(undefined); return; }
    };
    const timer = window.setInterval(check, 25);
    const onReady = () => check();
    const cleanup = () => {
      window.clearInterval(timer);
      window.removeEventListener('sv-vendor-ready', onReady);
    };
    window.addEventListener('sv-vendor-ready', onReady);
  });
}

let mermaidSeq = 0;
const vendorLoadPromises = new Map<string, Promise<void>>();

function ensureVendorRuntime(kind: 'mermaid' | 'excalidraw'): Promise<void> {
  const existing = vendorLoadPromises.get(kind);
  if (existing) return existing;
  const url = kind === 'mermaid' ? '/__slidevideo/vendor/mermaid.js' : '/__slidevideo/vendor/excalidraw.js';
  const promise = (async () => {
    try {
      const head = await fetch(url, { method: 'HEAD' });
      if (!head.ok) return;
      const isModule = head.headers.get('x-slidevideo-module') === '1';
      if (isModule) {
        const mod = await import(/* @vite-ignore */ url) as Record<string, unknown>;
        const g = globalThis as unknown as Record<string, unknown>;
        if (kind === 'mermaid') {
          g.mermaid = mod.default ?? mod.mermaid ?? mod;
        } else {
          g.ExcalidrawUtils = mod;
        }
        window.dispatchEvent(new Event('sv-vendor-ready'));
        return;
      }
      await new Promise<void>(resolve => {
        const script = document.createElement('script');
        script.src = url;
        script.onload = () => {
          window.dispatchEvent(new Event('sv-vendor-ready'));
          resolve();
        };
        script.onerror = () => resolve();
        document.head.appendChild(script);
      });
    } catch {
      // Host may inject vendor scripts directly; waitForGlobal handles that path.
    }
  })();
  vendorLoadPromises.set(kind, promise);
  return promise;
}

export class SlideVideoDiagramElement extends HTMLElement {
  static observedAttributes = ['src', 'kind', 'theme'];

  #renderVersion = 0;

  connectedCallback() {
    void this.#render();
  }

  attributeChangedCallback() {
    if (this.isConnected) void this.#render();
  }

  async #render() {
    const src = this.getAttribute('src')?.trim();
    if (!src) return;
    const version = ++this.#renderVersion;
    const kind = inferKind(src, this.getAttribute('kind'));
    const theme = this.getAttribute('theme') === 'dark' ? 'dark' : 'light';
    this.dataset.rendered = '0';
    try {
      const response = await fetch(src);
      if (!response.ok) throw new Error(`Failed to fetch diagram ${src} (${response.status})`);
      const raw = await response.text();
      if (version !== this.#renderVersion) return;

      let svg: SVGSVGElement | null = null;
      if (kind === 'svg') {
        const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
        const root = doc.documentElement;
        if (root && root.tagName.toLowerCase() === 'svg') {
          for (const el of Array.from(root.querySelectorAll('image, use'))) {
            const ref = (el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '').trim();
            if (ref && !ref.startsWith('#') && !/^data:/i.test(ref)) {
              throw new Error(`SVG diagram ${src} references external resource "${ref}". Inline external images as data: URIs.`);
            }
          }
          svg = document.importNode(root, true) as unknown as SVGSVGElement;
        } else {
          throw new Error(`Invalid SVG document in ${src}`);
        }
      } else if (kind === 'mermaid') {
        const getMermaid = () => (globalThis as unknown as { mermaid?: { initialize(opts: Record<string, unknown>): void; render(id: string, text: string): Promise<{ svg: string }> } }).mermaid;
        if (!getMermaid()) await ensureVendorRuntime('mermaid');
        const mermaid = await waitForGlobal(getMermaid);
        if (!mermaid) throw new Error('Mermaid runtime is not loaded. Install mermaid in your project.');
        mermaid.initialize({ startOnLoad: false, theme: theme === 'dark' ? 'dark' : 'default', securityLevel: 'loose' });
        const { svg: rendered } = await mermaid.render(`sv-mermaid-${++mermaidSeq}`, raw);
        const doc = new DOMParser().parseFromString(rendered, 'image/svg+xml');
        svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
      } else {
        const data = JSON.parse(raw) as ExcalidrawFile;
        const getExcalidraw = () => {
          const g = globalThis as unknown as {
            ExcalidrawUtils?: { exportScene?: (opts: Record<string, unknown>) => Promise<SVGSVGElement> };
            ExcalidrawLib?: { exportScene?: (opts: Record<string, unknown>) => Promise<SVGSVGElement> };
          };
          return g.ExcalidrawUtils?.exportScene ?? g.ExcalidrawLib?.exportScene;
        };
        if (!getExcalidraw()) await ensureVendorRuntime('excalidraw');
        const exportScene = await waitForGlobal(getExcalidraw);
        if (!exportScene) throw new Error('Excalidraw runtime (@excalidraw/utils) is not loaded. Install @excalidraw/utils in your project.');
        const padding = 24;
        svg = await exportScene({
          type: 'svg',
          data: {
            elements: data.elements ?? [],
            ...(data.appState ? { appState: data.appState } : {}),
            files: data.files ?? null,
          },
          config: {
            theme,
            padding,
          },
        });
        if (svg && data.elements?.length) {
          attachExcalidrawAnchors(svg, data.elements, padding);
        }
      }

      if (version !== this.#renderVersion) return;
      if (!svg) throw new Error(`Diagram ${src} produced no SVG output`);
      svg.style.width = '100%';
      svg.style.height = '100%';
      svg.style.display = 'block';
      this.replaceChildren(svg);
      this.dataset.rendered = '1';
      this.dispatchEvent(new CustomEvent('slidevideo-diagram:ready', { bubbles: true, composed: true }));
    } catch (error) {
      if (version !== this.#renderVersion) return;
      const message = error instanceof Error ? error.message : String(error);
      this.dataset.error = message;
      this.dispatchEvent(new CustomEvent('slidevideo-diagram:error', { detail: { message }, bubbles: true, composed: true }));
    }
  }
}

export function registerSlideVideoDiagramElement(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('slidevideo-diagram')) {
    customElements.define('slidevideo-diagram', SlideVideoDiagramElement);
  }
}

registerSlideVideoDiagramElement();
