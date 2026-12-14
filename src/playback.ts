import type { KeyframeFlowManifest, PlayerBundle } from './contracts.js';

export type PlaybackStatus = 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'error';
type Interval = { start_ms: number; end_ms: number };
type Cue = Interval & { src: string };
type PlaybackAdapter = {
  duration: number;
  cues: readonly Cue[];
  source: (src: string) => string | Promise<string>;
  frame: () => void;
  onPlaybackBlocked: () => void;
  // The media renderer releases the hold after checking the new video position.
  mediaAt?: (ms: number) => boolean;
  mediaTime?: (ms: number) => number | undefined;
  // A live deck reports its own transitions. Its clock cannot wait for audio.
  externalClock?: boolean;
  browserVoice?: (ms: number | undefined, seek: boolean) => void;
};

export function activeAt<T extends Interval>(items: readonly T[], ms: number) {
  return items.find(item => item.start_ms <= ms && ms < item.end_ms);
}

export function sceneAt<T extends Interval>(items: readonly T[], ms: number) {
  return activeAt(items, ms) ?? (ms < (items[0]?.start_ms ?? 0) ? items[0] : items.at(-1));
}

export function narrationTime(elapsedMs: number, cue: Interval,
  audio: Pick<HTMLAudioElement, 'currentTime' | 'ended' | 'seeking'>): number {
  if (audio.seeking) return elapsedMs;
  if (audio.ended) return cue.end_ms;
  return Math.max(elapsedMs, Math.min(cue.end_ms, cue.start_ms + audio.currentTime * 1000));
}

export function advanceTime(ms: number, delta: number, cues: readonly Cue[], duration: number) {
  // A slow frame crossing into a new sentence must not skip the opening words.
  const next = cues.find(cue => cue.start_ms > ms);
  return Math.min(duration, next?.start_ms ?? duration, ms + Math.max(0, delta));
}

