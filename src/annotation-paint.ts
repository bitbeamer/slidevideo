import type {
  AnnotationGeometry,
  ArrowHead,
  CameraEasing,
  GeometryRequest,
  GeometryTarget,
  LaserAnchor,
  LaserInterpolation,
  Rectangle,
  ResolvedAnnotation,
  ResolvedAnnotationTarget,
  ResolvedArrowAnnotation,
  ResolvedCamera,
  ResolvedHighlightAnnotation,
  ResolvedLaserAnnotation,
  ResolvedSpotlightAnnotation,
  ResolvedStampAnnotation,
  ResolvedUnderlineAnnotation,
  Schedule,
  StampFont,
  StampSymbol,
} from './contracts.js';

export type BlendMode = 'source-over' | 'darken';

export type AnnotationPaint = {
  rectangle: Rectangle;
  color: string;
  opacity: number;
  blend: BlendMode;
};

export type HighlightFragmentPaint = {
  fill: AnnotationPaint;
  bottom_border?: AnnotationPaint;
};

export type HighlightEffect = {
  effect: 'highlight';
  start_ms: number;
  end_ms: number;
  fragments: HighlightFragmentPaint[];
};

export type UnderlineFragmentPaint = {
  rectangle: Rectangle;
  color: string;
  opacity: number;
  blend: BlendMode;
  style: 'solid' | 'dashed';
};

export type UnderlineEffect = {
  effect: 'underline';
  start_ms: number;
  end_ms: number;
  in_ms: number;
  out_ms: number;
  fragments: UnderlineFragmentPaint[];
};

export type SpotlightAperture =
  | { shape: 'rounded-rect'; x: number; y: number; width: number; height: number; radius: number }
  | { shape: 'ellipse'; cx: number; cy: number; rx: number; ry: number };

export type SpotlightEffect = {
  effect: 'spotlight';
  start_ms: number;
  end_ms: number;
  in_ms: number;
  out_ms: number;
  color: string;
  opacity: number;
  softness_px: number;
  slide_bounds: Rectangle;
  apertures: SpotlightAperture[];
};

export type CameraEffect = {
  effect: 'camera';
  start_ms: number;
  transition_ms: number;
  end_ms: number;
  easing: CameraEasing;
  slide_bounds: Rectangle;
  from_source: Rectangle;
  to_source: Rectangle;
  captured_in_browser?: boolean;
};

export type ViewTransform = {
  content: Rectangle;
  source: Rectangle;
  scale: number;
  progress: number;
  captured_in_browser?: boolean;
};

export type LaserPoint = { x: number; y: number };

export type LaserWaypointResolved = {
  x: number;
  y: number;
  dwell_ms: number;
};

export type LaserSegment = {
  start_ms: number;
  end_ms: number;
  samples: LaserPoint[];
  cumulative: number[];
  length: number;
};

export type LaserEffect = {
  effect: 'laser';
  start_ms: number;
  end_ms: number;
  in_ms: number;
  out_ms: number;
  color: string;
  opacity: number;
  radius_px: number;
  glow_px: number;
  trail_ms: number;
  interpolation: LaserInterpolation;
  slide_bounds: Rectangle;
  waypoints: LaserWaypointResolved[];
  segments: LaserSegment[];
  total_length: number;
  allow_offscreen?: boolean;
};

export type StampEffect = {
  effect: 'stamp';
  start_ms: number;
  end_ms: number;
  motion_type: 'none' | 'fade' | 'pop';
  in_ms: number;
  out_ms: number;
  start_scale: number;
  anchor_x: number;
  anchor_y: number;
  width: number;
  height: number;
  padding_x: number;
  padding_y: number;
  radius_px: number;
  rotation_rad: number;
  color: string;
  opacity: number;
  background?: string;
  background_opacity: number;
  border?: { color: string; opacity: number; width_px: number };
  font_css: string;
  font_size_px: number;
  line_height_px: number;
  lines: string[];
  align: 'left' | 'center' | 'right';
  symbol?: StampSymbol;
  symbol_size_px: number;
  symbol_gap_px: number;
  clip_content: boolean;
  slide_bounds: Rectangle;
  overflow_error?: string;
  allow_offscreen?: boolean;
};

export type ArrowEffect = {
  effect: 'arrow';
  start_ms: number;
  end_ms: number;
  motion_type: 'none' | 'fade' | 'draw';
  in_ms: number;
  out_ms: number;
  start_x: number;
  start_y: number;
  end_x: number;
  end_y: number;
  ux: number;
  uy: number;
  length_px: number;
  color: string;
  opacity: number;
  width_px: number;
  style: 'solid' | 'dashed';
  head: ArrowHead;
  head_size_px: number;
  slide_bounds: Rectangle;
  degenerate_reason?: string;
  allow_offscreen?: boolean;
};

export type PaintableEffect = HighlightEffect | UnderlineEffect | SpotlightEffect | CameraEffect | LaserEffect | StampEffect | ArrowEffect;

export type BlendGroup = {
  blend: BlendMode;
  primitives: AnnotationPaint[];
};

