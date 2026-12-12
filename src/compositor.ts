import { spawn, type ChildProcess } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { createCanvas, ImageData, type Canvas, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import type { Rectangle, ResolvedBranding, ResolvedBrandingScene, Schedule, VideoOutput } from './contracts.js';
import type { AppliedAnnotation } from './annotations.js';
import { activeViewTransform, effectDirtyBounds, effectNeedsBaseFrames, hasActiveSpotlight, paintEffects } from './annotation-paint.js';
import { brandingAtTime, computeStageLayout, paintBrandingChrome, paintStageBackdrop, traceRoundedRect } from './branding-paint.js';
import { balancedSum, executionSignal, ffmpegFilterScriptFlags, hasStageDeadline } from './media.js';
import { executable } from './executables.js';
import { ProductionError, requireCondition } from './errors.js';
import { loadOverlayImage } from './overlay-assets.js';
import { ensureStampFonts, measureStampText } from './stamp-fonts.js';

export type FrameLayer = {
  image: Image | Canvas;
  rectangle: Rectangle;
  opacityAt?: (time: number) => number;
  opacity: number;
};

export type ActiveInterval = { start: number; end: number };

export type CompositorPlan =
  | { kind: 'none' }
  | {
      kind: 'sparse';
      intervals: ActiveInterval[];
      selectedFrames: number;
      activeFrames: number;
      betweenExpr: string;
      ptsExpr: string;
      readbackIntervals: ActiveInterval[];
      selectedReadbackFrames: number;
      readbackBetweenExpr?: string;
      canvasLayers: FrameLayer[];
    }
  | { kind: 'full'; activeFrames: number; selectedReadbackFrames: number; canvasLayers: FrameLayer[] };

export type WatermarkLayout = {
  text: string;
  font: string;
  textX: number;
  textY: number;
  maxTextWidth: number;
  rectangle: Rectangle;
};

function brandingSceneSignature(scene: ResolvedBrandingScene): string {
  return JSON.stringify([
    scene.visible,
    scene.mode,
    scene.position,
    scene.title ?? '',
    scene.subtitle ?? '',
    scene.scene_title ?? '',
    scene.accent,
    scene.background,
    scene.text,
    scene.font,
    scene.opacity,
    scene.frame_radius,
    scene.frame_padding,
  ]);
}

function hasFramedBrandingAt(branding: ResolvedBranding | undefined, scheduleTime: number): ResolvedBrandingScene | undefined {
  const active = brandingAtTime(branding, scheduleTime);
  return active && active.visible && active.mode === 'frame' ? active : undefined;
}

function renderBrandingChromeLayer(
  output: VideoOutput,
  scene: ResolvedBrandingScene,
  logo: Image | undefined,
): { image: Canvas; rectangle: Rectangle } | undefined {
  const full = createCanvas(output.width, output.height);
  const bounds = paintBrandingChrome(full.getContext('2d'), output, scene, logo, measureStampText);
  if (!bounds) return undefined;
  const tight = createCanvas(bounds.width, bounds.height);
  tight.getContext('2d').drawImage(full, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
  return { image: tight, rectangle: bounds };
}

export async function frameLayers(output: VideoOutput, schedule: Schedule, hashes?: Record<string, string>) {
  const layers: FrameLayer[] = [];
  const images = new Map<string, Image>();
  if (schedule.branding?.scenes.length) {
    const visibleScenes = schedule.branding.scenes.filter(scene => scene.visible && scene.end_ms > scene.start_ms);
    if (visibleScenes.length) {
      ensureStampFonts();
      const logo = schedule.branding.logo
        ? await loadOverlayImage({ id: 'branding.logo', src: schedule.branding.logo }, hashes?.[schedule.branding.logo])
        : undefined;
      const allVisible = visibleScenes.length === schedule.branding.scenes.length;
      const firstSig = brandingSceneSignature(visibleScenes[0]);
      const uniform = allVisible
        && visibleScenes[0].start_ms === 0
        && visibleScenes.at(-1)!.end_ms >= schedule.duration_ms - 1e-6
        && visibleScenes.every(scene => brandingSceneSignature(scene) === firstSig);
      if (uniform) {
        const renderedLayer = renderBrandingChromeLayer(output, visibleScenes[0], logo);
        if (renderedLayer) layers.push({ image: renderedLayer.image, rectangle: renderedLayer.rectangle, opacity: 1 });
      } else {
        const rendered = new Map<string, { image: Canvas; rectangle: Rectangle } | undefined>();
        for (const scene of visibleScenes) {
          const sig = brandingSceneSignature(scene);
          let renderedLayer = rendered.get(sig);
          if (!rendered.has(sig)) {
            renderedLayer = renderBrandingChromeLayer(output, scene, logo);
            rendered.set(sig, renderedLayer);
          }
          if (!renderedLayer) continue;
          const isLast = scene.end_ms >= schedule.duration_ms - 1e-6;
          layers.push({
            image: renderedLayer.image,
            rectangle: renderedLayer.rectangle,
            opacity: 1,
            opacityAt: (time: number) => (time >= scene.start_ms && (isLast ? true : time < scene.end_ms)) ? 1 : 0,
          });
        }
      }
    }
  }
  for (const overlay of schedule.overlays ?? []) {
    const image = images.get(overlay.src) ?? await loadOverlayImage(overlay, hashes?.[overlay.src]);
    images.set(overlay.src, image);
    const boxWidth = overlay.box.width * output.width;
    const boxHeight = overlay.box.height * output.height;
    const scale = Math.min(boxWidth / image.width, boxHeight / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    const rectangle = {
      x: overlay.box.x * output.width + (boxWidth - width) / 2,
      y: overlay.box.y * output.height + (boxHeight - height) / 2,
      width, height,
    };
    const first = overlay.visible[0];
    const constant = overlay.visible.length === 1 && first.start_ms === 0 &&
      first.end_ms === schedule.duration_ms && !first.fade_in_ms && !first.fade_out_ms && !overlay.hidden.length;
    const opacityAt = constant ? undefined : (time: number) => {
      if (overlay.hidden.some(interval => time >= interval.start_ms && time < interval.end_ms)) return 0;
      const interval = overlay.visible.find(interval => time >= interval.start_ms && time < interval.end_ms);
      if (!interval) return 0;
      return overlay.opacity * Math.min(1,
        interval.fade_in_ms ? (time - interval.start_ms) / interval.fade_in_ms : 1,
        interval.fade_out_ms ? (interval.end_ms - time) / interval.fade_out_ms : 1);
    };
    layers.push({ image, rectangle, opacity: overlay.opacity, opacityAt });
  }
  return layers;
}

export function watermarkLayout(output: VideoOutput): WatermarkLayout {
  ensureStampFonts();
  const text = 'slidevideo.dev';
  const fontSize = Math.max(1, Math.round(output.height * 0.0204));
  const font = `700 ${fontSize}px SlideVideoSans`;
  const measure = createCanvas(16, 16).getContext('2d');
  measure.font = font;
  const metrics = measure.measureText(text);
  const ascent = Math.ceil(metrics.actualBoundingBoxAscent || fontSize * 0.78);
  const descent = Math.ceil(metrics.actualBoundingBoxDescent || 0);
  const pad = Math.max(1, Math.min(4, Math.floor(Math.min(output.width, output.height) * 0.05)));
  const marginX = Math.max(
    1,
    Math.min(Math.max(1, Math.floor(output.width * 0.1)), Math.round(Math.min(output.width, output.height) * 0.0204)),
  );
  const marginY = Math.max(
    1,
    Math.min(Math.max(1, Math.floor(output.height * 0.1)), Math.round(Math.min(output.width, output.height) * 0.0185)),
  );
  const maxWidth = Math.max(1, output.width - marginX);
  const maxHeight = Math.max(1, output.height - marginY);
  const rawWidth = Math.min(Math.ceil(metrics.width) + pad * 2, maxWidth);
  const rawHeight = Math.min(ascent + descent + pad * 2, maxHeight);
  const width = rawWidth % 2 === 1 && rawWidth + 1 <= maxWidth ? rawWidth + 1 : rawWidth;
  const height = rawHeight % 2 === 1 && rawHeight + 1 <= maxHeight ? rawHeight + 1 : rawHeight;
  const rawX = Math.max(0, Math.min(output.width - width, output.width - marginX - width + pad));
  const rawY = Math.max(0, Math.min(output.height - height, output.height - marginY - height + pad + descent));
  const x = rawX % 2 === 1 && rawX > 0 ? rawX - 1 : rawX;
  const y = rawY % 2 === 1 && rawY > 0 ? rawY - 1 : rawY;
  const textX = Math.max(1, width - pad);
  const textY = Math.max(1, height - pad - descent);
  const maxTextWidth = Math.max(1, width - Math.min(pad * 2, width - 1));
  return { text, font, textX, textY, maxTextWidth, rectangle: { x, y, width, height } };
}

export function renderWatermarkCanvas(output: VideoOutput, fillStyle = 'rgba(255, 255, 255, 0.28)') {
  const layout = watermarkLayout(output);
  const canvas = createCanvas(layout.rectangle.width, layout.rectangle.height);
  const context = canvas.getContext('2d');
  context.font = layout.font;
  context.textAlign = 'right';
  context.textBaseline = 'alphabetic';
  context.fillStyle = fillStyle;
  context.fillText(layout.text, layout.textX, layout.textY, layout.maxTextWidth);
  return { canvas, layout };
}

export async function writeWatermarkMask(file: string, output: VideoOutput): Promise<Rectangle> {
  const { canvas, layout } = renderWatermarkCanvas(output);
  await writeFile(file, canvas.toBuffer('image/png'));
  return layout.rectangle;
}

export function watermarkFilters(inputStream: string, maskInput: number, outputStream: string, rectangle: Rectangle): string[] {
  const { x, y, width, height } = rectangle;
  return [
    `[${inputStream}]split[wm_bg][wm_probe]`,
    `[wm_probe]crop=${width}:${height}:${x}:${y},format=gray,scale=1:1:flags=area,format=rgb24,lutrgb=r='if(gte(val,116),20,236)':g='if(gte(val,116),28,242)':b='if(gte(val,116),36,248)',scale=${width}:${height}:flags=neighbor[wm_ink]`,
    `[${maskInput}:v]alphaextract[wm_alpha]`,
    '[wm_ink][wm_alpha]alphamerge[wm_patch]',
    `[wm_bg][wm_patch]overlay=x=${x}:y=${y}:eof_action=repeat,format=yuv420p[${outputStream}]`,
  ];
}

function paintFrameLayers(context: SKRSContext2D, layers: FrameLayer[], time: number) {
  for (const layer of layers) {
    const opacity = layer.opacityAt?.(time) ?? layer.opacity;
    if (!opacity) continue;
    const { x, y, width, height } = layer.rectangle;
    context.globalAlpha = opacity;
    context.drawImage(layer.image, x, y, width, height);
  }
  context.globalAlpha = 1;
}

export async function writeStaticFrameLayers(file: string, output: VideoOutput, layers: FrameLayer[]) {
  const canvas = createCanvas(output.width, output.height);
  paintFrameLayers(canvas.getContext('2d'), layers, 0);
  await writeFile(file, canvas.toBuffer('image/png'));
}

export function visibleFrameLayerBounds(layers: FrameLayer[], frame: number, fps: number, audioOrigin: number, extraRectangle?: Rectangle) {
  const time = Math.max(0, frame * 1000 / fps - audioOrigin);
  const bounds = layers.filter(layer => (layer.opacityAt?.(time) ?? layer.opacity) > 0).map(layer => layer.rectangle);
  if (extraRectangle) bounds.push(extraRectangle);
  return bounds;
}

function completion(child: ChildProcess, operation: string) {
  let diagnostic = '';
  child.stderr?.on('data', data => { diagnostic = (diagnostic + data.toString()).slice(-4000); });
  const done = new Promise<void>((resolve, reject) => {
    child.once('error', error => reject(new ProductionError('ANNOTATION_COMPOSITOR', `${operation}: ${error.message}`, 7)));
    child.once('close', code => code === 0 ? resolve() : reject(new ProductionError('ANNOTATION_COMPOSITOR', `${operation} exited ${code}: ${diagnostic}`, 7)));
  });
  void done.catch(() => {});
  return done;
}

export function splitFrameLayers(layers: FrameLayer[]) {
  let lastDynamic = -1;
  for (let index = 0; index < layers.length; index++) {
    if (layers[index].opacityAt !== undefined) lastDynamic = index;
  }
  return {
    canvasLayers: layers.slice(0, lastDynamic + 1),
    staticTopLayers: layers.slice(lastDynamic + 1),
  };
}

function mergeIntervals(raw: readonly ActiveInterval[]): ActiveInterval[] {
  const merged: ActiveInterval[] = [];
  for (const interval of raw) {
    const previous = merged.at(-1);
    if (previous && interval.start - previous.end <= 4) previous.end = interval.end;
    else merged.push({ ...interval });
  }
  return merged;
}

function frameBetweenExpression(intervals: readonly ActiveInterval[]): string {
  return balancedSum(
    intervals.map(({ start, end }) => start === end - 1 ? `eq(n,${start})` : `between(n,${start},${end - 1})`),
  );
}

function timeBetweenExpression(intervals: readonly ActiveInterval[], fps: number): string {
  return balancedSum(
    intervals.map(({ start, end }) => `between(t,${start - 0.5}/${fps},${end - 0.5}/${fps})`),
  );
}

function ptsExpression(intervals: readonly ActiveInterval[], fps: number): string {
  const terms = [`N+${intervals[0].start}`];
  let cumulative = intervals[0].end - intervals[0].start;
  for (let index = 1; index < intervals.length; index++) {
    const gap = intervals[index].start - intervals[index - 1].end;
    terms.push(`${gap}*gte(N,${cumulative})`);
    cumulative += intervals[index].end - intervals[index].start;
  }
  return `(${balancedSum(terms)})/(${fps}*TB)`;
}

export function planCompositor(
  frameCount: number,
  fps: number,
  audioOrigin: number,
  applications: AppliedAnnotation[],
  canvasLayers: FrameLayer[],
  branding?: ResolvedBranding,
): CompositorPlan {
  const hasFramed = Boolean(branding?.scenes.some(scene => scene.visible && scene.mode === 'frame'));
  if (frameCount <= 0 || (!applications.length && !canvasLayers.length && !hasFramed)) return { kind: 'none' };
  const rawActive: ActiveInterval[] = [];
  const rawReadback: ActiveInterval[] = [];
  let activeFrames = 0;
  let openActiveStart = -1;
  let openReadbackStart = -1;
  for (let frame = 0; frame < frameCount; frame++) {
    const outputTime = frame * 1000 / fps;
    const scheduleTime = Math.max(0, outputTime - audioOrigin);
    const activeEffects = applications.filter(item => frame >= item.first_frame && frame < item.end_frame);
    const hasLayer = canvasLayers.some(layer => (layer.opacityAt ? layer.opacityAt(scheduleTime) : layer.opacity) > 0);
    const framed = Boolean(hasFramed && hasFramedBrandingAt(branding, scheduleTime));
    const active = activeEffects.length > 0 || hasLayer || framed;
    const needsBase = framed || (activeEffects.length > 0 && effectNeedsBaseFrames(activeEffects, outputTime));
    if (active) {
      activeFrames++;
      if (openActiveStart < 0) openActiveStart = frame;
    } else if (openActiveStart >= 0) {
      rawActive.push({ start: openActiveStart, end: frame });
      openActiveStart = -1;
    }
    if (needsBase) {
      if (openReadbackStart < 0) openReadbackStart = frame;
    } else if (openReadbackStart >= 0) {
      rawReadback.push({ start: openReadbackStart, end: frame });
      openReadbackStart = -1;
    }
  }
  if (openActiveStart >= 0) rawActive.push({ start: openActiveStart, end: frameCount });
  if (openReadbackStart >= 0) rawReadback.push({ start: openReadbackStart, end: frameCount });
  if (activeFrames === 0) return { kind: 'none' };
  const intervals = mergeIntervals(rawActive);
  const selectedFrames = intervals.reduce((sum, item) => sum + (item.end - item.start), 0);
  const readbackIntervals = mergeIntervals(rawReadback);
  const selectedReadbackFrames = readbackIntervals.reduce((sum, item) => sum + (item.end - item.start), 0);
  if (selectedReadbackFrames >= frameCount * 0.65) {
    return { kind: 'full', activeFrames, selectedReadbackFrames, canvasLayers };
  }
  return {
    kind: 'sparse',
    intervals,
    selectedFrames,
    activeFrames,
    betweenExpr: timeBetweenExpression(intervals, fps),
    ptsExpr: ptsExpression(intervals, fps),
    readbackIntervals,
    selectedReadbackFrames,
    ...(readbackIntervals.length ? { readbackBetweenExpr: frameBetweenExpression(readbackIntervals) } : {}),
    canvasLayers,
  };
}

function clearBufferRect(target: Buffer, frameWidth: number, { x, y, width, height }: Rectangle) {
  if (x === 0 && width === frameWidth) {
    target.fill(0, y * frameWidth * 4, (y + height) * frameWidth * 4);
    return;
  }
  for (let row = 0; row < height; row++) {
    const start = ((y + row) * frameWidth + x) * 4;
    target.fill(0, start, start + width * 4);
  }
}

function copyPatchToBuffer(patch: Uint8ClampedArray, target: Buffer, frameWidth: number, { x, y, width, height }: Rectangle) {
  const patchBuffer = Buffer.from(patch.buffer, patch.byteOffset, patch.byteLength);
  if (x === 0 && width === frameWidth) {
    patchBuffer.copy(target, y * frameWidth * 4, 0, height * frameWidth * 4);
    return;
  }
  for (let row = 0; row < height; row++) {
    patchBuffer.copy(target, ((y + row) * frameWidth + x) * 4, row * width * 4, (row + 1) * width * 4);
  }
}

function createFrameReader(stream: Readable, frameBytes: number, decoded: Promise<void>) {
  const iterator = stream[Symbol.asyncIterator]();
  let leftover: Buffer = Buffer.alloc(0);
  let offset = 0;
  let readCount = 0;
  return {
    async readFrame(target: Buffer) {
      let filled = 0;
      while (filled < frameBytes) {
        if (offset < leftover.length) {
          const count = Math.min(frameBytes - filled, leftover.length - offset);
          leftover.copy(target, filled, offset, offset + count);
          offset += count;
          filled += count;
          continue;
        }
        const next = await iterator.next();
        if (next.done) {
          await decoded;
          requireCondition(false, 'ANNOTATION_FRAMES', `Compositor received ${readCount} complete base frames before EOF`, 7);
        }
        leftover = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value);
        offset = 0;
      }
      readCount++;
    },
    async verifyEnd(expectedFrames: number) {
      const next = offset < leftover.length ? { done: false } : await iterator.next();
      await decoded;
      requireCondition(
        offset === leftover.length && Boolean(next.done) && readCount === expectedFrames,
        'ANNOTATION_FRAMES',
        `Compositor received ${readCount} complete base frames, expected ${expectedFrames}`,
        7,
      );
    },
  };
}

export async function compositeFrames(
  source: string,
  baseFilter: string,
  encoderArgs: string[],
  output: VideoOutput,
  applications: AppliedAnnotation[],
  plan: Exclude<CompositorPlan, { kind: 'none' }>,
  frameCount: number,
  audioOrigin: number,
  stagingDirectory: string,
  branding?: ResolvedBranding,
) {
  const signal = executionSignal();
  signal?.throwIfAborted();
  if (applications.some(app => app.effect === 'stamp')) ensureStampFonts();
  const bytes = output.width * output.height * 4;
  const slots = [Buffer.alloc(bytes), Buffer.alloc(bytes)];
  const slotOpaque = [false, false];
  const slotDirty: [Rectangle | undefined, Rectangle | undefined] = [undefined, undefined];
  const ffmpeg = executable('ffmpeg');
  const expectedDecodedFrames = plan.kind === 'sparse' ? plan.selectedReadbackFrames : frameCount;
  const slotImages = expectedDecodedFrames > 0
    ? slots.map(buffer => new ImageData(new Uint8ClampedArray(buffer.buffer, buffer.byteOffset, buffer.byteLength), output.width, output.height))
    : undefined;
  let decoder: ChildProcess | undefined;
  let decoded = Promise.resolve();
  if (expectedDecodedFrames > 0) {
    const decoderFilter = plan.kind === 'sparse' ? `${baseFilter},select='${plan.readbackBetweenExpr}'` : baseFilter;
    const decoderScript = join(stagingDirectory, 'decoder-filter.txt');
    await writeFile(decoderScript, decoderFilter);
    const filterFlags = await ffmpegFilterScriptFlags(ffmpeg);
    decoder = spawn(ffmpeg, ['-v', 'error', '-xerror', '-i', source, filterFlags.video, decoderScript, '-frames:v', String(expectedDecodedFrames), '-pix_fmt', 'rgba', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL', windowsHide: true });
    decoded = completion(decoder, 'Composite frame decoding');
  }
  const frameReader = decoder?.stdout ? createFrameReader(decoder.stdout, bytes, decoded) : undefined;
  const encoder = spawn(ffmpeg, encoderArgs, { stdio: ['pipe', 'ignore', 'pipe'], signal, killSignal: 'SIGKILL', windowsHide: true });
  encoder.stdin.on('error', () => {});
  const encoded = completion(encoder, 'Composite frame encoding');
  const writeToEncoder = (buffer: Buffer) => new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => { cleanup(); reject(error); };
    const onDrain = () => { cleanup(); resolve(); };
    const onClose = () => { cleanup(); reject(new ProductionError('ANNOTATION_COMPOSITOR', 'Composite frame encoder closed its input early', 7)); };
    const onAbort = () => { cleanup(); reject(signal?.reason ?? new ProductionError('INTERRUPTED', 'Compositor aborted', 7)); };
    const cleanup = () => {
      encoder.stdin.off('error', onError);
      encoder.stdin.off('drain', onDrain);
      encoder.stdin.off('close', onClose);
      signal?.removeEventListener('abort', onAbort);
    };
    if (encoder.stdin.destroyed || !encoder.stdin.writable) {
      reject(new ProductionError('ANNOTATION_COMPOSITOR', 'Composite frame encoder input is not writable', 7));
      return;
    }
    if (encoder.stdin.write(buffer)) {
      resolve();
      return;
    }
    encoder.stdin.once('error', onError);
    encoder.stdin.once('drain', onDrain);
    encoder.stdin.once('close', onClose);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
  let readbackContext: SKRSContext2D | undefined;
  let sourceCanvas: Canvas | undefined;
  let sourceContext: SKRSContext2D | undefined;
  let overlayContext: SKRSContext2D | undefined;
  let overlayCanvasDirty: Rectangle | undefined;
  let maskCanvas: Canvas | undefined;
  let maskContext: SKRSContext2D | undefined;
  const ensureReadbackContext = () => readbackContext ??= createCanvas(output.width, output.height).getContext('2d', { alpha: false });
  const ensureSourceCanvas = () => {
    sourceCanvas ??= createCanvas(output.width, output.height);
    sourceContext ??= sourceCanvas.getContext('2d', { alpha: false });
    return { canvas: sourceCanvas, context: sourceContext };
  };
  const ensureOverlayContext = () => overlayContext ??= createCanvas(output.width, output.height).getContext('2d');
  const ensureSpotlightScratch = () => {
    maskCanvas ??= createCanvas(output.width, output.height);
    maskContext ??= maskCanvas.getContext('2d');
    return {
      context: maskContext,
      drawTo: (target: SKRSContext2D, { x, y, width, height }: Rectangle) => {
        target.drawImage(maskCanvas!, x, y, width, height, x, y, width, height);
      },
    };
  };
  let emittedCount = 0;
  let paintedFrames = 0;
  let intervalIndex = 0;
  let frameInInterval = plan.kind === 'sparse' ? plan.intervals[0].start : 0;
  let readbackIndex = 0;
  const totalEmittedFrames = plan.kind === 'sparse' ? plan.selectedFrames : frameCount;
  const nextFrameIndex = () => {
    if (plan.kind === 'full') return emittedCount++;
    const current = frameInInterval++;
    if (frameInInterval >= plan.intervals[intervalIndex].end && intervalIndex + 1 < plan.intervals.length) {
      intervalIndex++;
      frameInInterval = plan.intervals[intervalIndex].start;
    }
    emittedCount++;
    return current;
  };
  const isReadbackFrame = (frameIndex: number) => {
    if (plan.kind === 'full') return true;
    while (readbackIndex < plan.readbackIntervals.length && frameIndex >= plan.readbackIntervals[readbackIndex].end) {
      readbackIndex++;
    }
    return readbackIndex < plan.readbackIntervals.length && frameIndex >= plan.readbackIntervals[readbackIndex].start;
  };
  const pump = async () => {
    let slot = 0;
    while (emittedCount < totalEmittedFrames) {
      signal?.throwIfAborted();
      const frameIndex = nextFrameIndex();
      const needsBase = isReadbackFrame(frameIndex);
      const target = slots[slot];
      const outputTime = frameIndex * 1000 / output.fps;
      const scheduleTime = Math.max(0, outputTime - audioOrigin);
      const activeAnnotations = applications.filter(item => frameIndex >= item.first_frame && frameIndex < item.end_frame);
      const activeLayers: Rectangle[] = [];
      for (const layer of plan.canvasLayers) {
        const opacity = layer.opacityAt ? layer.opacityAt(scheduleTime) : layer.opacity;
        if (opacity > 0) activeLayers.push(layer.rectangle);
      }
      const framedScene = hasFramedBrandingAt(branding, scheduleTime);
      const dirty = framedScene
        ? { x: 0, y: 0, width: output.width, height: output.height }
        : effectDirtyBounds(activeAnnotations, outputTime, activeLayers, output);
      if (needsBase) {
        await frameReader!.readFrame(target);
        slotOpaque[slot] = true;
        slotDirty[slot] = undefined;
        if (dirty) {
          const context = ensureReadbackContext();
          const { x: dx, y: dy, width: dw, height: dh } = dirty;
          if (framedScene) {
            const layout = computeStageLayout(output, framedScene);
            const rawSource = ensureSourceCanvas();
            rawSource.context.putImageData(slotImages![slot], 0, 0);
            paintStageBackdrop(context, output, layout, framedScene);
            const { x: fx, y: fy, width: fw, height: fh } = layout.content;
            context.save();
            traceRoundedRect(context, layout.content, layout.radiusPx);
            context.clip();
            const view = activeViewTransform(activeAnnotations, outputTime);
            context.imageSmoothingEnabled = true;
            context.imageSmoothingQuality = 'high';
            if (view) {
              const { x: cx, y: cy, width: cw, height: ch } = view.content;
              if (view.captured_in_browser) {
                context.drawImage(rawSource.canvas, 0, 0, output.width, output.height, fx, fy, fw, fh);
              }
              context.save();
              context.beginPath();
              context.rect(cx, cy, cw, ch);
              context.clip();
              context.translate(cx, cy);
              context.scale(view.scale, view.scale);
              context.translate(-view.source.x, -view.source.y);
              if (!view.captured_in_browser) {
                context.drawImage(rawSource.canvas, 0, 0, output.width, output.height, fx, fy, fw, fh);
              }
              paintEffects(context, activeAnnotations, outputTime, {
                backdrop: true,
                spotlightScratch: hasActiveSpotlight(activeAnnotations, outputTime) ? ensureSpotlightScratch() : undefined,
              });
              context.restore();
            } else {
              context.drawImage(rawSource.canvas, 0, 0, output.width, output.height, fx, fy, fw, fh);
              paintEffects(context, activeAnnotations, outputTime, {
                backdrop: true,
                spotlightScratch: hasActiveSpotlight(activeAnnotations, outputTime) ? ensureSpotlightScratch() : undefined,
              });
            }
            context.restore();
          } else {
            context.putImageData(slotImages![slot], 0, 0, dx, dy, dw, dh);
            const view = activeViewTransform(activeAnnotations, outputTime);
            if (view) {
              const { x: cx, y: cy, width: cw, height: ch } = view.content;
              context.save();
              context.beginPath();
              context.rect(cx, cy, cw, ch);
              context.clip();
              context.translate(cx, cy);
              context.scale(view.scale, view.scale);
              context.translate(-view.source.x, -view.source.y);
              if (!view.captured_in_browser) {
                const source = ensureSourceCanvas();
                source.context.putImageData(slotImages![slot], 0, 0, cx, cy, cw, ch);
                context.imageSmoothingEnabled = true;
                context.imageSmoothingQuality = 'high';
                context.drawImage(source.canvas, 0, 0);
              }
              paintEffects(context, activeAnnotations, outputTime, {
                backdrop: true,
                spotlightScratch: hasActiveSpotlight(activeAnnotations, outputTime) ? ensureSpotlightScratch() : undefined,
              });
              context.restore();
            } else {
              paintEffects(context, activeAnnotations, outputTime, {
                backdrop: true,
                spotlightScratch: hasActiveSpotlight(activeAnnotations, outputTime) ? ensureSpotlightScratch() : undefined,
              });
            }
          }
          paintFrameLayers(context, plan.canvasLayers, scheduleTime);
          copyPatchToBuffer(context.getImageData(dx, dy, dw, dh).data, target, output.width, dirty);
          paintedFrames++;
        }
      } else {
        if (slotOpaque[slot]) {
          target.fill(0);
          slotOpaque[slot] = false;
          slotDirty[slot] = undefined;
        } else if (slotDirty[slot]) {
          clearBufferRect(target, output.width, slotDirty[slot]!);
          slotDirty[slot] = undefined;
        }
        if (dirty) {
          const context = ensureOverlayContext();
          if (overlayCanvasDirty) {
            context.clearRect(overlayCanvasDirty.x, overlayCanvasDirty.y, overlayCanvasDirty.width, overlayCanvasDirty.height);
          }
          const view = activeViewTransform(activeAnnotations, outputTime);
          if (view) {
            const { x: cx, y: cy, width: cw, height: ch } = view.content;
            context.save();
            context.beginPath();
            context.rect(cx, cy, cw, ch);
            context.clip();
            context.translate(cx, cy);
            context.scale(view.scale, view.scale);
            context.translate(-view.source.x, -view.source.y);
            paintEffects(context, activeAnnotations, outputTime, { backdrop: false });
            context.restore();
          } else {
            paintEffects(context, activeAnnotations, outputTime, { backdrop: false });
          }
          paintFrameLayers(context, plan.canvasLayers, scheduleTime);
          overlayCanvasDirty = dirty;
          copyPatchToBuffer(context.getImageData(dirty.x, dirty.y, dirty.width, dirty.height).data, target, output.width, dirty);
          slotDirty[slot] = dirty;
          paintedFrames++;
        }
      }
      await writeToEncoder(target);
      slot ^= 1;
    }
    if (frameReader) await frameReader.verifyEnd(expectedDecodedFrames);
    if (!encoder.stdin.destroyed && encoder.stdin.writable) {
      await new Promise<void>(resolve => {
        const done = () => {
          encoder.stdin.off('finish', done);
          encoder.stdin.off('close', done);
          encoder.stdin.off('error', done);
          resolve();
        };
        encoder.stdin.once('finish', done);
        encoder.stdin.once('close', done);
        encoder.stdin.once('error', done);
        encoder.stdin.end();
      });
    }
  };
  const timer = hasStageDeadline() ? undefined : setTimeout(() => { decoder?.kill('SIGKILL'); encoder.kill('SIGKILL'); }, 120000);
  try {
    await Promise.all([pump(), decoded, encoded]);
    return { renderer: 'canvas-skia', version: '1.1.1', frames: frameCount, composited_frames: paintedFrames, readback_frames: expectedDecodedFrames, mode: plan.kind };
  } finally {
    clearTimeout(timer);
    if (decoder && decoder.exitCode === null) decoder.kill('SIGKILL');
    if (encoder.exitCode === null) encoder.kill('SIGKILL');
    await Promise.allSettled([decoded, encoded]);
  }
}