export function createPlayback(adapter: PlaybackAdapter) {
  let status: PlaybackStatus = 'loading';
  let elapsedMs = 0;
  let previous = 0;
  let frameId = 0;
  let rate = 1;
  let muted = false;
  let held = false;
  let pending: Cue | undefined;
  let active: Cue | undefined;
  let attempt = 0;
  let blocked = false;
  let autoPlay = false;
  let autoStartMs = 0;
  const failed = new Set<string>();
  // Keep the element unlocked by the user's play gesture across cue changes.
  const audio = new Audio();
  const clamp = (ms: number) => Math.min(adapter.duration, Math.max(0, Number(ms) || 0));

  let music: HTMLAudioElement | undefined;
  let musicAttempt = 0;
  let musicEnd = 0;
  let musicVolume = 1;
  let musicMuted = false;
  let checkMusicAt = 0;

  function updateMusicVolume() {
    if (!music) return;
    music.volume = audio.volume * musicVolume;
    music.muted = muted || musicMuted;
  }

  function blockPlayback() {
    const resetMs = autoPlay ? autoStartMs : elapsedMs;
    const rewound = resetMs !== elapsedMs;
    autoPlay = false;
    blocked = true;
    report('paused', resetMs, rewound);
    adapter.onPlaybackBlocked();
  }

  function syncMusic(seek = false) {
    if (!music || music.error) return;
    const running = status === 'playing' && !held && !pending && elapsedMs < musicEnd;
    if (!running && !music.paused) {
      musicAttempt++;
      music.pause();
    }
    const target = Math.min(elapsedMs, musicEnd) / 1000;
    const now = performance.now();
    if (seek || (running && music.paused)) {
      music.currentTime = target;
      checkMusicAt = now + 500;
    } else if (running && !music.seeking && now >= checkMusicAt) {
      // Time-stretching sustained chords causes audible warble. Only recover from large stalls.
      if (Math.abs(target - music.currentTime) > .8 * rate) music.currentTime = target;
      checkMusicAt = now + 500;
    }
    if (running && music.paused && !music.ended) {
      music.playbackRate = rate;
      const id = ++musicAttempt;
      void music.play().then(() => {
        if (id === musicAttempt) autoPlay = false;
      }).catch(error => {
        if (id !== musicAttempt || error.name === 'AbortError') return;
        if (error.name === 'NotAllowedError' && status === 'playing') {
          blockPlayback();
        }
      });
    }
  }

  function silence() {
    if (active) attempt++;
    pending = active = undefined;
    if (!audio.paused) audio.pause();
  }

  function start(cue: Cue, url: string) {
    active = cue;
    if (audio.src !== url) audio.src = url;
    audio.muted = muted;
    audio.playbackRate = rate;
    const target = Math.max(0, elapsedMs - cue.start_ms) / 1000;
    if (audio.currentTime !== target) audio.currentTime = target;
    if (!audio.paused) return;
    const id = ++attempt;
    void audio.play().then(() => {
      if (id === attempt) autoPlay = false;
    }).catch(error => {
      if (id !== attempt || error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') {
        blockPlayback();
        return;
      }
      failed.add(cue.src);
      active = undefined;
    });
  }

  function sync(seek = false) {
    syncNarration(seek);
    syncMusic(seek);
  }

  function syncNarration(seek: boolean) {
    const running = status === 'playing' && !held;
    const cue = running ? activeAt(adapter.cues, elapsedMs) : undefined;
    adapter.browserVoice?.(running && !muted && !cue ? elapsedMs : undefined, seek);
    if (!cue || failed.has(cue.src)) {
      // Let the browser open the next clip during the gap, before a slide change can delay it.
      const next = running && active && !cue
        ? adapter.cues.find(item => item.start_ms > elapsedMs)
        : undefined;
      silence();
      if (next) {
        const source = adapter.source(next.src);
        if (typeof source === 'string') audio.src = source;
        else void source.catch(() => {});
      }
      return;
    }
    if (pending === cue) return;
    if (active === cue && !seek) return;
    if (active !== cue) silence();
    const source = adapter.source(cue.src);
    if (typeof source === 'string') return start(cue, source);
    pending = cue;
    source.then(url => {
      if (pending !== cue) return;
      pending = undefined;
      previous = performance.now();
      start(cue, url);
      syncMusic(true);
    }).catch(() => {
      if (pending !== cue) return;
      pending = undefined;
      failed.add(cue.src);
    });
  }

  function schedule() {
    if (!frameId && status === 'playing' && !held) frameId = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    frameId = 0;
    const delta = Math.max(0, now - previous) * rate;
    previous = now;
    if (!pending) {
      if (adapter.externalClock) elapsedMs = clamp(elapsedMs + delta);
      else if (active && !audio.error) elapsedMs = narrationTime(elapsedMs, active, audio);
      else {
        // Use the continuous track to absorb narration startup latency during silent intervals.
        const musicDelta = music && !music.paused && !music.seeking && !music.error
          ? music.currentTime * 1000 - elapsedMs : 0;
        const mediaMs = adapter.mediaTime?.(elapsedMs);
        const step = mediaMs === undefined ? Math.max(delta, musicDelta) : mediaMs - elapsedMs;
        elapsedMs = advanceTime(elapsedMs, step, adapter.cues, adapter.duration);
      }
      if (!adapter.externalClock && elapsedMs >= adapter.duration) status = 'ended';
      sync();
      adapter.frame();
    }
    schedule();
  }

  function position(state: PlaybackStatus, ms: number, wait: boolean, seek = false) {
    cancelAnimationFrame(frameId);
    frameId = 0;
    status = state;
    elapsedMs = clamp(ms);
    held = wait;
    previous = performance.now();
    sync(seek);
    schedule();
  }

  function report(state: PlaybackStatus, ms: number, seek = false) {
    position(state, ms, false, seek);
  }

  function hold(value: boolean) {
    if (held === value) return;
    held = value;
    previous = performance.now();
    if (value) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
    sync();
    schedule();
  }

  return {
    get status() { return status; },
    get elapsedMs() { return elapsedMs; },
    get held() { return held; },
    get blocked() { return blocked; },
    get bufferingAudio() { return Boolean(pending); },
    get volume() { return audio.volume; },
    setVolume(value: number) { audio.volume = value; },
    get muted() { return muted; },
    get rate() { return rate; },
    setMuted(value: boolean) {
      muted = audio.muted = value;
      updateMusicVolume();
      sync();
    },
    block() {
      if (status === 'playing') blockPlayback();
    },
    setRate(value: number) {
      rate = audio.playbackRate = value;
      if (music) {
        music.playbackRate = value;
        checkMusicAt = performance.now() + 500;
      }
    },
    setSoundtrack(track: NonNullable<PlayerBundle['soundtrack']>) {
      music?.pause();
      music = new Audio(track.src);
      musicEnd = track.duration_ms;
      musicVolume = track.volume;
      audio.addEventListener('volumechange', updateMusicVolume);
      updateMusicVolume();
    },
    setMusicVolume(value: number) { musicVolume = value; updateMusicVolume(); },
    setMusicMuted(value: boolean) { musicMuted = value; updateMusicVolume(); },
    report, hold,
    // Wait for the embedded slide to confirm the new position before starting sound.
    prepare(state: PlaybackStatus, ms: number) { position(state, ms, true); },
    syncVoice() { sync(); },
    play(options?: { auto?: boolean }) {
      blocked = false;
      const ms = elapsedMs >= adapter.duration ? 0 : elapsedMs;
      autoPlay = Boolean(options?.auto && !muted);
      autoStartMs = ms;
      position('playing', ms, Boolean(adapter.mediaAt?.(ms)));
    },
    pause() { if (status === 'playing') report('paused', elapsedMs); },
    seek(ms: number) {
      const target = clamp(ms);
      const state = status === 'ended' && target < adapter.duration ? 'paused' : status;
      position(state, target, state === 'playing' && (held || Boolean(adapter.mediaAt?.(target))), true);
    },
  };
}

