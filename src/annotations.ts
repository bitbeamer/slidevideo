import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { createCanvas } from '@napi-rs/canvas';
import type { AnnotationGeometry, Rectangle, Schedule, VideoOutput, Viewport, VisualArtifact } from './contracts.js';
import { brandingForScene, computeStageLayout, remapGeometryForStage } from './branding-paint.js';
import { ensureStampFonts, measureStampText } from './stamp-fonts.js';
import { balancedSum, execute, executionSignal, ffmpegFilterScriptFlags, hashFile, saveJson } from './media.js';
import { executable } from './executables.js';
import { ProductionError, requireCondition } from './errors.js';
import {
  activeViewTransform,
  arrowDirtyBounds,
  arrowMotionState,
  arrowPaint,
  arrowVisible,
  cameraPaint,
  cameraProgress,
  effectPrimitives,
  evaluateLaserPosition,
  evaluateViewTransform,
  findTargetGeometry,
  forwardTransformRect,
  highlightPaint,
  inverseTransformPoint,
  laserDirtyBounds,
  laserDotSample,
  laserFadeFraction,
  laserPaint,
  laserVisible,
  paintArrow,
  paintLaser,
  paintStamp,
  pointInExpandedAperture,
  spotlightApertureBounds,
  spotlightAperturesVisible,
  spotlightFadeFraction,
  spotlightMaskSample,
  spotlightPaint,
  stampDirtyBounds,
  stampPaint,
  stampVisible,
  underlineFragmentPrimitives,
  underlineFragmentsVisible,
  underlinePaint,
  underlineWipeFractions,
  type AnnotationPaint,
  type ArrowEffect,
  type CameraEffect,
  type HighlightEffect,
  type LaserEffect,
  type SpotlightEffect,
  type StampEffect,
  type UnderlineEffect,
  type ViewTransform,
} from './annotation-paint.js';

export type { AnnotationPaint } from './annotation-paint.js';

export type AppliedHighlightAnnotation = HighlightEffect & {
  id: string;
  first_frame: number;
  end_frame: number;
  geometry: AnnotationGeometry;
};

export type AppliedUnderlineAnnotation = UnderlineEffect & {
  id: string;
  first_frame: number;
  end_frame: number;
  geometry: AnnotationGeometry;
};

export type AppliedSpotlightAnnotation = SpotlightEffect & {
  id: string;
  first_frame: number;
  end_frame: number;
  geometry: AnnotationGeometry;
};

export type AppliedCameraAnnotation = CameraEffect & {
  id: string;
  first_frame: number;
  end_frame: number;
  geometry: AnnotationGeometry;
};

export type AppliedLaserAnnotation = LaserEffect & {
  id: string;
  first_frame: number;
  end_frame: number;
  geometry: AnnotationGeometry;
};

export type AppliedStampAnnotation = StampEffect & {
  id: string;
  first_frame: number;
  end_frame: number;
  geometry: AnnotationGeometry;
};

export type AppliedArrowAnnotation = ArrowEffect & {
  id: string;
  first_frame: number;
  end_frame: number;
  geometry: AnnotationGeometry;
};

export type AppliedAnnotation =
  | AppliedHighlightAnnotation
  | AppliedUnderlineAnnotation
  | AppliedSpotlightAnnotation
  | AppliedCameraAnnotation
  | AppliedLaserAnnotation
  | AppliedStampAnnotation
  | AppliedArrowAnnotation;

type RgbPrimitive = AnnotationPaint & { rgb: [number, number, number] };

function toRgbPrimitive(paint: AnnotationPaint): RgbPrimitive {
  return {
    ...paint,
    rgb: [
      Number.parseInt(paint.color.slice(1, 3), 16),
      Number.parseInt(paint.color.slice(3, 5), 16),
      Number.parseInt(paint.color.slice(5, 7), 16),
    ],
  };
}

function inside(rect: Rectangle, x: number, y: number) {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

function blendChannel(value: number, item: RgbPrimitive, channel: 0 | 1 | 2) {
  const color = item.rgb[channel];
  const painted = item.blend === 'darken' ? Math.min(value, color) : color;
  return value * (1 - item.opacity) + painted * item.opacity;
}

class RawFrameReader {
  private chunks: Buffer[] = [];
  private buffered = 0;
  private iterator: AsyncIterator<Buffer | string>;
  private ended = false;

  constructor(stream: Readable) {
    this.iterator = stream[Symbol.asyncIterator]();
  }

  async readInto(target: Buffer): Promise<boolean> {
    const size = target.length;
    while (this.buffered < size && !this.ended) {
      const next = await this.iterator.next();
      if (next.done) {
        this.ended = true;
        break;
      }
      const chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value);
      this.chunks.push(chunk);
      this.buffered += chunk.length;
    }
    if (this.buffered < size) return false;
    let written = 0;
    while (written < size) {
      const head = this.chunks[0];
      const needed = size - written;
      if (head.length <= needed) {
        head.copy(target, written);
        written += head.length;
        this.chunks.shift();
      } else {
        head.copy(target, written, 0, needed);
        this.chunks[0] = head.subarray(needed);
        written += needed;
      }
    }
    this.buffered -= size;
    return true;
  }

  async expectEnd(): Promise<boolean> {
    if (this.buffered > 0) return false;
    if (this.ended) return true;
    const next = await this.iterator.next();
    if (next.done) {
      this.ended = true;
      return true;
    }
    const chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value);
    return chunk.length === 0;
  }
}

function decoderCompletion(child: ChildProcess, label: string) {
  let diagnostic = '';
  child.stderr?.on('data', data => { diagnostic = (diagnostic + data.toString()).slice(-4000); });
  const done = new Promise<void>((resolve, reject) => {
    child.once('error', error => reject(new ProductionError('ANNOTATION_EVIDENCE', `${label}: ${error.message}`, 6)));
    child.once('close', code => code === 0 ? resolve() : reject(new ProductionError('ANNOTATION_EVIDENCE', `${label} exited ${code}: ${diagnostic}`, 6)));
  });
  void done.catch(() => {});
  return done;
}

function hasMeasurableRects(rects: readonly Rectangle[], video: VideoOutput): boolean {
  return rects.some(rect => {
    const left = Math.max(0, Math.ceil(rect.x));
    const right = Math.min(video.width, Math.floor(rect.x + rect.width));
    const top = Math.max(0, Math.ceil(rect.y));
    const bottom = Math.min(video.height, Math.floor(rect.y + rect.height));
    return right - left >= 2 && bottom - top >= 2;
  });
}

type SpotlightEvalOptions = {
  expected: readonly SpotlightEffect[];
  opposite: readonly SpotlightEffect[];
  timeMs: number;
  oppositeTimeMs?: number;
  acceptPixel?: (px: number, py: number) => boolean;
};

function sampleBilinearChannel(frame: Buffer, width: number, height: number, fx: number, fy: number, channel: 0 | 1 | 2): number {
  const cx = Math.max(0, Math.min(width - 1, fx));
  const cy = Math.max(0, Math.min(height - 1, fy));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;
  const c00 = frame[(y0 * width + x0) * 3 + channel];
  const c10 = frame[(y0 * width + x1) * 3 + channel];
  const c01 = frame[(y1 * width + x0) * 3 + channel];
  const c11 = frame[(y1 * width + x1) * 3 + channel];
  return (c00 * (1 - tx) + c10 * tx) * (1 - ty) + (c01 * (1 - tx) + c11 * tx) * ty;
}

function measureZoomRegion(
  finalFrame: Buffer,
  baseFrame: Buffer,
  video: VideoOutput,
  covered: readonly Rectangle[],
  appPrimitives: readonly (readonly RgbPrimitive[])[],
  activeSpotlights: readonly SpotlightEffect[],
  outputTimeMs: number,
  slideBounds: Rectangle,
  expectedView: ViewTransform | undefined,
  oppositeView: ViewTransform | undefined,
) {
  const left = Math.max(0, Math.ceil(slideBounds.x));
  const right = Math.min(video.width, Math.floor(slideBounds.x + slideBounds.width));
  const top = Math.max(0, Math.ceil(slideBounds.y));
  const bottom = Math.min(video.height, Math.floor(slideBounds.y + slideBounds.height));
  const w = right - left;
  const h = bottom - top;
  if (w < 16 || h < 16) {
    return { count: 0, expected_error: null, opposite_error: null, contrast: null, passed: false };
  }
  const x0 = left + 4;
  const x1 = right - 4;
  const y0 = top + 4;
  const y1 = bottom - 4;
  const stepX = Math.max(1, Math.floor((x1 - x0) / 96));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 54));
  let expectedError = 0;
  let oppositeError = 0;
  let contrast = 0;
  let count = 0;
  const predict = (view: ViewTransform | undefined, px: number, py: number, x: number, y: number) => {
    const pt = view ? inverseTransformPoint(view, px, py) : { x: px, y: py };
    const mask = activeSpotlights.length > 0 ? spotlightMaskSample(activeSpotlights, outputTimeMs, pt.x, pt.y) : undefined;
    const rgb: [number, number, number] = [0, 0, 0];
    for (const channel of [0, 1, 2] as const) {
      let value = view
        ? sampleBilinearChannel(baseFrame, video.width, video.height, pt.x - 0.5, pt.y - 0.5, channel)
        : baseFrame[(y * video.width + x) * 3 + channel];
      if (mask && mask.alpha > 0) {
        value = value * (1 - mask.alpha) + mask.rgb[channel] * mask.alpha;
      }
      for (const list of appPrimitives) {
        for (const primitive of list) {
          if (inside(primitive.rectangle, pt.x, pt.y)) value = blendChannel(value, primitive, channel);
        }
      }
      rgb[channel] = value;
    }
    return rgb;
  };
  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const px = x + 0.5;
      const py = y + 0.5;
      if (covered.some(bounds => inside(bounds, px, py))) continue;
      const expRgb = predict(expectedView, px, py, x, y);
      const oppRgb = predict(oppositeView, px, py, x, y);
      const offset = (y * video.width + x) * 3;
      for (const channel of [0, 1, 2] as const) {
        expectedError += Math.abs(finalFrame[offset + channel] - expRgb[channel]);
        oppositeError += Math.abs(finalFrame[offset + channel] - oppRgb[channel]);
        contrast += Math.abs(expRgb[channel] - oppRgb[channel]);
        count++;
      }
    }
  }
  const passed = count > 0 && contrast / count >= 4 && expectedError / count <= 14 && expectedError < oppositeError * 0.7;
  return {
    count,
    expected_error: count ? expectedError / count : null,
    opposite_error: count ? oppositeError / count : null,
    contrast: count ? contrast / count : null,
    passed,
  };
}

