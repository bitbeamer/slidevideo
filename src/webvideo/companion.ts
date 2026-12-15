import type { WebVideoChapter, WebVideoSnippet, WebVideoLink } from './contracts.js';

export type CompanionTab = 'all' | 'chapters' | 'code' | 'links';

export interface CompanionCallbacks {
  onSeek(ms: number): void;
  onChapterSelect(chapter: WebVideoChapter): void;
  onCopy(snippet: WebVideoSnippet, chapterId: string): void;
  onLink(link: WebVideoLink, chapterId: string): void;
  onClose(): void;
}

export interface CompanionController {
  setChapters(chapters: WebVideoChapter[], durationMs: number): void;
  setActiveTime(elapsedMs: number): void;
  setTab(tab: CompanionTab): void;
  focusSearch(): void;
  getActiveChapter(): WebVideoChapter | undefined;
}

export function formatTimeMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const companionCss = `
.wv-scrub { position:relative; height:26px; display:flex; align-items:center; cursor:pointer; touch-action:none; user-select:none }
.wv-scrub-track { position:relative; width:100%; height:5px; border-radius:999px; background:#8596ad44; overflow:visible }
.wv-scrub:hover .wv-scrub-track { height:7px }
.wv-scrub-fill { position:absolute; inset:0 auto 0 0; width:0%; border-radius:999px; background:var(--wv-accent, #60a5fa) }
.wv-scrub-thumb { position:absolute; top:50%; left:0%; width:13px; height:13px; border-radius:50%; background:var(--wv-accent, #60a5fa); transform:translate(-50%,-50%) scale(0.85); transition:transform .12s; box-shadow:0 0 0 2px var(--wv-surface, #151d28) }
.wv-scrub:hover .wv-scrub-thumb { transform:translate(-50%,-50%) scale(1.1) }
.wv-scrub-mark { position:absolute; top:-2px; bottom:-2px; width:2px; background:var(--wv-surface, #151d28); opacity:.85; pointer-events:none }
.wv-panel { display:flex; flex-direction:column; height:100%; min-height:0; background:var(--wv-surface, #151d28); color:var(--wv-ink, #f1f5f9); border-left:1px solid var(--wv-line, #8996aa42); font:14px/1.5 system-ui,-apple-system,sans-serif }
.wv-head { display:flex; align-items:center; gap:6px; padding:10px 12px; border-bottom:1px solid var(--wv-line, #8996aa42) }
.wv-tabs { display:flex; gap:4px; flex:1; overflow-x:auto }
.wv-tab { border:0; background:transparent; color:inherit; font:600 12px/1 system-ui,sans-serif; padding:7px 10px; border-radius:8px; cursor:pointer; white-space:nowrap }
.wv-tab:hover { background:#8596ad2a }
.wv-tab.active { background:var(--wv-accent, #60a5fa); color:var(--wv-accent-ink, #0b0f19) }
.wv-close { border:0; background:transparent; color:inherit; width:30px; height:30px; border-radius:8px; cursor:pointer; font-size:16px }
.wv-close:hover { background:#8596ad2a }
.wv-search-wrap { padding:8px 12px; border-bottom:1px solid var(--wv-line, #8996aa42) }
.wv-search { width:100%; box-sizing:border-box; padding:7px 10px; border-radius:8px; border:1px solid var(--wv-line, #8996aa42); background:var(--wv-canvas, #0b1018); color:inherit; font:13px/1.4 system-ui,sans-serif }
.wv-body { flex:1; overflow:auto; padding:12px; display:flex; flex-direction:column; gap:12px }
.wv-chapter { border:1px solid var(--wv-line, #8996aa42); border-radius:10px; padding:10px 12px; background:#8596ad0d }
.wv-chapter.active { border-color:var(--wv-accent, #60a5fa) }
.wv-chapter-head { display:flex; align-items:center; gap:8px; cursor:pointer; border:0; background:transparent; color:inherit; width:100%; text-align:left; padding:0; font:600 13px/1.35 system-ui,sans-serif }
.wv-chapter-num { display:inline-flex; align-items:center; justify-content:center; min-width:22px; height:22px; padding:0 6px; border-radius:6px; font:700 11px/1 ui-monospace,monospace; background:var(--wv-accent, #60a5fa); color:var(--wv-accent-ink, #0b0f19) }
.wv-chapter-time { margin-left:auto; font:12px/1 ui-monospace,monospace; opacity:.7 }
.wv-para { margin:8px 0 0; font-size:14px; line-height:1.7 }
.wv-speaker { display:inline-block; font:700 11px/1 system-ui,sans-serif; text-transform:uppercase; letter-spacing:.05em; opacity:.7; margin-right:6px }
.wv-word { cursor:pointer; padding:1px 2px; border-radius:4px; transition:background .1s }
.wv-word:hover { background:#8596ad30 }
.wv-word-active { background:var(--wv-accent, #60a5fa); color:var(--wv-accent-ink, #0b0f19) }
.wv-word-future { opacity:.76 }
.wv-snippet { margin-top:8px; border:1px solid var(--wv-line, #8996aa42); border-radius:8px; overflow:hidden; background:var(--wv-canvas, #0b1018) }
.wv-snippet-head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; font:600 11px/1 ui-monospace,monospace; border-bottom:1px solid var(--wv-line, #8996aa42); background:#8596ad16 }
.wv-copy-btn { border:0; background:var(--wv-accent, #60a5fa); color:var(--wv-accent-ink, #0b0f19); font:600 11px/1 system-ui,sans-serif; padding:4px 8px; border-radius:6px; cursor:pointer }
.wv-snippet-code { margin:0; padding:10px; overflow:auto; font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace }
.wv-links { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px }
.wv-link { display:inline-flex; align-items:center; gap:4px; padding:5px 10px; border-radius:7px; text-decoration:none; font:600 12px/1.3 system-ui,sans-serif; background:#8596ad1f; color:inherit }
.wv-link:hover { background:#8596ad38 }
.wv-empty { opacity:.65; font-size:13px; text-align:center; padding:24px 8px }
`;