export interface EffectCanvas2D<FillStyle = never, StrokeStyle = never, CompositeOp = never> {
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  clearRect(x: number, y: number, width: number, height: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  ellipse(x: number, y: number, radiusX: number, radiusY: number, rotation: number, startAngle: number, endAngle: number, counterclockwise?: boolean): void;
  rect(x: number, y: number, width: number, height: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  clip(): void;
  fillText(text: string, x: number, y: number): void;
  fillStyle: string | FillStyle;
  strokeStyle: string | StrokeStyle;
  lineWidth: number;
  lineCap: 'butt' | 'round' | 'square';
  lineJoin: 'bevel' | 'round' | 'miter';
  font: string;
  textAlign: 'left' | 'right' | 'center' | 'start' | 'end';
  textBaseline: 'top' | 'hanging' | 'middle' | 'alphabetic' | 'ideographic' | 'bottom';
  globalAlpha: number;
  globalCompositeOperation: BlendMode | 'destination-out' | CompositeOp;
}

export type SpotlightScratch<FillStyle = never, StrokeStyle = never, CompositeOp = never> = {
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>;
  drawTo(target: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>, bounds: Rectangle): void;
};

const DEFAULT_SPOTLIGHT_COLOR = '#000000';
const DEFAULT_SPOTLIGHT_RADIUS = 0.012;
const DEFAULT_CAMERA_PADDING = 0.04;
const DEFAULT_CAMERA_MAX_SCALE = 8;
const DEFAULT_LASER_COLOR = '#ff2d2d';
const DEFAULT_LASER_OPACITY = 0.95;
const DEFAULT_LASER_RADIUS = 0.008;
const DEFAULT_LASER_GLOW = 0.024;
const DEFAULT_LASER_TRAIL_MS = 240;
const DEFAULT_ARROW_COLOR = '#ff2d2d';
const DEFAULT_ARROW_OPACITY = 0.95;
const DEFAULT_ARROW_WIDTH = 0.006;
const DEFAULT_ARROW_HEAD_SIZE = 0.024;

export function targetKey(target: GeometryTarget): string {
  switch (target.type) {
    case 'slide':
      return 'slide';
    case 'region':
      return `region:${target.x},${target.y},${target.width},${target.height}`;
    case 'element':
      return `element:${target.selector}`;
    case 'role':
      return `role:${target.role}:${target.name ?? ''}:${target.exact ? '1' : '0'}#${target.occurrence ?? 1}`;
    case 'shape':
      return `shape:${target.id}`;
    case 'text': {
      const scope = target.container
        ? target.container.type === 'element'
          ? `element:${target.container.selector}`
          : `shape:${target.container.id}`
        : 'slide';
      const occ = target.occurrence ?? 1;
      const slice = target.slice ? `@${target.slice.start}:${target.slice.end}` : '';
      return `text:${scope}#${occ}:${JSON.stringify(target.text)}${slice}`;
    }
  }
}

export function annotationTargets(annotation: ResolvedAnnotation): GeometryTarget[] {
  switch (annotation.effect) {
    case 'highlight':
    case 'underline':
    case 'spotlight':
      return [annotation.target];
    case 'stamp':
      return [annotation.target.type === 'point' ? { type: 'slide' } : annotation.target];
    case 'laser': {
      const seen = new Set<string>();
      const targets: GeometryTarget[] = [];
      const push = (t: GeometryTarget) => {
        const key = targetKey(t);
        if (!seen.has(key)) {
          seen.add(key);
          targets.push(t);
        }
      };
      push({ type: 'slide' });
      for (const point of annotation.target.points) {
        if ('target' in point) push(point.target);
      }
      return targets;
    }
    case 'arrow': {
      const seen = new Set<string>();
      const targets: GeometryTarget[] = [];
      const push = (t: GeometryTarget) => {
        const key = targetKey(t);
        if (!seen.has(key)) {
          seen.add(key);
          targets.push(t);
        }
      };
      push({ type: 'slide' });
      if ('target' in annotation.target.from) push(annotation.target.from.target);
      if ('target' in annotation.target.to) push(annotation.target.to.target);
      return targets;
    }
  }
}

export function geometryRequests(schedule: Pick<Schedule, 'annotations' | 'camera'>): GeometryRequest[] {
  const cameras = schedule.camera ?? [];
  const buckets = new Map<string, GeometryRequest[]>();
  const push = (request: GeometryRequest) => {
    const bucketKey = `${request.scene}\0${request.slide}\0${request.visit}\0${request.click}\0${request.key}`;
    const list = buckets.get(bucketKey) ?? [];
    list.push(request);
    buckets.set(bucketKey, list);
  };
  for (const annotation of schedule.annotations) {
    const allowRotated = annotation.effect !== 'highlight' && annotation.effect !== 'underline';
    const allowOffscreen = cameras.some(
      cam => cam.scene === annotation.scene && cam.visit === annotation.visit && cam.start_ms < annotation.end_ms && cam.end_ms > annotation.start_ms,
    );
    for (const target of annotationTargets(annotation)) {
      push({
        key: targetKey(target),
        target,
        scene: annotation.scene,
        slide: annotation.slide,
        visit: annotation.visit,
        click: annotation.click,
        start_ms: annotation.start_ms,
        end_ms: annotation.end_ms,
        annotations: [annotation.id],
        ...(allowOffscreen ? { allow_offscreen: true } : {}),
        ...(allowRotated ? { allow_rotated: true } : {}),
      });
    }
  }
  for (const cam of cameras) {
    push({
      key: targetKey(cam.target),
      target: cam.target,
      scene: cam.scene,
      slide: cam.slide,
      visit: cam.visit,
      click: cam.click,
      start_ms: cam.start_ms,
      end_ms: cam.end_ms,
      annotations: [cam.id],
      allow_offscreen: true,
      allow_rotated: true,
    });
  }
  const merged: GeometryRequest[] = [];
  for (const list of buckets.values()) {
    list.sort((a, b) => a.start_ms - b.start_ms || a.end_ms - b.end_ms);
    for (const item of list) {
      const current = merged.at(-1);
      if (
        current &&
        current.scene === item.scene &&
        current.slide === item.slide &&
        current.visit === item.visit &&
        current.click === item.click &&
        current.key === item.key &&
        item.start_ms <= current.end_ms
      ) {
        current.end_ms = Math.max(current.end_ms, item.end_ms);
        if (item.allow_offscreen) current.allow_offscreen = true;
        if (!item.allow_rotated) delete current.allow_rotated;
        for (const id of item.annotations) {
          if (!current.annotations.includes(id)) current.annotations.push(id);
        }
      } else {
        merged.push({ ...item, annotations: [...item.annotations] });
      }
    }
  }
  return merged.sort((a, b) => a.start_ms - b.start_ms || a.end_ms - b.end_ms || a.key.localeCompare(b.key));
}

export function findTargetGeometry(
  observations: readonly AnnotationGeometry[],
  annotation: Pick<ResolvedAnnotation, 'scene' | 'slide' | 'visit' | 'click' | 'start_ms' | 'end_ms'>,
  target: GeometryTarget,
): AnnotationGeometry | undefined {
  const key = targetKey(target);
  const matches = observations.filter(
    item =>
      item.key === key &&
      item.scene === annotation.scene &&
      item.slide === annotation.slide &&
      item.visit === annotation.visit &&
      item.click === annotation.click &&
      item.start_ms <= annotation.start_ms &&
      item.end_ms >= annotation.end_ms,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

const TEXT_MARKER_MAX_PAD_X_HEIGHT_RATIO = 0.07;

export function highlightPaint(
  annotation: Pick<ResolvedHighlightAnnotation, 'appearance' | 'start_ms' | 'end_ms'> & { target?: ResolvedAnnotationTarget },
  { content, fragments, viewport, target: geometryTarget }: Pick<AnnotationGeometry, 'content' | 'fragments' | 'viewport'> & { target?: GeometryTarget },
  options?: { allowOffscreen?: boolean },
): HighlightEffect {
  const padding = annotation.appearance.padding;
  const border = annotation.appearance.bottom_border;
  const blend = annotation.appearance.blend ?? 'source-over';
  const isTextTarget = (annotation.target?.type ?? geometryTarget?.type) === 'text';
  const painted = fragments.map((bounds): HighlightFragmentPaint => {
    const requestedPadXPx = padding.x * content.width;
    const fragmentHeightPx = bounds.height * content.height;
    const padXPx = isTextTarget
      ? Math.min(requestedPadXPx, Math.max(0, fragmentHeightPx * TEXT_MARKER_MAX_PAD_X_HEIGHT_RATIO))
      : requestedPadXPx;
    const padYPx = padding.y * content.height;
    const rawX = Math.floor(content.x + bounds.x * content.width - padXPx);
    const rawY = Math.floor(content.y + bounds.y * content.height - padYPx);
    const rawRight = Math.ceil(content.x + (bounds.x + bounds.width) * content.width + padXPx);
    const rawBottom = Math.ceil(content.y + (bounds.y + bounds.height) * content.height + padYPx);
    const x = options?.allowOffscreen ? rawX : Math.max(0, content.x, rawX);
    const y = options?.allowOffscreen ? rawY : Math.max(0, content.y, rawY);
    const right = options?.allowOffscreen ? rawRight : Math.min(viewport.width, content.x + content.width, rawRight);
    const bottom = options?.allowOffscreen ? rawBottom : Math.min(viewport.height, content.y + content.height, rawBottom);
    const borderHeight = border
      ? (options?.allowOffscreen
        ? Math.max(0, border.height * content.height)
        : Math.max(0, Math.min(border.height * content.height, content.y + content.height - bottom, viewport.height - bottom)))
      : 0;
    const bottom_border: AnnotationPaint | undefined = border ? {
      rectangle: {
        x,
        y: bottom,
        width: right - x,
        height: borderHeight,
      },
      color: border.color,
      opacity: border.opacity,
      blend: 'source-over',
    } : undefined;
    return {
      fill: { rectangle: { x, y, width: right - x, height: bottom - y }, color: annotation.appearance.color, opacity: annotation.appearance.opacity, blend },
      ...(bottom_border ? { bottom_border } : {}),
    };
  });
  return {
    effect: 'highlight',
    start_ms: annotation.start_ms,
    end_ms: annotation.end_ms,
    fragments: painted,
  };
}

export function underlinePaint(
  annotation: Pick<ResolvedUnderlineAnnotation, 'appearance' | 'motion' | 'start_ms' | 'end_ms'> & { target?: ResolvedAnnotationTarget },
  { content, fragments, viewport, target: geometryTarget }: Pick<AnnotationGeometry, 'content' | 'fragments' | 'viewport'> & { target?: GeometryTarget },
  options?: { allowOffscreen?: boolean },
): UnderlineEffect {
  const { appearance, motion } = annotation;
  const paddingX = appearance.padding_x ?? 0;
  const offset = appearance.offset ?? 0;
  const blend = appearance.blend ?? 'source-over';
  const style = appearance.style ?? 'solid';
  const isTextTarget = (annotation.target?.type ?? geometryTarget?.type) === 'text';
  const clipLeft = Math.max(0, content.x);
  const clipTop = Math.max(0, content.y);
  const clipRight = Math.min(viewport.width, content.x + content.width);
  const clipBottom = Math.min(viewport.height, content.y + content.height);
  const painted = fragments.map((bounds): UnderlineFragmentPaint => {
    const requestedPadXPx = paddingX * content.width;
    const fragmentHeightPx = bounds.height * content.height;
    const padXPx = isTextTarget
      ? Math.min(requestedPadXPx, Math.max(0, fragmentHeightPx * TEXT_MARKER_MAX_PAD_X_HEIGHT_RATIO))
      : requestedPadXPx;
    const rawLeft = content.x + bounds.x * content.width - padXPx;
    const rawRight = content.x + (bounds.x + bounds.width) * content.width + padXPx;
    const rawTop = content.y + (bounds.y + bounds.height + offset) * content.height;
    const rawBottom = rawTop + appearance.width * content.height;
    if (!options?.allowOffscreen && (rawRight <= clipLeft || rawLeft >= clipRight || rawBottom <= clipTop || rawTop >= clipBottom)) {
      return {
        rectangle: { x: clipLeft, y: clipTop, width: 0, height: 0 },
        color: appearance.color,
        opacity: appearance.opacity,
        blend,
        style,
      };
    }
    const x = options?.allowOffscreen ? Math.round(rawLeft) : Math.max(clipLeft, Math.round(rawLeft));
    const right = options?.allowOffscreen ? Math.max(x + 1, Math.round(rawRight)) : Math.min(clipRight, Math.max(x + 1, Math.round(rawRight)));
    const strokeHeight = Math.max(1, Math.round(appearance.width * content.height));
    const unclippedY = Math.round(rawTop);
    const y = options?.allowOffscreen ? unclippedY : Math.max(clipTop, unclippedY);
    const bottom = options?.allowOffscreen ? unclippedY + strokeHeight : Math.min(clipBottom, unclippedY + strokeHeight);
    return {
      rectangle: { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) },
      color: appearance.color,
      opacity: appearance.opacity,
      blend,
      style,
    };
  });
  return {
    effect: 'underline',
    start_ms: annotation.start_ms,
    end_ms: annotation.end_ms,
    in_ms: motion?.in_ms ?? 0,
    out_ms: motion?.out_ms ?? 0,
    fragments: painted,
  };
}

export function spotlightPaint(
  annotation: Pick<ResolvedSpotlightAnnotation, 'appearance' | 'motion' | 'start_ms' | 'end_ms'>,
  { content, fragments, viewport }: Pick<AnnotationGeometry, 'content' | 'fragments' | 'viewport'>,
): SpotlightEffect {
  const { appearance, motion } = annotation;
  const paddingX = appearance.padding?.x ?? 0;
  const paddingY = appearance.padding?.y ?? 0;
  const clipLeft = Math.max(0, content.x);
  const clipTop = Math.max(0, content.y);
  const clipRight = Math.min(viewport.width, content.x + content.width);
  const clipBottom = Math.min(viewport.height, content.y + content.height);
  const slide_bounds: Rectangle = {
    x: clipLeft,
    y: clipTop,
    width: Math.max(0, clipRight - clipLeft),
    height: Math.max(0, clipBottom - clipTop),
  };
  const softness_px = Math.max(0, Math.round((appearance.softness ?? 0) * content.height));
  const shape = appearance.shape ?? 'rounded-rect';
  const rawRadius = shape === 'rounded-rect'
    ? (('radius' in appearance ? appearance.radius : undefined) ?? DEFAULT_SPOTLIGHT_RADIUS) * content.height
    : 0;
  const apertures = fragments.map((bounds): SpotlightAperture => {
    const x = Math.floor(content.x + (bounds.x - paddingX) * content.width);
    const y = Math.floor(content.y + (bounds.y - paddingY) * content.height);
    const right = Math.ceil(content.x + (bounds.x + bounds.width + paddingX) * content.width);
    const bottom = Math.ceil(content.y + (bounds.y + bounds.height + paddingY) * content.height);
    const width = Math.max(0, right - x);
    const height = Math.max(0, bottom - y);
    if (shape === 'ellipse') {
      return { shape: 'ellipse', cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2 };
    }
    const radius = Math.max(0, Math.min(width / 2, height / 2, Math.round(rawRadius)));
    return { shape: 'rounded-rect', x, y, width, height, radius };
  });
  return {
    effect: 'spotlight',
    start_ms: annotation.start_ms,
    end_ms: annotation.end_ms,
    in_ms: motion?.in_ms ?? 0,
    out_ms: motion?.out_ms ?? 0,
    color: (appearance.color ?? DEFAULT_SPOTLIGHT_COLOR).toLowerCase(),
    opacity: appearance.opacity,
    softness_px,
    slide_bounds,
    apertures,
  };
}

export function cameraTargetSource(
  camera: Pick<ResolvedCamera, 'target' | 'fit' | 'scale' | 'max_scale' | 'padding'>,
  { content, fragments, viewport }: Pick<AnnotationGeometry, 'content' | 'fragments' | 'viewport'>,
  options?: { clampToSlide?: boolean },
): { slide_bounds: Rectangle; source: Rectangle } {
  const clipLeft = Math.max(0, content.x);
  const clipTop = Math.max(0, content.y);
  const clipRight = Math.min(viewport.width, content.x + content.width);
  const clipBottom = Math.min(viewport.height, content.y + content.height);
  const slide_bounds: Rectangle = {
    x: clipLeft,
    y: clipTop,
    width: Math.max(0, clipRight - clipLeft),
    height: Math.max(0, clipBottom - clipTop),
  };
  if (camera.target.type === 'slide' || fragments.length === 0) {
    return { slide_bounds, source: { ...slide_bounds } };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const fragment of fragments) {
    if (fragment.x < minX) minX = fragment.x;
    if (fragment.y < minY) minY = fragment.y;
    if (fragment.x + fragment.width > maxX) maxX = fragment.x + fragment.width;
    if (fragment.y + fragment.height > maxY) maxY = fragment.y + fragment.height;
  }
  const padX = camera.padding?.x ?? DEFAULT_CAMERA_PADDING;
  const padY = camera.padding?.y ?? DEFAULT_CAMERA_PADDING;
  const isOversized = !options?.clampToSlide && (minX < -0.001 || minY < -0.001 || maxX > 1.001 || maxY > 1.001);
  const rawW = (maxX - minX + 2 * padX) * slide_bounds.width;
  const rawH = (maxY - minY + 2 * padY) * slide_bounds.height;
  const paddedW = isOversized ? rawW : Math.min(slide_bounds.width, rawW);
  const paddedH = isOversized ? rawH : Math.min(slide_bounds.height, rawH);
  const fit = camera.fit ?? 'contain';
  const fitScale = paddedW > 0 && paddedH > 0
    ? (fit === 'cover'
      ? Math.max(slide_bounds.width / paddedW, slide_bounds.height / paddedH)
      : Math.min(slide_bounds.width / paddedW, slide_bounds.height / paddedH))
    : 1;
  const maxScale = camera.max_scale ?? DEFAULT_CAMERA_MAX_SCALE;
  const rawScale = camera.scale !== undefined
    ? Math.min(camera.max_scale ?? camera.scale, camera.scale)
    : Math.min(maxScale, fitScale);
  const floorScale = options?.clampToSlide || (!isOversized && camera.scale === undefined) ? 1 : 0;
  const target_scale = rawScale > floorScale ? rawScale : (floorScale > 0 ? floorScale : 1);
  const sw = slide_bounds.width / target_scale;
  const sh = slide_bounds.height / target_scale;
  const centerX = slide_bounds.x + ((minX + maxX) / 2) * slide_bounds.width;
  const centerY = slide_bounds.y + ((minY + maxY) / 2) * slide_bounds.height;
  const clamp = Boolean(options?.clampToSlide) || (!isOversized && target_scale >= 1);
  const sx = clamp
    ? Math.max(slide_bounds.x, Math.min(slide_bounds.x + slide_bounds.width - sw, centerX - sw / 2))
    : centerX - sw / 2;
  const sy = clamp
    ? Math.max(slide_bounds.y, Math.min(slide_bounds.y + slide_bounds.height - sh, centerY - sh / 2))
    : centerY - sh / 2;
  return { slide_bounds, source: { x: sx, y: sy, width: sw, height: sh } };
}

export function cameraPaint(
  camera: Pick<ResolvedCamera, 'target' | 'fit' | 'scale' | 'max_scale' | 'padding' | 'easing' | 'start_ms' | 'transition_ms' | 'end_ms'>,
  geometry: Pick<AnnotationGeometry, 'content' | 'fragments' | 'viewport'>,
  options?: { fromSource?: Rectangle; capturedInBrowser?: boolean; clampToSlide?: boolean },
): CameraEffect {
  const { slide_bounds, source: to_source } = cameraTargetSource(camera, geometry, { clampToSlide: options?.clampToSlide });
  const from_source = options?.fromSource ? { ...options.fromSource } : { ...slide_bounds };
  return {
    effect: 'camera',
    start_ms: camera.start_ms,
    transition_ms: camera.transition_ms,
    end_ms: camera.end_ms,
    easing: camera.easing ?? 'ease-in-out',
    slide_bounds,
    from_source,
    to_source,
    ...(options?.capturedInBrowser ? { captured_in_browser: true } : {}),
  };
}

export function cameraEffects(
  cameras: readonly ResolvedCamera[],
  observations: readonly AnnotationGeometry[],
  options?: { capturedInBrowser?: boolean; clampToSlide?: boolean },
): CameraEffect[] {
  const ordered = [...cameras].sort((a, b) => a.start_ms - b.start_ms || a.end_ms - b.end_ms);
  const prevByVisit = new Map<string, Rectangle>();
  const effects: CameraEffect[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const cam = ordered[i];
    const geometry = findTargetGeometry(observations, cam, cam.target);
    if (!geometry) continue;
    const visitKey = `${cam.scene}\0${cam.visit}`;
    const nextInVisit = ordered.slice(i + 1).find(other => other.scene === cam.scene && other.visit === cam.visit);
    const holdEnd = nextInVisit && nextInVisit.start_ms > cam.end_ms ? nextInVisit.start_ms : cam.end_ms;
    const effect = cameraPaint({ ...cam, end_ms: holdEnd }, geometry, {
      fromSource: prevByVisit.get(visitKey),
      capturedInBrowser: options?.capturedInBrowser,
      clampToSlide: options?.clampToSlide,
    });
    prevByVisit.set(visitKey, effect.to_source);
    effects.push(effect);
  }
  return effects;
}

export function cameraProgress(
  effect: Pick<CameraEffect, 'start_ms' | 'transition_ms' | 'end_ms' | 'easing'>,
  timeMs: number,
): number {
  if (timeMs < effect.start_ms || timeMs >= effect.end_ms) return 0;
  const raw = effect.transition_ms > 0 ? Math.max(0, Math.min(1, (timeMs - effect.start_ms) / effect.transition_ms)) : 1;
  if (effect.easing === 'linear') return raw;
  return raw * raw * (3 - 2 * raw);
}

export function isIdentityView(content: Rectangle, source: Rectangle): boolean {
  return (
    Math.abs(source.x - content.x) < 0.25 &&
    Math.abs(source.y - content.y) < 0.25 &&
    Math.abs(source.width - content.width) < 0.25 &&
    Math.abs(source.height - content.height) < 0.25
  );
}

export function evaluateViewTransform(effect: CameraEffect, timeMs: number): ViewTransform | undefined {
  if (timeMs < effect.start_ms || timeMs >= effect.end_ms) return undefined;
  const sb = effect.slide_bounds;
  if (!(sb.width > 0 && sb.height > 0)) return undefined;
  const progress = cameraProgress(effect, timeMs);
  const from = effect.from_source;
  const to = effect.to_source;
  const width = from.width + (to.width - from.width) * progress;
  const height = from.height + (to.height - from.height) * progress;
  if (!(width > 0 && height > 0)) return undefined;
  const source: Rectangle = {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
    width,
    height,
  };
  if (isIdentityView(sb, source)) return undefined;
  return {
    content: sb,
    source,
    scale: sb.width / source.width,
    progress,
    ...(effect.captured_in_browser ? { captured_in_browser: true } : {}),
  };
}

export function activeViewTransform(effects: readonly PaintableEffect[], timeMs: number): ViewTransform | undefined {
  for (const effect of effects) {
    if (effect.effect !== 'camera') continue;
    const view = evaluateViewTransform(effect, timeMs);
    if (view) return view;
  }
  return undefined;
}

export function forwardTransformRect(view: ViewTransform, rect: Rectangle): Rectangle {
  const { content: c, source: s, scale } = view;
  const left = Math.max(c.x, c.x + (rect.x - s.x) * scale);
  const top = Math.max(c.y, c.y + (rect.y - s.y) * scale);
  const right = Math.min(c.x + c.width, c.x + (rect.x + rect.width - s.x) * scale);
  const bottom = Math.min(c.y + c.height, c.y + (rect.y + rect.height - s.y) * scale);
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

export function inverseTransformPoint(view: ViewTransform, px: number, py: number): { x: number; y: number } {
  return {
    x: view.source.x + (px - view.content.x) / view.scale,
    y: view.source.y + (py - view.content.y) / view.scale,
  };
}

export function inverseTransformRect(view: ViewTransform, rect: Rectangle): Rectangle {
  return {
    x: view.source.x + (rect.x - view.content.x) / view.scale,
    y: view.source.y + (rect.y - view.content.y) / view.scale,
    width: rect.width / view.scale,
    height: rect.height / view.scale,
  };
}

function anchorPoint(fragments: readonly Rectangle[], anchor: LaserAnchor, sb: Rectangle): LaserPoint {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const f of fragments) {
    if (f.x < minX) minX = f.x;
    if (f.y < minY) minY = f.y;
    if (f.x + f.width > maxX) maxX = f.x + f.width;
    if (f.y + f.height > maxY) maxY = f.y + f.height;
  }
  const nx = anchor.includes('left') ? minX : anchor.includes('right') ? maxX : (minX + maxX) / 2;
  const ny = anchor.includes('top') ? minY : anchor.includes('bottom') ? maxY : (minY + maxY) / 2;
  return {
    x: sb.x + nx * sb.width,
    y: sb.y + ny * sb.height,
  };
}

function catmullRomPoint(p0: LaserPoint, p1: LaserPoint, p2: LaserPoint, p3: LaserPoint, t: number): LaserPoint {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

export function laserPaint(
  annotation: Pick<ResolvedLaserAnnotation, 'target' | 'appearance' | 'motion' | 'start_ms' | 'end_ms'>,
  slideGeometry: Pick<AnnotationGeometry, 'content' | 'viewport'>,
  resolveTarget: (target: ResolvedAnnotationTarget) => readonly Rectangle[] | undefined,
  options?: { allowOffscreen?: boolean },
): LaserEffect {
  const { appearance, motion } = annotation;
  const { content, viewport } = slideGeometry;
  const clipLeft = Math.max(0, content.x);
  const clipTop = Math.max(0, content.y);
  const clipRight = Math.min(viewport.width, content.x + content.width);
  const clipBottom = Math.min(viewport.height, content.y + content.height);
  const slide_bounds: Rectangle = {
    x: clipLeft,
    y: clipTop,
    width: Math.max(0, clipRight - clipLeft),
    height: Math.max(0, clipBottom - clipTop),
  };
  const waypoints: LaserWaypointResolved[] = annotation.target.points.map(point => {
    const dwell_ms = point.dwell_ms ?? 0;
    if ('target' in point) {
      const fragments = resolveTarget(point.target);
      if (!fragments || fragments.length === 0) {
        throw new Error(`Missing geometry for laser waypoint target ${targetKey(point.target)}`);
      }
      const pt = anchorPoint(fragments, point.anchor ?? 'center', slide_bounds);
      return { x: pt.x, y: pt.y, dwell_ms };
    }
    return {
      x: Math.max(slide_bounds.x, Math.min(slide_bounds.x + slide_bounds.width, slide_bounds.x + point.x * slide_bounds.width)),
      y: Math.max(slide_bounds.y, Math.min(slide_bounds.y + slide_bounds.height, slide_bounds.y + point.y * slide_bounds.height)),
      dwell_ms,
    };
  });
  const interpolation: LaserInterpolation = appearance?.interpolation ?? 'smooth';
  const rawSegments: { samples: LaserPoint[]; cumulative: number[]; length: number }[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const p1 = waypoints[i];
    const p2 = waypoints[i + 1];
    const samples: LaserPoint[] = [];
    if (interpolation === 'smooth' && waypoints.length >= 3) {
      const p0 = waypoints[Math.max(0, i - 1)];
      const p3 = waypoints[Math.min(waypoints.length - 1, i + 2)];
      const steps = 24;
      for (let s = 0; s <= steps; s++) {
        const pt = catmullRomPoint(p0, p1, p2, p3, s / steps);
        samples.push(options?.allowOffscreen
          ? pt
          : {
            x: Math.max(slide_bounds.x, Math.min(slide_bounds.x + slide_bounds.width, pt.x)),
            y: Math.max(slide_bounds.y, Math.min(slide_bounds.y + slide_bounds.height, pt.y)),
          });
      }
    } else {
      samples.push({ x: p1.x, y: p1.y }, { x: p2.x, y: p2.y });
    }
    const cumulative: number[] = [0];
    let length = 0;
    for (let s = 1; s < samples.length; s++) {
      length += Math.hypot(samples[s].x - samples[s - 1].x, samples[s].y - samples[s - 1].y);
      cumulative.push(length);
    }
    rawSegments.push({ samples, cumulative, length });
  }
  const total_length = rawSegments.reduce((sum, seg) => sum + seg.length, 0);
  const totalDwell = waypoints.reduce((sum, wp) => sum + wp.dwell_ms, 0);
  const durationMs = Math.max(0, annotation.end_ms - annotation.start_ms);
  const travelMs = Math.max(0, durationMs - totalDwell);
  const segments: LaserSegment[] = [];
  let cursor = annotation.start_ms;
  for (let i = 0; i < rawSegments.length; i++) {
    cursor += waypoints[i].dwell_ms;
    const segDur = total_length > 1e-6
      ? travelMs * (rawSegments[i].length / total_length)
      : rawSegments.length > 0 ? travelMs / rawSegments.length : 0;
    segments.push({
      start_ms: cursor,
      end_ms: cursor + segDur,
      ...rawSegments[i],
    });
    cursor += segDur;
  }
  const radius_px = Math.max(1, (appearance?.radius ?? DEFAULT_LASER_RADIUS) * slide_bounds.height);
  const glow_px = Math.max(0, (appearance?.glow ?? DEFAULT_LASER_GLOW) * slide_bounds.height);
  return {
    effect: 'laser',
    start_ms: annotation.start_ms,
    end_ms: annotation.end_ms,
    in_ms: motion?.in_ms ?? 0,
    out_ms: motion?.out_ms ?? 0,
    color: (appearance?.color ?? DEFAULT_LASER_COLOR).toLowerCase(),
    opacity: appearance?.opacity ?? DEFAULT_LASER_OPACITY,
    radius_px,
    glow_px,
    trail_ms: appearance?.trail_ms ?? DEFAULT_LASER_TRAIL_MS,
    interpolation,
    slide_bounds,
    waypoints,
    segments,
    total_length,
    ...(options?.allowOffscreen ? { allow_offscreen: true } : {}),
  };
}

export function laserVisible(effect: Pick<LaserEffect, 'slide_bounds' | 'waypoints' | 'radius_px'>): boolean {
  return effect.slide_bounds.width > 0 && effect.slide_bounds.height > 0 && effect.waypoints.length > 0 && effect.radius_px > 0;
}

export function laserFadeFraction(
  effect: Pick<LaserEffect, 'start_ms' | 'end_ms' | 'in_ms' | 'out_ms'>,
  timeMs: number,
): number {
  const fadeIn = effect.in_ms > 0 ? (timeMs - effect.start_ms) / effect.in_ms : 1;
  const fadeOut = effect.out_ms > 0 ? (effect.end_ms - timeMs) / effect.out_ms : 1;
  return Math.max(0, Math.min(1, fadeIn, fadeOut));
}

export function evaluateLaserPosition(effect: LaserEffect, timeMs: number): LaserPoint {
  if (effect.waypoints.length === 1 || effect.segments.length === 0) {
    return { x: effect.waypoints[0].x, y: effect.waypoints[0].y };
  }
  const clamped = Math.max(effect.start_ms, Math.min(effect.end_ms, timeMs));
  for (let i = 0; i < effect.segments.length; i++) {
    const seg = effect.segments[i];
    if (clamped <= seg.start_ms) {
      return { x: effect.waypoints[i].x, y: effect.waypoints[i].y };
    }
    if (clamped < seg.end_ms && seg.end_ms > seg.start_ms) {
      const frac = (clamped - seg.start_ms) / (seg.end_ms - seg.start_ms);
      if (seg.length <= 1e-6) return { x: seg.samples[0].x, y: seg.samples[0].y };
      const targetDist = frac * seg.length;
      let lo = 0;
      let hi = seg.cumulative.length - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (seg.cumulative[mid] <= targetDist) lo = mid;
        else hi = mid;
      }
      const d0 = seg.cumulative[lo];
      const d1 = seg.cumulative[hi];
      const alpha = d1 > d0 ? (targetDist - d0) / (d1 - d0) : 0;
      return {
        x: seg.samples[lo].x + (seg.samples[hi].x - seg.samples[lo].x) * alpha,
        y: seg.samples[lo].y + (seg.samples[hi].y - seg.samples[lo].y) * alpha,
      };
    }
  }
  const last = effect.waypoints[effect.waypoints.length - 1];
  return { x: last.x, y: last.y };
}

export function evaluateLaserTrail(effect: LaserEffect, timeMs: number): { x: number; y: number; weight: number }[] {
  if (effect.trail_ms <= 0 || effect.total_length <= 1e-6) return [];
  const startT = Math.max(effect.start_ms, timeMs - effect.trail_ms);
  const span = timeMs - startT;
  if (span <= 1e-3) return [];
  const steps = Math.min(28, Math.max(4, Math.ceil(span / 12)));
  const points: { x: number; y: number; weight: number }[] = [];
  for (let i = 0; i < steps; i++) {
    const w = (i + 1) / (steps + 1);
    const pt = evaluateLaserPosition(effect, startT + span * w);
    points.push({ x: pt.x, y: pt.y, weight: w });
  }
  return points;
}

export type TextMeasureFn = (font: string, text: string) => number;

export function stampFontCss(font: StampFont, sizePx: number): string {
  const px = Number(sizePx.toFixed(2));
  if (font === 'mono') return `700 ${px}px "SlideVideoMono"`;
  if (font === 'serif') return `italic 400 ${px}px "SlideVideoSerif"`;
  return `700 ${px}px "SlideVideoSans"`;
}

function wrapStampText(
  text: string,
  fontCss: string,
  maxTextWidth: number | undefined,
  overflow: 'error' | 'clip',
  measureText: TextMeasureFn,
): { lines: string[]; maxLineWidth: number; overflowError?: string; clipped: boolean } {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
  let overflowError: string | undefined;
  let clipped = false;
  if (maxTextWidth !== undefined && maxTextWidth <= 1) {
    if (overflow === 'error') {
      return { lines: paragraphs, maxLineWidth: 0, overflowError: 'Stamp max_width leaves no room for text after padding and symbol', clipped: false };
    }
    clipped = true;
  }
  for (const paragraph of paragraphs) {
    if (maxTextWidth === undefined || maxTextWidth <= 1) {
      lines.push(paragraph);
      continue;
    }
    const words = paragraph.trim().length > 0 ? paragraph.trim().split(/\s+/) : [''];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureText(fontCss, candidate) <= maxTextWidth + 0.5) {
        current = candidate;
      } else if (!current) {
        if (overflow === 'error' && !overflowError) {
          overflowError = `Stamp word ${JSON.stringify(word)} exceeds max_width`;
        } else {
          clipped = true;
        }
        lines.push(word);
      } else {
        lines.push(current);
        if (measureText(fontCss, word) > maxTextWidth + 0.5) {
          if (overflow === 'error' && !overflowError) {
            overflowError = `Stamp word ${JSON.stringify(word)} exceeds max_width`;
          } else {
            clipped = true;
          }
          lines.push(word);
          current = '';
        } else {
          current = word;
        }
      }
    }
    if (current || words.length === 1 && words[0] === '') lines.push(current);
  }
  let maxLineWidth = 0;
  for (const line of lines) {
    const w = measureText(fontCss, line);
    if (w > maxLineWidth) maxLineWidth = w;
  }
  return { lines, maxLineWidth, overflowError, clipped };
}

function rotatedBoxBounds(cx: number, cy: number, width: number, height: number, rotationRad: number): Rectangle {
  const hw = width / 2;
  const hh = height / 2;
  const c = Math.abs(Math.cos(rotationRad));
  const s = Math.abs(Math.sin(rotationRad));
  const bw = hw * c + hh * s;
  const bh = hw * s + hh * c;
  return { x: cx - bw, y: cy - bh, width: bw * 2, height: bh * 2 };
}

export function stampPaint(
  annotation: ResolvedStampAnnotation,
  geometry: Pick<AnnotationGeometry, 'viewport' | 'content' | 'fragments'>,
  measureText: TextMeasureFn,
  options?: { allowOffscreen?: boolean },
): StampEffect {
  const { content } = geometry;
  const app = annotation.appearance;
  const anchor = app.anchor ?? 'center';
  let anchorX: number;
  let anchorY: number;
  if (annotation.target.type === 'point') {
    anchorX = content.x + annotation.target.x * content.width;
    anchorY = content.y + annotation.target.y * content.height;
  } else {
    const pt = anchorPoint(geometry.fragments, anchor, content);
    anchorX = pt.x;
    anchorY = pt.y;
  }
  if (app.offset) {
    anchorX += app.offset.x * content.width;
    anchorY += app.offset.y * content.height;
  }
  const fontKey: StampFont = app.font ?? 'sans';
  const fontSizePx = Math.max(8, (app.size ?? 0.036) * content.height);
  const lineHeightPx = fontSizePx * 1.24;
  const fontCss = stampFontCss(fontKey, fontSizePx);
  const padX = (app.padding?.x ?? 0.018) * content.width;
  const padY = (app.padding?.y ?? 0.012) * content.height;
  const symbolSizePx = app.symbol ? fontSizePx * 0.96 : 0;
  const symbolGapPx = app.symbol && app.text ? fontSizePx * 0.42 : 0;
  const overflow = app.overflow ?? 'error';
  const maxBoxWidth = app.max_width !== undefined ? app.max_width * content.width : undefined;
  const maxTextWidth = maxBoxWidth !== undefined ? maxBoxWidth - 2 * padX - symbolSizePx - symbolGapPx : undefined;

  let lines: string[] = [];
  let textWidth = 0;
  let overflowError: string | undefined;
  let clipped = false;
  if (app.text !== undefined) {
    const wrapped = wrapStampText(app.text, fontCss, maxTextWidth, overflow, measureText);
    lines = wrapped.lines;
    textWidth = wrapped.maxLineWidth;
    overflowError = wrapped.overflowError;
    clipped = wrapped.clipped;
  }
  const innerWidth = symbolSizePx + symbolGapPx + textWidth;
  const innerHeight = Math.max(symbolSizePx, lines.length > 0 ? lines.length * lineHeightPx : 0);
  const width = maxBoxWidth !== undefined && overflow === 'clip'
    ? Math.max(2, Math.min(maxBoxWidth, innerWidth + 2 * padX))
    : Math.max(2, innerWidth + 2 * padX);
  const height = Math.max(2, innerHeight + 2 * padY);
  const motionType = annotation.motion?.type ?? 'none';
  const startScale = annotation.motion?.type === 'pop' ? (annotation.motion.start_scale ?? 1.35) : 1;
  const maxScale = motionType === 'pop' && (annotation.motion?.in_ms ?? 0) > 0 ? Math.max(1, startScale) : 1;
  const radiusPx = Math.min(width / 2, height / 2, (app.radius ?? 0.012) * content.height);
  const rotationRad = ((app.rotation_deg ?? 0) * Math.PI) / 180;
  const borderWidthPx = app.border ? Math.max(1, (app.border.width ?? 0.004) * content.height) : 0;
  const outer = rotatedBoxBounds(anchorX, anchorY, (width + borderWidthPx) * maxScale, (height + borderWidthPx) * maxScale, rotationRad);
  if (!overflowError && overflow === 'error' && !options?.allowOffscreen) {
    const tol = 1;
    if (
      outer.x < content.x - tol
      || outer.y < content.y - tol
      || outer.x + outer.width > content.x + content.width + tol
      || outer.y + outer.height > content.y + content.height + tol
    ) {
      overflowError = 'Stamp extends outside the slide-content rectangle; reduce size, padding, or max_width, adjust anchor/offset, or set appearance.overflow: clip';
    }
  }
  return {
    effect: 'stamp',
    start_ms: annotation.start_ms,
    end_ms: annotation.end_ms,
    motion_type: motionType,
    in_ms: annotation.motion?.in_ms ?? 0,
    out_ms: annotation.motion?.out_ms ?? 0,
    start_scale: startScale,
    anchor_x: anchorX,
    anchor_y: anchorY,
    width,
    height,
    padding_x: padX,
    padding_y: padY,
    radius_px: radiusPx,
    rotation_rad: rotationRad,
    color: app.color ?? '#ffffff',
    opacity: app.opacity ?? 1,
    ...(app.background ? { background: app.background } : {}),
    background_opacity: app.background ? (app.background_opacity ?? 0.95) : 0,
    ...(app.border ? { border: { color: app.border.color, opacity: app.border.opacity ?? 1, width_px: borderWidthPx } } : {}),
    font_css: fontCss,
    font_size_px: fontSizePx,
    line_height_px: lineHeightPx,
    lines,
    align: app.align ?? 'center',
    ...(app.symbol ? { symbol: app.symbol } : {}),
    symbol_size_px: symbolSizePx,
    symbol_gap_px: symbolGapPx,
    clip_content: clipped || overflow === 'clip',
    slide_bounds: content,
    ...(overflowError ? { overflow_error: overflowError } : {}),
    ...(options?.allowOffscreen ? { allow_offscreen: true } : {}),
  };
}

export function stampMotionState(
  effect: Pick<StampEffect, 'start_ms' | 'end_ms' | 'motion_type' | 'in_ms' | 'out_ms' | 'start_scale' | 'opacity'>,
  timeMs: number,
): { opacity: number; scale: number } {
  if (timeMs < effect.start_ms || timeMs >= effect.end_ms) return { opacity: 0, scale: 1 };
  if (effect.motion_type === 'none') return { opacity: effect.opacity, scale: 1 };
  const elapsed = timeMs - effect.start_ms;
  const remaining = effect.end_ms - timeMs;
  const fadeOut = effect.out_ms > 0 ? Math.max(0, Math.min(1, remaining / effect.out_ms)) : 1;
  if (effect.motion_type === 'fade') {
    const fadeIn = effect.in_ms > 0 ? Math.max(0, Math.min(1, elapsed / effect.in_ms)) : 1;
    return { opacity: effect.opacity * Math.min(fadeIn, fadeOut), scale: 1 };
  }
  // pop: ease-out cubic scale from start_scale to 1.0 over in_ms
  if (effect.in_ms > 0 && elapsed < effect.in_ms) {
    const raw = Math.max(0, Math.min(1, elapsed / effect.in_ms));
    const eased = 1 - (1 - raw) ** 3;
    const scale = effect.start_scale + (1 - effect.start_scale) * eased;
    const fadeIn = Math.min(1, raw * 1.4);
    return { opacity: effect.opacity * Math.min(fadeIn, fadeOut), scale };
  }
  return { opacity: effect.opacity * fadeOut, scale: 1 };
}

export function stampVisible(effect: StampEffect): boolean {
  const sb = effect.slide_bounds;
  if (sb.width <= 0 || sb.height <= 0 || effect.width < 2 || effect.height < 2) return false;
  if (effect.allow_offscreen) return true;
  const border = effect.border?.width_px ?? 0;
  const box = rotatedBoxBounds(effect.anchor_x, effect.anchor_y, effect.width + border, effect.height + border, effect.rotation_rad);
  const left = Math.max(sb.x, box.x);
  const top = Math.max(sb.y, box.y);
  const right = Math.min(sb.x + sb.width, box.x + box.width);
  const bottom = Math.min(sb.y + sb.height, box.y + box.height);
  return right - left >= 2 && bottom - top >= 2;
}

export function stampDirtyBounds(effect: StampEffect, timeMs: number): Rectangle | undefined {
  const { opacity, scale } = stampMotionState(effect, timeMs);
  if (opacity <= 1e-6 || !stampVisible(effect)) return undefined;
  const border = effect.border?.width_px ?? 0;
  const w = (effect.width + border) * scale + 4;
  const h = (effect.height + border) * scale + 4;
  const box = rotatedBoxBounds(effect.anchor_x, effect.anchor_y, w, h, effect.rotation_rad);
  if (effect.allow_offscreen) {
    const x = Math.floor(box.x);
    const y = Math.floor(box.y);
    return { x, y, width: Math.ceil(box.x + box.width) - x, height: Math.ceil(box.y + box.height) - y };
  }
  const sb = effect.slide_bounds;
  const x = Math.max(sb.x, Math.floor(box.x));
  const y = Math.max(sb.y, Math.floor(box.y));
  const right = Math.min(sb.x + sb.width, Math.ceil(box.x + box.width));
  const bottom = Math.min(sb.y + sb.height, Math.ceil(box.y + box.height));
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : undefined;
}

function addRoundedRectPath<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.max(0, Math.min(w / 2, h / 2, r));
  context.beginPath();
  if (rad <= 0) {
    context.rect(x, y, w, h);
    return;
  }
  context.moveTo(x + rad, y);
  context.lineTo(x + w - rad, y);
  context.arcTo(x + w, y, x + w, y + rad, rad);
  context.lineTo(x + w, y + h - rad);
  context.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  context.lineTo(x + rad, y + h);
  context.arcTo(x, y + h, x, y + h - rad, rad);
  context.lineTo(x, y + rad);
  context.arcTo(x, y, x + rad, y, rad);
  context.closePath();
}