function measureRegion(
  finalFrame: Buffer,
  baseFrame: Buffer,
  video: VideoOutput,
  covered: readonly Rectangle[],
  appPrimitives: readonly (readonly RgbPrimitive[])[],
  targetAppIndex: number,
  targetOppositePrimitives: readonly RgbPrimitive[],
  sampleRects: readonly Rectangle[],
  spotlightOpts?: SpotlightEvalOptions,
  view?: ViewTransform,
) {
  let expectedError = 0;
  let oppositeError = 0;
  let contrast = 0;
  let count = 0;
  const outputRects = view ? sampleRects.map(rect => forwardTransformRect(view, rect)) : sampleRects;
  for (const rect of outputRects) {
    const left = Math.max(0, Math.ceil(rect.x));
    const right = Math.min(video.width, Math.floor(rect.x + rect.width));
    const top = Math.max(0, Math.ceil(rect.y));
    const bottom = Math.min(video.height, Math.floor(rect.y + rect.height));
    const w = right - left;
    const h = bottom - top;
    if (w < 2 || h < 2) continue;
    const mx = w >= 16 ? 4 : w >= 8 ? 2 : w >= 3 ? 1 : 0;
    const my = h >= 16 ? 4 : h >= 8 ? 2 : h >= 3 ? 1 : 0;
    const x0 = left + mx;
    const x1 = right - mx;
    const y0 = top + my;
    const y1 = bottom - my;
    const stepX = Math.max(1, Math.floor((x1 - x0) / 256));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 32));
    for (let y = y0; y < y1; y += stepY) {
      for (let x = x0; x < x1; x += stepX) {
        const px = x + 0.5;
        const py = y + 0.5;
        if (covered.some(bounds => inside(bounds, px, py))) continue;
        const pt = view ? inverseTransformPoint(view, px, py) : { x: px, y: py };
        if (spotlightOpts?.acceptPixel && !spotlightOpts.acceptPixel(pt.x, pt.y)) continue;
        const expMask = spotlightOpts && spotlightOpts.expected.length > 0
          ? spotlightMaskSample(spotlightOpts.expected, spotlightOpts.timeMs, pt.x, pt.y)
          : undefined;
        const oppMask = spotlightOpts && spotlightOpts.opposite.length > 0
          ? spotlightMaskSample(spotlightOpts.opposite, spotlightOpts.oppositeTimeMs ?? spotlightOpts.timeMs, pt.x, pt.y)
          : undefined;
        const offset = (y * video.width + x) * 3;
        for (const channel of [0, 1, 2] as const) {
          let expected = view
            ? sampleBilinearChannel(baseFrame, video.width, video.height, pt.x - 0.5, pt.y - 0.5, channel)
            : baseFrame[offset + channel];
          let opposite = expected;
          if (expMask && expMask.alpha > 0) {
            expected = expected * (1 - expMask.alpha) + expMask.rgb[channel] * expMask.alpha;
          }
          if (oppMask && oppMask.alpha > 0) {
            opposite = opposite * (1 - oppMask.alpha) + oppMask.rgb[channel] * oppMask.alpha;
          }
          for (let appIndex = 0; appIndex < appPrimitives.length; appIndex++) {
            for (const primitive of appPrimitives[appIndex]) {
              if (inside(primitive.rectangle, pt.x, pt.y)) expected = blendChannel(expected, primitive, channel);
            }
            const oppositeList = appIndex === targetAppIndex ? targetOppositePrimitives : appPrimitives[appIndex];
            for (const primitive of oppositeList) {
              if (inside(primitive.rectangle, pt.x, pt.y)) opposite = blendChannel(opposite, primitive, channel);
            }
          }
          expectedError += Math.abs(finalFrame[offset + channel] - expected);
          oppositeError += Math.abs(finalFrame[offset + channel] - opposite);
          contrast += Math.abs(expected - opposite);
          count++;
        }
      }
    }
  }
  const maxError = view ? 14 : 12;
  const passed = count > 0 && contrast / count >= 4 && expectedError / count <= maxError && expectedError < oppositeError * 0.7;
  return {
    count,
    expected_error: count ? expectedError / count : null,
    opposite_error: count ? oppositeError / count : null,
    contrast: count ? contrast / count : null,
    passed,
  };
}

export function annotationApplications(video: VideoOutput, schedule: Schedule, visual: VisualArtifact, audioOrigin: number, viewBox: Viewport = video): AppliedAnnotation[] {
  const observations = visual.annotation_geometry ?? [];
  const cameras = schedule.camera ?? [];
  const sceneKindById = new Map((schedule.scenes ?? []).map(scene => [scene.id, scene.kind]));
  const isBrowserCameraScene = (sceneId: string) => {
    const kind = sceneKindById.get(sceneId) ?? 'slide';
    if (kind === 'diagram') return true;
    return visual.camera_mode === 'browser' && kind === 'slide';
  };
  const validateGeometry = (
    owner: { id: string; scene: string; slide: string; visit: string; click: number; start_ms: number; end_ms: number },
    target: import('./contracts.js').GeometryTarget,
    context: Record<string, unknown>,
    options?: { allowOffscreen?: boolean },
  ): AnnotationGeometry => {
    const geometry = findTargetGeometry(observations, owner, target);
    requireCondition(geometry, 'ANNOTATION_GEOMETRY', `Annotation ${owner.id}: missing or ambiguous capture geometry`, 5, context);
    const { content, fragments, viewport } = geometry;
    const finite = [
      content.x, content.y, content.width, content.height,
      viewport.width, viewport.height,
      geometry.samples, geometry.observed_start_ms, geometry.observed_end_ms,
      ...fragments.flatMap(fragment => [fragment.x, fragment.y, fragment.width, fragment.height]),
    ].every(Number.isFinite);
    requireCondition(
      finite &&
      geometry.scene === owner.scene &&
      geometry.slide === owner.slide &&
      geometry.visit === owner.visit &&
      geometry.click === owner.click &&
      geometry.start_ms <= owner.start_ms &&
      geometry.end_ms >= owner.end_ms &&
      geometry.samples >= 2 &&
      geometry.observed_start_ms >= geometry.start_ms &&
      geometry.observed_start_ms < owner.end_ms &&
      geometry.observed_end_ms >= owner.end_ms,
      'ANNOTATION_GEOMETRY',
      `Annotation ${owner.id}: incomplete or stale playback geometry`,
      5,
      context,
    );
    const boundsOk = options?.allowOffscreen
      ? fragments.every(bounds => bounds.width > 0 && bounds.height > 0)
      : fragments.every(bounds => bounds.x >= -0.00001 && bounds.y >= -0.00001 && bounds.width > 0 && bounds.height > 0 && bounds.x + bounds.width <= 1.00001 && bounds.y + bounds.height <= 1.00001);
    const kind = sceneKindById.get(owner.scene) ?? 'slide';
    const raster = kind === 'media' || kind === 'card' || (kind === 'slide' && visual.provenance.adapter === 'powerpoint');
    const source = raster ? video : viewBox;
    requireCondition(
      video.width === visual.properties.width &&
      video.height === visual.properties.height &&
      viewport.width === source.width &&
      viewport.height === source.height &&
      content.x >= -0.01 &&
      content.y >= -0.01 &&
      content.width > 0 &&
      content.height > 0 &&
      content.x + content.width <= viewport.width + 0.01 &&
      content.y + content.height <= viewport.height + 0.01 &&
      (target.type === 'slide' ? fragments.length === 0 : fragments.length >= 1) &&
      boundsOk,
      'ANNOTATION_GEOMETRY',
      `Annotation ${owner.id}: invalid viewport, slide-content rectangle or target bounds`,
      5,
      context,
    );
    if (target.type === 'region') {
      requireCondition(
        fragments.length === 1 && (['x', 'y', 'width', 'height'] as const).every(key => Math.abs(fragments[0][key] - target[key]) < 0.00001),
        'ANNOTATION_GEOMETRY',
        `Annotation ${owner.id}: region geometry differs from authored coordinates`,
        5,
        context,
      );
    }
    const layout = computeStageLayout(video, brandingForScene(schedule.branding, owner.scene));
    return remapGeometryForStage(geometry, video, layout.content);
  };
  const appliedCameras: AppliedCameraAnnotation[] = [];
  const prevSourceByVisit = new Map<string, Rectangle>();
  const orderedCameras = [...cameras].sort((a, b) => a.start_ms - b.start_ms || a.end_ms - b.end_ms);
  for (let i = 0; i < orderedCameras.length; i++) {
    const cam = orderedCameras[i];
    const context = { camera: cam.id, target: cam.target };
    const nextInVisit = orderedCameras.slice(i + 1).find(other => other.scene === cam.scene && other.visit === cam.visit);
    const holdEndMs = nextInVisit && nextInVisit.start_ms > cam.end_ms ? nextInVisit.start_ms : cam.end_ms;
    const start_ms = cam.start_ms + audioOrigin;
    const end_ms = holdEndMs + audioOrigin;
    const first_frame = Math.ceil(start_ms * video.fps / 1000 - 1e-9);
    const end_frame = Math.ceil(end_ms * video.fps / 1000 - 1e-9);
    requireCondition(end_frame > first_frame, 'ANNOTATION_FRAME', `Camera ${cam.id}: interval has no active output frame at ${video.fps} fps`, 2, context);
    const browserCaptured = isBrowserCameraScene(cam.scene);
    const geometry = validateGeometry(cam, cam.target, context, { allowOffscreen: browserCaptured });
    const visitKey = `${cam.scene}\0${cam.visit}`;
    const painted = cameraPaint(
      { ...cam, start_ms, end_ms },
      geometry,
      { fromSource: prevSourceByVisit.get(visitKey), capturedInBrowser: browserCaptured, clampToSlide: !browserCaptured },
    );
    prevSourceByVisit.set(visitKey, painted.to_source);
    appliedCameras.push({ ...painted, id: cam.id, first_frame, end_frame, geometry });
  }
  const appliedAnnotations = schedule.annotations.map((annotation): AppliedAnnotation => {
    const context = { annotation: annotation.id, target: annotation.target };
    const start_ms = annotation.start_ms + audioOrigin;
    const end_ms = annotation.end_ms + audioOrigin;
    const allowOffscreen = isBrowserCameraScene(annotation.scene) && cameras.some(
      cam => cam.scene === annotation.scene && cam.visit === annotation.visit && cam.start_ms < annotation.end_ms && cam.end_ms > annotation.start_ms,
    );
    const first_frame = Math.ceil(start_ms * video.fps / 1000 - 1e-9);
    const end_frame = Math.ceil(end_ms * video.fps / 1000 - 1e-9);
    requireCondition(first_frame < end_frame, 'ANNOTATION_FRAME_RANGE', `Annotation ${annotation.id}: interval contains no output frame at ${video.fps} fps`, 2, context);
    if (annotation.effect === 'laser') {
      const slideGeometry = validateGeometry(annotation, { type: 'slide' }, context);
      const painted = laserPaint(
        { target: annotation.target, appearance: annotation.appearance, motion: annotation.motion, start_ms, end_ms },
        slideGeometry,
        target => validateGeometry(annotation, target, { annotation: annotation.id, target }, { allowOffscreen }).fragments,
        { allowOffscreen },
      );
      requireCondition(
        allowOffscreen || laserVisible(painted),
        'ANNOTATION_GEOMETRY',
        `Annotation ${annotation.id}: laser path has no visible pointer inside the slide-content rectangle`,
        5,
        context,
      );
      return { ...painted, id: annotation.id, first_frame, end_frame, geometry: slideGeometry };
    }
    if (annotation.effect === 'stamp') {
      ensureStampFonts();
      const target = annotation.target.type === 'point' ? { type: 'slide' as const } : annotation.target;
      const geometry = validateGeometry(annotation, target, context, { allowOffscreen });
      const painted = stampPaint({ ...annotation, start_ms, end_ms }, geometry, measureStampText, { allowOffscreen });
      requireCondition(!painted.overflow_error, 'STAMP_OVERFLOW', `Annotation ${annotation.id}: ${painted.overflow_error}`, 2, context);
      requireCondition(
        allowOffscreen || stampVisible(painted),
        'ANNOTATION_GEOMETRY',
        `Annotation ${annotation.id}: stamp is clipped outside the slide-content rectangle`,
        5,
        context,
      );
      return { ...painted, id: annotation.id, first_frame, end_frame, geometry };
    }
    if (annotation.effect === 'arrow') {
      const slideGeometry = validateGeometry(annotation, { type: 'slide' }, context);
      const painted = arrowPaint(
        { target: annotation.target, appearance: annotation.appearance, motion: annotation.motion, start_ms, end_ms },
        slideGeometry,
        target => validateGeometry(annotation, target, { annotation: annotation.id, target }, { allowOffscreen }).fragments,
        { allowOffscreen },
      );
      requireCondition(
        !painted.degenerate_reason && (allowOffscreen || arrowVisible(painted)),
        'ANNOTATION_GEOMETRY',
        `Annotation ${annotation.id}: ${painted.degenerate_reason ?? 'arrow is clipped outside the slide-content rectangle'}`,
        5,
        context,
      );
      return { ...painted, id: annotation.id, first_frame, end_frame, geometry: slideGeometry };
    }
    const geometry = validateGeometry(annotation, annotation.target, context, { allowOffscreen });
    switch (annotation.effect) {
      case 'highlight': {
        const painted = highlightPaint({ target: annotation.target, appearance: annotation.appearance, start_ms, end_ms }, geometry, { allowOffscreen });
        return { ...painted, id: annotation.id, first_frame, end_frame, geometry };
      }
      case 'underline': {
        const painted = underlinePaint({ target: annotation.target, appearance: annotation.appearance, motion: annotation.motion, start_ms, end_ms }, geometry, { allowOffscreen });
        requireCondition(
          underlineFragmentsVisible(painted),
          'ANNOTATION_GEOMETRY',
          `Annotation ${annotation.id}: underline is clipped outside the slide-content rectangle`,
          5,
          context,
        );
        return { ...painted, id: annotation.id, first_frame, end_frame, geometry };
      }
      case 'spotlight': {
        const painted = spotlightPaint({ appearance: annotation.appearance, motion: annotation.motion, start_ms, end_ms }, geometry);
        requireCondition(
          allowOffscreen || spotlightAperturesVisible(painted),
          'ANNOTATION_GEOMETRY',
          `Annotation ${annotation.id}: spotlight aperture is clipped outside the slide-content rectangle`,
          5,
          context,
        );
        return { ...painted, id: annotation.id, first_frame, end_frame, geometry };
      }
    }
  });
  return [...appliedCameras, ...appliedAnnotations];
}

