import type {
  EasingName,
  NormalizedBox,
  VideoPlaybackSegment,
  VisualLayerBase,
  VisualMotionKeyframe,
  WebVideoAudioClip,
  WebVideoCameraMove,
  WebVideoChapter,
  WebVideoCut,
  WebVideoSoundtrack,
} from './contracts.js';

export const FULL_STAGE_BOX: NormalizedBox = { x: 0, y: 0, width: 1, height: 1 };

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function applyEasing(t: number, easing: EasingName = 'linear'): number {
  const x = clamp(t, 0, 1);
  switch (easing) {
    case 'ease-in':
      return x * x * x;
    case 'ease-out': {
      const inv = 1 - x;
      return 1 - inv * inv * inv;
    }
    case 'ease-in-out':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'linear':
    default:
      return x;
  }
}

export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1)
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

export interface EvaluatedVisualState {
  box: NormalizedBox;
  crop?: NormalizedBox;
  radius: number;
  opacity: number;
  scale: number;
  rotationDeg: number;
  offsetX: number;
  offsetY: number;
}

interface ResolvedKeyframe {
  at_ms: number;
  box: NormalizedBox;
  crop?: NormalizedBox;
  radius: number;
  opacity: number;
  scale: number;
  rotationDeg: number;
  easing: EasingName;
}

function lerpBox(a: NormalizedBox, b: NormalizedBox, t: number): NormalizedBox {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    width: lerp(a.width, b.width, t),
    height: lerp(a.height, b.height, t),
  };
}

function resolveKeyframes(layer: VisualLayerBase): ResolvedKeyframe[] {
  const baseBox = layer.box ?? FULL_STAGE_BOX;
  const baseCrop = layer.crop;
  const baseRadius = layer.radius ?? 0;
  const baseOpacity = layer.opacity ?? 1;
  const raw = layer.motion?.keyframes;
  if (!raw || raw.length === 0) return [];

  const sorted = [...raw].sort((a, b) => a.at_ms - b.at_ms);
  let curBox = { ...baseBox };
  let curCrop = baseCrop ? { ...baseCrop } : undefined;
  let curRadius = baseRadius;
  let curOpacity = baseOpacity;
  let curScale = 1;
  let curRot = 0;

  return sorted.map((kf: VisualMotionKeyframe) => {
    if (kf.box) {
      curBox = { ...kf.box };
    } else if (kf.x !== undefined || kf.y !== undefined) {
      curBox = {
        ...curBox,
        x: kf.x ?? curBox.x,
        y: kf.y ?? curBox.y,
      };
    }
    if (kf.crop) curCrop = { ...kf.crop };
    if (kf.radius !== undefined) curRadius = kf.radius;
    if (kf.opacity !== undefined) curOpacity = kf.opacity;
    if (kf.scale !== undefined) curScale = kf.scale;
    if (kf.rotation_deg !== undefined) curRot = kf.rotation_deg;
    return {
      at_ms: kf.at_ms,
      box: { ...curBox },
      crop: curCrop ? { ...curCrop } : undefined,
      radius: curRadius,
      opacity: curOpacity,
      scale: curScale,
      rotationDeg: curRot,
      easing: kf.easing ?? 'linear',
    };
  });
}