function paintStampSymbol<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  symbol: StampSymbol,
  cx: number,
  cy: number,
  size: number,
  color: string,
  alpha: number,
) {
  const strokeW = Math.max(2, size * 0.16);
  context.save();
  context.globalAlpha = alpha;
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = strokeW;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  if (symbol === 'check') {
    context.beginPath();
    context.moveTo(cx - size * 0.36, cy + size * 0.02);
    context.lineTo(cx - size * 0.10, cy + size * 0.28);
    context.lineTo(cx + size * 0.38, cy - size * 0.28);
    context.stroke();
  } else if (symbol === 'cross') {
    const d = size * 0.30;
    context.beginPath();
    context.moveTo(cx - d, cy - d);
    context.lineTo(cx + d, cy + d);
    context.moveTo(cx + d, cy - d);
    context.lineTo(cx - d, cy + d);
    context.stroke();
  } else if (symbol === 'warning') {
    context.lineWidth = Math.max(1.8, size * 0.11);
    context.beginPath();
    context.moveTo(cx, cy - size * 0.40);
    context.lineTo(cx + size * 0.42, cy + size * 0.34);
    context.lineTo(cx - size * 0.42, cy + size * 0.34);
    context.closePath();
    context.stroke();
    context.beginPath();
    context.moveTo(cx, cy - size * 0.14);
    context.lineTo(cx, cy + size * 0.10);
    context.stroke();
    context.beginPath();
    context.ellipse(cx, cy + size * 0.23, size * 0.055, size * 0.055, 0, 0, Math.PI * 2);
    context.fill();
  } else if (symbol === 'star') {
    const outer = size * 0.44;
    const inner = size * 0.19;
    context.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.closePath();
    context.fill();
  } else if (symbol === 'info') {
    context.lineWidth = Math.max(1.8, size * 0.11);
    context.beginPath();
    context.ellipse(cx, cy, size * 0.40, size * 0.40, 0, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.ellipse(cx, cy - size * 0.19, size * 0.055, size * 0.055, 0, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.moveTo(cx, cy - size * 0.04);
    context.lineTo(cx, cy + size * 0.22);
    context.stroke();
  } else if (symbol === 'arrow-right') {
    context.beginPath();
    context.moveTo(cx - size * 0.36, cy);
    context.lineTo(cx + size * 0.34, cy);
    context.moveTo(cx + size * 0.08, cy - size * 0.26);
    context.lineTo(cx + size * 0.36, cy);
    context.lineTo(cx + size * 0.08, cy + size * 0.26);
    context.stroke();
  }
  context.restore();
}

export function paintStamp<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  effect: StampEffect,
  timeMs: number,
) {
  const { opacity, scale } = stampMotionState(effect, timeMs);
  if (opacity <= 1e-6 || !stampVisible(effect)) return;
  const sb = effect.slide_bounds;
  context.save();
  if (!effect.allow_offscreen) {
    context.beginPath();
    context.rect(sb.x, sb.y, sb.width, sb.height);
    context.clip();
  }
  context.globalCompositeOperation = 'source-over';
  context.translate(effect.anchor_x, effect.anchor_y);
  if (effect.rotation_rad !== 0) context.rotate(effect.rotation_rad);
  if (scale !== 1) context.scale(scale, scale);

  const halfW = effect.width / 2;
  const halfH = effect.height / 2;
  if (effect.background) {
    addRoundedRectPath(context, -halfW, -halfH, effect.width, effect.height, effect.radius_px);
    context.fillStyle = effect.background;
    context.globalAlpha = opacity * effect.background_opacity;
    context.fill();
  }
  if (effect.border) {
    addRoundedRectPath(context, -halfW, -halfH, effect.width, effect.height, effect.radius_px);
    context.strokeStyle = effect.border.color;
    context.lineWidth = effect.border.width_px;
    context.lineJoin = 'round';
    context.globalAlpha = opacity * effect.border.opacity;
    context.stroke();
  }
  if (effect.clip_content) {
    addRoundedRectPath(context, -halfW, -halfH, effect.width, effect.height, effect.radius_px);
    context.clip();
  }
  const innerLeft = -halfW + effect.padding_x;
  const innerWidth = Math.max(0, effect.width - 2 * effect.padding_x);
  if (effect.symbol) {
    const symCx = effect.lines.length > 0 ? innerLeft + effect.symbol_size_px / 2 : 0;
    paintStampSymbol(context, effect.symbol, symCx, 0, effect.symbol_size_px, effect.color, opacity);
  }
  if (effect.lines.length > 0) {
    const textAreaLeft = innerLeft + effect.symbol_size_px + effect.symbol_gap_px;
    const textAreaWidth = Math.max(0, innerWidth - effect.symbol_size_px - effect.symbol_gap_px);
    const totalTextHeight = effect.lines.length * effect.line_height_px;
    const firstLineY = -totalTextHeight / 2 + effect.line_height_px / 2;
    let textX: number;
    if (effect.align === 'left') textX = textAreaLeft;
    else if (effect.align === 'right') textX = textAreaLeft + textAreaWidth;
    else textX = textAreaLeft + textAreaWidth / 2;
    context.font = effect.font_css;
    context.fillStyle = effect.color;
    context.textAlign = effect.align;
    context.textBaseline = 'middle';
    context.globalAlpha = opacity;
    for (let i = 0; i < effect.lines.length; i++) {
      context.fillText(effect.lines[i], textX, firstLineY + i * effect.line_height_px);
    }
  }
  context.restore();
}

export function hasActiveStamp(effects: readonly PaintableEffect[], timeMs: number): boolean {
  return effects.some(effect => effect.effect === 'stamp' && stampMotionState(effect, timeMs).opacity > 1e-6 && stampVisible(effect));
}

export function paintStamps<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  effects: readonly PaintableEffect[],
  timeMs: number,
) {
  for (const effect of effects) {
    if (effect.effect === 'stamp') paintStamp(context, effect, timeMs);
  }
}

