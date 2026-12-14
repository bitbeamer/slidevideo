import type { PlayerChapter, PlayerChapterKind, SceneLink, SceneSnippet } from './contracts.js';

export type CompanionTab = 'all' | 'chapters' | 'code' | 'links';

type Thumbnail = string | HTMLCanvasElement | { url: string; width: number; height: number; message: Record<string, unknown> };

type ThumbnailSource = (chapter: PlayerChapter) => Thumbnail | undefined;

function createThumbnail(host: HTMLElement) {
  let frame: HTMLIFrameElement | undefined;
  let next: Extract<Thumbnail, { url: string }> | undefined;
  let ready = false;
  let retriedKey = '';
  const scale = () => {
    if (frame && next) frame.style.transform = `scale(${host.clientWidth / next.width})`;
  };
  const observer = new ResizeObserver(scale);
  observer.observe(host);
  const send = () => {
    if (!frame || !next || !ready) return;
    frame.contentWindow?.postMessage(next.message, new URL(next.url, location.href).origin);
  };
  const receive = (event: MessageEvent) => {
    if (!next || !frame || event.source !== frame.contentWindow || event.origin !== new URL(next.url, location.href).origin) return;
    const data = event.data;
    if (data?.type === 'slidevideo-preview-state') {
      if (data.status === 'ready' && !ready) {
        ready = true;
        if (data.elapsedMs !== next.message.positionMs) send();
      }
      if (['ready', 'paused'].includes(data.status) && data.elapsedMs === next.message.positionMs) host.hidden = false;
    }
    if (data?.type === 'slidevideo-html-deck-step-applied') {
      // A deck may finish mounting its step listener after the iframe load event.
      const targetKey = `${next.message.index}:${next.message.click}`;
      if (data.index === next.message.index && data.click === next.message.click) {
        retriedKey = '';
        host.hidden = false;
      } else if (retriedKey !== targetKey) {
        retriedKey = targetKey;
        send();
      }
    }
  };
  window.addEventListener('message', receive);
  return {
    show(source?: Thumbnail) {
      host.hidden = true;
      if (!source || typeof source === 'string' || source instanceof HTMLCanvasElement) {
        next = frame = undefined;
        host.style.aspectRatio = '';
        host.replaceChildren();
        if (!source) return;
        if (typeof source === 'string') {
          const image = new Image();
          image.alt = '';
          image.onload = () => { if (host.contains(image)) host.hidden = false; };
          image.src = source;
          host.append(image);
        } else {
          host.append(source);
          host.hidden = false;
        }
        return;
      }
      next = source;
      retriedKey = '';
      if (frame?.src === source.url) return send();
      ready = false;
      frame = document.createElement('iframe');
      frame.tabIndex = -1;
      frame.inert = true;
      frame.sandbox.add('allow-scripts', 'allow-same-origin');
      frame.allow = "autoplay 'none'; microphone 'none'; camera 'none'";
      frame.referrerPolicy = source.message.type === 'slidevideo-preview' ? 'origin' : 'no-referrer';
      frame.style.cssText = `width:${source.width}px;height:${source.height}px;border:0;transform-origin:top left`;
      frame.onload = () => {
        if (source.message.type === 'slidevideo-html-deck-step') { ready = true; send(); }
      };
      frame.src = source.url;
      host.style.aspectRatio = source.width + ' / ' + source.height;
      host.replaceChildren(frame);
      scale();
    },
    dispose() {
      observer.disconnect();
      window.removeEventListener('message', receive);
      host.replaceChildren();
    },
  };
}

export type SegmentedScrubberOptions = {
  thumbnail?: ThumbnailSource;
  durationMs: number;
  chapters: readonly PlayerChapter[];
  onSeek: (ms: number) => void;
};

export type SegmentedScrubberController = {
  update: (elapsedMs: number) => void;
  setDisabled: (disabled: boolean) => void;
  dispose: () => void;
};

export type CompanionPanelOptions = {
  thumbnail?: ThumbnailSource;
  chapters: readonly PlayerChapter[];
  initialTab?: CompanionTab;
  onSeek: (ms: number) => void;
  onClose?: () => void;
  onCopy?: (detail: { sceneId: string; language?: string; kind: 'terminal' | 'code' }) => void;
  onLinkClick?: (detail: { sceneId: string; url: string; label: string }) => void;
  onTabChange?: (tab: CompanionTab) => void;
};

export type CompanionPanelController = {
  update: (elapsedMs: number, playing: boolean) => void;
  setTab: (tab: CompanionTab) => void;
  getTab: () => CompanionTab;
  focusSearch: () => void;
  dispose: () => void;
};

const STYLE_ID = 'slidevideo-companion-ui-styles';