export function mountScrubber(
  host: HTMLElement,
  onSeek: (ms: number) => void,
): { update(elapsedMs: number, durationMs: number, chapters?: WebVideoChapter[]): void } {
  host.innerHTML = `<div class="wv-scrub" role="slider" tabindex="0" aria-label="Seek timeline" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
    <div class="wv-scrub-track"><div class="wv-scrub-fill"></div><div class="wv-scrub-marks"></div><div class="wv-scrub-thumb"></div></div>
  </div>`;
  const scrub = host.querySelector('.wv-scrub') as HTMLElement;
  const fill = host.querySelector('.wv-scrub-fill') as HTMLElement;
  const thumb = host.querySelector('.wv-scrub-thumb') as HTMLElement;
  const marks = host.querySelector('.wv-scrub-marks') as HTMLElement;

  let currentDuration = 1;
  let dragging = false;
  let lastMarkSig = '';

  const seekFromClientX = (clientX: number) => {
    const rect = scrub.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek(pct * currentDuration);
  };

  scrub.addEventListener('pointerdown', (e: PointerEvent) => {
    dragging = true;
    scrub.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  });
  scrub.addEventListener('pointermove', (e: PointerEvent) => {
    if (dragging) seekFromClientX(e.clientX);
  });
  scrub.addEventListener('pointerup', () => { dragging = false; });
  scrub.addEventListener('pointercancel', () => { dragging = false; });

  return {
    update(elapsedMs: number, durationMs: number, chapters?: WebVideoChapter[]) {
      currentDuration = Math.max(1, durationMs);
      const pct = Math.max(0, Math.min(100, (elapsedMs / currentDuration) * 100));
      fill.style.width = `${pct}%`;
      thumb.style.left = `${pct}%`;
      scrub.setAttribute('aria-valuenow', String(Math.round(pct)));

      const sig = (chapters ?? []).map(c => c.start_ms).join(',');
      if (sig !== lastMarkSig) {
        lastMarkSig = sig;
        marks.innerHTML = '';
        for (const ch of chapters ?? []) {
          if (ch.start_ms <= 0 || ch.start_ms >= currentDuration) continue;
          const m = document.createElement('span');
          m.className = 'wv-scrub-mark';
          m.style.left = `${(ch.start_ms / currentDuration) * 100}%`;
          marks.appendChild(m);
        }
      }
    },
  };
}