export function arrowPaint(
  annotation: Pick<ResolvedArrowAnnotation, 'target' | 'appearance' | 'motion' | 'start_ms' | 'end_ms'>,
  slideGeometry: Pick<AnnotationGeometry, 'content' | 'viewport'>,
  resolveTarget: (target: ResolvedAnnotationTarget) => readonly Rectangle[] | undefined,
  options?: { allowOffscreen?: boolean },
): ArrowEffect {
  const { appearance, motion } = annotation;
  const { content, viewport } = slideGeometry;
  const clipLeft = Math.max(0, content.x);
  const clipTop = Math.max(0, content.y);
  const clipRight = Math.min(viewport.width, content.x + content.width);
  const clipBottom = Math.min(viewport.height, content.y + content.height);
  const slide_bounds: Rectangle = {
    x: clipLeft,
    y: clipTop,
    width: Math.max(0, clipRight - clipLeft),
    height: Math.max(0, clipBottom - clipTop),
  };
  const resolveEndpoint = (endpoint: ResolvedArrowAnnotation['target']['from'], role: 'from' | 'to'): LaserPoint => {
    if ('target' in endpoint) {
      const fragments = resolveTarget(endpoint.target);
      if (!fragments || fragments.length === 0) {
        throw new Error(`Missing geometry for arrow ${role} target ${targetKey(endpoint.target)}`);
      }
      return anchorPoint(fragments, endpoint.anchor, slide_bounds);
    }
    return {
      x: Math.max(slide_bounds.x, Math.min(slide_bounds.x + slide_bounds.width, slide_bounds.x + endpoint.x * slide_bounds.width)),
      y: Math.max(slide_bounds.y, Math.min(slide_bounds.y + slide_bounds.height, slide_bounds.y + endpoint.y * slide_bounds.height)),
    };
  };
  const rawFrom = resolveEndpoint(annotation.target.from, 'from');
  const rawTo = resolveEndpoint(annotation.target.to, 'to');
  const dx = rawTo.x - rawFrom.x;
  const dy = rawTo.y - rawFrom.y;
  const rawLength = Math.hypot(dx, dy);
  const fromPadPx = (annotation.target.from.padding ?? 0) * slide_bounds.height;
  const toPadPx = (annotation.target.to.padding ?? 0) * slide_bounds.height;
  const width_px = Math.max(1, (appearance?.width ?? DEFAULT_ARROW_WIDTH) * slide_bounds.height);
  const head_size_px = Math.max(2, (appearance?.head_size ?? DEFAULT_ARROW_HEAD_SIZE) * slide_bounds.height);
  const base = {
    effect: 'arrow' as const,
    start_ms: annotation.start_ms,
    end_ms: annotation.end_ms,
    motion_type: motion ? motion.type : ('none' as const),
    in_ms: motion?.in_ms ?? 0,
    out_ms: motion?.out_ms ?? 0,
    color: (appearance?.color ?? DEFAULT_ARROW_COLOR).toLowerCase(),
    opacity: appearance?.opacity ?? DEFAULT_ARROW_OPACITY,
    width_px,
    style: appearance?.style ?? ('solid' as const),
    head: appearance?.head ?? ('filled' as const),
    head_size_px,
    slide_bounds,
    ...(options?.allowOffscreen ? { allow_offscreen: true } : {}),
  };
  if (rawLength <= 1e-6) {
    return {
      ...base,
      start_x: rawFrom.x,
      start_y: rawFrom.y,
      end_x: rawTo.x,
      end_y: rawTo.y,
      ux: 1,
      uy: 0,
      length_px: 0,
      degenerate_reason: 'arrow endpoints are coincident',
    };
  }
  const length_px = rawLength - fromPadPx - toPadPx;
  const ux = dx / rawLength;
  const uy = dy / rawLength;
  if (length_px <= 1) {
    return {
      ...base,
      start_x: rawFrom.x + ux * fromPadPx,
      start_y: rawFrom.y + uy * fromPadPx,
      end_x: rawTo.x - ux * toPadPx,
      end_y: rawTo.y - uy * toPadPx,
      ux,
      uy,
      length_px: 0,
      degenerate_reason: 'arrow endpoint padding collapses the arrow to zero length',
    };
  }
  return {
    ...base,
    start_x: rawFrom.x + ux * fromPadPx,
    start_y: rawFrom.y + uy * fromPadPx,
    end_x: rawTo.x - ux * toPadPx,
    end_y: rawTo.y - uy * toPadPx,
    ux,
    uy,
    length_px,
  };
}