export const COMPANION_UI_CSS = `
.svc-scrub {
  position: relative;
  width: 100%;
  height: 28px;
  display: flex;
  align-items: center;
  cursor: pointer;
  touch-action: none;
  user-select: none;
  border-radius: 4px;
}
.svc-scrub[aria-disabled="true"] {
  opacity: 0.42;
  cursor: default;
  pointer-events: none;
}
.svc-scrub-segs {
  position: relative;
  display: flex;
  align-items: center;
  gap: 3px;
  width: 100%;
  height: 6px;
  transition: height 0.12s ease;
}
.svc-scrub:hover .svc-scrub-segs,
.svc-scrub:focus-visible .svc-scrub-segs,
.svc-scrub.dragging .svc-scrub-segs {
  height: 8px;
}
.svc-scrub-seg {
  position: relative;
  height: 100%;
  background: rgba(148, 163, 184, 0.28);
  border-radius: 999px;
  overflow: hidden;
  min-width: 0;
  flex-shrink: 1;
}
.svc-scrub-seg.active {
  background: rgba(148, 163, 184, 0.42);
}
.svc-scrub-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0%;
  background: var(--svc-accent, #adedd6);
  border-radius: 999px;
  pointer-events: none;
}
.svc-scrub-thumb {
  position: absolute;
  top: 50%;
  left: 0%;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--svc-accent, #adedd6);
  border: 2px solid #0f172a;
  transform: translate(-50%, -50%);
  pointer-events: none;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
  transition: transform 0.12s ease;
}
.svc-scrub:hover .svc-scrub-thumb,
.svc-scrub.dragging .svc-scrub-thumb {
  transform: translate(-50%, -50%) scale(1.2);
}
.svc-scrub-tip {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  transform: translateX(-50%);
  padding: 5px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.96);
  border: 1px solid rgba(148, 163, 184, 0.32);
  color: #f8fafc;
  font-size: 12px;
  line-height: 1.3;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45);
  display: none;
  z-index: 20;
  gap: 6px;
  align-items: center;
}
.svc-scrub-tip.visible {
  display: grid;
  grid-template-columns: minmax(0,1fr) auto auto;
  width: min(280px, 94vw);
}
.svc-scrub-tip span:first-of-type { overflow:hidden; text-overflow:ellipsis }
.svc-thumbnail { position:relative; width:160px; grid-column:1/-1; justify-self:center; overflow:hidden; max-height:32dvh }
/* The deck needs a laid-out frame to complete navigation before it can acknowledge the step. */
.svc-thumbnail[hidden]:has(iframe) { display:block; position:absolute; opacity:0 }
.svc-thumbnail iframe { display:block; pointer-events:none; position:absolute; top:0; left:0 }
.svc-chapter-head.svc-chapter-grid {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
}
.svc-chapter-grid .svc-chapter-title { white-space: normal; overflow-wrap: anywhere; line-height: 1.4 }
.svc-chapter-grid .svc-chapter-time { font-size: 13px }
.svc-chapter-grid .svc-thumbnail {
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: none;
  border-radius: 6px;
  background: #8494ae1c;
}
/* Keep touch hit testing on the chapter button above embedded slide documents. */
.svc-chapter-grid .svc-thumbnail::after { content:""; position:absolute; inset:0; z-index:1 }
.svc-chapter-grid .svc-thumbnail[hidden] { display:block; position:relative; opacity:1 }
.svc-chapter-grid .svc-thumbnail[hidden] > * { opacity:0 }
.svc-chapter-grid .svc-thumbnail img, .svc-chapter-grid .svc-thumbnail canvas { height:100%; object-fit:contain }
.svc-chapter:has(.svc-chapter-grid) { flex-shrink:0 }
.svc-chapter:has(.svc-chapter-grid:hover) { border-color:var(--svc-accent) }
.svc-thumbnail img, .svc-thumbnail canvas { display:block; width:100%; height:auto }
.svc-tip-kind {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(173, 237, 214, 0.16);
  color: var(--svc-accent, #adedd6);
}
.svc-tip-time {
  font-variant-numeric: tabular-nums;
  color: #94a3b8;
}

.svc-panel {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: #121720;
  color: #e2e8f0;
  font: 13px/1.5 Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  position: relative;
}
.svc-head {
  flex: none;
  padding: 10px 12px 8px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.18);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.svc-head-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.svc-tabs {
  display: flex;
  min-width: 0;
  overflow-x: auto;
  gap: 4px;
}
.svc-tab {
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 7px;
  background: rgba(30, 41, 59, 0.65);
  color: #cbd5e1;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  padding: 4px clamp(4px, calc(10cqi - 33px), 8px);
  cursor: pointer;
}
@container (max-width: 365px) {
  .svc-head { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:5px }
  .svc-head-top { display:contents }
  .svc-tabs { grid-column:1/-1 }
  .svc-tab { flex:auto }
  .svc-close { grid-area:2/2 }
  .svc-search { grid-area:2/1; min-width:0 }
}
@container (max-width: 310px) {
  .svc-tabs { gap:2px }
  .svc-tab { padding-inline:2px; font-size:11px }
}
.svc-tab:hover {
  background: rgba(51, 65, 85, 0.85);
  color: #ffffff;
}
.svc-tab.active {
  background: rgba(173, 237, 214, 0.18);
  border-color: var(--svc-accent, #adedd6);
  color: #ffffff;
}
.svc-close {
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 6px;
  background: transparent;
  color: #94a3b8;
  font: inherit;
  font-size: 13px;
  padding: 3px 7px;
  cursor: pointer;
}
.svc-close:hover {
  background: rgba(51, 65, 85, 0.8);
  color: #ffffff;
}
.svc-search {
  width: 100%;
  padding: 6px 10px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(15, 23, 42, 0.85);
  color: #f8fafc;
  font: inherit;
  font-size: 12px;
}
.svc-search:focus {
  outline: 2px solid var(--svc-accent, #adedd6);
  outline-offset: 1px;
}
.svc-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.svc-empty {
  color: #94a3b8;
  font-size: 12px;
  text-align: center;
  padding: 20px 8px;
  margin: 0;
}
.svc-chapter {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: 10px;
  background: rgba(30, 41, 59, 0.35);
  border: 1px solid rgba(148, 163, 184, 0.14);
}
.svc-chapter.active {
  background: rgba(30, 41, 59, 0.72);
  border-color: rgba(173, 237, 214, 0.42);
}
.svc-chapter-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: #f8fafc;
  text-align: left;
  font: inherit;
  cursor: pointer;
}
.svc-chapter-num {
  flex: none;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--svc-accent, #adedd6);
  background: rgba(173, 237, 214, 0.14);
  padding: 1px 6px;
  border-radius: 5px;
}
.svc-chapter-title {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.svc-chapter-kind {
  flex: none;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #94a3b8;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.14);
}
.svc-chapter-time {
  flex: none;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: #94a3b8;
}
.svc-chapter-prog {
  height: 3px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.2);
  overflow: hidden;
}
.svc-chapter-prog-fill {
  height: 100%;
  width: 0%;
  background: var(--svc-accent, #adedd6);
}
.svc-para {
  margin: 0;
  line-height: 1.65;
  color: #94a3b8;
  font-size: 13px;
  border-radius: 4px;
}
.svc-para:focus-visible {
  outline: 2px solid var(--svc-accent, #adedd6);
  outline-offset: 2px;
}
.svc-approx {
  display: inline-block;
  margin-right: 6px;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  padding: 0 5px;
  border-radius: 4px;
  background: rgba(251, 191, 36, 0.16);
  color: #fcd34d;
  vertical-align: middle;
}
.svc-word {
  display: inline;
  padding: 1px 2px;
  border-radius: 4px;
  cursor: pointer;
  transition: background-color 0.08s ease, color 0.08s ease;
}
.svc-word:hover {
  background: rgba(148, 163, 184, 0.2);
  color: #ffffff;
}
.svc-word-past {
  color: #e2e8f0;
}
.svc-word-active {
  background: rgba(173, 237, 214, 0.26);
  color: #ffffff;
  font-weight: 600;
}
.svc-word-future {
  color: #94a3b8;
}
.svc-res-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.svc-snippet {
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: #0b0f19;
  overflow: hidden;
}
.svc-snippet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  background: rgba(30, 41, 59, 0.8);
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
}
.svc-snippet-label {
  font-size: 11px;
  font-weight: 600;
  color: #cbd5e1;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.svc-snippet-lang {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(173, 237, 214, 0.16);
  color: var(--svc-accent, #adedd6);
}
.svc-copy-btn {
  border: 1px solid rgba(148, 163, 184, 0.28);
  border-radius: 5px;
  background: rgba(15, 23, 42, 0.9);
  color: #f8fafc;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  cursor: pointer;
}
.svc-copy-btn:hover {
  background: rgba(51, 65, 85, 0.95);
}
.svc-copy-btn.copied {
  border-color: var(--svc-accent, #adedd6);
  color: var(--svc-accent, #adedd6);
}
.svc-snippet-code {
  margin: 0;
  padding: 8px 10px;
  overflow-x: auto;
  font: 12px/1.45 "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: #e2e8f0;
  white-space: pre;
}
.svc-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 9px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(15, 23, 42, 0.72);
  color: #f8fafc;
  text-decoration: none;
  font-size: 12px;
}
.svc-link:hover {
  border-color: var(--svc-accent, #adedd6);
  background: rgba(30, 41, 59, 0.9);
}
.svc-link-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.svc-link-label {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.svc-link-host {
  font-size: 11px;
  color: #94a3b8;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.svc-link-ext {
  flex: none;
  color: var(--svc-accent, #adedd6);
  font-size: 12px;
}
.svc-follow-btn {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--svc-accent, #adedd6);
  background: rgba(15, 23, 42, 0.96);
  color: #ffffff;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
  display: none;
  z-index: 5;
}
.svc-follow-btn.visible {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
`;