export function evaluateVisualState(layer: VisualLayerBase, elapsedMs: number): EvaluatedVisualState {
  const baseBox = layer.box ?? FULL_STAGE_BOX;
  let box: NormalizedBox = { ...baseBox };
  let crop: NormalizedBox | undefined = layer.crop ? { ...layer.crop } : undefined;
  let radius = layer.radius ?? 0;
  let opacity = layer.opacity ?? 1;
  let scale = 1;
  let rotationDeg = 0;

  const kfs = resolveKeyframes(layer);
  if (kfs.length > 0) {
    if (elapsedMs <= kfs[0].at_ms) {
      const k = kfs[0];
      box = { ...k.box };
      crop = k.crop ? { ...k.crop } : undefined;
      radius = k.radius;
      opacity = k.opacity;
      scale = k.scale;
      rotationDeg = k.rotationDeg;
    } else if (elapsedMs >= kfs[kfs.length - 1].at_ms) {
      const k = kfs[kfs.length - 1];
      box = { ...k.box };
      crop = k.crop ? { ...k.crop } : undefined;
      radius = k.radius;
      opacity = k.opacity;
      scale = k.scale;
      rotationDeg = k.rotationDeg;
    } else {
      let i = 0;
      while (i < kfs.length - 1 && kfs[i + 1].at_ms <= elapsedMs) i++;
      const k1 = kfs[i];
      const k2 = kfs[i + 1];
      const span = Math.max(1, k2.at_ms - k1.at_ms);
      const rawT = clamp((elapsedMs - k1.at_ms) / span, 0, 1);
      const t = applyEasing(rawT, k2.easing);

      const useSmooth = layer.motion?.interpolation === 'smooth' && kfs.length >= 3;
      if (useSmooth) {
        const k0 = kfs[Math.max(0, i - 1)];
        const k3 = kfs[Math.min(kfs.length - 1, i + 2)];
        box = {
          x: catmullRom(k0.box.x, k1.box.x, k2.box.x, k3.box.x, t),
          y: catmullRom(k0.box.y, k1.box.y, k2.box.y, k3.box.y, t),
          width: lerp(k1.box.width, k2.box.width, t),
          height: lerp(k1.box.height, k2.box.height, t),
        };
      } else {
        box = lerpBox(k1.box, k2.box, t);
      }

      if (k1.crop && k2.crop) {
        crop = lerpBox(k1.crop, k2.crop, t);
      } else if (k1.crop || k2.crop) {
        crop = lerpBox(k1.crop ?? FULL_STAGE_BOX, k2.crop ?? FULL_STAGE_BOX, t);
      }
      radius = lerp(k1.radius, k2.radius, t);
      opacity = lerp(k1.opacity, k2.opacity, t);
      scale = lerp(k1.scale, k2.scale, t);
      rotationDeg = lerp(k1.rotationDeg, k2.rotationDeg, t);
    }
  }

  let offsetX = 0;
  let offsetY = 0;

  if (layer.enter && layer.enter.duration_ms > 0) {
    const enterElapsed = elapsedMs - layer.start_ms;
    if (enterElapsed >= 0 && enterElapsed < layer.enter.duration_ms) {
      const p = applyEasing(enterElapsed / layer.enter.duration_ms, 'ease-out');
      switch (layer.enter.type) {
        case 'fade':
          opacity *= p;
          break;
        case 'scale':
          opacity *= p;
          scale *= lerp(0.92, 1, p);
          break;
        case 'slide-up':
          opacity *= p;
          offsetY += lerp(0.06, 0, p);
          break;
        case 'slide-left':
          opacity *= p;
          offsetX += lerp(0.06, 0, p);
          break;
      }
    }
  }

  if (layer.exit && layer.exit.duration_ms > 0) {
    const exitRemaining = layer.end_ms - elapsedMs;
    if (exitRemaining >= 0 && exitRemaining < layer.exit.duration_ms) {
      const p = applyEasing(exitRemaining / layer.exit.duration_ms, 'ease-in');
      switch (layer.exit.type) {
        case 'fade':
          opacity *= p;
          break;
        case 'scale':
          opacity *= p;
          scale *= lerp(0.92, 1, p);
          break;
        case 'slide-up':
          opacity *= p;
          offsetY -= lerp(0.06, 0, p);
          break;
        case 'slide-left':
          opacity *= p;
          offsetX -= lerp(0.06, 0, p);
          break;
      }
    }
  }

  return {
    box,
    crop,
    radius: clamp(radius, 0, 0.5),
    opacity: clamp(opacity, 0, 1),
    scale,
    rotationDeg,
    offsetX,
    offsetY,
  };
}

export interface CameraTransform {
  scale: number;
  /** Normalized pan offset in stage coordinates (0..1) before scaling. */
  originX: number;
  originY: number;
}

export function evaluateCamera(
  moves: WebVideoCameraMove[] | undefined,
  elapsedMs: number,
  resolveBox: (move: WebVideoCameraMove) => NormalizedBox,
): CameraTransform {
  if (!moves || moves.length === 0) {
    return { scale: 1, originX: 0.5, originY: 0.5 };
  }

  let active: WebVideoCameraMove | undefined;
  for (const m of moves) {
    if (elapsedMs >= m.start_ms && elapsedMs < m.end_ms) {
      active = m;
    }
  }
  if (!active) {
    return { scale: 1, originX: 0.5, originY: 0.5 };
  }

  const rawBox = resolveBox(active);
  const padX = active.padding?.x ?? 0.04;
  const padY = active.padding?.y ?? 0.04;
  const w = clamp(rawBox.width + padX * 2, 0.08, 1);
  const h = clamp(rawBox.height + padY * 2, 0.08, 1);
  const targetScale = clamp(Math.min(1 / w, 1 / h), 1, 6);
  const cx = clamp(rawBox.x + rawBox.width / 2, 0, 1);
  const cy = clamp(rawBox.y + rawBox.height / 2, 0, 1);

  const transMs = Math.max(0, active.transition_ms ?? 350);
  const easing = active.easing ?? 'ease-in-out';
  let weight = 1;
  if (transMs > 0) {
    const into = elapsedMs - active.start_ms;
    const outOf = active.end_ms - elapsedMs;
    if (into < transMs) weight = Math.min(weight, applyEasing(into / transMs, easing));
    if (outOf < transMs) weight = Math.min(weight, applyEasing(outOf / transMs, easing));
  }

  return {
    scale: lerp(1, targetScale, weight),
    originX: lerp(0.5, cx, weight),
    originY: lerp(0.5, cy, weight),
  };
}

export interface EvaluatedVideoSegment {
  active: boolean;
  timeSec: number;
  playing: boolean;
  rate: number;
  muted: boolean;
  volume: number;
}