export function arrowVisible(effect: Pick<ArrowEffect, 'slide_bounds' | 'length_px' | 'width_px' | 'degenerate_reason'>): boolean {
  return effect.slide_bounds.width > 0 && effect.slide_bounds.height > 0 && effect.length_px > 1 && effect.width_px > 0 && !effect.degenerate_reason;
}

export function arrowMotionState(
  effect: Pick<ArrowEffect, 'start_ms' | 'end_ms' | 'motion_type' | 'in_ms' | 'out_ms' | 'opacity'>,
  timeMs: number,
): { opacity: number; progress: number } {
  if (effect.motion_type === 'none') return { opacity: effect.opacity, progress: 1 };
  const inFrac = effect.in_ms > 0 ? Math.max(0, Math.min(1, (timeMs - effect.start_ms) / effect.in_ms)) : 1;
  const outFrac = effect.out_ms > 0 ? Math.max(0, Math.min(1, (effect.end_ms - timeMs) / effect.out_ms)) : 1;
  if (effect.motion_type === 'fade') {
    return { opacity: effect.opacity * Math.min(inFrac, outFrac), progress: 1 };
  }
  return { opacity: effect.opacity * outFrac, progress: inFrac };
}

export function arrowDirtyBounds(effect: ArrowEffect, timeMs: number): Rectangle | undefined {
  if (!arrowVisible(effect)) return undefined;
  const state = arrowMotionState(effect, timeMs);
  if (state.opacity <= 1e-6 || state.progress <= 1e-6) return undefined;
  const curLen = effect.length_px * state.progress;
  const tipX = effect.start_x + effect.ux * curLen;
  const tipY = effect.start_y + effect.uy * curLen;
  const margin = Math.max(effect.width_px, effect.head_size_px * 0.6) + 2;
  if (effect.allow_offscreen) {
    const x = Math.floor(Math.min(effect.start_x, tipX) - margin);
    const y = Math.floor(Math.min(effect.start_y, tipY) - margin);
    const right = Math.ceil(Math.max(effect.start_x, tipX) + margin);
    const bottom = Math.ceil(Math.max(effect.start_y, tipY) + margin);
    return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : undefined;
  }
  const sb = effect.slide_bounds;
  const x = Math.max(sb.x, Math.floor(Math.min(effect.start_x, tipX) - margin));
  const y = Math.max(sb.y, Math.floor(Math.min(effect.start_y, tipY) - margin));
  const right = Math.min(sb.x + sb.width, Math.ceil(Math.max(effect.start_x, tipX) + margin));
  const bottom = Math.min(sb.y + sb.height, Math.ceil(Math.max(effect.start_y, tipY) + margin));
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : undefined;
}