type ActiveLaserEntry = { index: number; effect: AppliedLaserAnnotation };
type ActiveStampEntry = { index: number; effect: AppliedStampAnnotation };
type ActiveArrowEntry = { index: number; effect: AppliedArrowAnnotation };

type ScheduledFrameTask = {
  frameIndex: number;
  order: number;
  run: (
    finalFrame: Buffer,
    baseFrame: Buffer,
    covered: readonly Rectangle[],
    appPrimitives: readonly (readonly RgbPrimitive[])[],
    activeSpotlights: readonly AppliedSpotlightAnnotation[],
    activeView: ViewTransform | undefined,
    outputTimeMs: number,
    timestampMs: number,
    activeLasers: readonly ActiveLaserEntry[],
    activeStamps: readonly ActiveStampEntry[],
    activeArrows: readonly ActiveArrowEntry[],
  ) => void;
};

export async function verifyAnnotations(
  file: string,
  base: string,
  baseFilter: string,
  applications: AppliedAnnotation[],
  video: VideoOutput,
  directory: string,
  output: string,
  overlayBounds: (frame: number) => Rectangle[] = () => [],
  sha256?: string,
  transformBaseFrame?: (frame: number, rgb24: Buffer) => Buffer,
) {
  const evidenceFile = join(directory, 'annotations-evidence.json');
  const provenance = { sha256: sha256 ?? await hashFile(file), base: { file: base, filter: baseFilter } };
  await saveJson(evidenceFile, { version: 1, status: 'failed', file: join(directory, 'failed-composite.mp4'), ...provenance, checks: [], gaps: ['Final composite verification did not complete.'] });
  const metadata = JSON.parse((await execute('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', file])).toString()) as { frames: { best_effort_timestamp_time: string }[] };
  const totalFrames = metadata.frames.length;

  const tasksByFrame = new Map<number, ScheduledFrameTask[]>();
  const orderedChecks: { order: number; entry: Record<string, unknown>; gap?: string }[] = [];
  const gaps: string[] = [];
  const coverage: string[] = [];
  const requiredActiveParts: { id: string; part: string }[] = [];
  let nextOrder = 0;

  const enqueue = (frameIndex: number, run: ScheduledFrameTask['run']) => {
    const order = nextOrder++;
    const list = tasksByFrame.get(frameIndex) ?? [];
    list.push({ frameIndex, order, run });
    tasksByFrame.set(frameIndex, list);
    return order;
  };

  const checkBoundaryTimestamp = (id: string, boundary: 'start' | 'end', frameIndex: number, expectedTime: number) => {
    const observed = Number(metadata.frames[frameIndex].best_effort_timestamp_time) * 1000;
    if (!Number.isFinite(observed) || Math.abs(observed - expectedTime) + 1000 / video.fps > 100) {
      gaps.push(`${id}:${boundary}: encoded timestamp uncertainty exceeds 100 ms`);
    }
  };

  for (const [appIndex, item] of applications.entries()) {
    if (item.first_frame >= item.end_frame || item.first_frame >= totalFrames) {
      gaps.push(`${item.id}: no active encoded frame is available to prove appearance`);
      continue;
    }
    switch (item.effect) {
      case 'highlight': {
        for (const [fragmentIndex, fragment] of item.fragments.entries()) {
          const suffix = item.fragments.length === 1 ? '' : `:${fragmentIndex}`;
          const parts: { part: string; paint: AnnotationPaint }[] = [
            { part: `fill${suffix}`, paint: fragment.fill },
            ...(fragment.bottom_border ? [{ part: `bottom_border${suffix}`, paint: fragment.bottom_border }] : []),
          ];
          for (const { part, paint } of parts) {
            requiredActiveParts.push({ id: item.id, part });
            const targetRgb = toRgbPrimitive(paint);
            coverage.push(`${item.id}:${part}:start,end`);
            for (const [boundary, boundaryFrame, expectedTime] of [['start', item.first_frame, item.start_ms], ['end', item.end_frame, item.end_ms]] as const) {
              if (boundaryFrame >= totalFrames) {
                gaps.push(`${item.id}:${boundary}: no encoded frame exists after this boundary`);
                continue;
              }
              for (const index of [boundaryFrame - 1, boundaryFrame].filter(frame => frame >= 0)) {
                const expectedActive = index >= item.first_frame && index < item.end_frame;
                const order = enqueue(index, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
                  const current = appPrimitives[appIndex];
                  const oppositeList = expectedActive
                    ? current.filter(entry => entry.rectangle !== paint.rectangle)
                    : [...current, targetRgb];
                  const metrics = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, oppositeList, [paint.rectangle], {
                    expected: activeSpotlights,
                    opposite: activeSpotlights,
                    timeMs: outputTimeMs,
                  }, activeView);
                  orderedChecks.push({
                    order,
                    entry: {
                      annotation: item.id,
                      part,
                      boundary,
                      frame_index: index,
                      encoded_ms: timestampMs,
                      expected_active: expectedActive,
                      expected_error: metrics.expected_error,
                      opposite_error: metrics.opposite_error,
                      contrast: metrics.contrast,
                      passed: metrics.passed,
                    },
                    gap: metrics.passed ? undefined : `${item.id}:${part}:${boundary}: frame ${index} does not distinguish the expected highlight state from its opposite`,
                  });
                });
              }
              checkBoundaryTimestamp(item.id, boundary, boundaryFrame, expectedTime);
            }
          }
        }
        break;
      }
      case 'underline': {
        const lastAvailable = Math.min(item.end_frame, totalFrames) - 1;
        const settledFirst = item.in_ms > 0 ? Math.ceil((item.start_ms + item.in_ms) * video.fps / 1000 - 1e-9) : item.first_frame;
        const settledLast = item.out_ms > 0 ? Math.floor((item.end_ms - item.out_ms) * video.fps / 1000 + 1e-9) - 1 : item.end_frame - 1;
        let activeStartFrame = settledFirst;
        let activeEndFrame = Math.min(settledLast, lastAvailable);
        if (activeStartFrame > activeEndFrame) {
          let bestFrame = item.first_frame;
          let bestSpan = -1;
          for (let frame = item.first_frame; frame <= lastAvailable; frame++) {
            const { wipeStart, wipeEnd } = underlineWipeFractions(item, frame * 1000 / video.fps);
            const span = Math.max(0, wipeEnd - wipeStart);
            if (span > bestSpan) {
              bestSpan = span;
              bestFrame = frame;
            }
          }
          activeStartFrame = bestFrame;
          activeEndFrame = bestFrame;
        }

        for (const [fragmentIndex, fragment] of item.fragments.entries()) {
          const suffix = item.fragments.length === 1 ? '' : `:${fragmentIndex}`;
          const part = `stroke${suffix}`;
          requiredActiveParts.push({ id: item.id, part });
          const settledPaints = underlineFragmentPrimitives(fragment, fragment.rectangle.x, fragment.rectangle.x + fragment.rectangle.width).map(toRgbPrimitive);
          const settledRects = settledPaints.map(entry => entry.rectangle);
          const singleFragmentEffect: UnderlineEffect = { ...item, fragments: [fragment] };
          coverage.push(`${item.id}:${part}:start,end`);

          if (item.first_frame - 1 >= 0) {
            const clearStartIndex = item.first_frame - 1;
            const order = enqueue(clearStartIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
              const oppositeList = [...appPrimitives[appIndex], ...settledPaints];
              const metrics = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, oppositeList, settledRects, {
                expected: activeSpotlights,
                opposite: activeSpotlights,
                timeMs: outputTimeMs,
              }, activeView);
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part,
                  boundary: 'start',
                  frame_index: clearStartIndex,
                  encoded_ms: timestampMs,
                  expected_active: false,
                  expected_error: metrics.expected_error,
                  opposite_error: metrics.opposite_error,
                  contrast: metrics.contrast,
                  passed: metrics.passed,
                },
                gap: metrics.passed ? undefined : `${item.id}:${part}:start: frame ${clearStartIndex} does not distinguish the expected underline state from its opposite`,
              });
            });
          }
          {
            const activeIndex = activeStartFrame;
            const activeRects = effectPrimitives([singleFragmentEffect], activeIndex * 1000 / video.fps).map(entry => entry.rectangle);
            const order = enqueue(activeIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
              const oppositeList = appPrimitives[appIndex].filter(
                entry => !(entry.rectangle.y === fragment.rectangle.y && entry.rectangle.x >= fragment.rectangle.x && entry.rectangle.x + entry.rectangle.width <= fragment.rectangle.x + fragment.rectangle.width),
              );
              const metrics = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, oppositeList, activeRects, {
                expected: activeSpotlights,
                opposite: activeSpotlights,
                timeMs: outputTimeMs,
              }, activeView);
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part,
                  boundary: 'start',
                  frame_index: activeIndex,
                  encoded_ms: timestampMs,
                  expected_active: true,
                  expected_error: metrics.expected_error,
                  opposite_error: metrics.opposite_error,
                  contrast: metrics.contrast,
                  passed: metrics.passed,
                },
                gap: metrics.passed ? undefined : `${item.id}:${part}:start: frame ${activeIndex} does not distinguish the expected underline state from its opposite`,
              });
            });
          }
          checkBoundaryTimestamp(item.id, 'start', item.first_frame, item.start_ms);

          if (item.end_frame >= totalFrames) {
            gaps.push(`${item.id}:end: no encoded frame exists after this boundary`);
          } else {
            {
              const activeIndex = activeEndFrame;
              const activeRects = effectPrimitives([singleFragmentEffect], activeIndex * 1000 / video.fps).map(entry => entry.rectangle);
              const order = enqueue(activeIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
                const oppositeList = appPrimitives[appIndex].filter(
                  entry => !(entry.rectangle.y === fragment.rectangle.y && entry.rectangle.x >= fragment.rectangle.x && entry.rectangle.x + entry.rectangle.width <= fragment.rectangle.x + fragment.rectangle.width),
                );
                const metrics = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, oppositeList, activeRects, {
                  expected: activeSpotlights,
                  opposite: activeSpotlights,
                  timeMs: outputTimeMs,
                }, activeView);
                orderedChecks.push({
                  order,
                  entry: {
                    annotation: item.id,
                    part,
                    boundary: 'end',
                    frame_index: activeIndex,
                    encoded_ms: timestampMs,
                    expected_active: true,
                    expected_error: metrics.expected_error,
                    opposite_error: metrics.opposite_error,
                    contrast: metrics.contrast,
                    passed: metrics.passed,
                  },
                  gap: metrics.passed ? undefined : `${item.id}:${part}:end: frame ${activeIndex} does not distinguish the expected underline state from its opposite`,
                });
              });
            }
            {
              const clearEndIndex = item.end_frame;
              const order = enqueue(clearEndIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
                const oppositeList = [...appPrimitives[appIndex], ...settledPaints];
                const metrics = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, oppositeList, settledRects, {
                  expected: activeSpotlights,
                  opposite: activeSpotlights,
                  timeMs: outputTimeMs,
                }, activeView);
                orderedChecks.push({
                  order,
                  entry: {
                    annotation: item.id,
                    part,
                    boundary: 'end',
                    frame_index: clearEndIndex,
                    encoded_ms: timestampMs,
                    expected_active: false,
                    expected_error: metrics.expected_error,
                    opposite_error: metrics.opposite_error,
                    contrast: metrics.contrast,
                    passed: metrics.passed,
                  },
                  gap: metrics.passed ? undefined : `${item.id}:${part}:end: frame ${clearEndIndex} does not distinguish the expected underline state from its opposite`,
                });
              });
            }
            checkBoundaryTimestamp(item.id, 'end', item.end_frame, item.end_ms);
          }
        }

        const totalWidth = item.fragments.reduce((sum, fragment) => sum + Math.max(0, fragment.rectangle.width), 0);
        const fullUnderlinePaints = item.fragments.flatMap(fragment =>
          underlineFragmentPrimitives(fragment, fragment.rectangle.x, fragment.rectangle.x + fragment.rectangle.width).map(toRgbPrimitive),
        );
        const buildWipeRegions = (timeMs: number) => {
          const { wipeStart, wipeEnd } = underlineWipeFractions(item, timeMs);
          const globalStart = Math.round(totalWidth * wipeStart);
          const globalEnd = Math.round(totalWidth * wipeEnd);
          const activeRects: Rectangle[] = [];
          const clearRects: Rectangle[] = [];
          let cursor = 0;
          for (const fragment of item.fragments) {
            const width = Math.max(0, fragment.rectangle.width);
            const localStart = Math.max(0, Math.min(width, globalStart - cursor));
            const localEnd = Math.max(0, Math.min(width, globalEnd - cursor));
            cursor += width;
            const guardedActiveLeft = fragment.rectangle.x + localStart + (localStart > 0 ? 3 : 0);
            const guardedActiveRight = fragment.rectangle.x + localEnd - (localEnd < width ? 3 : 0);
            if (guardedActiveRight > guardedActiveLeft) {
              activeRects.push(...underlineFragmentPrimitives(fragment, guardedActiveLeft, guardedActiveRight).map(entry => entry.rectangle));
            }
            if (localStart > 3) {
              clearRects.push(...underlineFragmentPrimitives(fragment, fragment.rectangle.x, fragment.rectangle.x + localStart - 3).map(entry => entry.rectangle));
            }
            if (localEnd + 3 < width) {
              clearRects.push(...underlineFragmentPrimitives(fragment, fragment.rectangle.x + localEnd + 3, fragment.rectangle.x + width).map(entry => entry.rectangle));
            }
          }
          return { activeRects, clearRects };
        };

        if (item.in_ms > 0) {
          let midIn: { frame: number; activeRects: Rectangle[]; clearRects: Rectangle[] } | undefined;
          let bestDist = Infinity;
          for (let frame = item.first_frame; frame <= lastAvailable; frame++) {
            const timeMs = frame * 1000 / video.fps;
            if (timeMs >= item.start_ms + item.in_ms) break;
            const { wipeStart, wipeEnd } = underlineWipeFractions(item, timeMs);
            if (wipeStart === 0 && wipeEnd > 0 && wipeEnd < 1) {
              const regions = buildWipeRegions(timeMs);
              if (hasMeasurableRects(regions.activeRects, video) && hasMeasurableRects(regions.clearRects, video)) {
                const dist = Math.abs(wipeEnd - 0.5);
                if (dist < bestDist) {
                  bestDist = dist;
                  midIn = { frame, ...regions };
                }
              }
            }
          }
          if (midIn === undefined) {
            coverage.push(`${item.id}:wipe_in:unobservable_at_${video.fps}fps`);
            gaps.push(`${item.id}:stroke:wipe_in: wipe_in (${item.in_ms} ms) has no observable partial frame at ${video.fps} fps`);
          } else {
            coverage.push(`${item.id}:wipe_in:frame_${midIn.frame}`);
            const { frame: wipeFrame, activeRects, clearRects } = midIn;
            const order = enqueue(wipeFrame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
              const spotOpts = { expected: activeSpotlights, opposite: activeSpotlights, timeMs: outputTimeMs };
              const activeMetrics = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, [], activeRects, spotOpts, activeView);
              const clearMetrics = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, fullUnderlinePaints, clearRects, spotOpts, activeView);
              const passed = activeMetrics.passed && clearMetrics.passed;
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part: 'stroke',
                  boundary: 'wipe_in',
                  frame_index: wipeFrame,
                  encoded_ms: timestampMs,
                  expected_active: 'partial',
                  wiped_expected_error: activeMetrics.expected_error,
                  wiped_opposite_error: activeMetrics.opposite_error,
                  unwiped_expected_error: clearMetrics.expected_error,
                  unwiped_opposite_error: clearMetrics.opposite_error,
                  contrast: activeMetrics.contrast !== null && clearMetrics.contrast !== null
                    ? Math.min(activeMetrics.contrast, clearMetrics.contrast)
                    : null,
                  passed,
                },
                gap: passed ? undefined : `${item.id}:stroke:wipe_in: frame ${wipeFrame} does not prove partial left-to-right wipe-in progression`,
              });
            });
          }
        }

        if (item.out_ms > 0) {
          let midOut: { frame: number; activeRects: Rectangle[]; clearRects: Rectangle[] } | undefined;
          let bestDist = Infinity;
          for (let frame = item.first_frame; frame <= lastAvailable; frame++) {
            const timeMs = frame * 1000 / video.fps;
            if (timeMs <= item.end_ms - item.out_ms) continue;
            const { wipeStart, wipeEnd } = underlineWipeFractions(item, timeMs);
            if (wipeEnd === 1 && wipeStart > 0 && wipeStart < 1) {
              const regions = buildWipeRegions(timeMs);
              if (hasMeasurableRects(regions.activeRects, video) && hasMeasurableRects(regions.clearRects, video)) {
                const dist = Math.abs(wipeStart - 0.5);
                if (dist < bestDist) {
                  bestDist = dist;
                  midOut = { frame, ...regions };
                }
              }
            }
          }
          if (midOut === undefined) {
            coverage.push(`${item.id}:wipe_out:unobservable_at_${video.fps}fps`);
            gaps.push(`${item.id}:stroke:wipe_out: wipe_out (${item.out_ms} ms) has no observable partial frame at ${video.fps} fps`);
          } else {
            coverage.push(`${item.id}:wipe_out:frame_${midOut.frame}`);
            const { frame: wipeFrame, activeRects, clearRects } = midOut;
            const order = enqueue(wipeFrame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
              const spotOpts = { expected: activeSpotlights, opposite: activeSpotlights, timeMs: outputTimeMs };
              const activeMetrics = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, [], activeRects, spotOpts, activeView);
              const clearMetrics = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, fullUnderlinePaints, clearRects, spotOpts, activeView);
              const passed = activeMetrics.passed && clearMetrics.passed;
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part: 'stroke',
                  boundary: 'wipe_out',
                  frame_index: wipeFrame,
                  encoded_ms: timestampMs,
                  expected_active: 'partial',
                  wiped_expected_error: clearMetrics.expected_error,
                  wiped_opposite_error: clearMetrics.opposite_error,
                  remaining_expected_error: activeMetrics.expected_error,
                  remaining_opposite_error: activeMetrics.opposite_error,
                  contrast: activeMetrics.contrast !== null && clearMetrics.contrast !== null
                    ? Math.min(activeMetrics.contrast, clearMetrics.contrast)
                    : null,
                  passed,
                },
                gap: passed ? undefined : `${item.id}:stroke:wipe_out: frame ${wipeFrame} does not prove partial left-to-right wipe-out progression`,
              });
            });
          }
        }
        break;
      }
      case 'spotlight': {
        const lastAvailable = Math.min(item.end_frame, totalFrames) - 1;
        const settledFirst = item.in_ms > 0 ? Math.ceil((item.start_ms + item.in_ms) * video.fps / 1000 - 1e-9) : item.first_frame;
        const settledLast = item.out_ms > 0 ? Math.floor((item.end_ms - item.out_ms) * video.fps / 1000 + 1e-9) - 1 : item.end_frame - 1;
        let activeStartFrame = settledFirst;
        let activeEndFrame = Math.min(settledLast, lastAvailable);
        if (activeStartFrame > activeEndFrame) {
          let bestFrame = item.first_frame;
          let bestFade = -1;
          for (let frame = item.first_frame; frame <= lastAvailable; frame++) {
            const fade = spotlightFadeFraction(item, frame * 1000 / video.fps);
            if (fade > bestFade) {
              bestFade = fade;
              bestFrame = frame;
            }
          }
          activeStartFrame = bestFrame;
          activeEndFrame = bestFrame;
        }

        const alwaysSettledItem: SpotlightEffect = {
          ...item,
          start_ms: -Infinity,
          end_ms: Infinity,
          in_ms: 0,
          out_ms: 0,
        };

        const exteriorAccept = (spots: readonly SpotlightEffect[]) => (px: number, py: number) =>
          !spots.some(s => s.apertures.some(ap => pointInExpandedAperture(ap, s.softness_px + 2, px, py)));

        const otherMaxDimAt = (spots: readonly AppliedSpotlightAnnotation[], timeMs: number) => {
          let m = 0;
          for (const s of spots) {
            if (s.id === item.id) continue;
            const d = s.opacity * spotlightFadeFraction(s, timeMs);
            if (d > m) m = d;
          }
          return m;
        };

        const clipToSlide = (rect: Rectangle): Rectangle => {
          const sb = item.slide_bounds;
          const x = Math.max(sb.x, rect.x);
          const y = Math.max(sb.y, rect.y);
          const right = Math.min(sb.x + sb.width, rect.x + rect.width);
          const bottom = Math.min(sb.y + sb.height, rect.y + rect.height);
          return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
        };

        const allApertureRects = item.apertures.map(ap => clipToSlide(spotlightApertureBounds(ap)));
        const insideItemCore = (px: number, py: number) =>
          item.apertures.some(ap => pointInExpandedAperture(ap, -2, px, py));

        requiredActiveParts.push({ id: item.id, part: 'dim' });
        coverage.push(`${item.id}:dim:start,end`);

        if (item.first_frame - 1 >= 0) {
          const clearStartIndex = item.first_frame - 1;
          const order = enqueue(clearStartIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
            const oppositeSpots = [...activeSpotlights, alwaysSettledItem];
            const otherDim = otherMaxDimAt(activeSpotlights, outputTimeMs);
            const useApertureDiff = otherDim >= item.opacity * 0.85;
            const metrics = measureRegion(
              finalFrame,
              baseFrame,
              video,
              covered,
              appPrimitives,
              appIndex,
              appPrimitives[appIndex],
              useApertureDiff ? allApertureRects : [item.slide_bounds],
              {
                expected: activeSpotlights,
                opposite: oppositeSpots,
                timeMs: outputTimeMs,
                acceptPixel: useApertureDiff ? insideItemCore : exteriorAccept(oppositeSpots),
              },
              activeView,
            );
            orderedChecks.push({
              order,
              entry: {
                annotation: item.id,
                part: 'dim',
                boundary: 'start',
                frame_index: clearStartIndex,
                encoded_ms: timestampMs,
                expected_active: false,
                expected_error: metrics.expected_error,
                opposite_error: metrics.opposite_error,
                contrast: metrics.contrast,
                passed: metrics.passed,
              },
              gap: metrics.passed ? undefined : `${item.id}:dim:start: frame ${clearStartIndex} does not distinguish the expected spotlight state from its opposite`,
            });
          });
        }
        {
          const activeIndex = activeStartFrame;
          const order = enqueue(activeIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
            const withoutItem = activeSpotlights.filter(s => s.id !== item.id);
            const otherDim = otherMaxDimAt(activeSpotlights, outputTimeMs);
            const currentDim = item.opacity * spotlightFadeFraction(item, outputTimeMs);
            const useApertureDiff = otherDim >= currentDim * 0.85 && otherDim > 0;
            const metrics = measureRegion(
              finalFrame,
              baseFrame,
              video,
              covered,
              appPrimitives,
              appIndex,
              appPrimitives[appIndex],
              useApertureDiff ? allApertureRects : [item.slide_bounds],
              {
                expected: activeSpotlights,
                opposite: withoutItem,
                timeMs: outputTimeMs,
                acceptPixel: useApertureDiff ? insideItemCore : exteriorAccept(activeSpotlights),
              },
              activeView,
            );
            orderedChecks.push({
              order,
              entry: {
                annotation: item.id,
                part: 'dim',
                boundary: 'start',
                frame_index: activeIndex,
                encoded_ms: timestampMs,
                expected_active: true,
                expected_error: metrics.expected_error,
                opposite_error: metrics.opposite_error,
                contrast: metrics.contrast,
                passed: metrics.passed,
              },
              gap: metrics.passed ? undefined : `${item.id}:dim:start: frame ${activeIndex} does not distinguish the expected spotlight state from its opposite`,
            });
          });
        }
        checkBoundaryTimestamp(item.id, 'start', item.first_frame, item.start_ms);

        if (item.end_frame >= totalFrames) {
          gaps.push(`${item.id}:end: no encoded frame exists after this boundary`);
        } else {
          {
            const activeIndex = activeEndFrame;
            const order = enqueue(activeIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
              const withoutItem = activeSpotlights.filter(s => s.id !== item.id);
              const otherDim = otherMaxDimAt(activeSpotlights, outputTimeMs);
              const currentDim = item.opacity * spotlightFadeFraction(item, outputTimeMs);
              const useApertureDiff = otherDim >= currentDim * 0.85 && otherDim > 0;
              const metrics = measureRegion(
                finalFrame,
                baseFrame,
                video,
                covered,
                appPrimitives,
                appIndex,
                appPrimitives[appIndex],
                useApertureDiff ? allApertureRects : [item.slide_bounds],
                {
                  expected: activeSpotlights,
                  opposite: withoutItem,
                  timeMs: outputTimeMs,
                  acceptPixel: useApertureDiff ? insideItemCore : exteriorAccept(activeSpotlights),
                },
                activeView,
              );
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part: 'dim',
                  boundary: 'end',
                  frame_index: activeIndex,
                  encoded_ms: timestampMs,
                  expected_active: true,
                  expected_error: metrics.expected_error,
                  opposite_error: metrics.opposite_error,
                  contrast: metrics.contrast,
                  passed: metrics.passed,
                },
                gap: metrics.passed ? undefined : `${item.id}:dim:end: frame ${activeIndex} does not distinguish the expected spotlight state from its opposite`,
              });
            });
          }
          {
            const clearEndIndex = item.end_frame;
            const order = enqueue(clearEndIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
              const oppositeSpots = [...activeSpotlights, alwaysSettledItem];
              const otherDim = otherMaxDimAt(activeSpotlights, outputTimeMs);
              const useApertureDiff = otherDim >= item.opacity * 0.85;
              const metrics = measureRegion(
                finalFrame,
                baseFrame,
                video,
                covered,
                appPrimitives,
                appIndex,
                appPrimitives[appIndex],
                useApertureDiff ? allApertureRects : [item.slide_bounds],
                {
                  expected: activeSpotlights,
                  opposite: oppositeSpots,
                  timeMs: outputTimeMs,
                  acceptPixel: useApertureDiff ? insideItemCore : exteriorAccept(oppositeSpots),
                },
                activeView,
              );
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part: 'dim',
                  boundary: 'end',
                  frame_index: clearEndIndex,
                  encoded_ms: timestampMs,
                  expected_active: false,
                  expected_error: metrics.expected_error,
                  opposite_error: metrics.opposite_error,
                  contrast: metrics.contrast,
                  passed: metrics.passed,
                },
                gap: metrics.passed ? undefined : `${item.id}:dim:end: frame ${clearEndIndex} does not distinguish the expected spotlight state from its opposite`,
              });
            });
          }
          checkBoundaryTimestamp(item.id, 'end', item.end_frame, item.end_ms);
        }

        for (const [apIndex, aperture] of item.apertures.entries()) {
          const suffix = item.apertures.length === 1 ? '' : `:${apIndex}`;
          const part = `aperture${suffix}`;
          requiredActiveParts.push({ id: item.id, part });
          const rect = clipToSlide(spotlightApertureBounds(aperture));
          const insideSingle = (px: number, py: number) => pointInExpandedAperture(aperture, -2, px, py);
          const unpunchedFrom = (spots: readonly AppliedSpotlightAnnotation[]) =>
            spots.map(s => s.id === item.id
              ? { ...s, apertures: s.apertures.filter((_, idx) => idx !== apIndex) }
              : s);

          coverage.push(`${item.id}:${part}:active`);
          {
            const activeIndex = activeStartFrame;
            const order = enqueue(activeIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
              const metrics = measureRegion(
                finalFrame,
                baseFrame,
                video,
                covered,
                appPrimitives,
                appIndex,
                appPrimitives[appIndex],
                [rect],
                {
                  expected: activeSpotlights,
                  opposite: unpunchedFrom(activeSpotlights),
                  timeMs: outputTimeMs,
                  acceptPixel: insideSingle,
                },
                activeView,
              );
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part,
                  boundary: 'start',
                  frame_index: activeIndex,
                  encoded_ms: timestampMs,
                  expected_active: true,
                  expected_error: metrics.expected_error,
                  opposite_error: metrics.opposite_error,
                  contrast: metrics.contrast,
                  passed: metrics.passed,
                },
                gap: metrics.passed ? undefined : `${item.id}:${part}:start: frame ${activeIndex} does not preserve bright interior inside spotlight aperture`,
              });
            });
          }
          if (item.end_frame < totalFrames && activeEndFrame !== activeStartFrame) {
            const activeIndex = activeEndFrame;
            const order = enqueue(activeIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
              const metrics = measureRegion(
                finalFrame,
                baseFrame,
                video,
                covered,
                appPrimitives,
                appIndex,
                appPrimitives[appIndex],
                [rect],
                {
                  expected: activeSpotlights,
                  opposite: unpunchedFrom(activeSpotlights),
                  timeMs: outputTimeMs,
                  acceptPixel: insideSingle,
                },
                activeView,
              );
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part,
                  boundary: 'end',
                  frame_index: activeIndex,
                  encoded_ms: timestampMs,
                  expected_active: true,
                  expected_error: metrics.expected_error,
                  opposite_error: metrics.opposite_error,
                  contrast: metrics.contrast,
                  passed: metrics.passed,
                },
                gap: metrics.passed ? undefined : `${item.id}:${part}:end: frame ${activeIndex} does not preserve bright interior inside spotlight aperture`,
              });
            });
          }
        }

        const scheduleFadeCheck = (kind: 'fade_in' | 'fade_out', durationMs: number) => {
          let midFrame: number | undefined;
          let bestDist = Infinity;
          for (let frame = item.first_frame; frame <= lastAvailable; frame++) {
            const timeMs = frame * 1000 / video.fps;
            if (kind === 'fade_in' && timeMs >= item.start_ms + durationMs) break;
            if (kind === 'fade_out' && timeMs <= item.end_ms - durationMs) continue;
            const fade = spotlightFadeFraction(item, timeMs);
            if (fade >= 0.15 && fade <= 0.85) {
              const dist = Math.abs(fade - 0.5);
              if (dist < bestDist) {
                bestDist = dist;
                midFrame = frame;
              }
            }
          }
          if (midFrame === undefined) {
            coverage.push(`${item.id}:${kind}:unobservable_at_${video.fps}fps`);
            gaps.push(`${item.id}:dim:${kind}: ${kind} (${durationMs} ms) has no observable partial frame at ${video.fps} fps`);
            return;
          }
          coverage.push(`${item.id}:${kind}:frame_${midFrame}`);
          const fadeFrame = midFrame;
          const order = enqueue(fadeFrame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
            const withoutItem = activeSpotlights.filter(s => s.id !== item.id);
            const settledSpots = activeSpotlights.map(s => s.id === item.id ? alwaysSettledItem : s);
            const otherDim = otherMaxDimAt(activeSpotlights, outputTimeMs);
            const useApertureDiff = otherDim >= item.opacity * 0.85;
            const sampleRects = useApertureDiff ? allApertureRects : [item.slide_bounds];
            const accept = useApertureDiff ? insideItemCore : exteriorAccept(settledSpots);
            const vsInactive = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, appPrimitives[appIndex], sampleRects, {
              expected: activeSpotlights,
              opposite: withoutItem,
              timeMs: outputTimeMs,
              acceptPixel: accept,
            }, activeView);
            const vsSettled = measureRegion(finalFrame, baseFrame, video, covered, appPrimitives, appIndex, appPrimitives[appIndex], sampleRects, {
              expected: activeSpotlights,
              opposite: settledSpots,
              timeMs: outputTimeMs,
              acceptPixel: accept,
            }, activeView);
            const passed = vsInactive.passed && vsSettled.passed;
            orderedChecks.push({
              order,
              entry: {
                annotation: item.id,
                part: 'dim',
                boundary: kind,
                frame_index: fadeFrame,
                encoded_ms: timestampMs,
                expected_active: 'partial',
                expected_error: vsInactive.expected_error,
                inactive_opposite_error: vsInactive.opposite_error,
                settled_opposite_error: vsSettled.opposite_error,
                contrast: vsInactive.contrast !== null && vsSettled.contrast !== null
                  ? Math.min(vsInactive.contrast, vsSettled.contrast)
                  : null,
                passed,
              },
              gap: passed ? undefined : `${item.id}:dim:${kind}: frame ${fadeFrame} does not prove partial spotlight ${kind.replace('_', '-')} progression`,
            });
          });
        };

        if (item.in_ms > 0) scheduleFadeCheck('fade_in', item.in_ms);
        if (item.out_ms > 0) scheduleFadeCheck('fade_out', item.out_ms);
        break;
      }
      case 'camera': {
        if (item.captured_in_browser) {
          coverage.push(`${item.id}:camera:browser`);
          break;
        }
        const lastAvailable = Math.min(item.end_frame, totalFrames) - 1;
        const settledFirst = item.transition_ms > 0 ? Math.ceil((item.start_ms + item.transition_ms) * video.fps / 1000 - 1e-9) : item.first_frame;
        const activeStartFrame = Math.min(settledFirst, lastAvailable);
        const settledView = evaluateViewTransform({ ...item, start_ms: -Infinity, end_ms: Infinity, transition_ms: 0 }, 0);
        const initialView = evaluateViewTransform({ ...item, to_source: item.from_source, start_ms: -Infinity, end_ms: Infinity, transition_ms: 0 }, 0);
        if (!settledView && !initialView) {
          coverage.push(`${item.id}:camera:identity`);
          break;
        }
        requiredActiveParts.push({ id: item.id, part: 'view' });
        coverage.push(`${item.id}:view:start`);
        if (settledView) {
          const activeIndex = activeStartFrame;
          const order = enqueue(activeIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
            const metrics = measureZoomRegion(finalFrame, baseFrame, video, covered, appPrimitives, activeSpotlights, outputTimeMs, item.slide_bounds, activeView, initialView);
            orderedChecks.push({
              order,
              entry: {
                annotation: item.id,
                part: 'view',
                boundary: 'start',
                frame_index: activeIndex,
                encoded_ms: timestampMs,
                expected_active: true,
                expected_error: metrics.expected_error,
                opposite_error: metrics.opposite_error,
                contrast: metrics.contrast,
                passed: metrics.passed,
              },
              gap: metrics.passed ? undefined : `${item.id}:view:start: frame ${activeIndex} does not distinguish camera view from prior state`,
            });
          });
        }
        checkBoundaryTimestamp(item.id, 'start', item.first_frame, item.start_ms);
        if (item.transition_ms > 0) {
          let midFrame: number | undefined;
          let bestDist = Infinity;
          for (let frame = item.first_frame; frame <= lastAvailable; frame++) {
            const timeMs = frame * 1000 / video.fps;
            if (timeMs >= item.start_ms + item.transition_ms) break;
            const p = cameraProgress(item, timeMs);
            if (p >= 0.15 && p <= 0.85) {
              const dist = Math.abs(p - 0.5);
              if (dist < bestDist) {
                bestDist = dist;
                midFrame = frame;
              }
            }
          }
          if (midFrame !== undefined) {
            coverage.push(`${item.id}:transition:frame_${midFrame}`);
            const easeFrame = midFrame;
            const order = enqueue(easeFrame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs) => {
              const vsInitial = measureZoomRegion(finalFrame, baseFrame, video, covered, appPrimitives, activeSpotlights, outputTimeMs, item.slide_bounds, activeView, initialView);
              const vsSettled = measureZoomRegion(finalFrame, baseFrame, video, covered, appPrimitives, activeSpotlights, outputTimeMs, item.slide_bounds, activeView, settledView);
              const passed = vsInitial.passed && vsSettled.passed;
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part: 'view',
                  boundary: 'transition',
                  frame_index: easeFrame,
                  encoded_ms: timestampMs,
                  expected_active: 'partial',
                  expected_error: vsInitial.expected_error,
                  unzoomed_opposite_error: vsInitial.opposite_error,
                  settled_opposite_error: vsSettled.opposite_error,
                  contrast: vsInitial.contrast !== null && vsSettled.contrast !== null
                    ? Math.min(vsInitial.contrast, vsSettled.contrast)
                    : null,
                  passed,
                },
                gap: passed ? undefined : `${item.id}:view:transition: frame ${easeFrame} does not prove partial camera transition progression`,
              });
            });
          }
        }
        break;
      }
      case 'laser': {
        const lastAvailable = Math.min(item.end_frame, totalFrames) - 1;
        const settledFirst = item.in_ms > 0 ? Math.ceil((item.start_ms + item.in_ms) * video.fps / 1000 - 1e-9) : item.first_frame;
        const settledLast = item.out_ms > 0 ? Math.floor((item.end_ms - item.out_ms) * video.fps / 1000 + 1e-9) - 1 : item.end_frame - 1;
        let activeStartFrame = settledFirst;
        let activeEndFrame = Math.min(settledLast, lastAvailable);
        if (activeStartFrame > activeEndFrame) {
          let bestFrame = item.first_frame;
          let bestFade = -1;
          for (let frame = item.first_frame; frame <= lastAvailable; frame++) {
            const fade = laserFadeFraction(item, frame * 1000 / video.fps);
            if (fade > bestFade) {
              bestFade = fade;
              bestFrame = frame;
            }
          }
          activeStartFrame = bestFrame;
          activeEndFrame = bestFrame;
        }
        const settledLaser: LaserEffect = {
          ...item,
          in_ms: 0,
          out_ms: 0,
        };
        const measureLaserDisk = (
          finalFrame: Buffer,
          baseFrame: Buffer,
          covered: readonly Rectangle[],
          appPrimitives: readonly (readonly RgbPrimitive[])[],
          activeSpotlights: readonly SpotlightEffect[],
          activeView: ViewTransform | undefined,
          outputTimeMs: number,
          sampleTimeMs: number,
          expectedActive: boolean,
          activeLasers: readonly ActiveLaserEntry[],
          activeStamps: readonly ActiveStampEntry[],
          activeArrows: readonly ActiveArrowEntry[],
        ) => {
          const laserForSample = expectedActive ? item : settledLaser;
          const pos = evaluateLaserPosition(laserForSample, sampleTimeMs);
          const r = Math.max(1, item.radius_px - (item.radius_px >= 5 ? 1.5 : 0.5));
          const slideRect: Rectangle = { x: pos.x - r, y: pos.y - r, width: r * 2, height: r * 2 };
          const outRect = activeView ? forwardTransformRect(activeView, slideRect) : slideRect;
          const left = Math.max(0, Math.ceil(outRect.x));
          const right = Math.min(video.width, Math.floor(outRect.x + outRect.width));
          const top = Math.max(0, Math.ceil(outRect.y));
          const bottom = Math.min(video.height, Math.floor(outRect.y + outRect.height));
          const rw = right - left;
          const rh = bottom - top;
          let stampRgba: Uint8ClampedArray | undefined;
          if ((activeArrows.length > 0 || activeStamps.length > 0) && rw > 0 && rh > 0) {
            if (activeStamps.length > 0) ensureStampFonts();
            const stampCanvas = createCanvas(rw, rh);
            const sctx = stampCanvas.getContext('2d');
            sctx.translate(-left, -top);
            if (activeView) {
              const { content: c, source: s, scale } = activeView;
              sctx.beginPath();
              sctx.rect(c.x, c.y, c.width, c.height);
              sctx.clip();
              sctx.translate(c.x, c.y);
              sctx.scale(scale, scale);
              sctx.translate(-s.x, -s.y);
            }
            for (const entry of activeArrows) paintArrow(sctx, entry.effect, outputTimeMs);
            for (const entry of activeStamps) paintStamp(sctx, entry.effect, outputTimeMs);
            stampRgba = sctx.getImageData(0, 0, rw, rh).data;
          }
          const otherLasers = activeLasers
            .filter(entry => entry.effect.id !== item.id)
            .map(entry => ({ ...entry, dirty: laserDirtyBounds(entry.effect, outputTimeMs) }));
          let expectedError = 0;
          let oppositeError = 0;
          let contrast = 0;
          let count = 0;
          for (let y = top; y < bottom; y++) {
            for (let x = left; x < right; x++) {
              const px = x + 0.5;
              const py = y + 0.5;
              if (covered.some(bounds => inside(bounds, px, py))) continue;
              const pt = activeView ? inverseTransformPoint(activeView, px, py) : { x: px, y: py };
              if (Math.hypot(pt.x - pos.x, pt.y - pos.y) > r) continue;
              const dot = laserDotSample(laserForSample, sampleTimeMs, pt.x, pt.y);
              if (dot.alpha <= 1e-6) continue;
              let perturbedByOtherHalo = false;
              const belowDots: { alpha: number; rgb: [number, number, number] }[] = [];
              const aboveDots: { alpha: number; rgb: [number, number, number] }[] = [];
              for (const other of otherLasers) {
                const otherDot = laserDotSample(other.effect, outputTimeMs, pt.x, pt.y);
                if (otherDot.alpha > 1e-6) {
                  if (other.index < appIndex) belowDots.push(otherDot);
                  else aboveDots.push(otherDot);
                } else if (other.dirty && inside(other.dirty, pt.x, pt.y)) {
                  perturbedByOtherHalo = true;
                  break;
                }
              }
              if (perturbedByOtherHalo) continue;
              const mask = activeSpotlights.length > 0 ? spotlightMaskSample(activeSpotlights, outputTimeMs, pt.x, pt.y) : undefined;
              const offset = (y * video.width + x) * 3;
              const sOffset = stampRgba ? ((y - top) * rw + (x - left)) * 4 : -1;
              const sAlpha = sOffset >= 0 ? stampRgba![sOffset + 3] / 255 : 0;
              for (const channel of [0, 1, 2] as const) {
                let bg = activeView
                  ? sampleBilinearChannel(baseFrame, video.width, video.height, pt.x - 0.5, pt.y - 0.5, channel)
                  : baseFrame[offset + channel];
                if (mask && mask.alpha > 0) bg = bg * (1 - mask.alpha) + mask.rgb[channel] * mask.alpha;
                for (const list of appPrimitives) {
                  for (const primitive of list) {
                    if (inside(primitive.rectangle, pt.x, pt.y)) bg = blendChannel(bg, primitive, channel);
                  }
                }
                if (sAlpha > 0) bg = bg * (1 - sAlpha) + stampRgba![sOffset + channel] * sAlpha;
                for (const otherDot of belowDots) {
                  bg = bg * (1 - otherDot.alpha) + otherDot.rgb[channel] * otherDot.alpha;
                }
                let withLaser = bg * (1 - dot.alpha) + dot.rgb[channel] * dot.alpha;
                let withoutLaser = bg;
                for (const otherDot of aboveDots) {
                  withLaser = withLaser * (1 - otherDot.alpha) + otherDot.rgb[channel] * otherDot.alpha;
                  withoutLaser = withoutLaser * (1 - otherDot.alpha) + otherDot.rgb[channel] * otherDot.alpha;
                }
                const expected = expectedActive ? withLaser : withoutLaser;
                const opposite = expectedActive ? withoutLaser : withLaser;
                expectedError += Math.abs(finalFrame[offset + channel] - expected);
                oppositeError += Math.abs(finalFrame[offset + channel] - opposite);
                contrast += Math.abs(expected - opposite);
                count++;
              }
            }
          }
          const passed = count > 0 && contrast / count >= 6 && expectedError / count <= 22 && expectedError < oppositeError * 0.65;
          return {
            count,
            expected_error: count ? expectedError / count : null,
            opposite_error: count ? oppositeError / count : null,
            contrast: count ? contrast / count : null,
            passed,
          };
        };

        requiredActiveParts.push({ id: item.id, part: 'pointer' });
        coverage.push(`${item.id}:pointer:start,end`);

        if (item.first_frame - 1 >= 0) {
          const clearStartIndex = item.first_frame - 1;
          const startSampleMs = activeStartFrame * 1000 / video.fps;
          const order = enqueue(clearStartIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
            const metrics = measureLaserDisk(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, startSampleMs, false, activeLasers, activeStamps, activeArrows);
            orderedChecks.push({
              order,
              entry: {
                annotation: item.id,
                part: 'pointer',
                boundary: 'start',
                frame_index: clearStartIndex,
                encoded_ms: timestampMs,
                expected_active: false,
                expected_error: metrics.expected_error,
                opposite_error: metrics.opposite_error,
                contrast: metrics.contrast,
                passed: metrics.passed,
              },
              gap: metrics.passed ? undefined : `${item.id}:pointer:start: frame ${clearStartIndex} does not confirm laser is absent before start`,
            });
          });
        }
        {
          const activeIndex = activeStartFrame;
          const order = enqueue(activeIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
            const metrics = measureLaserDisk(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, outputTimeMs, true, activeLasers, activeStamps, activeArrows);
            orderedChecks.push({
              order,
              entry: {
                annotation: item.id,
                part: 'pointer',
                boundary: 'start',
                frame_index: activeIndex,
                encoded_ms: timestampMs,
                expected_active: true,
                expected_error: metrics.expected_error,
                opposite_error: metrics.opposite_error,
                contrast: metrics.contrast,
                passed: metrics.passed,
              },
              gap: metrics.passed ? undefined : `${item.id}:pointer:start: frame ${activeIndex} does not confirm laser pointer is visible`,
            });
          });
        }
        checkBoundaryTimestamp(item.id, 'start', item.first_frame, item.start_ms);

        if (item.end_frame >= totalFrames) {
          gaps.push(`${item.id}:end: no encoded frame exists after this boundary`);
        } else {
          {
            const activeIndex = activeEndFrame;
            const order = enqueue(activeIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
              const metrics = measureLaserDisk(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, outputTimeMs, true, activeLasers, activeStamps, activeArrows);
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part: 'pointer',
                  boundary: 'end',
                  frame_index: activeIndex,
                  encoded_ms: timestampMs,
                  expected_active: true,
                  expected_error: metrics.expected_error,
                  opposite_error: metrics.opposite_error,
                  contrast: metrics.contrast,
                  passed: metrics.passed,
                },
                gap: metrics.passed ? undefined : `${item.id}:pointer:end: frame ${activeIndex} does not confirm laser pointer is visible before end`,
              });
            });
          }
          {
            const clearEndIndex = item.end_frame;
            const endSampleMs = activeEndFrame * 1000 / video.fps;
            const order = enqueue(clearEndIndex, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
              const metrics = measureLaserDisk(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, endSampleMs, false, activeLasers, activeStamps, activeArrows);
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part: 'pointer',
                  boundary: 'end',
                  frame_index: clearEndIndex,
                  encoded_ms: timestampMs,
                  expected_active: false,
                  expected_error: metrics.expected_error,
                  opposite_error: metrics.opposite_error,
                  contrast: metrics.contrast,
                  passed: metrics.passed,
                },
                gap: metrics.passed ? undefined : `${item.id}:pointer:end: frame ${clearEndIndex} does not confirm laser pointer cleared after end`,
              });
            });
          }
          checkBoundaryTimestamp(item.id, 'end', item.end_frame, item.end_ms);
        }

        if (item.total_length >= item.radius_px * 2 + 8 && activeEndFrame > activeStartFrame) {
          const startPos = evaluateLaserPosition(item, activeStartFrame * 1000 / video.fps);
          const midFrame = Math.floor((activeStartFrame + activeEndFrame) / 2);
          const midTimeMs = midFrame * 1000 / video.fps;
          const midPos = evaluateLaserPosition(item, midTimeMs);
          if (Math.hypot(midPos.x - startPos.x, midPos.y - startPos.y) >= item.radius_px * 2 + 6) {
            coverage.push(`${item.id}:movement:frame_${midFrame}`);
            const startTimeMs = activeStartFrame * 1000 / video.fps;
            const checkStartCleared = midTimeMs - startTimeMs > item.trail_ms + 1000 / video.fps;
            const order = enqueue(midFrame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
              const atMid = measureLaserDisk(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, outputTimeMs, true, activeLasers, activeStamps, activeArrows);
              const atStart = checkStartCleared
                ? measureLaserDisk(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, startTimeMs, false, activeLasers, activeStamps, activeArrows)
                : { passed: true, expected_error: null, opposite_error: null, contrast: null };
              const passed = atMid.passed && atStart.passed;
              orderedChecks.push({
                order,
                entry: {
                  annotation: item.id,
                  part: 'pointer',
                  boundary: 'movement',
                  frame_index: midFrame,
                  encoded_ms: timestampMs,
                  expected_active: true,
                  expected_error: atMid.expected_error,
                  opposite_error: atMid.opposite_error,
                  start_cleared_error: atStart.expected_error,
                  contrast: atMid.contrast,
                  passed,
                },
                gap: passed ? undefined : `${item.id}:pointer:movement: frame ${midFrame} does not confirm laser movement along path`,
              });
            });
          }
        }
        break;
      }
      case 'stamp': {
        ensureStampFonts();
        requiredActiveParts.push({ id: item.id, part: 'stamp' });
        const settleFrame = item.motion_type !== 'none' && item.in_ms > 0
          ? Math.min(item.end_frame - 1, Math.ceil((item.start_ms + item.in_ms) * video.fps / 1000 - 1e-9))
          : item.first_frame;
        const activeFrame = Math.max(item.first_frame, Math.min(item.end_frame - 1, settleFrame));
        const measureStampPresence = (
          finalFrame: Buffer,
          baseFrame: Buffer,
          covered: readonly Rectangle[],
          appPrimitives: readonly (readonly RgbPrimitive[])[],
          activeSpotlights: readonly AppliedSpotlightAnnotation[],
          activeView: ViewTransform | undefined,
          outputTimeMs: number,
          sampleTimeMs: number,
          expectedActive: boolean,
          activeLasers: readonly ActiveLaserEntry[],
          activeStamps: readonly ActiveStampEntry[],
          activeArrows: readonly ActiveArrowEntry[],
        ) => {
          const bounds = stampDirtyBounds(item, sampleTimeMs);
          if (!bounds) return { passed: !expectedActive, expected_error: null, opposite_error: null, contrast: null };
          const outputBounds = activeView ? forwardTransformRect(activeView, bounds) : bounds;
          const x0 = Math.max(0, Math.floor(outputBounds.x));
          const y0 = Math.max(0, Math.floor(outputBounds.y));
          const x1 = Math.min(video.width, Math.ceil(outputBounds.x + outputBounds.width));
          const y1 = Math.min(video.height, Math.ceil(outputBounds.y + outputBounds.height));
          const rw = x1 - x0;
          const rh = y1 - y0;
          if (rw < 2 || rh < 2) return { passed: false, expected_error: null, opposite_error: null, contrast: null };
          const renderTopLayer = (includeSelf: boolean, onlySelf = false) => {
            const canvas = createCanvas(rw, rh);
            const ctx = canvas.getContext('2d');
            ctx.translate(-x0, -y0);
            if (activeView) {
              const { content: c, source: s, scale } = activeView;
              ctx.beginPath();
              ctx.rect(c.x, c.y, c.width, c.height);
              ctx.clip();
              ctx.translate(c.x, c.y);
              ctx.scale(scale, scale);
              ctx.translate(-s.x, -s.y);
            }
            if (onlySelf) {
              paintStamp(ctx, item, sampleTimeMs);
            } else {
              for (const entry of activeArrows) {
                paintArrow(ctx, entry.effect, outputTimeMs);
              }
              let paintedSelf = false;
              for (const entry of activeStamps) {
                if (entry.index === appIndex) {
                  if (includeSelf) { paintStamp(ctx, item, sampleTimeMs); paintedSelf = true; }
                  continue;
                }
                if (includeSelf && !paintedSelf && entry.index > appIndex) {
                  paintStamp(ctx, item, sampleTimeMs);
                  paintedSelf = true;
                }
                paintStamp(ctx, entry.effect, outputTimeMs);
              }
              if (includeSelf && !paintedSelf) paintStamp(ctx, item, sampleTimeMs);
              for (const entry of activeLasers) {
                paintLaser(ctx, entry.effect, outputTimeMs);
              }
            }
            return ctx.getImageData(0, 0, rw, rh).data;
          };
          const hasOtherTop = activeArrows.length > 0 || activeLasers.length > 0 || activeStamps.some(entry => entry.index !== appIndex);
          const selfRgba = renderTopLayer(true, true);
          const withRgba = hasOtherTop ? renderTopLayer(true) : selfRgba;
          const withoutRgba = hasOtherTop ? renderTopLayer(false) : undefined;
          const stepX = Math.max(1, Math.floor(rw / 64));
          const stepY = Math.max(1, Math.floor(rh / 48));
          let expectedError = 0;
          let oppositeError = 0;
          let contrast = 0;
          let count = 0;
          for (let ly = 0; ly < rh; ly += stepY) {
            for (let lx = 0; lx < rw; lx += stepX) {
              const pOffset = (ly * rw + lx) * 4;
              const selfAlpha = selfRgba[pOffset + 3] / 255;
              if (selfAlpha < 0.25) continue;
              const x = x0 + lx;
              const y = y0 + ly;
              const px = x + 0.5;
              const py = y + 0.5;
              if (covered.some(rect => inside(rect, px, py))) continue;
              const pt = activeView ? inverseTransformPoint(activeView, px, py) : { x: px, y: py };
              const mask = activeSpotlights.length > 0 ? spotlightMaskSample(activeSpotlights, outputTimeMs, pt.x, pt.y) : undefined;
              const offset = (y * video.width + x) * 3;
              const withAlpha = withRgba[pOffset + 3] / 255;
              const withoutAlpha = withoutRgba ? withoutRgba[pOffset + 3] / 255 : 0;
              for (const channel of [0, 1, 2] as const) {
                let under = activeView
                  ? sampleBilinearChannel(baseFrame, video.width, video.height, pt.x - 0.5, pt.y - 0.5, channel)
                  : baseFrame[offset + channel];
                if (mask && mask.alpha > 0) under = under * (1 - mask.alpha) + mask.rgb[channel] * mask.alpha;
                for (const list of appPrimitives) {
                  for (const primitive of list) {
                    if (inside(primitive.rectangle, pt.x, pt.y)) under = blendChannel(under, primitive, channel);
                  }
                }
                const overWith = under * (1 - withAlpha) + withRgba[pOffset + channel] * withAlpha;
                const overWithout = withoutRgba ? under * (1 - withoutAlpha) + withoutRgba[pOffset + channel] * withoutAlpha : under;
                const expected = expectedActive ? overWith : overWithout;
                const opposite = expectedActive ? overWithout : overWith;
                expectedError += Math.abs(finalFrame[offset + channel] - expected);
                oppositeError += Math.abs(finalFrame[offset + channel] - opposite);
                contrast += Math.abs(expected - opposite);
                count++;
              }
            }
          }
          const maxError = activeView ? 18 : 16;
          const passed = count > 0 && contrast / count >= 6 && expectedError / count <= maxError && expectedError < oppositeError * 0.72;
          return {
            passed,
            expected_error: count ? expectedError / count : null,
            opposite_error: count ? oppositeError / count : null,
            contrast: count ? contrast / count : null,
          };
        };

        if (item.first_frame > 0) {
          const beforeFrame = item.first_frame - 1;
          const activeSampleTime = activeFrame * 1000 / video.fps;
          coverage.push(`${item.id}:before_start:frame_${beforeFrame}`);
          const order = enqueue(beforeFrame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
            const metrics = measureStampPresence(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, activeSampleTime, false, activeLasers, activeStamps, activeArrows);
            orderedChecks.push({
              order,
              entry: { annotation: item.id, part: 'stamp', boundary: 'before_start', frame_index: beforeFrame, encoded_ms: timestampMs, expected_active: false, ...metrics },
              gap: metrics.passed ? undefined : `${item.id}:stamp:before_start: frame ${beforeFrame} does not confirm stamp absent before start`,
            });
          });
        }
        if (activeFrame < totalFrames) {
          coverage.push(`${item.id}:start:frame_${activeFrame}`);
          const order = enqueue(activeFrame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
            const metrics = measureStampPresence(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, outputTimeMs, true, activeLasers, activeStamps, activeArrows);
            orderedChecks.push({
              order,
              entry: { annotation: item.id, part: 'stamp', boundary: 'start', frame_index: activeFrame, encoded_ms: timestampMs, expected_active: true, ...metrics },
              gap: metrics.passed ? undefined : `${item.id}:stamp:start: frame ${activeFrame} does not confirm stamp appearance`,
            });
          });
          checkBoundaryTimestamp(item.id, 'start', item.first_frame, item.start_ms);
        }
        if (item.end_frame < totalFrames) {
          const activeSampleTime = activeFrame * 1000 / video.fps;
          coverage.push(`${item.id}:end:frame_${item.end_frame}`);
          const order = enqueue(item.end_frame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
            const metrics = measureStampPresence(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, activeSampleTime, false, activeLasers, activeStamps, activeArrows);
            orderedChecks.push({
              order,
              entry: { annotation: item.id, part: 'stamp', boundary: 'end', frame_index: item.end_frame, encoded_ms: timestampMs, expected_active: false, ...metrics },
              gap: metrics.passed ? undefined : `${item.id}:stamp:end: frame ${item.end_frame} does not confirm stamp cleared after end`,
            });
          });
          checkBoundaryTimestamp(item.id, 'end', item.end_frame, item.end_ms);
        }
        break;
      }
      case 'arrow': {
        requiredActiveParts.push({ id: item.id, part: 'arrow' });
        const settleFrame = item.motion_type !== 'none' && item.in_ms > 0
          ? Math.min(item.end_frame - 1, Math.ceil((item.start_ms + item.in_ms) * video.fps / 1000 - 1e-9))
          : item.first_frame;
        const activeFrame = Math.max(item.first_frame, Math.min(item.end_frame - 1, settleFrame));
        const measureArrowPresence = (
          finalFrame: Buffer,
          baseFrame: Buffer,
          covered: readonly Rectangle[],
          appPrimitives: readonly (readonly RgbPrimitive[])[],
          activeSpotlights: readonly AppliedSpotlightAnnotation[],
          activeView: ViewTransform | undefined,
          outputTimeMs: number,
          sampleTimeMs: number,
          expectedActive: boolean,
          activeLasers: readonly ActiveLaserEntry[],
          activeStamps: readonly ActiveStampEntry[],
          activeArrows: readonly ActiveArrowEntry[],
        ) => {
          const bounds = arrowDirtyBounds(item, sampleTimeMs);
          if (!bounds) return { passed: !expectedActive, expected_error: null, opposite_error: null, contrast: null };
          const outputBounds = activeView ? forwardTransformRect(activeView, bounds) : bounds;
          const x0 = Math.max(0, Math.floor(outputBounds.x));
          const y0 = Math.max(0, Math.floor(outputBounds.y));
          const x1 = Math.min(video.width, Math.ceil(outputBounds.x + outputBounds.width));
          const y1 = Math.min(video.height, Math.ceil(outputBounds.y + outputBounds.height));
          const rw = x1 - x0;
          const rh = y1 - y0;
          if (rw < 2 || rh < 2) return { passed: false, expected_error: null, opposite_error: null, contrast: null };
          const renderTopLayer = (includeSelf: boolean, onlySelf = false) => {
            if (!onlySelf && activeStamps.length > 0) ensureStampFonts();
            const canvas = createCanvas(rw, rh);
            const ctx = canvas.getContext('2d');
            ctx.translate(-x0, -y0);
            if (activeView) {
              const { content: c, source: s, scale } = activeView;
              ctx.beginPath();
              ctx.rect(c.x, c.y, c.width, c.height);
              ctx.clip();
              ctx.translate(c.x, c.y);
              ctx.scale(scale, scale);
              ctx.translate(-s.x, -s.y);
            }
            if (onlySelf) {
              paintArrow(ctx, item, sampleTimeMs);
            } else {
              let paintedSelf = false;
              for (const entry of activeArrows) {
                if (entry.index === appIndex) {
                  if (includeSelf) { paintArrow(ctx, item, sampleTimeMs); paintedSelf = true; }
                  continue;
                }
                if (includeSelf && !paintedSelf && entry.index > appIndex) {
                  paintArrow(ctx, item, sampleTimeMs);
                  paintedSelf = true;
                }
                paintArrow(ctx, entry.effect, outputTimeMs);
              }
              if (includeSelf && !paintedSelf) paintArrow(ctx, item, sampleTimeMs);
              for (const entry of activeStamps) {
                paintStamp(ctx, entry.effect, outputTimeMs);
              }
              for (const entry of activeLasers) {
                paintLaser(ctx, entry.effect, outputTimeMs);
              }
            }
            return ctx.getImageData(0, 0, rw, rh).data;
          };
          const hasOtherTop = activeStamps.length > 0 || activeLasers.length > 0 || activeArrows.some(entry => entry.index !== appIndex);
          const selfRgba = renderTopLayer(true, true);
          const withRgba = hasOtherTop ? renderTopLayer(true) : selfRgba;
          const withoutRgba = hasOtherTop ? renderTopLayer(false) : undefined;
          const stepX = Math.max(1, Math.floor(rw / 96));
          const stepY = Math.max(1, Math.floor(rh / 64));
          let expectedError = 0;
          let oppositeError = 0;
          let contrast = 0;
          let count = 0;
          for (let ly = 0; ly < rh; ly += stepY) {
            for (let lx = 0; lx < rw; lx += stepX) {
              const pOffset = (ly * rw + lx) * 4;
              const selfAlpha = selfRgba[pOffset + 3] / 255;
              if (selfAlpha < 0.35) continue;
              const x = x0 + lx;
              const y = y0 + ly;
              const px = x + 0.5;
              const py = y + 0.5;
              if (covered.some(rect => inside(rect, px, py))) continue;
              const pt = activeView ? inverseTransformPoint(activeView, px, py) : { x: px, y: py };
              const mask = activeSpotlights.length > 0 ? spotlightMaskSample(activeSpotlights, outputTimeMs, pt.x, pt.y) : undefined;
              const offset = (y * video.width + x) * 3;
              const withAlpha = withRgba[pOffset + 3] / 255;
              const withoutAlpha = withoutRgba ? withoutRgba[pOffset + 3] / 255 : 0;
              for (const channel of [0, 1, 2] as const) {
                let under = activeView
                  ? sampleBilinearChannel(baseFrame, video.width, video.height, pt.x - 0.5, pt.y - 0.5, channel)
                  : baseFrame[offset + channel];
                if (mask && mask.alpha > 0) under = under * (1 - mask.alpha) + mask.rgb[channel] * mask.alpha;
                for (const list of appPrimitives) {
                  for (const primitive of list) {
                    if (inside(primitive.rectangle, pt.x, pt.y)) under = blendChannel(under, primitive, channel);
                  }
                }
                const overWith = under * (1 - withAlpha) + withRgba[pOffset + channel] * withAlpha;
                const overWithout = withoutRgba ? under * (1 - withoutAlpha) + withoutRgba[pOffset + channel] * withoutAlpha : under;
                const expected = expectedActive ? overWith : overWithout;
                const opposite = expectedActive ? overWithout : overWith;
                expectedError += Math.abs(finalFrame[offset + channel] - expected);
                oppositeError += Math.abs(finalFrame[offset + channel] - opposite);
                contrast += Math.abs(expected - opposite);
                count++;
              }
            }
          }
          const maxError = activeView ? 20 : 18;
          const passed = count > 0 && contrast / count >= 6 && expectedError / count <= maxError && expectedError < oppositeError * 0.72;
          return {
            passed,
            expected_error: count ? expectedError / count : null,
            opposite_error: count ? oppositeError / count : null,
            contrast: count ? contrast / count : null,
          };
        };

        if (item.first_frame > 0) {
          const beforeFrame = item.first_frame - 1;
          const activeSampleTime = activeFrame * 1000 / video.fps;
          coverage.push(`${item.id}:before_start:frame_${beforeFrame}`);
          const order = enqueue(beforeFrame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
            const metrics = measureArrowPresence(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, activeSampleTime, false, activeLasers, activeStamps, activeArrows);
            orderedChecks.push({
              order,
              entry: { annotation: item.id, part: 'arrow', boundary: 'before_start', frame_index: beforeFrame, encoded_ms: timestampMs, expected_active: false, ...metrics },
              gap: metrics.passed ? undefined : `${item.id}:arrow:before_start: frame ${beforeFrame} does not confirm arrow absent before start`,
            });
          });
        }
        if (activeFrame < totalFrames) {
          coverage.push(`${item.id}:start:frame_${activeFrame}`);
          const order = enqueue(activeFrame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
            const metrics = measureArrowPresence(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, outputTimeMs, true, activeLasers, activeStamps, activeArrows);
            orderedChecks.push({
              order,
              entry: { annotation: item.id, part: 'arrow', boundary: 'start', frame_index: activeFrame, encoded_ms: timestampMs, expected_active: true, ...metrics },
              gap: metrics.passed ? undefined : `${item.id}:arrow:start: frame ${activeFrame} does not confirm arrow appearance`,
            });
          });
          checkBoundaryTimestamp(item.id, 'start', item.first_frame, item.start_ms);
        }
        if (item.motion_type === 'draw' && item.in_ms > 0) {
          const lastAvailable = Math.min(item.end_frame, totalFrames) - 1;
          let midFrame: number | undefined;
          let bestDist = Infinity;
          for (let frame = item.first_frame; frame <= lastAvailable; frame++) {
            const t = frame * 1000 / video.fps;
            if (t >= item.start_ms + item.in_ms) break;
            const p = arrowMotionState(item, t).progress;
            if (p >= 0.2 && p <= 0.75) {
              const dist = Math.abs(p - 0.5);
              if (dist < bestDist) {
                bestDist = dist;
                midFrame = frame;
              }
            }
          }
          if (midFrame === undefined) {
            coverage.push(`${item.id}:draw_in:unobservable_at_${video.fps}fps`);
            gaps.push(`${item.id}:arrow:draw_in: draw_in (${item.in_ms} ms) has no observable partial frame at ${video.fps} fps`);
          } else {
            const drawFrame = midFrame;
            coverage.push(`${item.id}:draw_in:frame_${drawFrame}`);
            const order = enqueue(drawFrame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
              const metrics = measureArrowPresence(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, outputTimeMs, true, activeLasers, activeStamps, activeArrows);
              orderedChecks.push({
                order,
                entry: { annotation: item.id, part: 'arrow', boundary: 'draw_in', frame_index: drawFrame, encoded_ms: timestampMs, expected_active: 'partial', ...metrics },
                gap: metrics.passed ? undefined : `${item.id}:arrow:draw_in: frame ${drawFrame} does not confirm partial arrow draw progression`,
              });
            });
          }
        }
        if (item.end_frame < totalFrames) {
          const activeSampleTime = activeFrame * 1000 / video.fps;
          coverage.push(`${item.id}:end:frame_${item.end_frame}`);
          const order = enqueue(item.end_frame, (finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, timestampMs, activeLasers, activeStamps, activeArrows) => {
            const metrics = measureArrowPresence(finalFrame, baseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTimeMs, activeSampleTime, false, activeLasers, activeStamps, activeArrows);
            orderedChecks.push({
              order,
              entry: { annotation: item.id, part: 'arrow', boundary: 'end', frame_index: item.end_frame, encoded_ms: timestampMs, expected_active: false, ...metrics },
              gap: metrics.passed ? undefined : `${item.id}:arrow:end: frame ${item.end_frame} does not confirm arrow cleared after end`,
            });
          });
          checkBoundaryTimestamp(item.id, 'end', item.end_frame, item.end_ms);
        }
        break;
      }
    }
  }

  const indices = [...tasksByFrame.keys()].sort((a, b) => a - b);
  if (indices.length > 0) {
    const select = `select='${balancedSum(indices.map(index => `eq(n,${index})`))}',format=rgb24`;
    const filterFlags = await ffmpegFilterScriptFlags();
    const filterDirectory = await mkdtemp(join(tmpdir(), 'slidevideo-verify-'));
    const bytes = video.width * video.height * 3;
    const finalFrame = Buffer.alloc(bytes);
    const baseFrame = Buffer.alloc(bytes);
    let finalDecoder: ChildProcess | undefined;
    let baseDecoder: ChildProcess | undefined;
    try {
      const finalFilterFile = join(filterDirectory, 'final-filter.txt');
      const baseFilterFile = join(filterDirectory, 'base-filter.txt');
      await Promise.all([
        writeFile(finalFilterFile, select),
        writeFile(baseFilterFile, `${baseFilter},${select}`),
      ]);
      const signal = executionSignal();
      const ffmpegBin = executable('ffmpeg');
      finalDecoder = spawn(
        ffmpegBin,
        ['-v', 'error', '-xerror', '-i', file, filterFlags.video, finalFilterFile, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'],
        { stdio: ['ignore', 'pipe', 'pipe'], signal },
      );
      baseDecoder = spawn(
        ffmpegBin,
        ['-v', 'error', '-xerror', '-i', base, filterFlags.video, baseFilterFile, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'],
        { stdio: ['ignore', 'pipe', 'pipe'], signal },
      );
      const finalDone = decoderCompletion(finalDecoder, 'Final composite verification decode');
      const baseDone = decoderCompletion(baseDecoder, 'Base capture verification decode');
      const finalReader = new RawFrameReader(finalDecoder.stdout!);
      const baseReader = new RawFrameReader(baseDecoder.stdout!);
      for (const index of indices) {
        const [gotFinal, gotBase] = await Promise.all([
          finalReader.readInto(finalFrame),
          baseReader.readInto(baseFrame),
        ]);
        requireCondition(gotFinal && gotBase, 'ANNOTATION_EVIDENCE', 'Final and base frame decoding did not return the requested encoded frame samples', 6);
        const outputTime = index * 1000 / video.fps;
        const timestampMs = Number(metadata.frames[index].best_effort_timestamp_time) * 1000;
        const covered = overlayBounds(index);
        const activeApps = applications.filter(app => index >= app.first_frame && index < app.end_frame);
        const activeSpotlights = activeApps.filter(
          (app): app is AppliedSpotlightAnnotation => app.effect === 'spotlight',
        );
        const activeLasers: ActiveLaserEntry[] = [];
        const activeStamps: ActiveStampEntry[] = [];
        const activeArrows: ActiveArrowEntry[] = [];
        for (let idx = 0; idx < applications.length; idx++) {
          const app = applications[idx];
          if (index >= app.first_frame && index < app.end_frame) {
            if (app.effect === 'laser') activeLasers.push({ index: idx, effect: app });
            else if (app.effect === 'stamp') activeStamps.push({ index: idx, effect: app });
            else if (app.effect === 'arrow') activeArrows.push({ index: idx, effect: app });
          }
        }
        const activeView = activeViewTransform(activeApps, outputTime);
        const appPrimitives = applications.map(app =>
          index >= app.first_frame && index < app.end_frame
            ? effectPrimitives([app], outputTime).map(toRgbPrimitive)
            : [],
        );
        const effectiveBaseFrame = transformBaseFrame ? transformBaseFrame(index, baseFrame) : baseFrame;
        for (const task of tasksByFrame.get(index) ?? []) {
          task.run(finalFrame, effectiveBaseFrame, covered, appPrimitives, activeSpotlights, activeView, outputTime, timestampMs, activeLasers, activeStamps, activeArrows);
        }
      }
      const [finalEnded, baseEnded] = await Promise.all([
        finalReader.expectEnd(),
        baseReader.expectEnd(),
      ]);
      requireCondition(finalEnded && baseEnded, 'ANNOTATION_EVIDENCE', 'Final and base frame decoding returned unexpected trailing frame bytes', 6);
      await Promise.all([finalDone, baseDone]);
    } finally {
      if (finalDecoder && finalDecoder.exitCode === null && finalDecoder.signalCode === null) finalDecoder.kill();
      if (baseDecoder && baseDecoder.exitCode === null && baseDecoder.signalCode === null) baseDecoder.kill();
      await rm(filterDirectory, { recursive: true, force: true });
    }
  }

  orderedChecks.sort((a, b) => a.order - b.order);
  const checks = orderedChecks.map(item => item.entry);
  for (const item of orderedChecks) {
    if (item.gap) gaps.push(item.gap);
  }
  for (const { id, part } of requiredActiveParts) {
    if (!checks.some(check => check.annotation === id && check.part === part && check.expected_active === true && check.passed === true)) {
      gaps.push(`${id}:${part}: no verified active encoded frame proves appearance`);
    }
  }
  const evidence = {
    version: 1,
    status: gaps.length ? 'failed' : 'accepted',
    file: gaps.length ? join(directory, 'failed-composite.mp4') : output,
    ...provenance,
    source: 'final encoded MP4 compared with decoded unannotated capture in the same output timebase',
    target_ms: 100,
    coverage,
    checks,
    gaps,
  };
  await saveJson(evidenceFile, evidence);
  requireCondition(evidence.status === 'accepted', 'ANNOTATION_TIMING', `Final composite annotation timing failed. See ${evidenceFile}`, 6);
  return evidence;
}