export function formatTime(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function activeKeyframeAt(manifest: KeyframeFlowManifest, ms: number) {
  return manifest.frames.findLast(frame => frame.at_ms <= ms) ?? manifest.frames[0];
}

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function cursorStateAt(manifest: KeyframeFlowManifest, ms: number) {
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

export function presentationTitles(presentation: {
  branding?: { title?: string };
  scenes?: readonly { title?: string; card?: { title: string; layout?: string } }[];
  chapters?: readonly { id: string; title: string }[];
}) {
  const opening = presentation.scenes?.[0];
  const chapter = presentation.chapters?.[0];
  const name = [
    opening?.card?.layout === 'title' ? opening.card.title : undefined,
    presentation.branding?.title,
    opening?.title,
    chapter?.title !== chapter?.id ? chapter?.title : undefined,
    opening?.card?.title,
  ].find(value => typeof value === 'string' && value.trim())?.trim();
  return {
    label: name || 'SlideVideo',
    page: name && name.toLowerCase() !== 'slidevideo' ? name + ' · SlideVideo' : 'SlideVideo',
  };
}

export type PresentationSocialMeta = {
  label: string;
  page: string;
  description: string;
};

export function presentationSocialMeta(
  presentation: {
    duration_ms?: number;
    branding?: { title?: string; subtitle?: string };
    scenes?: readonly { title?: string; card?: { title: string; subtitle?: string; layout?: string } }[];
    chapters?: readonly { id: string; title: string; transcript?: readonly { text: string }[] }[];
    audio?: readonly { text: string }[];
  },
  options?: { deckTitle?: string },
): PresentationSocialMeta {
  const rawDeckTitle = options?.deckTitle?.trim();
  const cleanDeckTitle = rawDeckTitle && !['slidev', 'slidevideo', 'reveal.js', 'marp'].includes(rawDeckTitle.toLowerCase())
    ? rawDeckTitle
    : undefined;
  const fallback = presentationTitles(presentation);
  const label = cleanDeckTitle || (fallback.label !== 'SlideVideo' ? fallback.label : '') || 'SlideVideo';
  const page = label.toLowerCase() !== 'slidevideo' ? `${label} · SlideVideo` : 'SlideVideo';

  const totalSec = Math.max(0, Math.round((presentation.duration_ms ?? 0) / 1000));
  const durationLabel = totalSec > 0
    ? `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, '0')}`
    : '';
  const chapterCount = presentation.chapters?.length ?? presentation.scenes?.length ?? 0;
  const chapterLabel = chapterCount > 1 ? `${chapterCount} chapters` : '';
  const prefix = [durationLabel, chapterLabel].filter(Boolean).join(' · ');

  const openingCard = presentation.scenes?.[0]?.card;
  const openingSpoken = [
    presentation.audio?.[0]?.text,
    presentation.chapters?.[0]?.transcript?.[0]?.text,
    openingCard?.subtitle,
    presentation.branding?.subtitle,
  ]
    .find(value => typeof value === 'string' && value.trim())
    ?.replace(/\s+/g, ' ')
    .trim();

  const body = openingSpoken || 'Interactive SlideVideo presentation.';
  const combined = prefix ? `${prefix} — ${body}` : body;
  const maxLen = 160;
  let description = combined;
  if (combined.length > maxLen) {
    const slice = combined.slice(0, maxLen - 1);
    const boundary = slice.lastIndexOf(' ');
    description = `${(boundary > 60 ? slice.slice(0, boundary) : slice).replace(/[.,;:!\-\s]+$/, '')}…`;
  }
  return { label, page, description };
}

export function startPosition(params: URLSearchParams, chapters: readonly { id: string; start_ms: number }[], duration: number, saved: number) {
  const t = params.get('t');
  const scene = params.get('scene');
  const chapter = scene ? chapters.find(c => c.id === scene) : undefined;
  if (t?.trim() && Number.isFinite(Number(t))) {
    const rawMs = Math.min(duration, Math.max(0, Number(t) * 1000));
    if (chapter && Math.floor(chapter.start_ms / 1000) === Math.floor(rawMs / 1000)) {
      return Math.min(duration, Math.max(rawMs, chapter.start_ms));
    }
    return rawMs;
  }
  if (scene) return chapter?.start_ms ?? 0;
  return saved > 0 && saved < duration ? saved : 0;
}

export type ShareLinkState = {
  elapsedMs: number;
  chapterId?: string;
  chapterStartMs?: number;
  panelOpen: boolean;
  tab: 'all' | 'chapters' | 'code' | 'links';
  captionsOn: boolean;
  hasCaptions: boolean;
};

export type ShareLinkOptions = {
  includeTime: boolean;
  includeCompanion: boolean;
  includeCaptions: boolean;
};

export function buildShareUrl(baseHref: string, state: ShareLinkState, options: ShareLinkOptions): string {
  const url = new URL(baseHref);
  url.searchParams.delete('embed');
  url.searchParams.delete('autoplay');
  url.searchParams.delete('transcript');
  if (options.includeTime) {
    const sec = Math.max(0, Math.floor(state.elapsedMs / 1000));
    const atChapterStart = Boolean(
      state.chapterId &&
      state.chapterStartMs !== undefined &&
      Math.floor(state.chapterStartMs / 1000) === sec,
    );
    if (state.chapterId) url.searchParams.set('scene', state.chapterId);
    else url.searchParams.delete('scene');
    if (atChapterStart) url.searchParams.delete('t');
    else url.searchParams.set('t', String(sec));
  } else {
    url.searchParams.delete('scene');
    url.searchParams.delete('t');
  }
  if (options.includeCompanion) {
    url.searchParams.set('panel', state.panelOpen ? '1' : '0');
    if (state.panelOpen && state.tab !== 'all') url.searchParams.set('tab', state.tab);
    else url.searchParams.delete('tab');
  } else {
    url.searchParams.delete('panel');
    url.searchParams.delete('tab');
  }
  if (options.includeCaptions && state.hasCaptions) {
    url.searchParams.set('captions', state.captionsOn ? '1' : '0');
  } else {
    url.searchParams.delete('captions');
  }
  return url.toString();
}

export function viewerState(engine: ReturnType<typeof createPlayback>, params: URLSearchParams, changed: () => void) {
  const root = document.documentElement;
  const byId = (id: string) => document.getElementById(id)!;
  const read = (key: string) => {
    try { return localStorage.getItem('slidevideo:' + key); } catch { return null; }
  };
  const save = (key: string, value: string | number | boolean) => {
    try { localStorage.setItem('slidevideo:' + key, String(value)); } catch { /* Private or sandboxed storage. */ }
  };
  const option = (name: string) => params.get(name) ?? read(name);
  const volume = byId('volume') as HTMLInputElement;
  const speed = byId('rate-select') as HTMLSelectElement;
  const theme = byId('theme') as HTMLSelectElement;
  const accent = byId('accent') as HTMLInputElement;
  theme.value = option('theme') === 'light' ? 'light' : 'dark';
  const hex = option('accent')?.replace(/^#/, '');
  if (hex && /^[a-f0-9]{6}$/i.test(hex)) accent.value = '#' + hex;
  function paint() {
    root.dataset.theme = theme.value;
    const rgb = accent.value.slice(1).match(/../g)!.map(part => parseInt(part, 16) / 255);
    const [r, g, b] = rgb.map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    root.style.setProperty('--svc-accent', accent.value);
    root.style.setProperty('--accent-ink', .2126*r + .7152*g + .0722*b > .179 ? '#000' : '#fff');
  }
  paint();
  theme.onchange = () => { paint(); save('theme', theme.value); };
  accent.oninput = () => { paint(); save('accent', accent.value); };
  const gain = Number(option('volume') ?? 1);
  volume.value = String(Number.isFinite(gain) ? gain : 1);
  engine.setVolume(volume.valueAsNumber);
  volume.oninput = () => {
    engine.setVolume(volume.valueAsNumber);
    if (engine.muted && engine.volume) byId('mute-btn').click();
    save('volume', engine.volume);
    changed();
  };
  function setRate(raw: unknown) {
    const rate = Number(raw);
    if (!(rate >= .5 && rate <= 2)) return false;
    if (![...speed.options].some(o => Number(o.value) === rate)) speed.add(new Option(rate + '×', String(rate)));
    speed.value = String(rate);
    engine.setRate(rate);
    return true;
  }
  if (!setRate(params.get('rate'))) setRate(read('rate'));
  speed.onchange = () => { setRate(speed.value); save('rate', engine.rate); changed(); };
  const narrow = matchMedia('(max-width:720px)');
  function layout() {
    byId('compact-tools').hidden = !narrow.matches;
    byId(narrow.matches ? 'volume-small' : 'volume-slot').append(volume);
    byId(narrow.matches ? 'speed-small' : 'speed-slot').append(speed);
  }
  layout();
  narrow.addEventListener('change', layout);
  const divider = document.createElement('div');
  divider.id = 'divider';
  divider.tabIndex = 0;
  divider.setAttribute('role', 'separator');
  divider.setAttribute('aria-orientation', 'vertical');
  divider.setAttribute('aria-label', 'Companion width');
  byId('workspace').append(divider);
  function resize(width: number) {
    const px = Math.max(300, Math.min(innerWidth * .55, width));
    root.style.setProperty('--panel-width', px + 'px');
    divider.setAttribute('aria-valuenow', String(Math.round(px / innerWidth * 100)));
  }
  resize(370);
  divider.onpointerdown = e => divider.setPointerCapture(e.pointerId);
  divider.onpointermove = e => { if (divider.hasPointerCapture(e.pointerId)) resize(innerWidth - e.clientX); };
  divider.onkeydown = e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    resize(byId('companion-host').offsetWidth + (e.key === 'ArrowLeft' ? 24 : -24));
  };
  const trigger = byId('settings');
  const menu = byId('settings-menu');
  const shareTrigger = document.getElementById('share-btn');
  const shareMenu = document.getElementById('share-menu');
  let onShareOpen: (() => void) | undefined;
  trigger.setAttribute('aria-controls', menu.id);
  trigger.setAttribute('aria-expanded', 'false');
  if (shareTrigger && shareMenu) {
    shareTrigger.setAttribute('aria-controls', shareMenu.id);
    shareTrigger.setAttribute('aria-expanded', 'false');
  }
  function close(focus = true) {
    if (menu.hidden) return;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (focus) trigger.focus();
  }
  function closeShare(focus = true) {
    if (!shareMenu || !shareTrigger || shareMenu.hidden) return;
    shareMenu.hidden = true;
    shareTrigger.setAttribute('aria-expanded', 'false');
    if (focus) shareTrigger.focus();
  }
  trigger.onclick = () => {
    if (!menu.hidden) return close();
    closeShare(false);
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    menu.querySelector<HTMLElement>('button:not([hidden]),input,select')?.focus();
  };
  if (shareTrigger && shareMenu) {
    shareTrigger.onclick = () => {
      if (!shareMenu.hidden) return closeShare();
      close(false);
      shareMenu.hidden = false;
      shareTrigger.setAttribute('aria-expanded', 'true');
      onShareOpen?.();
      shareMenu.querySelector<HTMLElement>('button:not([hidden]),input')?.focus();
    };
  }
  document.addEventListener('pointerdown', e => {
    const node = e.target as Node;
    if (!menu.contains(node) && !trigger.contains(node)) close(false);
    if (shareMenu && shareTrigger && !shareMenu.contains(node) && !shareTrigger.contains(node)) closeShare(false);
  });
  menu.addEventListener('click', e => {
    if ((e.target as HTMLElement).closest('button')) close();
  }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      close();
      closeShare();
    }
  });
  let panelBeforeCinema = false;
  byId('cinema').onclick = e => {
    const on = root.classList.toggle('cinema');
    (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(on));
    if (on) panelBeforeCinema = byId('workspace').classList.contains('panel-open');
    if (panelBeforeCinema && on === byId('workspace').classList.contains('panel-open')) byId('tr-btn').click();
  };
  byId('shortcuts').onclick = () => (byId('guide') as HTMLDialogElement).showModal();
  let timer = 0;
  let playing = false;
  function wake() {
    root.classList.remove('idle');
    clearTimeout(timer);
    if (playing) timer = window.setTimeout(() => {
      if (menu.hidden && (!shareMenu || shareMenu.hidden) && !document.querySelector('dialog[open], #footer :focus-visible, #footer .dragging')) root.classList.add('idle');
    }, 2800);
  }
  for (const event of ['pointermove','pointerdown','keydown','focusin','focusout','touchstart']) {
    document.addEventListener(event, wake, { passive: true, capture: true });
  }
  const play = byId('play-btn');
  const mute = byId('mute-btn');
  function label(button: HTMLElement, alt: boolean, text: string) {
    if (button.title === text && button.getAttribute('aria-label') === text) return;
    button.classList.toggle('alternate', alt);
    button.title = text;
    button.setAttribute('aria-label', text);
  }
  let positionKey = '';
  let lastSaved = -1;
  function persist(force = false) {
    if (!positionKey || engine.status === 'loading' || engine.status === 'error') return;
    const second = Math.floor(engine.elapsedMs / 1000);
    if (!force && second === lastSaved) return;
    lastSaved = second;
    save(positionKey, engine.status === 'ended' ? 0 : engine.elapsedMs);
  }
  window.addEventListener('pagehide', () => persist(true));
  for (const [id, key] of [['cc-btn','captions'], ['tr-btn','panel']]) {
    byId(id).addEventListener('click', () => queueMicrotask(() => save(key, byId(id).getAttribute('aria-pressed') === 'true')));
  }
  return {
    setRate,
    onShare(fn: () => void) { onShareOpen = fn; },
    captions: !['0','false','off'].includes(option('captions') ?? ''),
    panel: ['1','true','open'].includes(params.get('panel') ?? params.get('transcript') ?? read('panel') ??
      String(!matchMedia('(max-width:960px)').matches && window.parent === window && !['1','true'].includes(params.get('embed') ?? ''))),
    restore(id: string, chapters: readonly { id: string; start_ms: number }[], duration: number) {
      positionKey = 'position:' + JSON.stringify([id, chapters.map(c => c.id)]);
      return startPosition(params, chapters, duration, Number(read(positionKey)));
    },
    logo(src: string) {
      const img = byId('viewer-logo') as HTMLImageElement;
      img.onload = () => { img.hidden = false; };
      img.src = src;
    },
    update() {
      const active = engine.status === 'playing';
      persist(active !== playing);
      if (playing !== active) { playing = active; wake(); }
      label(play, active, active ? 'Pause' : 'Play');
      if (!(mute as HTMLButtonElement).disabled) label(mute, engine.muted, engine.muted ? 'Unmute' : 'Mute');
    },
  };
}