export function hasActiveArrow(effects: readonly PaintableEffect[], timeMs: number): boolean {
  return effects.some(effect => {
    if (effect.effect !== 'arrow' || !arrowVisible(effect)) return false;
    const state = arrowMotionState(effect, timeMs);
    return state.opacity > 1e-6 && state.progress > 1e-6;
  });
}

export function paintArrow<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  effect: ArrowEffect,
  timeMs: number,
) {
  if (!arrowVisible(effect)) return;
  const state = arrowMotionState(effect, timeMs);
  if (state.opacity <= 1e-6 || state.progress <= 1e-6) return;
  const curLen = effect.length_px * state.progress;
  if (curLen <= 0.5) return;
  const { start_x, start_y, ux, uy, width_px, head_size_px, slide_bounds: sb } = effect;
  const px = -uy;
  const py = ux;
  const tipX = start_x + ux * curLen;
  const tipY = start_y + uy * curLen;
  const effectiveHeadLen = Math.min(head_size_px, curLen);
  const headHalfW = effectiveHeadLen * 0.45;
  const baseX = tipX - ux * effectiveHeadLen;
  const baseY = tipY - uy * effectiveHeadLen;
  const shaftEnd = effect.head === 'filled'
    ? Math.max(0, curLen - effectiveHeadLen)
    : Math.max(0, curLen - width_px * 0.25);

  context.save();
  if (!effect.allow_offscreen) {
    context.beginPath();
    context.rect(sb.x, sb.y, sb.width, sb.height);
    context.clip();
  }
  context.globalCompositeOperation = 'source-over';
  context.globalAlpha = state.opacity;

  if (shaftEnd > 0.5) {
    context.strokeStyle = effect.color;
    context.lineWidth = width_px;
    context.lineCap = 'butt';
    context.lineJoin = 'round';
    context.beginPath();
    if (effect.style === 'solid') {
      context.moveTo(start_x, start_y);
      context.lineTo(start_x + ux * shaftEnd, start_y + uy * shaftEnd);
    } else {
      const dash = Math.max(6, Math.round(width_px * 3));
      const gap = Math.max(4, Math.round(width_px * 2));
      for (let pos = 0; pos < shaftEnd; pos += dash + gap) {
        const segEnd = Math.min(shaftEnd, pos + dash);
        if (segEnd > pos) {
          context.moveTo(start_x + ux * pos, start_y + uy * pos);
          context.lineTo(start_x + ux * segEnd, start_y + uy * segEnd);
        }
      }
    }
    context.stroke();
  }

  if (effect.head === 'filled') {
    context.fillStyle = effect.color;
    context.beginPath();
    context.moveTo(tipX, tipY);
    context.lineTo(baseX + px * headHalfW, baseY + py * headHalfW);
    context.lineTo(baseX - px * headHalfW, baseY - py * headHalfW);
    context.closePath();
    context.fill();
  } else {
    context.strokeStyle = effect.color;
    context.lineWidth = width_px;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    context.moveTo(baseX + px * headHalfW, baseY + py * headHalfW);
    context.lineTo(tipX, tipY);
    context.lineTo(baseX - px * headHalfW, baseY - py * headHalfW);
    context.stroke();
  }
  context.restore();
}

export function paintArrows<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  effects: readonly PaintableEffect[],
  timeMs: number,
) {
  for (const effect of effects) {
    if (effect.effect === 'arrow') paintArrow(context, effect, timeMs);
  }
}

export function laserDirtyBounds(effect: LaserEffect, timeMs: number): Rectangle | undefined {
  const fade = laserFadeFraction(effect, timeMs);
  if (fade <= 1e-6 || !laserVisible(effect)) return undefined;
  const reach = effect.radius_px + effect.glow_px + 2;
  const head = evaluateLaserPosition(effect, timeMs);
  let minX = head.x - reach;
  let minY = head.y - reach;
  let maxX = head.x + reach;
  let maxY = head.y + reach;
  for (const pt of evaluateLaserTrail(effect, timeMs)) {
    const r = (effect.radius_px + effect.glow_px * 0.5) * pt.weight + 2;
    if (pt.x - r < minX) minX = pt.x - r;
    if (pt.y - r < minY) minY = pt.y - r;
    if (pt.x + r > maxX) maxX = pt.x + r;
    if (pt.y + r > maxY) maxY = pt.y + r;
  }
  if (effect.allow_offscreen) {
    const x = Math.floor(minX);
    const y = Math.floor(minY);
    const right = Math.ceil(maxX);
    const bottom = Math.ceil(maxY);
    return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : undefined;
  }
  const sb = effect.slide_bounds;
  const x = Math.max(sb.x, Math.floor(minX));
  const y = Math.max(sb.y, Math.floor(minY));
  const right = Math.min(sb.x + sb.width, Math.ceil(maxX));
  const bottom = Math.min(sb.y + sb.height, Math.ceil(maxY));
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : undefined;
}

export function hasActiveLaser(effects: readonly PaintableEffect[], timeMs: number): boolean {
  return effects.some(effect => effect.effect === 'laser' && laserFadeFraction(effect, timeMs) > 1e-6 && laserVisible(effect));
}

