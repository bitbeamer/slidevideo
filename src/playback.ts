import type { KeyframeFlowManifest } from './contracts.js';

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
  const failed = new Set<string>();
  // Keep the element unlocked by the user's play gesture across cue changes.
  const audio = new Audio();
  const clamp = (ms: number) => Math.min(adapter.duration, Math.max(0, Number(ms) || 0));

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
    void audio.play().catch(error => {
      if (id !== attempt || error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') {
        blocked = true;
        report('paused', elapsedMs);
        adapter.onPlaybackBlocked();
        return;
      }
      failed.add(cue.src);
      active = undefined;
    });
  }

  function sync(seek = false) {
    const running = status === 'playing' && !held;
    const cue = running ? activeAt(adapter.cues, elapsedMs) : undefined;
    adapter.browserVoice?.(running && !muted && !cue ? elapsedMs : undefined, seek);
    if (!cue || failed.has(cue.src)) return silence();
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
      else elapsedMs = advanceTime(elapsedMs, delta, adapter.cues, adapter.duration);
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
    get muted() { return muted; },
    get rate() { return rate; },
    setMuted(value: boolean) { muted = audio.muted = value; sync(); },
    setRate(value: number) { rate = audio.playbackRate = value; },
    report, hold,
    // Wait for the embedded slide to confirm the new position before starting sound.
    prepare(state: PlaybackStatus, ms: number) { position(state, ms, true); },
    syncVoice() { sync(); },
    play() {
      blocked = false;
      const ms = elapsedMs >= adapter.duration ? 0 : elapsedMs;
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
  fullscreenLabels?: boolean;
};

export function bindControls(controls: Controls) {
  const doc = document as Document & {
    webkitFullscreenElement?: Element;
    webkitFullscreenEnabled?: boolean;
    webkitExitFullscreen?(): void;
  };
  const page = doc.documentElement;
  const current = () => doc.fullscreenElement || doc.webkitFullscreenElement;
  const supported = doc.fullscreenEnabled || doc.webkitFullscreenEnabled || 'requestFullscreen' in page || 'webkitRequestFullscreen' in page;
  function refresh() {
    for (const [button, target] of [[controls.full, page], [controls.slides, controls.stage]] as const) {
      if (!button) continue;
      button.hidden = !supported;
      const active = current() === target;
      button.classList.toggle('sv-btn-on', active);
      button.setAttribute('aria-pressed', String(active));
      button.title = target === page ? (active ? 'Exit fullscreen (F)' : 'Fullscreen player & companion (F)')
        : (active ? 'Exit slides-only fullscreen (S)' : 'Slides-only fullscreen (S)');
      if (controls.fullscreenLabels) button.textContent = active ? '⛶ Exit' : target === page ? '⛶ Fullscreen' : '⛶ Slides';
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
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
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
    activeKeyframeAt, easeInOutCubic, cursorStateAt, bindControls].join('\n');
}