type Controls = {
  stage: HTMLElement;
  full: HTMLButtonElement | null;
  slides: HTMLButtonElement | null;
  toggle(): void;
  skip(ms: number): void;
  chapter(direction: -1 | 1): void;
  captions(): void;
  mute(): void;
  panel(): void;
  search(): void;
  reload?(): void;
  showPanel(): void;
};

export function bindControls(controls: Controls) {
  const doc = document as Document & {
    webkitFullscreenElement?: Element;
    webkitFullscreenEnabled?: boolean;
    webkitExitFullscreen?(): void;
  };
  const page = doc.documentElement;
  const current = () => doc.fullscreenElement || doc.webkitFullscreenElement;
  const supported = doc.fullscreenEnabled || doc.webkitFullscreenEnabled;
  function refresh() {
    for (const [button, target] of [[controls.full, page], [controls.slides, controls.stage]] as const) {
      if (!button) continue;
      button.hidden = !supported;
      const active = current() === target;
      button.classList.toggle('alternate', active);
      button.setAttribute('aria-pressed', String(active));
      button.title = target === page ? (active ? 'Exit fullscreen (F)' : 'Fullscreen with companion (F)')
        : (active ? 'Exit slides-only fullscreen (S)' : 'Slides-only fullscreen (S)');
      button.setAttribute('aria-label', button.title);
    }
  }
  async function fullscreen(target: HTMLElement & { webkitRequestFullscreen?(): void }) {
    if (!supported) return;
    try {
      const previous = current();
      if (previous) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else doc.webkitExitFullscreen?.();
      }
      if (previous !== target) {
        if (target === page) controls.showPanel();
        if (target.requestFullscreen) await target.requestFullscreen();
        else target.webkitRequestFullscreen?.();
      }
    } catch { /* The embedding page can deny fullscreen. */ }
    refresh();
  }
  refresh();
  controls.full?.addEventListener('click', () => void fullscreen(page));
  controls.slides?.addEventListener('click', () => void fullscreen(controls.stage));
  doc.addEventListener('fullscreenchange', refresh);
  doc.addEventListener('webkitfullscreenchange', refresh);
  function shortcut(key: string, code: string) {
    switch (code === 'Space' ? 'space' : key.toLowerCase()) {
      case '?': document.getElementById('shortcuts')!.click(); break;
      case 'space': controls.toggle(); break;
      case 'arrowleft': controls.skip(-5000); break;
      case 'arrowright': controls.skip(5000); break;
      case 'c': controls.captions(); break;
      case 'm': controls.mute(); break;
      case 'f': void fullscreen(page); break;
      case 's': void fullscreen(controls.stage); break;
      case 't': controls.panel(); break;
      case '[': controls.chapter(-1); break;
      case ']': controls.chapter(1); break;
      case '/': controls.search(); break;
      case 'r': if (!controls.reload) return false; controls.reload(); break;
      default: return false;
    }
    return true;
  }
  window.addEventListener('keydown', event => {
    if (doc.querySelector('dialog[open]') || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.isContentEditable || target?.matches?.('input, textarea, select')) return;
    if (event.code === 'Space' && target?.closest?.('button, a, summary, [role="button"], [role="tab"]')) return;
    if (shortcut(event.key, event.code)) event.preventDefault();
  });
  return shortcut;
}

// Inline the same browser functions in standalone player.js so existing hosts
// and offline bundles need no additional module route.
export function playbackScript() {
  return [activeAt, sceneAt, narrationTime, advanceTime, createPlayback, formatTime,
    activeKeyframeAt, easeInOutCubic, cursorStateAt, presentationTitles, startPosition, buildShareUrl, viewerState, bindControls].join('\n');
}