export function ensureCompanionStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = COMPANION_UI_CSS;
  document.head.append(style);
}

export function formatChapterTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function chapterKindLabel(kind: PlayerChapterKind): string {
  switch (kind) {
    case 'slide': return 'Slide';
    case 'flow': return 'App Flow';
    case 'diagram': return 'Diagram';
    case 'card': return 'Card';
    case 'media': return 'Video';
  }
}

export function activeChapterAt(chapters: readonly PlayerChapter[], timeMs: number): PlayerChapter | undefined {
  if (!chapters.length) return undefined;
  for (let i = chapters.length - 1; i >= 0; i--) {
    const ch = chapters[i];
    if (timeMs >= ch.start_ms && timeMs <= ch.end_ms) return ch;
  }
  return chapters[0];
}

function safeHref(raw: string): string | undefined {
  const value = raw.trim();
  if (!value || value.startsWith('#') || value.startsWith('//')) return undefined;
  if (/^(?:\/(?!\/)|\.\/|\.\.\/)/.test(value)) return value;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return parsed.toString();
    }
  } catch {}
  return undefined;
}

function hostSummary(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'mailto:') return parsed.pathname;
    return parsed.hostname + (parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '');
  } catch {
    return url;
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function createSegmentedScrubber(
  container: HTMLElement,
  options: SegmentedScrubberOptions,
): SegmentedScrubberController {
  ensureCompanionStyles();
  const durationMs = Math.max(1, options.durationMs);
  const chapters: PlayerChapter[] = options.chapters.length
    ? [...options.chapters]
    : [{ id: 'presentation', index: 1, title: 'Presentation', kind: 'slide', start_ms: 0, end_ms: durationMs, transcript: [], links: [], snippets: [] }];

  const root = document.createElement('div');
  root.className = 'svc-scrub';
  root.setAttribute('role', 'slider');
  root.tabIndex = 0;
  root.setAttribute('aria-label', 'Playback timeline');
  root.setAttribute('aria-valuemin', '0');
  root.setAttribute('aria-valuemax', String(Math.round(durationMs)));
  root.setAttribute('aria-valuenow', '0');
  root.setAttribute('aria-valuetext', `0:00 of ${formatChapterTime(durationMs)}`);

  const segsWrap = document.createElement('div');
  segsWrap.className = 'svc-scrub-segs';
  segsWrap.style.gap = chapters.length > 60 ? '0px' : chapters.length > 20 ? '1px' : '3px';

  const segEls: { chapter: PlayerChapter; seg: HTMLElement; fill: HTMLElement }[] = [];
  for (const ch of chapters) {
    const span = Math.max(1, ch.end_ms - ch.start_ms);
    const seg = document.createElement('div');
    seg.className = 'svc-scrub-seg';
    seg.style.flexGrow = String(span);
    seg.style.flexBasis = '0';
    const fill = document.createElement('div');
    fill.className = 'svc-scrub-fill';
    seg.append(fill);
    segsWrap.append(seg);
    segEls.push({ chapter: ch, seg, fill });
  }

  const thumb = document.createElement('div');
  thumb.className = 'svc-scrub-thumb';

  const tip = document.createElement('div');
  tip.className = 'svc-scrub-tip';
  const tipTitle = document.createElement('span');
  const tipKind = document.createElement('span');
  tipKind.className = 'svc-tip-kind';
  const tipTime = document.createElement('span');
  tipTime.className = 'svc-tip-time';
  const image = document.createElement('div');
  image.className = 'svc-thumbnail';
  image.hidden = true;
  image.setAttribute('aria-hidden', 'true');
  const preview = createThumbnail(image);
  let previewChapter: PlayerChapter | undefined;
  tip.append(image, tipTitle, tipKind, tipTime);

  root.append(segsWrap, thumb, tip);
  container.replaceChildren(root);

  let disabled = false;
  let dragging = false;
  let currentElapsed = 0;
  let lastSeekSent = 0;

  const msFromClientX = (clientX: number) => {
    const rect = root.getBoundingClientRect();
    const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0;
    return Math.round(ratio * durationMs);
  };

  const showTooltip = (clientX: number) => {
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ms = Math.round(ratio * durationMs);
    const ch = activeChapterAt(chapters, ms);
    if (previewChapter !== ch) {
      previewChapter = ch;
      preview.show(ch && options.thumbnail?.(ch));
    }
    if (ch) {
      tipTitle.textContent = `${String(ch.index).padStart(2, '0')} · ${ch.title}`;
      tipKind.textContent = chapterKindLabel(ch.kind);
    } else {
      tipTitle.textContent = '';
      tipKind.textContent = '';
    }
    tipTime.textContent = formatChapterTime(ms);
    tip.classList.add('visible');
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.max(half, Math.min(rect.width - half, ratio * rect.width))}px`;
  };

  const hideTooltip = () => {
    if (!dragging) tip.classList.remove('visible');
  };

  const update = (elapsedMs: number) => {
    const clamped = Math.max(0, Math.min(durationMs, elapsedMs));
    currentElapsed = clamped;
    const pct = (clamped / durationMs) * 100;
    thumb.style.left = `${pct}%`;
    root.setAttribute('aria-valuenow', String(Math.round(clamped)));
    root.setAttribute('aria-valuetext', `${formatChapterTime(clamped)} of ${formatChapterTime(durationMs)}`);
    const active = activeChapterAt(chapters, clamped);
    for (const item of segEls) {
      const span = Math.max(1, item.chapter.end_ms - item.chapter.start_ms);
      const localPct = clamped <= item.chapter.start_ms
        ? 0
        : clamped >= item.chapter.end_ms
          ? 100
          : ((clamped - item.chapter.start_ms) / span) * 100;
      item.fill.style.width = `${localPct}%`;
      item.seg.classList.toggle('active', active?.id === item.chapter.id);
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (disabled || event.button !== 0) return;
    dragging = true;
    root.classList.add('dragging');
    root.setPointerCapture(event.pointerId);
    const target = msFromClientX(event.clientX);
    update(target);
    showTooltip(event.clientX);
    lastSeekSent = performance.now();
    options.onSeek(target);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (disabled) return;
    showTooltip(event.clientX);
    if (!dragging) return;
    const target = msFromClientX(event.clientX);
    update(target);
    if (performance.now() - lastSeekSent >= 60) {
      lastSeekSent = performance.now();
      options.onSeek(target);
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    root.classList.remove('dragging');
    if (root.hasPointerCapture(event.pointerId)) root.releasePointerCapture(event.pointerId);
    if (event.type === 'pointercancel') return hideTooltip();
    const target = msFromClientX(event.clientX);
    update(target);
    options.onSeek(target);
    hideTooltip();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (disabled) return;
    const step = event.shiftKey ? 5000 : 1000;
    let target: number | undefined;
    if (event.key === 'ArrowLeft') target = Math.max(0, currentElapsed - step);
    else if (event.key === 'ArrowRight') target = Math.min(durationMs, currentElapsed + step);
    else if (event.key === 'Home') target = 0;
    else if (event.key === 'End') target = durationMs;
    else if (event.key === '[' || event.key === ']') {
      const active = activeChapterAt(chapters, currentElapsed);
      const idx = active ? chapters.findIndex(c => c.id === active.id) : 0;
      const nextIdx = event.key === '[' ? Math.max(0, idx - 1) : Math.min(chapters.length - 1, idx + 1);
      target = chapters[nextIdx]?.start_ms;
    }
    if (target !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      update(target);
      options.onSeek(target);
    }
  };

  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('pointermove', onPointerMove);
  root.addEventListener('pointerup', onPointerUp);
  root.addEventListener('pointercancel', onPointerUp);
  root.addEventListener('pointerleave', hideTooltip);
  root.addEventListener('keydown', onKeyDown);

  return {
    update,
    setDisabled(next: boolean) {
      disabled = next;
      root.setAttribute('aria-disabled', String(next));
      if (next) hideTooltip();
    },
    dispose() {
      preview.dispose();
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerup', onPointerUp);
      root.removeEventListener('pointercancel', onPointerUp);
      root.removeEventListener('pointerleave', hideTooltip);
      root.removeEventListener('keydown', onKeyDown);
      root.remove();
    },
  };
}

export function createCompanionPanel(
  container: HTMLElement,
  options: CompanionPanelOptions,
): CompanionPanelController {
  ensureCompanionStyles();
  const chapters = options.chapters;
  let activeTab: CompanionTab = options.initialTab ?? 'all';
  let query = '';
  let lastElapsedMs = 0;
  let followNarrator = true;
  let programmaticScrollUntil = 0;
  let lastScrolledWord: HTMLElement | undefined;

  const totalSnippets = chapters.reduce((sum, ch) => sum + ch.snippets.length, 0);
  const totalLinks = chapters.reduce((sum, ch) => sum + ch.links.length, 0);

  const root = document.createElement('aside');
  root.className = 'svc-panel';
  root.setAttribute('aria-label', 'SlideVideo companion panel');

  const head = document.createElement('div');
  head.className = 'svc-head';

  const headTop = document.createElement('div');
  headTop.className = 'svc-head-top';

  const tabsEl = document.createElement('div');
  tabsEl.className = 'svc-tabs';
  tabsEl.setAttribute('role', 'tablist');

  const tabSpecs: { id: CompanionTab; label: string }[] = [
    { id: 'all', label: 'Transcript' },
    { id: 'chapters', label: `Chapters (${chapters.length})` },
    { id: 'code', label: `Code (${totalSnippets})` },
    { id: 'links', label: `Links (${totalLinks})` },
  ];

  const tabButtons = new Map<CompanionTab, HTMLButtonElement>();
  for (const spec of tabSpecs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'svc-tab';
    btn.setAttribute('role', 'tab');
    btn.textContent = spec.label;
    btn.addEventListener('click', () => setTab(spec.id));
    tabsEl.append(btn);
    tabButtons.set(spec.id, btn);
  }
  headTop.append(tabsEl);

  if (options.onClose) {
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'svc-close';
    closeBtn.setAttribute('aria-label', 'Close companion panel');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => options.onClose?.());
    headTop.append(closeBtn);
  }

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'svc-search';
  searchInput.placeholder = 'Search transcript, commands, or links…';
  searchInput.setAttribute('aria-label', 'Search transcript, commands, or links');

  head.append(headTop, searchInput);

  const body = document.createElement('div');
  body.className = 'svc-body';

  const followBtn = document.createElement('button');
  followBtn.type = 'button';
  followBtn.className = 'svc-follow-btn';
  followBtn.textContent = '↓ Follow narrator';
  followBtn.addEventListener('click', () => {
    followNarrator = true;
    followBtn.classList.remove('visible');
    lastScrolledWord = undefined;
    syncPlayback(lastElapsedMs, true);
  });

  root.append(head, body, followBtn);
  container.replaceChildren(root);

  type WordNode = { el: HTMLSpanElement; startMs: number; endMs: number };
  type ChapterCardNode = { chapter: PlayerChapter; card: HTMLElement; progFill?: HTMLElement };
  let wordNodes: WordNode[] = [];
  let chapterNodes: ChapterCardNode[] = [];

  const createSnippetCard = (chapter: PlayerChapter, snippet: SceneSnippet): HTMLElement => {
    const card = document.createElement('div');
    card.className = 'svc-snippet';

    const sHead = document.createElement('div');
    sHead.className = 'svc-snippet-head';

    const labelWrap = document.createElement('span');
    labelWrap.className = 'svc-snippet-label';
    const langBadge = document.createElement('span');
    langBadge.className = 'svc-snippet-lang';
    langBadge.textContent = snippet.kind === 'terminal'
      ? (snippet.language ? `>_ ${snippet.language}` : '>_ terminal')
      : (snippet.language ?? 'code');
    labelWrap.append(langBadge);
    if (snippet.label) {
      const labelText = document.createElement('span');
      labelText.textContent = snippet.label;
      labelWrap.append(labelText);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'svc-copy-btn';
    copyBtn.textContent = 'Copy';
    let copyTimer = 0;
    copyBtn.addEventListener('click', () => {
      const payload = snippet.copy_text ?? snippet.code;
      void copyToClipboard(payload).then(ok => {
        if (!ok) return;
        copyBtn.textContent = '✓ Copied';
        copyBtn.classList.add('copied');
        clearTimeout(copyTimer);
        copyTimer = window.setTimeout(() => {
          copyBtn.textContent = 'Copy';
          copyBtn.classList.remove('copied');
        }, 1600);
        options.onCopy?.({ sceneId: chapter.id, language: snippet.language, kind: snippet.kind });
      });
    });

    sHead.append(labelWrap, copyBtn);

    const pre = document.createElement('pre');
    pre.className = 'svc-snippet-code';
    const codeEl = document.createElement('code');
    codeEl.textContent = snippet.code;
    pre.append(codeEl);

    card.append(sHead, pre);
    return card;
  };

  const createLinkCard = (chapter: PlayerChapter, link: SceneLink): HTMLElement | undefined => {
    const href = safeHref(link.url);
    if (!href) return undefined;
    const anchor = document.createElement('a');
    anchor.className = 'svc-link';
    anchor.href = href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';

    const main = document.createElement('span');
    main.className = 'svc-link-main';
    const labelEl = document.createElement('span');
    labelEl.className = 'svc-link-label';
    labelEl.textContent = link.label;
    const hostEl = document.createElement('span');
    hostEl.className = 'svc-link-host';
    hostEl.textContent = hostSummary(href);
    main.append(labelEl, hostEl);

    const ext = document.createElement('span');
    ext.className = 'svc-link-ext';
    ext.setAttribute('aria-hidden', 'true');
    ext.textContent = '↗';

    anchor.append(main, ext);
    anchor.addEventListener('click', () => {
      options.onLinkClick?.({ sceneId: chapter.id, url: href, label: link.label });
    });
    return anchor;
  };

  const createChapterHeader = (chapter: PlayerChapter): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'svc-chapter-head';
    const num = document.createElement('span');
    num.className = 'svc-chapter-num';
    num.textContent = String(chapter.index).padStart(2, '0');
    const title = document.createElement('span');
    title.className = 'svc-chapter-title';
    title.textContent = chapter.title;
    const kind = document.createElement('span');
    kind.className = 'svc-chapter-kind';
    kind.textContent = chapterKindLabel(chapter.kind);
    const timeEl = document.createElement('span');
    timeEl.className = 'svc-chapter-time';
    timeEl.textContent = formatChapterTime(chapter.start_ms);
    if (activeTab === 'chapters') {
      btn.classList.add('svc-chapter-grid');
      btn.append(num, title, timeEl);
    } else btn.append(num, title, kind, timeEl);
    btn.addEventListener('click', () => options.onSeek(chapter.start_ms));
    return btn;
  };

  const matchesQuery = (text: string) => !query || text.toLowerCase().includes(query);

  // Keep deck frames alive only while their chapter is in view.
  const cards = new Map<Element, PlayerChapter>();
  const previews = new Map<Element, ReturnType<typeof createThumbnail>>();
  const visible = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      const chapter = cards.get(target);
      if (!chapter) continue;
      if (!isIntersecting) {
        previews.get(target)?.dispose();
        previews.delete(target);
        continue;
      }
      if (previews.has(target)) continue;
      const source = options.thumbnail?.(chapter);
      const image = target.querySelector<HTMLElement>('.svc-thumbnail')!;
      if (!source) {
        visible.unobserve(target);
        cards.delete(target);
        image.remove();
        continue;
      }
      const preview = createThumbnail(image);
      previews.set(target, preview);
      preview.show(source);
    }
  });
  const clearPreviews = () => {
    visible.disconnect();
    for (const preview of previews.values()) preview.dispose();
    previews.clear();
    cards.clear();
  };

  const renderContent = () => {
    clearPreviews();
    for (const [id, btn] of tabButtons) {
      const selected = id === activeTab;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-selected', String(selected));
    }
    body.replaceChildren();
    wordNodes = [];
    chapterNodes = [];
    lastScrolledWord = undefined;

    if (activeTab === 'chapters') {
      let count = 0;
      for (const ch of chapters) {
        if (!matchesQuery(`${ch.title} ${ch.id} ${chapterKindLabel(ch.kind)}`)) continue;
        count++;
        const card = document.createElement('div');
        card.className = 'svc-chapter';
        const header = createChapterHeader(ch);
        if (options.thumbnail && ch.kind !== 'media') {
          const image = document.createElement('span');
          image.className = 'svc-thumbnail';
          image.setAttribute('aria-hidden', 'true');
          image.hidden = true;
          header.prepend(image);
          cards.set(header, ch);
          visible.observe(header);
        }
        card.append(header);

        const prog = document.createElement('div');
        prog.className = 'svc-chapter-prog';
        const progFill = document.createElement('div');
        progFill.className = 'svc-chapter-prog-fill';
        prog.append(progFill);
        card.append(prog);

        body.append(card);
        chapterNodes.push({ chapter: ch, card, progFill });
      }
      if (!count) {
        const empty = document.createElement('p');
        empty.className = 'svc-empty';
        empty.textContent = 'No matching chapters.';
        body.append(empty);
      }
    } else if (activeTab === 'code') {
      let count = 0;
      for (const ch of chapters) {
        const matched = ch.snippets.filter(s => matchesQuery(`${ch.title} ${s.label ?? ''} ${s.language ?? ''} ${s.code}`));
        if (!matched.length) continue;
        count += matched.length;
        const card = document.createElement('div');
        card.className = 'svc-chapter';
        card.append(createChapterHeader(ch));
        const list = document.createElement('div');
        list.className = 'svc-res-list';
        for (const snippet of matched) list.append(createSnippetCard(ch, snippet));
        card.append(list);
        body.append(card);
        chapterNodes.push({ chapter: ch, card });
      }
      if (!count) {
        const empty = document.createElement('p');
        empty.className = 'svc-empty';
        empty.textContent = query ? 'No matching code or terminal commands.' : 'No code blocks or terminal commands in this presentation.';
        body.append(empty);
      }
    } else if (activeTab === 'links') {
      let count = 0;
      for (const ch of chapters) {
        const matched = ch.links.filter(l => matchesQuery(`${ch.title} ${l.label} ${l.url}`));
        if (!matched.length) continue;
        const card = document.createElement('div');
        card.className = 'svc-chapter';
        card.append(createChapterHeader(ch));
        const list = document.createElement('div');
        list.className = 'svc-res-list';
        for (const link of matched) {
          const node = createLinkCard(ch, link);
          if (node) {
            list.append(node);
            count++;
          }
        }
        if (list.childElementCount > 0) {
          card.append(list);
          body.append(card);
          chapterNodes.push({ chapter: ch, card });
        }
      }
      if (!count) {
        const empty = document.createElement('p');
        empty.className = 'svc-empty';
        empty.textContent = query ? 'No matching links.' : 'No links embedded in this presentation.';
        body.append(empty);
      }
    } else {
      let count = 0;
      for (const ch of chapters) {
        if (!query && !ch.transcript.length) continue;
        const matchedBlocks = ch.transcript.filter(b => matchesQuery(`${ch.title} ${b.text}`));
        const matchedSnippets = ch.snippets.filter(s => matchesQuery(`${ch.title} ${s.label ?? ''} ${s.language ?? ''} ${s.code}`));
        const matchedLinks = ch.links.filter(l => matchesQuery(`${ch.title} ${l.label} ${l.url}`));
        const titleMatched = matchesQuery(ch.title);
        if (query && !titleMatched && !matchedBlocks.length && !matchedSnippets.length && !matchedLinks.length) continue;

        count++;
        const card = document.createElement('div');
        card.className = 'svc-chapter';
        card.append(createChapterHeader(ch));

        const blocksToShow = query && !titleMatched ? matchedBlocks : ch.transcript;
        for (const block of blocksToShow) {
          const p = document.createElement('p');
          p.className = 'svc-para';
          p.tabIndex = 0;
          p.setAttribute('role', 'button');
          p.setAttribute('aria-label', `Seek to ${formatChapterTime(block.start_ms)}: ${block.text.slice(0, 80)}`);
          p.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              event.stopPropagation();
              options.onSeek(block.start_ms);
            }
          });
          if (block.approximate) {
            const approx = document.createElement('span');
            approx.className = 'svc-approx';
            approx.textContent = 'Approx';
            p.append(approx);
          }
          if (block.words.length) {
            for (let i = 0; i < block.words.length; i++) {
              const word = block.words[i];
              const span = document.createElement('span');
              span.className = 'svc-word svc-word-future';
              span.textContent = word.text;
              span.addEventListener('click', () => options.onSeek(word.start_ms));
              p.append(span);
              if (i < block.words.length - 1) p.append(document.createTextNode(' '));
              wordNodes.push({ el: span, startMs: word.start_ms, endMs: word.end_ms });
            }
          } else {
            const span = document.createElement('span');
            span.className = 'svc-word svc-word-future';
            span.textContent = block.text;
            span.addEventListener('click', () => options.onSeek(block.start_ms));
            p.append(span);
            wordNodes.push({ el: span, startMs: block.start_ms, endMs: block.end_ms });
          }
          card.append(p);
        }

        const snippetsToShow = query ? matchedSnippets : [];
        const linksToShow = query ? matchedLinks : [];
        if (snippetsToShow.length || linksToShow.length) {
          const resList = document.createElement('div');
          resList.className = 'svc-res-list';
          for (const snippet of snippetsToShow) resList.append(createSnippetCard(ch, snippet));
          for (const link of linksToShow) {
            const node = createLinkCard(ch, link);
            if (node) resList.append(node);
          }
          if (resList.childElementCount > 0) card.append(resList);
        }

        body.append(card);
        chapterNodes.push({ chapter: ch, card });
      }
      if (!count) {
        const empty = document.createElement('p');
        empty.className = 'svc-empty';
        empty.textContent = query ? 'No matching transcript, commands, or links.' : 'No narration in this presentation.';
        body.append(empty);
      }
    }

    syncPlayback(lastElapsedMs, false);
  };

  const syncPlayback = (elapsedMs: number, playing: boolean) => {
    lastElapsedMs = elapsedMs;
    const activeCh = activeChapterAt(chapters, elapsedMs);
    for (const item of chapterNodes) {
      const isActive = activeCh?.id === item.chapter.id;
      item.card.classList.toggle('active', isActive);
      if (item.progFill) {
        const span = Math.max(1, item.chapter.end_ms - item.chapter.start_ms);
        const pct = elapsedMs <= item.chapter.start_ms
          ? 0
          : elapsedMs >= item.chapter.end_ms
            ? 100
            : ((elapsedMs - item.chapter.start_ms) / span) * 100;
        item.progFill.style.width = `${pct}%`;
      }
    }

    let activeWordEl: HTMLElement | undefined;
    for (const item of wordNodes) {
      if (elapsedMs >= item.startMs && elapsedMs < item.endMs) {
        if (!item.el.classList.contains('svc-word-active')) {
          item.el.className = 'svc-word svc-word-active';
        }
        activeWordEl = item.el;
      } else if (elapsedMs >= item.endMs) {
        if (!item.el.classList.contains('svc-word-past')) {
          item.el.className = 'svc-word svc-word-past';
        }
      } else if (!item.el.classList.contains('svc-word-future')) {
        item.el.className = 'svc-word svc-word-future';
      }
    }

    if (activeTab === 'all' && activeWordEl && followNarrator && (playing || lastScrolledWord === undefined)) {
      if (activeWordEl !== lastScrolledWord) {
        lastScrolledWord = activeWordEl;
        const bodyRect = body.getBoundingClientRect();
        const wordRect = activeWordEl.getBoundingClientRect();
        const relTop = wordRect.top - bodyRect.top;
        if (relTop < bodyRect.height * 0.18 || relTop > bodyRect.height * 0.68) {
          programmaticScrollUntil = performance.now() + 700;
          const targetTop = body.scrollTop + relTop - bodyRect.height * 0.32;
          body.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
        }
      }
    }
  };

  const onUserScroll = (event: Event) => {
    if (event.type === 'scroll' && performance.now() < programmaticScrollUntil) return;
    if (activeTab !== 'all' || !wordNodes.length) return;
    if (followNarrator) {
      followNarrator = false;
      followBtn.classList.add('visible');
    }
  };

  const onSearchInput = () => {
    query = searchInput.value.trim().toLowerCase();
    renderContent();
  };

  const setTab = (tab: CompanionTab) => {
    if (activeTab === tab) return;
    activeTab = tab;
    if (tab !== 'all') followBtn.classList.remove('visible');
    else if (!followNarrator) followBtn.classList.add('visible');
    renderContent();
    options.onTabChange?.(tab);
  };

  body.addEventListener('scroll', onUserScroll, { passive: true });
  body.addEventListener('wheel', onUserScroll, { passive: true });
  body.addEventListener('touchmove', onUserScroll, { passive: true });
  searchInput.addEventListener('input', onSearchInput);

  renderContent();

  return {
    update: syncPlayback,
    setTab,
    getTab: () => activeTab,
    focusSearch() { searchInput.focus(); },
    dispose() {
      clearPreviews();
      body.removeEventListener('scroll', onUserScroll);
      body.removeEventListener('wheel', onUserScroll);
      body.removeEventListener('touchmove', onUserScroll);
      searchInput.removeEventListener('input', onSearchInput);
      root.remove();
    },
  };
}
