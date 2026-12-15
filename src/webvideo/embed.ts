import { webVideoUrls } from './urls.js';

export interface WebVideoPlayerState {
  status: string;
  elapsedMs: number;
  durationMs: number;
  chapterId?: string;
  cutId?: string;
  lang?: string;
  playbackRate: number;
  muted: boolean;
}

const OBSERVED_ATTRIBUTES = [
  'src', 'player-src', 'title', 'aspect-ratio',
  'chapter', 'start', 'lang', 'cut',
  'autoplay', 'muted', 'loop', 'rate', 'volume',
  'captions', 'panel', 'tab', 'transcript',
  'theme', 'accent', 'background', 'controls',
] as const;

const FORWARDED_EVENTS = new Set([
  'webvideo:ready',
  'webvideo:state',
  'webvideo:ended',
  'webvideo:error',
  'webvideo:chapter',
  'webvideo:copy',
  'webvideo:link',
  'webvideo:interaction',
]);

class WebVideoPlayerElement extends HTMLElement {
  static observedAttributes = [...OBSERVED_ATTRIBUTES];

  #frame?: HTMLIFrameElement;
  #state: WebVideoPlayerState = {
    status: 'loading',
    elapsedMs: 0,
    durationMs: 0,
    playbackRate: 1,
    muted: false,
  };
  #onMessage: (event: MessageEvent) => void;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.#onMessage = (event: MessageEvent) => {
      if (!this.#frame || event.source !== this.#frame.contentWindow) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
      if (!FORWARDED_EVENTS.has(msg.type)) return;
      const detail = msg.detail && typeof msg.detail === 'object' ? msg.detail : {};
      if (msg.type === 'webvideo:state' || msg.type === 'webvideo:ready') {
        this.#state = { ...this.#state, ...detail };
      }
      this.dispatchEvent(new CustomEvent(msg.type, {
        detail,
        bubbles: true,
        composed: true,
      }));
    };
  }

  get state(): WebVideoPlayerState {
    return { ...this.#state };
  }

  connectedCallback(): void {
    window.addEventListener('message', this.#onMessage);
    this.#render();
  }

  disconnectedCallback(): void {
    window.removeEventListener('message', this.#onMessage);
  }

  attributeChangedCallback(_name: string, oldVal: string | null, newVal: string | null): void {
    if (oldVal === newVal || !this.isConnected) return;
    this.#render();
  }

  #send(command: string, payload?: Record<string, unknown>): void {
    this.#frame?.contentWindow?.postMessage({ type: `webvideo:cmd`, command, ...payload }, '*');
  }

  play(): void { this.#send('play'); }
  pause(): void { this.#send('pause'); }
  restart(): void { this.#send('restart'); }
  seek(ms: number): void { this.#send('seek', { ms }); }
  setRate(rate: number): void { this.#send('setRate', { rate }); }
  setMuted(muted: boolean): void { this.#send('setMuted', { muted }); }
  setVolume(volume: number): void { this.#send('setVolume', { volume }); }
  setChapter(chapterId: string): void { this.#send('setChapter', { chapterId }); }
  setCut(cutId: string): void { this.#send('setCut', { cutId }); }
  setLang(lang: string): void { this.#send('setLang', { lang }); }

  #buildFrameUrl(): string {
    const rawSrc = this.getAttribute('src')?.trim() || './webvideo.json';
    const resolvedSrc = new URL(rawSrc, document.baseURI);
    const { page, manifest } = webVideoUrls(resolvedSrc);
    const playerSrcAttr = this.getAttribute('player-src')?.trim();

    let target: URL;
    if (playerSrcAttr) {
      target = new URL(playerSrcAttr, document.baseURI);
      target.searchParams.set('url', manifest.href);
    } else {
      target = new URL(page.href);
      // Preserve localized manifest filename (e.g. webvideo.de.json) when passed directly
      if (!manifest.pathname.endsWith('/webvideo.json')) {
        target.searchParams.set('url', manifest.href);
      }
    }

    target.searchParams.set('embed', '1');

    const chapter = this.getAttribute('chapter')?.trim();
    if (chapter) target.searchParams.set('chapter', chapter);

    const start = this.getAttribute('start')?.trim();
    if (start) target.searchParams.set('t', start);

    const lang = this.getAttribute('lang')?.trim();
    if (lang) target.searchParams.set('lang', lang);

    const cut = this.getAttribute('cut')?.trim();
    if (cut) target.searchParams.set('cut', cut);

    if (this.hasAttribute('autoplay') && this.getAttribute('autoplay') !== 'false' && this.getAttribute('autoplay') !== '0') {
      target.searchParams.set('autoplay', '1');
    }
    if (this.hasAttribute('muted') && this.getAttribute('muted') !== 'false' && this.getAttribute('muted') !== '0') {
      target.searchParams.set('muted', '1');
    }
    if (this.hasAttribute('loop') && this.getAttribute('loop') !== 'false' && this.getAttribute('loop') !== '0') {
      target.searchParams.set('loop', '1');
    }

    const rate = this.getAttribute('rate')?.trim();
    if (rate) target.searchParams.set('rate', rate);

    const volume = this.getAttribute('volume')?.trim();
    if (volume) target.searchParams.set('volume', volume);

    const captions = this.getAttribute('captions')?.trim().toLowerCase();
    if (captions === 'on' || captions === '1' || captions === 'true') target.searchParams.set('captions', '1');
    else if (captions === 'off' || captions === '0' || captions === 'false') target.searchParams.set('captions', '0');

    const panel = this.getAttribute('panel')?.trim().toLowerCase();
    const transcript = this.getAttribute('transcript')?.trim().toLowerCase();
    if (panel === 'open' || panel === '1' || transcript === 'open') {
      target.searchParams.set('panel', '1');
    } else if (panel === 'closed' || panel === '0') {
      target.searchParams.set('panel', '0');
    }

    const tab = this.getAttribute('tab')?.trim().toLowerCase();
    if (tab) target.searchParams.set('tab', tab);

    const theme = this.getAttribute('theme')?.trim().toLowerCase();
    if (theme) target.searchParams.set('theme', theme);

    const accent = this.getAttribute('accent')?.trim();
    if (accent) target.searchParams.set('accent', accent);

    const background = this.getAttribute('background')?.trim();
    if (background) target.searchParams.set('background', background);

    const controls = this.getAttribute('controls')?.trim().toLowerCase();
    if (controls === 'hidden' || controls === '0') target.searchParams.set('controls', 'hidden');

    return target.href;
  }

  #render(): void {
    const shadow = this.shadowRoot;
    if (!shadow) return;
    const aspect = this.getAttribute('aspect-ratio')?.trim() || '16 / 9';
    const title = this.getAttribute('title')?.trim() || 'WebVideo';
    let srcUrl: string;
    try {
      srcUrl = this.#buildFrameUrl();
    } catch (err) {
      shadow.innerHTML = `<div style="padding:16px;font:14px system-ui,sans-serif;color:#fca5a5;background:#151d28;border-radius:12px">Invalid WebVideo URL: ${err instanceof Error ? err.message : String(err)}</div>`;
      return;
    }

    if (!this.#frame) {
      shadow.innerHTML = `<style>
:host{display:block;width:100%;aspect-ratio:${aspect};border-radius:var(--wv-radius,var(--sv-radius,12px));overflow:hidden;background:#0b0f19}
iframe{display:block;width:100%;height:100%;border:0}
</style>`;
      const iframe = document.createElement('iframe');
      iframe.allow = 'autoplay; fullscreen; clipboard-write';
      iframe.allowFullscreen = true;
      iframe.loading = 'lazy';
      this.#frame = iframe;
      shadow.appendChild(iframe);
    } else {
      const style = shadow.querySelector('style');
      if (style) {
        style.textContent = `:host{display:block;width:100%;aspect-ratio:${aspect};border-radius:var(--wv-radius,var(--sv-radius,12px));overflow:hidden;background:#0b0f19}\niframe{display:block;width:100%;height:100%;border:0}`;
      }
    }

    this.#frame.title = title;
    if (this.#frame.src !== srcUrl) {
      this.#frame.src = srcUrl;
    }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('webvideo-player')) {
  customElements.define('webvideo-player', WebVideoPlayerElement);
}

export { WebVideoPlayerElement };