export function paintLaser<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  effect: LaserEffect,
  timeMs: number,
) {
  const fade = laserFadeFraction(effect, timeMs);
  if (fade <= 1e-6 || !laserVisible(effect)) return;
  const alpha = effect.opacity * fade;
  const sb = effect.slide_bounds;
  context.save();
  if (!effect.allow_offscreen) {
    context.beginPath();
    context.rect(sb.x, sb.y, sb.width, sb.height);
    context.clip();
  }
  context.globalCompositeOperation = 'source-over';
  const trail = evaluateLaserTrail(effect, timeMs);
  context.fillStyle = effect.color;
  for (const pt of trail) {
    const r = Math.max(1, effect.radius_px * (0.35 + 0.65 * pt.weight));
    context.globalAlpha = alpha * 0.32 * pt.weight * pt.weight;
    context.beginPath();
    context.ellipse(pt.x, pt.y, r, r, 0, 0, Math.PI * 2);
    context.fill();
  }
  const head = evaluateLaserPosition(effect, timeMs);
  if (effect.glow_px > 0) {
    const rings = 6;
    for (let k = rings; k >= 1; k--) {
      const frac = k / rings;
      const r = effect.radius_px + effect.glow_px * frac;
      const ringAlpha = alpha * 0.14 * (1 - frac * 0.72) * (1 - frac * 0.72);
      context.globalAlpha = ringAlpha;
      context.beginPath();
      context.ellipse(head.x, head.y, r, r, 0, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.fillStyle = effect.color;
  context.globalAlpha = alpha;
  context.beginPath();
  context.ellipse(head.x, head.y, effect.radius_px, effect.radius_px, 0, 0, Math.PI * 2);
  context.fill();
  const coreRadius = Math.max(1, effect.radius_px * 0.45);
  context.fillStyle = '#ffffff';
  context.globalAlpha = alpha * 0.85;
  context.beginPath();
  context.ellipse(head.x, head.y, coreRadius, coreRadius, 0, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

export function paintLasers<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  effects: readonly PaintableEffect[],
  timeMs: number,
) {
  for (const effect of effects) {
    if (effect.effect === 'laser') paintLaser(context, effect, timeMs);
  }
}

export function laserDotSample(
  effect: LaserEffect,
  timeMs: number,
  px: number,
  py: number,
): { alpha: number; rgb: [number, number, number] } {
  const fade = laserFadeFraction(effect, timeMs);
  if (fade <= 1e-6 || !laserVisible(effect)) return { alpha: 0, rgb: [0, 0, 0] };
  const head = evaluateLaserPosition(effect, timeMs);
  const dist = Math.hypot(px - head.x, py - head.y);
  const alpha = effect.opacity * fade;
  const colorRgb = parseHexRgb(effect.color);
  const coreRadius = Math.max(1, effect.radius_px * 0.45);
  if (dist <= coreRadius) {
    const whiteAlpha = alpha * 0.85;
    // Composite color dot then white hot core over base
    const r = colorRgb[0] * (1 - whiteAlpha) + 255 * whiteAlpha;
    const g = colorRgb[1] * (1 - whiteAlpha) + 255 * whiteAlpha;
    const b = colorRgb[2] * (1 - whiteAlpha) + 255 * whiteAlpha;
    const combinedAlpha = 1 - (1 - alpha) * (1 - whiteAlpha);
    return {
      alpha: combinedAlpha,
      rgb: [r, g, b],
    };
  }
  if (dist <= effect.radius_px) {
    return { alpha, rgb: colorRgb };
  }
  return { alpha: 0, rgb: colorRgb };
}

export function annotationPaint(
  annotation:
    | (Pick<ResolvedHighlightAnnotation, 'effect' | 'appearance' | 'start_ms' | 'end_ms'> & { target?: ResolvedAnnotationTarget })
    | (Pick<ResolvedUnderlineAnnotation, 'effect' | 'appearance' | 'motion' | 'start_ms' | 'end_ms'> & { target?: ResolvedAnnotationTarget })
    | (Pick<ResolvedSpotlightAnnotation, 'effect' | 'appearance' | 'motion' | 'start_ms' | 'end_ms'> & { target?: ResolvedAnnotationTarget }),
  geometry: Pick<AnnotationGeometry, 'content' | 'fragments' | 'viewport'> & { target?: GeometryTarget },
  options?: { allowOffscreen?: boolean },
): PaintableEffect {
  switch (annotation.effect) {
    case 'highlight':
      return highlightPaint(annotation, geometry, options);
    case 'underline':
      return underlinePaint(annotation, geometry, options);
    case 'spotlight':
      return spotlightPaint(annotation, geometry);
  }
}

export function underlineFragmentsVisible(effect: Pick<UnderlineEffect, 'fragments'>): boolean {
  return effect.fragments.every(fragment => fragment.rectangle.width > 0 && fragment.rectangle.height > 0);
}

export function spotlightAperturesVisible(effect: Pick<SpotlightEffect, 'slide_bounds' | 'apertures'>): boolean {
  const { slide_bounds: sb, apertures } = effect;
  if (sb.width <= 0 || sb.height <= 0 || apertures.length === 0) return false;
  return apertures.every(ap => {
    if (ap.shape === 'rounded-rect') {
      return ap.width > 0 && ap.height > 0 &&
        Math.min(ap.x + ap.width, sb.x + sb.width) > Math.max(ap.x, sb.x) &&
        Math.min(ap.y + ap.height, sb.y + sb.height) > Math.max(ap.y, sb.y);
    }
    if (ap.rx <= 0 || ap.ry <= 0) return false;
    const px = Math.max(sb.x, Math.min(sb.x + sb.width, ap.cx));
    const py = Math.max(sb.y, Math.min(sb.y + sb.height, ap.cy));
    return ((px - ap.cx) / ap.rx) ** 2 + ((py - ap.cy) / ap.ry) ** 2 < 1;
  });
}

export function spotlightApertureBounds(aperture: SpotlightAperture): Rectangle {
  if (aperture.shape === 'rounded-rect') {
    return { x: aperture.x, y: aperture.y, width: aperture.width, height: aperture.height };
  }
  return { x: aperture.cx - aperture.rx, y: aperture.cy - aperture.ry, width: aperture.rx * 2, height: aperture.ry * 2 };
}

export function pointInExpandedAperture(aperture: SpotlightAperture, expandPx: number, px: number, py: number): boolean {
  if (aperture.shape === 'rounded-rect') {
    const ew = aperture.width + 2 * expandPx;
    const eh = aperture.height + 2 * expandPx;
    if (ew <= 0 || eh <= 0) return false;
    const ex = aperture.x - expandPx;
    const ey = aperture.y - expandPx;
    const er = Math.max(0, Math.min(ew / 2, eh / 2, aperture.radius + expandPx));
    const qx = Math.abs(px - (ex + ew / 2)) - (ew / 2 - er);
    const qy = Math.abs(py - (ey + eh / 2)) - (eh / 2 - er);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - er <= 0;
  }
  const erx = aperture.rx + expandPx;
  const ery = aperture.ry + expandPx;
  if (erx <= 0 || ery <= 0) return false;
  return ((px - aperture.cx) / erx) ** 2 + ((py - aperture.cy) / ery) ** 2 <= 1;
}

export function spotlightFadeFraction(
  effect: Pick<SpotlightEffect, 'start_ms' | 'end_ms' | 'in_ms' | 'out_ms'>,
  timeMs: number,
): number {
  const fadeIn = effect.in_ms > 0 ? (timeMs - effect.start_ms) / effect.in_ms : 1;
  const fadeOut = effect.out_ms > 0 ? (effect.end_ms - timeMs) / effect.out_ms : 1;
  return Math.max(0, Math.min(1, fadeIn, fadeOut));
}

function parseHexRgb(color: string): [number, number, number] {
  return [
    Number.parseInt(color.slice(1, 3), 16),
    Number.parseInt(color.slice(3, 5), 16),
    Number.parseInt(color.slice(5, 7), 16),
  ];
}

function formatHexRgb([r, g, b]: [number, number, number]): string {
  const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

type EvaluatedSpotlight = {
  effect: SpotlightEffect;
  dimOpacity: number;
  eraseScale: number;
  steps: { expandPx: number; stepAlpha: number }[];
};

type SpotlightCompositeState = {
  bounds: Rectangle;
  rgb: [number, number, number];
  color: string;
  backdropOpacity: number;
  items: EvaluatedSpotlight[];
};

function buildFeatherSteps(eraseScale: number, softnessPx: number): { expandPx: number; stepAlpha: number }[] {
  if (eraseScale <= 0) return [];
  const count = softnessPx > 0 ? Math.min(24, Math.max(4, Math.ceil(softnessPx / 2))) : 0;
  if (count === 0) return [{ expandPx: 0, stepAlpha: eraseScale }];
  const steps: { expandPx: number; stepAlpha: number }[] = [];
  let nextCumulativeErase = 0;
  for (let k = count; k >= 0; k--) {
    const t = k / (count + 1);
    const smooth = 1 - t * t * (3 - 2 * t);
    const cumulativeErase = eraseScale * smooth;
    const denom = 1 - nextCumulativeErase;
    const stepAlpha = denom > 1e-9 ? Math.max(0, Math.min(1, (cumulativeErase - nextCumulativeErase) / denom)) : 0;
    const expandPx = k === 0 ? 0 : (softnessPx * k) / count;
    if (stepAlpha > 0) steps.push({ expandPx, stepAlpha });
    nextCumulativeErase = cumulativeErase;
  }
  return steps;
}

function evaluateSpotlights(effects: readonly PaintableEffect[], timeMs: number): SpotlightCompositeState | undefined {
  const active: { effect: SpotlightEffect; dimOpacity: number; rgb: [number, number, number] }[] = [];
  let maxDim = 0;
  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  for (const effect of effects) {
    if (effect.effect !== 'spotlight') continue;
    const sb = effect.slide_bounds;
    if (sb.width <= 0 || sb.height <= 0) continue;
    const dimOpacity = effect.opacity * spotlightFadeFraction(effect, timeMs);
    if (dimOpacity <= 1e-6) continue;
    if (dimOpacity > maxDim) maxDim = dimOpacity;
    if (sb.x < minLeft) minLeft = sb.x;
    if (sb.y < minTop) minTop = sb.y;
    if (sb.x + sb.width > maxRight) maxRight = sb.x + sb.width;
    if (sb.y + sb.height > maxBottom) maxBottom = sb.y + sb.height;
    active.push({ effect, dimOpacity, rgb: parseHexRgb(effect.color) });
  }
  if (!active.length || maxDim <= 1e-6 || !(minLeft < maxRight && minTop < maxBottom)) return undefined;
  let weightSum = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  for (const item of active) {
    weightSum += item.dimOpacity;
    rSum += item.dimOpacity * item.rgb[0];
    gSum += item.dimOpacity * item.rgb[1];
    bSum += item.dimOpacity * item.rgb[2];
  }
  const rgb: [number, number, number] = [
    Math.round(rSum / weightSum),
    Math.round(gSum / weightSum),
    Math.round(bSum / weightSum),
  ];
  const items: EvaluatedSpotlight[] = active.map(({ effect, dimOpacity }) => {
    const eraseScale = Math.max(0, Math.min(1, dimOpacity / maxDim));
    return {
      effect,
      dimOpacity,
      eraseScale,
      steps: buildFeatherSteps(eraseScale, effect.softness_px),
    };
  });
  return {
    bounds: { x: minLeft, y: minTop, width: maxRight - minLeft, height: maxBottom - minTop },
    rgb,
    color: formatHexRgb(rgb),
    backdropOpacity: maxDim,
    items,
  };
}

export function hasActiveSpotlight(effects: readonly PaintableEffect[], timeMs: number): boolean {
  return evaluateSpotlights(effects, timeMs) !== undefined;
}

export function activeSpotlightBounds(effects: readonly PaintableEffect[], timeMs: number): Rectangle | undefined {
  const bounds = evaluateSpotlights(effects, timeMs)?.bounds;
  if (!bounds) return undefined;
  return activeViewTransform(effects, timeMs)?.source ?? bounds;
}

export function spotlightMaskSample(
  effects: readonly PaintableEffect[],
  timeMs: number,
  px: number,
  py: number,
): { alpha: number; rgb: [number, number, number] } {
  const state = evaluateSpotlights(effects, timeMs);
  if (!state) return { alpha: 0, rgb: [0, 0, 0] };
  const insideAnySlide = state.items.some(({ effect }) => {
    const sb = effect.slide_bounds;
    return px >= sb.x && px < sb.x + sb.width && py >= sb.y && py < sb.y + sb.height;
  });
  if (!insideAnySlide) return { alpha: 0, rgb: state.rgb };
  let survival = 1;
  for (const item of state.items) {
    const sb = item.effect.slide_bounds;
    if (px < sb.x || px >= sb.x + sb.width || py < sb.y || py >= sb.y + sb.height) continue;
    for (const step of item.steps) {
      if (item.effect.apertures.some(ap => pointInExpandedAperture(ap, step.expandPx, px, py))) {
        survival *= 1 - step.stepAlpha;
      }
    }
  }
  return { alpha: state.backdropOpacity * survival, rgb: state.rgb };
}

function addExpandedApertureSubpath<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  aperture: SpotlightAperture,
  expandPx: number,
) {
  if (aperture.shape === 'rounded-rect') {
    const ew = aperture.width + 2 * expandPx;
    const eh = aperture.height + 2 * expandPx;
    if (ew <= 0 || eh <= 0) return;
    const ex = aperture.x - expandPx;
    const ey = aperture.y - expandPx;
    const er = Math.max(0, Math.min(ew / 2, eh / 2, aperture.radius + expandPx));
    if (er <= 0) {
      context.moveTo(ex, ey);
      context.lineTo(ex + ew, ey);
      context.lineTo(ex + ew, ey + eh);
      context.lineTo(ex, ey + eh);
      context.closePath();
      return;
    }
    context.moveTo(ex + er, ey);
    context.lineTo(ex + ew - er, ey);
    context.arcTo(ex + ew, ey, ex + ew, ey + er, er);
    context.lineTo(ex + ew, ey + eh - er);
    context.arcTo(ex + ew, ey + eh, ex + ew - er, ey + eh, er);
    context.lineTo(ex + er, ey + eh);
    context.arcTo(ex, ey + eh, ex, ey + eh - er, er);
    context.lineTo(ex, ey + er);
    context.arcTo(ex, ey, ex + er, ey, er);
    context.closePath();
    return;
  }
  const erx = aperture.rx + expandPx;
  const ery = aperture.ry + expandPx;
  if (erx <= 0 || ery <= 0) return;
  context.moveTo(aperture.cx + erx, aperture.cy);
  context.ellipse(aperture.cx, aperture.cy, erx, ery, 0, 0, Math.PI * 2);
  context.closePath();
}

export function paintSpotlightMask<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  effects: readonly PaintableEffect[],
  timeMs: number,
): Rectangle | undefined {
  const state = evaluateSpotlights(effects, timeMs);
  if (!state) return undefined;
  const view = activeViewTransform(effects, timeMs);
  const maskBounds = view ? view.source : state.bounds;
  context.save();
  context.beginPath();
  if (view) {
    context.rect(view.source.x, view.source.y, view.source.width, view.source.height);
  } else {
    for (const { effect } of state.items) {
      const sb = effect.slide_bounds;
      context.rect(sb.x, sb.y, sb.width, sb.height);
    }
  }
  context.clip();
  context.fillStyle = state.color;
  context.globalAlpha = state.backdropOpacity;
  context.globalCompositeOperation = 'source-over';
  context.fillRect(maskBounds.x, maskBounds.y, maskBounds.width, maskBounds.height);
  context.fillStyle = '#000000';
  context.globalCompositeOperation = 'destination-out';
  for (const item of state.items) {
    if (!item.effect.apertures.length || !item.steps.length) continue;
    context.save();
    const sb = view ? view.source : item.effect.slide_bounds;
    context.beginPath();
    context.rect(sb.x, sb.y, sb.width, sb.height);
    context.clip();
    for (const step of item.steps) {
      context.globalAlpha = step.stepAlpha;
      context.beginPath();
      for (const aperture of item.effect.apertures) {
        addExpandedApertureSubpath(context, aperture, step.expandPx);
      }
      context.fill();
    }
    context.restore();
  }
  context.restore();
  return maskBounds;
}

export function underlineWipeFractions(
  effect: Pick<UnderlineEffect, 'start_ms' | 'end_ms' | 'in_ms' | 'out_ms'>,
  timeMs: number,
): { wipeStart: number; wipeEnd: number } {
  const wipeStart = effect.out_ms > 0 && timeMs > effect.end_ms - effect.out_ms
    ? Math.max(0, Math.min(1, 1 - (effect.end_ms - timeMs) / effect.out_ms))
    : 0;
  const wipeEnd = effect.in_ms > 0 && timeMs < effect.start_ms + effect.in_ms
    ? Math.max(0, Math.min(1, (timeMs - effect.start_ms) / effect.in_ms))
    : 1;
  return { wipeStart, wipeEnd };
}

export function underlineFragmentPrimitives(fragment: UnderlineFragmentPaint, spanLeft: number, spanRight: number): AnnotationPaint[] {
  const { rectangle, color, opacity, blend, style } = fragment;
  if (spanRight <= spanLeft || rectangle.height <= 0) return [];
  if (style === 'solid') {
    return [{ rectangle: { x: spanLeft, y: rectangle.y, width: spanRight - spanLeft, height: rectangle.height }, color, opacity, blend }];
  }
  const primitives: AnnotationPaint[] = [];
  const dash = Math.max(6, Math.round(rectangle.height * 3));
  const gap = Math.max(4, Math.round(rectangle.height * 2));
  const rightEdge = rectangle.x + rectangle.width;
  for (let pos = rectangle.x; pos < rightEdge; pos += dash + gap) {
    const left = Math.max(spanLeft, pos);
    const right = Math.min(spanRight, rightEdge, pos + dash);
    if (right > left) {
      primitives.push({ rectangle: { x: left, y: rectangle.y, width: right - left, height: rectangle.height }, color, opacity, blend });
    }
  }
  return primitives;
}

export function effectPrimitives(effects: readonly PaintableEffect[], timeMs: number): AnnotationPaint[] {
  const primitives: AnnotationPaint[] = [];
  for (const effect of effects) {
    switch (effect.effect) {
      case 'highlight':
        for (const fragment of effect.fragments) {
          if (fragment.fill.rectangle.width > 0 && fragment.fill.rectangle.height > 0) primitives.push(fragment.fill);
          if (fragment.bottom_border && fragment.bottom_border.rectangle.width > 0 && fragment.bottom_border.rectangle.height > 0) {
            primitives.push(fragment.bottom_border);
          }
        }
        break;
      case 'underline': {
        const totalWidth = effect.fragments.reduce((sum, fragment) => sum + Math.max(0, fragment.rectangle.width), 0);
        if (totalWidth <= 0) break;
        const { wipeStart, wipeEnd } = underlineWipeFractions(effect, timeMs);
        if (wipeEnd <= wipeStart) break;
        const globalStart = Math.round(totalWidth * wipeStart);
        const globalEnd = Math.round(totalWidth * wipeEnd);
        let cursor = 0;
        for (const fragment of effect.fragments) {
          const width = Math.max(0, fragment.rectangle.width);
          const localStart = Math.max(0, globalStart - cursor);
          const localEnd = Math.min(width, globalEnd - cursor);
          cursor += width;
          if (localEnd > localStart) {
            primitives.push(...underlineFragmentPrimitives(fragment, fragment.rectangle.x + localStart, fragment.rectangle.x + localEnd));
          }
        }
        break;
      }
      case 'spotlight':
      case 'camera':
      case 'laser':
      case 'stamp':
      case 'arrow':
        break;
    }
  }
  return primitives;
}

export function effectNeedsBaseFrames(effects: readonly PaintableEffect[], timeMs: number): boolean {
  const view = activeViewTransform(effects, timeMs);
  if (view !== undefined && !view.captured_in_browser) return true;
  return effectPrimitives(effects, timeMs).some(primitive => primitive.blend !== 'source-over');
}

export function groupEffectsByBlend(effects: readonly PaintableEffect[], timeMs: number): BlendGroup[] {
  const groups: BlendGroup[] = [];
  for (const primitive of effectPrimitives(effects, timeMs)) {
    const current = groups.at(-1);
    if (current?.blend === 'source-over' && primitive.blend === 'source-over') current.primitives.push(primitive);
    else groups.push({ blend: primitive.blend, primitives: [primitive] });
  }
  return groups;
}

export function effectDirtyBounds(
  effects: readonly PaintableEffect[],
  timeMs: number,
  extraRectangles: readonly Rectangle[],
  viewport: { width: number; height: number },
): Rectangle | undefined {
  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  const expand = (rect: Rectangle) => {
    if (rect.width <= 0 || rect.height <= 0) return;
    if (rect.x < minLeft) minLeft = rect.x;
    if (rect.y < minTop) minTop = rect.y;
    if (rect.x + rect.width > maxRight) maxRight = rect.x + rect.width;
    if (rect.y + rect.height > maxBottom) maxBottom = rect.y + rect.height;
  };
  const view = activeViewTransform(effects, timeMs);
  const expandSlideRect = (rect: Rectangle) => {
    expand(view ? forwardTransformRect(view, rect) : rect);
  };
  if (view && !view.captured_in_browser) expand(view.content);
  const spotlightBounds = activeSpotlightBounds(effects, timeMs);
  if (spotlightBounds) expandSlideRect(spotlightBounds);
  for (const primitive of effectPrimitives(effects, timeMs)) expandSlideRect(primitive.rectangle);
  for (const effect of effects) {
    if (effect.effect === 'laser') {
      const bounds = laserDirtyBounds(effect, timeMs);
      if (bounds) expandSlideRect(bounds);
    } else if (effect.effect === 'stamp') {
      const bounds = stampDirtyBounds(effect, timeMs);
      if (bounds) expandSlideRect(bounds);
    } else if (effect.effect === 'arrow') {
      const bounds = arrowDirtyBounds(effect, timeMs);
      if (bounds) expandSlideRect(bounds);
    }
  }
  for (const rect of extraRectangles) expand(rect);
  if (!(minLeft < maxRight && minTop < maxBottom)) return undefined;
  const x = Math.max(0, Math.floor(minLeft) - 1);
  const y = Math.max(0, Math.floor(minTop) - 1);
  const width = Math.min(viewport.width, Math.ceil(maxRight) + 1) - x;
  const height = Math.min(viewport.height, Math.ceil(maxBottom) + 1) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}

export function paintPrimitives<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  primitives: readonly AnnotationPaint[],
  options?: { backdrop?: boolean },
) {
  const backdrop = options?.backdrop ?? true;
  for (const paint of primitives) {
    const { x, y, width, height } = paint.rectangle;
    if (width <= 0 || height <= 0) continue;
    context.save();
    context.fillStyle = paint.color;
    context.globalAlpha = paint.opacity;
    context.globalCompositeOperation = backdrop ? paint.blend : 'source-over';
    context.fillRect(x, y, width, height);
    context.restore();
  }
}

export function paintEffects<FillStyle, StrokeStyle, CompositeOp>(
  context: EffectCanvas2D<FillStyle, StrokeStyle, CompositeOp>,
  effects: readonly PaintableEffect[],
  timeMs: number,
  options?: { backdrop?: boolean; spotlightScratch?: SpotlightScratch<FillStyle, StrokeStyle, CompositeOp> },
) {
  const backdrop = options?.backdrop ?? true;
  const spotlightBounds = activeSpotlightBounds(effects, timeMs);
  if (spotlightBounds) {
    const view = activeViewTransform(effects, timeMs);
    if (backdrop && options?.spotlightScratch) {
      const scratch = options.spotlightScratch;
      if (view) {
        const { content: c, source: s, scale } = view;
        scratch.context.clearRect(c.x, c.y, c.width, c.height);
        scratch.context.save();
        scratch.context.beginPath();
        scratch.context.rect(c.x, c.y, c.width, c.height);
        scratch.context.clip();
        scratch.context.translate(c.x, c.y);
        scratch.context.scale(scale, scale);
        scratch.context.translate(-s.x, -s.y);
        paintSpotlightMask(scratch.context, effects, timeMs);
        scratch.context.restore();
        context.save();
        context.translate(s.x, s.y);
        context.scale(1 / scale, 1 / scale);
        context.translate(-c.x, -c.y);
        context.globalAlpha = 1;
        context.globalCompositeOperation = 'source-over';
        scratch.drawTo(context, c);
        context.restore();
      } else {
        scratch.context.clearRect(spotlightBounds.x, spotlightBounds.y, spotlightBounds.width, spotlightBounds.height);
        paintSpotlightMask(scratch.context, effects, timeMs);
        context.save();
        context.globalAlpha = 1;
        context.globalCompositeOperation = 'source-over';
        scratch.drawTo(context, spotlightBounds);
        context.restore();
      }
    } else {
      paintSpotlightMask(context, effects, timeMs);
    }
  }
  paintPrimitives(context, effectPrimitives(effects, timeMs), { backdrop });
  paintArrows(context, effects, timeMs);
  paintStamps(context, effects, timeMs);
  paintLasers(context, effects, timeMs);
}

// Both browser players render measured scenes (flows, diagrams and decks)
// and viewport-relative scenes (cards and standalone media).
export function sceneEffectsAt(
  scene: string, ms: number, viewport: AnnotationGeometry['viewport'],
  annotations: readonly ResolvedAnnotation[], cameras: readonly ResolvedCamera[],
  measureText: TextMeasureFn, observations?: readonly AnnotationGeometry[],
): PaintableEffect[] {
  const effects: PaintableEffect[] = [];
  const base = { viewport, content: { x: 0, y: 0, width: viewport.width, height: viewport.height } };
  const sceneCameras = cameras.filter(camera => camera.scene === scene);
  if (observations) {
    effects.push(...cameraEffects(sceneCameras, observations));
  } else {
    const previous = new Map<string, Rectangle>();
    for (const camera of sceneCameras) {
      const fragments = camera.target.type === 'region' ? [camera.target] : [];
      const effect = cameraPaint(camera, { ...base, fragments }, { fromSource: previous.get(camera.visit), clampToSlide: true });
      previous.set(camera.visit, effect.to_source);
      if (ms >= camera.start_ms && ms < camera.end_ms) effects.push(effect);
    }
  }
  for (const annotation of annotations) {
    if (annotation.scene !== scene || ms < annotation.start_ms || ms >= annotation.end_ms) continue;
    const geometry = (target: GeometryTarget) => {
      if (observations) return findTargetGeometry(observations, annotation, target);
      if (target.type === 'slide') return { ...base, fragments: [] };
      if (target.type === 'region') return { ...base, fragments: [target] };
      return undefined;
    };
    switch (annotation.effect) {
      case 'highlight':
      case 'underline':
      case 'spotlight': {
        const record = geometry(annotation.target);
        if (!record) continue;
        const effect = annotationPaint(annotation, record);
        if (effect.effect === 'underline' && !underlineFragmentsVisible(effect)) continue;
        if (effect.effect === 'spotlight' && !spotlightAperturesVisible(effect)) continue;
        effects.push(effect);
        break;
      }
      case 'laser':
      case 'arrow': {
        // A remote frame can report the slide before its anchored targets.
        // Leave this effect pending until every required measurement is usable.
        const slide = geometry({ type: 'slide' });
        if (!slide) continue;
        const fragments = new Map<string, readonly Rectangle[]>();
        const targets = annotationTargets(annotation).filter(target => target.type !== 'slide');
        for (const target of targets) {
          const boxes = geometry(target)?.fragments;
          if (boxes?.length) fragments.set(targetKey(target), boxes);
        }
        if (fragments.size !== targets.length) continue;
        const resolve = (target: ResolvedAnnotationTarget) => fragments.get(targetKey(target));
        if (annotation.effect === 'laser') {
          const effect = laserPaint(annotation, slide, resolve);
          if (laserVisible(effect)) effects.push(effect);
        } else {
          const effect = arrowPaint(annotation, slide, resolve);
          if (arrowVisible(effect)) effects.push(effect);
        }
        break;
      }
      case 'stamp': {
        const record = geometry(annotation.target.type === 'point' ? { type: 'slide' } : annotation.target);
        if (!record) continue;
        const effect = stampPaint(annotation, record, measureText);
        if (!effect.overflow_error && stampVisible(effect)) effects.push(effect);
        break;
      }
    }
  }
  return effects;
}