export function mountCompanionPanel(
  host: HTMLElement,
  callbacks: CompanionCallbacks,
): CompanionController {
  let chapters: WebVideoChapter[] = [];
  let activeTab: CompanionTab = 'all';
  let query = '';
  let currentMs = 0;

  host.innerHTML = `<aside class="wv-panel" aria-label="Companion panel">
    <div class="wv-head">
      <div class="wv-tabs" role="tablist">
        <button class="wv-tab active" data-tab="all" role="tab" aria-selected="true">Transcript</button>
        <button class="wv-tab" data-tab="chapters" role="tab" aria-selected="false">Chapters</button>
        <button class="wv-tab" data-tab="code" role="tab" aria-selected="false">Code</button>
        <button class="wv-tab" data-tab="links" role="tab" aria-selected="false">Links</button>
      </div>
      <button class="wv-close" aria-label="Close companion" title="Close (T)">×</button>
    </div>
    <div class="wv-search-wrap"><input class="wv-search" type="search" placeholder="Search transcript & snippets (/)" aria-label="Search companion"></div>
    <div class="wv-body"></div>
  </aside>`;

  const tabBtns = Array.from(host.querySelectorAll('.wv-tab')) as HTMLButtonElement[];
  const closeBtn = host.querySelector('.wv-close') as HTMLButtonElement;
  const searchInput = host.querySelector('.wv-search') as HTMLInputElement;
  const body = host.querySelector('.wv-body') as HTMLElement;

  closeBtn.addEventListener('click', () => callbacks.onClose());
  for (const btn of tabBtns) {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab as CompanionTab;
      setTab(tab);
    });
  }
  searchInput.addEventListener('input', () => {
    query = searchInput.value.trim().toLowerCase();
    render();
  });

  function setTab(tab: CompanionTab): void {
    activeTab = tab;
    for (const btn of tabBtns) {
      const match = btn.dataset.tab === tab;
      btn.classList.toggle('active', match);
      btn.setAttribute('aria-selected', match ? 'true' : 'false');
    }
    render();
  }

  function getActiveChapter(): WebVideoChapter | undefined {
    for (const ch of chapters) {
      if (currentMs >= ch.start_ms && currentMs < ch.end_ms) return ch;
    }
    return chapters[chapters.length - 1];
  }

  function render(): void {
    body.innerHTML = '';
    const q = query;
    let renderedCount = 0;

    for (const ch of chapters) {
      const matchesTitle = !q || ch.title.toLowerCase().includes(q);
      const matchingTranscript = ch.transcript.filter(b => !q || b.text.toLowerCase().includes(q));
      const matchingSnippets = ch.snippets.filter(s => !q || s.code.toLowerCase().includes(q) || (s.label ?? '').toLowerCase().includes(q));
      const matchingLinks = ch.links.filter(l => !q || l.label.toLowerCase().includes(q) || l.url.toLowerCase().includes(q));

      if (activeTab === 'code' && matchingSnippets.length === 0) continue;
      if (activeTab === 'links' && matchingLinks.length === 0) continue;
      if (activeTab === 'all' && q && !matchesTitle && matchingTranscript.length === 0 && matchingSnippets.length === 0 && matchingLinks.length === 0) continue;
      if (activeTab === 'chapters' && q && !matchesTitle) continue;

      renderedCount++;
      const card = document.createElement('section');
      card.className = 'wv-chapter';
      card.dataset.chapterId = ch.id;

      const head = document.createElement('button');
      head.className = 'wv-chapter-head';
      head.type = 'button';
      head.innerHTML = `<span class="wv-chapter-num">${ch.index}</span><span></span><span class="wv-chapter-time">${formatTimeMs(ch.start_ms)}</span>`;
      (head.children[1] as HTMLElement).textContent = ch.title;
      head.addEventListener('click', () => {
        callbacks.onChapterSelect(ch);
        callbacks.onSeek(ch.start_ms);
      });
      card.appendChild(head);

      if (activeTab === 'all') {
        for (const block of matchingTranscript) {
          const p = document.createElement('p');
          p.className = 'wv-para';
          if (block.speaker) {
            const sp = document.createElement('span');
            sp.className = 'wv-speaker';
            sp.textContent = block.speaker;
            p.appendChild(sp);
          }
          if (block.words.length > 0) {
            for (const w of block.words) {
              const span = document.createElement('span');
              span.className = 'wv-word';
              span.dataset.startMs = String(w.start_ms);
              span.dataset.endMs = String(w.end_ms);
              span.textContent = w.text;
              span.addEventListener('click', () => callbacks.onSeek(w.start_ms));
              p.appendChild(span);
              p.appendChild(document.createTextNode(' '));
            }
          } else {
            const span = document.createElement('span');
            span.className = 'wv-word';
            span.dataset.startMs = String(block.start_ms);
            span.dataset.endMs = String(block.end_ms);
            span.textContent = block.text;
            span.addEventListener('click', () => callbacks.onSeek(block.start_ms));
            p.appendChild(span);
          }
          card.appendChild(p);
        }
      }

      if (activeTab === 'all' || activeTab === 'code') {
        for (const sn of matchingSnippets) {
          const box = document.createElement('div');
          box.className = 'wv-snippet';
          const sh = document.createElement('div');
          sh.className = 'wv-snippet-head';
          const label = document.createElement('span');
          label.textContent = sn.label ?? sn.language ?? sn.kind;
          const copyBtn = document.createElement('button');
          copyBtn.className = 'wv-copy-btn';
          copyBtn.type = 'button';
          copyBtn.textContent = 'Copy';
          copyBtn.addEventListener('click', () => {
            navigator.clipboard?.writeText(sn.code).catch(() => {});
            copyBtn.textContent = 'Copied';
            setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1400);
            callbacks.onCopy(sn, ch.id);
          });
          sh.append(label, copyBtn);
          const pre = document.createElement('pre');
          pre.className = 'wv-snippet-code';
          const code = document.createElement('code');
          code.textContent = sn.code;
          pre.appendChild(code);
          box.append(sh, pre);
          card.appendChild(box);
        }
      }

      if (activeTab === 'all' || activeTab === 'links') {
        if (matchingLinks.length > 0) {
          const wrap = document.createElement('div');
          wrap.className = 'wv-links';
          for (const ln of matchingLinks) {
            const a = document.createElement('a');
            a.className = 'wv-link';
            a.href = ln.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = `${ln.label} ↗`;
            a.addEventListener('click', () => callbacks.onLink(ln, ch.id));
            wrap.appendChild(a);
          }
          card.appendChild(wrap);
        }
      }

      body.appendChild(card);
    }

    if (renderedCount === 0) {
      const empty = document.createElement('div');
      empty.className = 'wv-empty';
      empty.textContent = q ? 'No matching entries.' : 'No companion items in this tab.';
      body.appendChild(empty);
    }

    highlightActive();
  }

  function highlightActive(): void {
    const activeCh = getActiveChapter();
    for (const el of body.querySelectorAll('.wv-chapter')) {
      const htmlEl = el as HTMLElement;
      htmlEl.classList.toggle('active', htmlEl.dataset.chapterId === activeCh?.id);
    }
    for (const el of body.querySelectorAll('.wv-word')) {
      const htmlEl = el as HTMLElement;
      const start = Number(htmlEl.dataset.startMs ?? 0);
      const end = Number(htmlEl.dataset.endMs ?? 0);
      const isNow = currentMs >= start && currentMs < end;
      htmlEl.classList.toggle('wv-word-active', isNow);
      htmlEl.classList.toggle('wv-word-future', currentMs < start);
    }
  }

  return {
    setChapters(nextChapters: WebVideoChapter[]) {
      chapters = nextChapters;
      render();
    },
    setActiveTime(elapsedMs: number) {
      currentMs = elapsedMs;
      highlightActive();
    },
    setTab,
    focusSearch() {
      searchInput.focus();
      searchInput.select();
    },
    getActiveChapter,
  };
}