export function evaluateVideoSegmentTime(
  segments: VideoPlaybackSegment[] | undefined,
  layerStartMs: number,
  elapsedMs: number,
  isPlaying: boolean,
  masterRate: number,
  defaultMuted: boolean,
  defaultVolume: number,
): EvaluatedVideoSegment {
  if (!segments || segments.length === 0) {
    return {
      active: true,
      timeSec: Math.max(0, (elapsedMs - layerStartMs) / 1000),
      playing: isPlaying,
      rate: masterRate,
      muted: defaultMuted,
      volume: defaultVolume,
    };
  }

  const sorted = [...segments].sort((a, b) => a.start_ms - b.start_ms);
  for (const seg of sorted) {
    if (elapsedMs >= seg.start_ms && elapsedMs < seg.end_ms) {
      const rate = seg.rate ?? 1;
      const trim = seg.trim_start_ms ?? 0;
      const timeSec = Math.max(0, (trim + (elapsedMs - seg.start_ms) * rate) / 1000);
      return {
        active: true,
        timeSec,
        playing: isPlaying,
        rate: rate * masterRate,
        muted: seg.muted ?? defaultMuted,
        volume: seg.volume ?? defaultVolume,
      };
    }
  }

  // Gap between/before/after segments -> freeze hold on nearest frame
  let hold: VideoPlaybackSegment = sorted[0];
  let atEnd = false;
  for (const seg of sorted) {
    if (elapsedMs >= seg.end_ms) {
      hold = seg;
      atEnd = true;
    } else if (elapsedMs < seg.start_ms) {
      if (!atEnd) hold = seg;
      break;
    }
  }
  const holdRate = hold.rate ?? 1;
  const holdTrim = hold.trim_start_ms ?? 0;
  const holdTimeMs = atEnd ? holdTrim + (hold.end_ms - hold.start_ms) * holdRate : holdTrim;
  return {
    active: false,
    timeSec: Math.max(0, holdTimeMs / 1000),
    playing: false,
    rate: holdRate * masterRate,
    muted: true,
    volume: 0,
  };
}

export function evaluateSoundtrackGain(
  soundtrack: WebVideoSoundtrack,
  audioClips: WebVideoAudioClip[] | undefined,
  elapsedMs: number,
  totalDurationMs: number,
): number {
  let gain = clamp(soundtrack.volume ?? 1, 0, 2);

  const fadeIn = soundtrack.fade_in_ms ?? 0;
  if (fadeIn > 0 && elapsedMs < fadeIn) {
    gain *= clamp(elapsedMs / fadeIn, 0, 1);
  }
  const fadeOut = soundtrack.fade_out_ms ?? 0;
  if (fadeOut > 0 && elapsedMs > totalDurationMs - fadeOut) {
    gain *= clamp((totalDurationMs - elapsedMs) / fadeOut, 0, 1);
  }

  if (soundtrack.ducking && audioClips && audioClips.length > 0) {
    const duckGain = clamp(soundtrack.ducking.gain, 0, 1);
    const attack = Math.max(1, soundtrack.ducking.attack_ms ?? 180);
    const release = Math.max(1, soundtrack.ducking.release_ms ?? 420);
    let duckFactor = 1;
    for (const clip of audioClips) {
      if ((clip.kind ?? 'speech') !== 'speech') continue;
      if (elapsedMs >= clip.start_ms && elapsedMs <= clip.end_ms) {
        duckFactor = Math.min(duckFactor, duckGain);
      } else if (elapsedMs >= clip.start_ms - attack && elapsedMs < clip.start_ms) {
        const p = (elapsedMs - (clip.start_ms - attack)) / attack;
        duckFactor = Math.min(duckFactor, lerp(1, duckGain, clamp(p, 0, 1)));
      } else if (elapsedMs > clip.end_ms && elapsedMs <= clip.end_ms + release) {
        const p = (elapsedMs - clip.end_ms) / release;
        duckFactor = Math.min(duckFactor, lerp(duckGain, 1, clamp(p, 0, 1)));
      }
    }
    gain *= duckFactor;
  }

  return clamp(gain, 0, 2);
}

export interface CutInterval {
  chapterId: string;
  startMs: number;
  endMs: number;
}

export function resolveCutIntervals(
  chapters: WebVideoChapter[] | undefined,
  cut: WebVideoCut | undefined,
): CutInterval[] {
  if (!chapters || !cut) return [];
  const byId = new Map(chapters.map(ch => [ch.id, ch]));
  const intervals: CutInterval[] = [];
  for (const id of cut.chapters) {
    const ch = byId.get(id);
    if (ch) intervals.push({ chapterId: ch.id, startMs: ch.start_ms, endMs: ch.end_ms });
  }
  return intervals.sort((a, b) => a.startMs - b.startMs);
}

export function nextCutTimestamp(intervals: CutInterval[], elapsedMs: number): { timeMs: number; ended: boolean } {
  if (intervals.length === 0) return { timeMs: elapsedMs, ended: false };
  for (const seg of intervals) {
    if (elapsedMs >= seg.startMs && elapsedMs < seg.endMs) {
      return { timeMs: elapsedMs, ended: false };
    }
    if (elapsedMs < seg.startMs) {
      return { timeMs: seg.startMs, ended: false };
    }
  }
  return { timeMs: intervals[intervals.length - 1].endMs, ended: true };
}
