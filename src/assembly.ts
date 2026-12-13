import { join, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, link, rm, readFile, copyFile, writeFile } from 'node:fs/promises';
import { defaultVideoOutput, type CaptureMapping, type Schedule, type ScheduledAction, type SpeechAsset, type SpeechManifest, type VideoOutput, type VisualArtifact, type ProductionOptions, type RunManifest } from './contracts.js';
import { execute, executionScope, executionSignal, ffmpegFilterScriptFlags, hashFile, digest, probe, decode, saveJson } from './media.js';
import { ProductionError, requireCondition } from './errors.js';
import { executable } from './executables.js';
import { annotationApplications, verifyAnnotations } from './annotations.js';
import { brandingAtTime, brandingForScene, computeStageLayout, paintCard, paintStageBackdrop, remapGeometryForStage, traceRoundedRect } from './branding-paint.js';
import { loadOverlayImage } from './overlay-assets.js';
import { ensureStampFonts, measureStampText } from './stamp-fonts.js';
import { needsSplicedAssembly, remapDeckVisualToFull, standaloneAnnotationGeometry, type DeckSceneWindow } from './standalone-media.js';


const mp4Crf = { standard: 18, high: 14 } as const;
export type Mp4Quality = keyof typeof mp4Crf;

export function isMp4Quality(value: string): value is Mp4Quality {
  return Object.hasOwn(mp4Crf, value);
}

export function checkMp4Quality(requested: Mp4Quality | undefined, recorded: Mp4Quality) {
  requireCondition(requested === undefined || requested === recorded, 'RUN_MODE_MISMATCH',
    'MP4 quality differs from the completed output. Start a new run directory.');
}

type AssemblyOptions = ProductionOptions & {
  quality?: Mp4Quality;
  inputHashes?: Record<string, string>;
  onOutputReserved?: () => Promise<void>;
  pending?: RunManifest['pending_assembly'];
  onPrepared?: (record: NonNullable<RunManifest['pending_assembly']>) => Promise<void>;
};

const NARRATION_SAMPLE_RATE = 48000;
const NARRATION_CHANNELS = 2;
const NARRATION_BYTES_PER_SAMPLE = 4 * NARRATION_CHANNELS; // f32le stereo
const ZERO_CHUNK = Buffer.alloc(65536);

async function writeChunk(stream: ReturnType<typeof createWriteStream>, chunk: Buffer): Promise<void> {
  executionSignal()?.throwIfAborted();
  if (stream.write(chunk)) return;
  await new Promise<void>((resolve, reject) => {
    const onDrain = () => { cleanup(); resolve(); };
    const onError = (error: Error) => { cleanup(); reject(error); };
    const cleanup = () => { stream.off('drain', onDrain); stream.off('error', onError); };
    stream.once('drain', onDrain);
    stream.once('error', onError);
  });
}

async function appendDecodedNarration(stream: ReturnType<typeof createWriteStream>, audioPath: string, maxBytes: number): Promise<number> {
  const command = executable('ffmpeg');
  const context = executionScope.getStore();
  const signal = context?.signal;
  signal?.throwIfAborted();
  const child = spawn(command, ['-v', 'error', '-xerror', '-i', audioPath, '-vn', '-ac', String(NARRATION_CHANNELS), '-ar', String(NARRATION_SAMPLE_RATE), '-f', 'f32le', '-'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    signal,
    killSignal: 'SIGKILL',
    windowsHide: true,
  });
  const err: Buffer[] = [];
  const limit = context?.bounded ? undefined : 120000;
  const timer = limit !== undefined ? setTimeout(() => { child.kill('SIGKILL'); }, limit) : undefined;
  child.stderr.on('data', data => err.push(data));
  const exit = new Promise<void>((resolve, reject) => {
    child.on('error', error => { clearTimeout(timer); reject(new ProductionError('DEPENDENCY', `${command}: ${error.message}`, 3)); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new ProductionError('SUBPROCESS', `${command} exited ${code}: ${Buffer.concat(err).toString().slice(-4000)}`, 3));
      else resolve();
    });
  });
  let written = 0;
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      const remaining = maxBytes - written;
      if (remaining <= 0) continue;
      const slice = chunk.length <= remaining ? chunk : chunk.subarray(0, remaining);
      if (slice.length > 0) {
        await writeChunk(stream, slice);
        written += slice.length;
      }
    }
    await exit;
  } catch (error) {
    child.kill('SIGKILL');
    await exit.catch(() => {});
    throw error;
  }
  return written;
}

async function writeNarrationTrack(destination: string, items: { item: ScheduledAction; asset: SpeechAsset }[], audioOrigin: number): Promise<void> {
  const stream = createWriteStream(destination);
  let writtenSamples = 0;
  try {
    for (const { item, asset } of items) {
      executionSignal()?.throwIfAborted();
      const targetStartSample = Math.round(((item.start_ms + audioOrigin) * NARRATION_SAMPLE_RATE) / 1000);
      requireCondition(targetStartSample >= writtenSamples, 'ASSEMBLY', `Narration segment ${item.id} overlaps an earlier segment`, 7);
      let gapBytes = (targetStartSample - writtenSamples) * NARRATION_BYTES_PER_SAMPLE;
      while (gapBytes > 0) {
        const size = Math.min(gapBytes, ZERO_CHUNK.length);
        await writeChunk(stream, size === ZERO_CHUNK.length ? ZERO_CHUNK : ZERO_CHUNK.subarray(0, size));
        gapBytes -= size;
      }
      writtenSamples = targetStartSample;
      const maxSamples = Math.round((asset.duration_ms * NARRATION_SAMPLE_RATE) / 1000);
      const writtenBytes = await appendDecodedNarration(stream, asset.audio, maxSamples * NARRATION_BYTES_PER_SAMPLE);
      const remainder = writtenBytes % NARRATION_BYTES_PER_SAMPLE;
      if (remainder !== 0) {
        await writeChunk(stream, ZERO_CHUNK.subarray(0, NARRATION_BYTES_PER_SAMPLE - remainder));
      }
      writtenSamples += Math.ceil(writtenBytes / NARRATION_BYTES_PER_SAMPLE);
    }
    await new Promise<void>((resolve, reject) => {
      stream.once('error', reject);
      stream.end(() => resolve());
    });
  } catch (error) {
    stream.destroy();
    throw error;
  }
}

async function buildSplicedBaseVideo(
  schedule: Schedule,
  visual: VisualArtifact,
  video: VideoOutput,
  mapping: CaptureMapping,
  temporaryDirectory: string,
  inputHashes?: Record<string, string>,
): Promise<{ file: string; windows: DeckSceneWindow[]; flowWindows: Map<string, DeckSceneWindow[]>; diagramWindows: Map<string, DeckSceneWindow[]> }> {
  const inputIndexes = new Map<string, number>();
  const args = ['-v', 'error', '-xerror', '-y'];
  const inputFor = (filePath: string) => {
    const existing = inputIndexes.get(filePath);
    if (existing !== undefined) return existing;
    const index = inputIndexes.size;
    inputIndexes.set(filePath, index);
    args.push('-i', filePath);
    return index;
  };
  const scalePad = `scale=${video.width}:${video.height}:force_original_aspect_ratio=decrease,pad=${video.width}:${video.height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`;
  const filters: string[] = [];
  const segments: string[] = [];
  const windows: DeckSceneWindow[] = [];
  const flowWindows = new Map<string, DeckSceneWindow[]>();
  const diagramWindows = new Map<string, DeckSceneWindow[]>();
  const flowCursors = new Map<string, number>();
  let deckCursor = 0;
  let cardLogoLoaded = false;
  let cardLogo: Awaited<ReturnType<typeof loadOverlayImage>> | undefined;
  let cardIndex = 0;

  const appendCapturedSlice = (file: string, sourceMapping: CaptureMapping, sourceStart: number, sceneDurationMs: number) => {
    const idx = inputFor(file);
    const sourceEnd = sourceStart + sceneDurationMs;
    const rawStart = sourceMapping.offset_ms + sourceStart;
    const rawEnd = sourceMapping.offset_ms + sourceEnd;
    const clipStart = Math.max(sourceMapping.trim_start_ms, rawStart);
    const leadHoldSec = Math.max(0, clipStart - rawStart) / 1000;
    const minFrameMs = 1000 / video.fps;
    const clipEnd = Math.min(sourceMapping.trim_end_ms, Math.max(clipStart + minFrameMs, rawEnd));
    const sceneDurSec = sceneDurationMs / 1000;
    const seg = `seg${segments.length}`;
    const leadPad = leadHoldSec > 1e-6 ? `,tpad=start_mode=clone:start_duration=${leadHoldSec}` : '';
    filters.push(`[${idx}:v]trim=start=${clipStart / 1000}:end=${clipEnd / 1000},setpts=PTS-STARTPTS${leadPad},${scalePad},fps=${video.fps},tpad=stop_mode=clone:stop_duration=${sceneDurSec},trim=duration=${sceneDurSec},setpts=PTS-STARTPTS,format=yuv420p[${seg}]`);
    segments.push(`[${seg}]`);
  };

  for (const scene of schedule.scenes ?? []) {
    const sceneDurationMs = scene.end_ms - scene.start_ms;
    if (sceneDurationMs <= 0) continue;
    if (scene.kind === 'slide') {
      requireCondition(Boolean(visual.file), 'CAPTURE_ORIGIN', 'Assembly requires a recorded presentation capture for slide scenes', 6);
      const deckStart = deckCursor;
      const deckEnd = deckCursor + sceneDurationMs;
      deckCursor = deckEnd;
      windows.push({
        id: scene.id,
        slide: scene.slide,
        full_start_ms: scene.start_ms,
        full_end_ms: scene.end_ms,
        deck_start_ms: deckStart,
        deck_end_ms: deckEnd,
      });
      appendCapturedSlice(visual.file, mapping, deckStart, sceneDurationMs);
      continue;
    }
    if (scene.kind === 'flow') {
      const capture = visual.flow_captures?.[scene.flow];
      requireCondition(capture && Boolean(capture.file), 'CAPTURE_ORIGIN', `Assembly requires a recorded flow capture for flow ${scene.flow}`, 6);
      const flowStart = flowCursors.get(scene.flow) ?? 0;
      const flowEnd = flowStart + sceneDurationMs;
      flowCursors.set(scene.flow, flowEnd);
      const list = flowWindows.get(scene.flow) ?? [];
      list.push({
        id: scene.id,
        slide: scene.beat,
        full_start_ms: scene.start_ms,
        full_end_ms: scene.end_ms,
        deck_start_ms: flowStart,
        deck_end_ms: flowEnd,
      });
      flowWindows.set(scene.flow, list);
      appendCapturedSlice(capture.file, capture.mapping, flowStart, sceneDurationMs);
      continue;
    }

    if (scene.kind === 'diagram') {
      const capture = visual.diagram_captures?.[scene.id];
      requireCondition(capture && Boolean(capture.file), 'CAPTURE_ORIGIN', `Assembly requires a recorded diagram capture for scene ${scene.id}`, 6);
      const list = diagramWindows.get(scene.id) ?? [];
      list.push({
        id: scene.id,
        slide: scene.id,
        full_start_ms: scene.start_ms,
        full_end_ms: scene.end_ms,
        deck_start_ms: 0,
        deck_end_ms: sceneDurationMs,
      });
      diagramWindows.set(scene.id, list);
      appendCapturedSlice(capture.file, capture.mapping, 0, sceneDurationMs);
      continue;
    }

    if (scene.kind === 'card') {
      const { createCanvas } = await import('@napi-rs/canvas');
      ensureStampFonts();
      if (!cardLogoLoaded) {
        cardLogoLoaded = true;
        if (schedule.branding?.logo) {
          cardLogo = await loadOverlayImage({ id: 'branding.logo', src: schedule.branding.logo }, inputHashes?.[schedule.branding.logo]);
        }
      }
      const canvas = createCanvas(video.width, video.height);
      paintCard(canvas.getContext('2d'), video, scene.card, schedule.branding, cardLogo, measureStampText);
      const cardPath = join(temporaryDirectory, `card-${cardIndex++}.png`);
      await writeFile(cardPath, canvas.toBuffer('image/png'));
      const sceneDurSec = sceneDurationMs / 1000;
      const idx = inputIndexes.size;
      inputIndexes.set(cardPath, idx);
      args.push('-loop', '1', '-framerate', String(video.fps), '-t', String(sceneDurSec), '-i', cardPath);
      const seg = `seg${segments.length}`;
      filters.push(`[${idx}:v]trim=duration=${sceneDurSec},setpts=PTS-STARTPTS,fps=${video.fps},format=yuv420p[${seg}]`);
      segments.push(`[${seg}]`);
      continue;
    }

    const mediaEntry = schedule.media.find(item => item.id === scene.media);
    requireCondition(mediaEntry, 'MISSING_MEDIA', `Missing scheduled media ${scene.media}`, 7);
    const mediaIdx = inputFor(mediaEntry.src);
    const slices = schedule.actions
      .filter((item): item is ScheduledAction & { action: Extract<ScheduledAction['action'], { type: 'play' }> } =>
        item.scene === scene.id && item.action.type === 'play')
      .sort((a, b) => a.start_ms - b.start_ms);
    for (let index = 0; index < slices.length; index++) {
      const slice = slices[index];
      requireCondition(
        slice.start_ms >= scene.start_ms - 1e-6 && slice.end_ms <= scene.end_ms + 1e-6,
        'MEDIA_SCENE_RANGE',
        `Play ${slice.id} exceeds standalone media scene ${scene.id} bounds`,
        7,
      );
      const trimStartSec = (slice.action.trim_start_ms ?? 0) / 1000;
      const trimEndSec = (slice.action.trim_end_ms ?? mediaEntry.duration_ms) / 1000;
      const rate = slice.action.rate ?? 1;
      const sliceDurSec = (slice.end_ms - slice.start_ms) / 1000;
      const leadHoldSec = index === 0 ? Math.max(0, slice.start_ms - scene.start_ms) / 1000 : 0;
      const nextStart = slices[index + 1]?.start_ms ?? scene.end_ms;
      const tailHoldSec = Math.max(0, nextStart - slice.end_ms) / 1000;
      const totalSegDurSec = leadHoldSec + sliceDurSec + tailHoldSec;
      const seg = `seg${segments.length}`;
      const leadPad = leadHoldSec > 1e-6 ? `,tpad=start_mode=clone:start_duration=${leadHoldSec}` : '';
      filters.push(`[${mediaIdx}:v]trim=start=${trimStartSec}:end=${trimEndSec},setpts=(PTS-STARTPTS)/${rate},${scalePad},fps=${video.fps}${leadPad},tpad=stop_mode=clone:stop_duration=${tailHoldSec + 0.25},trim=duration=${totalSegDurSec},setpts=PTS-STARTPTS,format=yuv420p[${seg}]`);
      segments.push(`[${seg}]`);
    }
  }

  requireCondition(segments.length > 0, 'ASSEMBLY', 'No visual segments available for standalone media splicing', 7);
  if (segments.length === 1) {
    filters.push(`${segments[0]}null[v]`);
  } else {
    filters.push(`${segments.join('')}concat=n=${segments.length}:v=1:a=0[v]`);
  }
  const filterScript = join(temporaryDirectory, 'splice-filter.txt');
  await writeFile(filterScript, filters.join(';'));
  const filterFlags = await ffmpegFilterScriptFlags();
  const splicedPath = join(temporaryDirectory, 'spliced.mp4');
  await execute('ffmpeg', [
    ...args,
    filterFlags.complex,
    filterScript,
    '-map',
    '[v]',
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '14',
    '-pix_fmt',
    'yuv420p',
    splicedPath,
  ]);
  return { file: splicedPath, windows, flowWindows, diagramWindows };
}

export async function assemble(schedule: Schedule, speech: SpeechManifest, visual: VisualArtifact, directory: string, output: string, options: AssemblyOptions = { verify_timing: false, output: defaultVideoOutput }) {
  const video = options.output;
  const standaloneOnly = visual.provenance.adapter === 'standalone-media';
  requireCondition(visual.timing.status !== 'failed' && (!options.verify_timing || standaloneOnly || visual.timing.status === 'accepted'), 'TIMING_REQUIRED', 'Assembly cannot use failed or missing requested timing proof', 6);
  const mapping = visual.origin?.mapping ?? (visual.timing.status === 'accepted' ? visual.timing.mapping : undefined);
  requireCondition(mapping && Object.values(mapping).every(Number.isFinite) && mapping.trim_start_ms >= 0 && mapping.trim_end_ms > mapping.trim_start_ms, 'CAPTURE_ORIGIN', 'Assembly requires a usable capture origin', 6);
  requireCondition(mapping.rate === 1, 'TIMING_RATE', 'Capture clock drift cannot be hidden by stretching narration', 6);
  const reportPath = join(directory, 'report.json');
  const existing = await lstat(output).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (existing) {
    const pending = options.pending;
    requireCondition(existing.isFile() && pending && await hashFile(output) === pending.output_sha256,
      'OUTPUT_EXISTS', `Output already exists: ${output}`);
    const bytes = await readFile(reportPath);
    requireCondition(digest(bytes) === pending.report_sha256, 'ARTIFACT_CHANGED', 'Prepared assembly report changed');
    const report = JSON.parse(bytes.toString());
    checkMp4Quality(options.quality, report.quality);
    requireCondition(report.output === output && report.watermark === Boolean(options.watermark),
      'RUN_MODE_MISMATCH', 'Prepared output or watermark differs from this run');
    return { report, outputSha256: pending.output_sha256 };
  }
  await mkdir(dirname(output), { recursive: true }); await mkdir(directory, { recursive: true });
  const lock = `${output}.lock`;
  try { await mkdir(lock); }
  catch (error) { requireCondition((error as NodeJS.ErrnoException).code !== 'EEXIST', 'OUTPUT_LOCKED', `Another assembly owns the output, or an interrupted process left ${lock}`); throw error; }
  let temporaryDirectory: string | undefined;
  try {
    await options.onOutputReserved?.();
    temporaryDirectory = await mkdtemp(`${output}.partial-`);
    const temporary = join(temporaryDirectory, 'video.mp4');
    const args = ['-v', 'error', '-xerror', '-y'];
    const filters: string[] = [];
    const tracks: string[] = [];
    const transformations: unknown[] = [];
    const { trim_start_ms, trim_end_ms, offset_ms } = mapping;
    const originDelta = offset_ms - trim_start_ms;
    if (options.verify_timing && !standaloneOnly) requireCondition(originDelta >= -100 && originDelta <= 100, 'TRIM_MAPPING', 'Presentation trim differs from measured origin', 6);
    const spliced = needsSplicedAssembly(schedule)
      ? await buildSplicedBaseVideo(schedule, visual, video, mapping, temporaryDirectory, options.inputHashes)
      : undefined;
    const baseVideoFile = spliced ? spliced.file : visual.file;
    const audioOrigin = spliced ? 0 : Math.max(0, originDelta);
    const pictureLeadHold = spliced ? 0 : Math.max(0, -originDelta);
    const duration = (schedule.duration_ms + audioOrigin) / 1000;
    const frameCount = Math.ceil(duration * video.fps - 1e-9);
    const baseFilter = spliced
      ? `fps=${video.fps},tpad=stop_mode=clone:stop_duration=${duration},trim=end_frame=${frameCount},format=yuv420p`
      : `trim=start=${trim_start_ms / 1000}:end=${trim_end_ms / 1000},setpts=PTS-STARTPTS,tpad=start_mode=clone:start_duration=${pictureLeadHold / 1000},fps=${video.fps},tpad=stop_mode=clone:stop_duration=${duration},trim=end_frame=${frameCount},format=yuv420p`;
    const remappedFlowGeometry = spliced
      ? [...spliced.flowWindows.entries()].flatMap(([flowId, wins]) => {
          const capture = visual.flow_captures?.[flowId];
          if (!capture?.annotation_geometry?.length) return [];
          return remapDeckVisualToFull({ ...visual, annotation_geometry: capture.annotation_geometry }, wins).annotation_geometry ?? [];
        })
      : [];
    const remappedDiagramGeometry = spliced
      ? [...spliced.diagramWindows.entries()].flatMap(([sceneId, wins]) => {
          const capture = visual.diagram_captures?.[sceneId];
          if (!capture?.annotation_geometry?.length) return [];
          return remapDeckVisualToFull({ ...visual, annotation_geometry: capture.annotation_geometry }, wins).annotation_geometry ?? [];
        })
      : [];
    const rawVisual: VisualArtifact = spliced
      ? {
          ...remapDeckVisualToFull(visual, spliced.windows),
          file: baseVideoFile,
          annotation_geometry: [
            ...(remapDeckVisualToFull(visual, spliced.windows).annotation_geometry ?? []),
            ...remappedFlowGeometry,
            ...remappedDiagramGeometry,
            ...standaloneAnnotationGeometry(schedule, video),
          ],
        }
      : visual;
    const hasFramedBranding = Boolean(schedule.branding?.scenes.some(scene => scene.visible && scene.mode === 'frame'));
    const effectiveVisual: VisualArtifact = hasFramedBranding && rawVisual.annotation_geometry?.length
      ? {
          ...rawVisual,
          annotation_geometry: rawVisual.annotation_geometry.map(entry => {
            const brandingScene = brandingForScene(schedule.branding, entry.scene);
            if (!brandingScene?.visible || brandingScene.mode !== 'frame') return entry;
            const layout = computeStageLayout(video, brandingScene);
            return remapGeometryForStage(entry, video, layout.content);
          }),
        }
      : rawVisual;
    const watermark = options.watermark === true;
    const annotations = annotationApplications(video, schedule, effectiveVisual, audioOrigin);
    const renderer = annotations.length || schedule.overlays?.length || schedule.branding || watermark ? await import('./compositor.js') : undefined;
    const layers = await renderer?.frameLayers(video, schedule, options.inputHashes) ?? [];
    const { canvasLayers, staticTopLayers } = renderer ? renderer.splitFrameLayers(layers) : { canvasLayers: [], staticTopLayers: [] };
    const plan = renderer ? renderer.planCompositor(frameCount, video.fps, audioOrigin, annotations, canvasLayers, schedule.branding) : { kind: 'none' as const };
    let layerImage: string | undefined;
    if (staticTopLayers.length) {
      layerImage = join(temporaryDirectory, 'overlays.png');
      await renderer!.writeStaticFrameLayers(layerImage, video, staticTopLayers);
    }
    let watermarkImage: string | undefined;
    let watermarkRect: { x: number; y: number; width: number; height: number } | undefined;
    if (watermark) {
      watermarkImage = join(temporaryDirectory, 'watermark.png');
      watermarkRect = await renderer!.writeWatermarkMask(watermarkImage, video);
    }
    const stageOut = layerImage || watermarkImage ? 'stage_v' : 'v';
    let input = 1;
    switch (plan.kind) {
      case 'none':
        args.push('-i', baseVideoFile);
        filters.push(`[0:v]${baseFilter}[${stageOut}]`);
        input = 1;
        break;
      case 'sparse':
        args.push('-i', baseVideoFile);
        args.push('-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${video.width}x${video.height}`, '-framerate', String(video.fps), '-i', 'pipe:0');
        filters.push(
          `[0:v]${baseFilter}[base]`,
          `[1:v]setpts='${plan.ptsExpr}'[comp_in]`,
          `[base][comp_in]overlay=eof_action=pass:format=rgb:enable='${plan.betweenExpr}',format=yuv420p[${stageOut}]`,
        );
        input = 2;
        break;
      case 'full':
        args.push('-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${video.width}x${video.height}`, '-framerate', String(video.fps), '-i', 'pipe:0');
        filters.push(`[0:v]format=yuv420p[${stageOut}]`);
        input = 1;
        break;
      default: {
        const _exhaustive: never = plan;
        throw new Error(`Unhandled compositor plan: ${String(_exhaustive)}`);
      }
    }
    let currentStream = stageOut;
    if (layerImage) {
      args.push('-i', layerImage);
      const nextStream = watermarkImage ? 'topped_v' : 'v';
      filters.push(`[${currentStream}][${input}:v]overlay=eof_action=repeat,format=yuv420p[${nextStream}]`);
      currentStream = nextStream;
      input++;
    }
    if (watermarkImage && watermarkRect) {
      args.push('-i', watermarkImage);
      filters.push(...renderer!.watermarkFilters(currentStream, input, 'v', watermarkRect));
      input++;
    }
    if (annotations.length) await saveJson(join(directory, 'annotations-applied.json'), { version: 1, annotations });
    const narrationItems: { item: ScheduledAction; asset: SpeechAsset }[] = [];
    for (const item of schedule.actions) {
      if (item.action.type === 'speak') {
        const segment = item.action.segment;
        const asset = speech.assets.find(a => a.id === segment)!;
        narrationItems.push({ item, asset });
        transformations.push({ id: item.id, kind: 'narration', start_ms: item.start_ms, duration_ms: asset.duration_ms });
      }
    }
    if (narrationItems.length) {
      const narrationPath = join(temporaryDirectory, 'narration.pcm');
      await writeNarrationTrack(narrationPath, narrationItems, audioOrigin);
      args.push('-f', 'f32le', '-ar', String(NARRATION_SAMPLE_RATE), '-ac', String(NARRATION_CHANNELS), '-i', narrationPath);
      tracks.push(`[${input}:a]`);
      input++;
    }
    for (const item of schedule.actions) {
      if (item.action.type === 'play' && item.action.audio === 'source') {
        const action = item.action;
        const media = schedule.media.find(m => m.id === action.media)!;
        args.push('-i', media.src);
        filters.push(`[${input}:a]atrim=start=${(action.trim_start_ms ?? 0) / 1000}:end=${(action.trim_end_ms ?? media.duration_ms) / 1000},asetpts=PTS-STARTPTS,atempo=${action.rate ?? 1},volume=${action.volume},adelay=${item.start_ms + audioOrigin}:all=1[a${input}]`);
        tracks.push(`[a${input}]`); transformations.push({ id: item.id, kind: 'source', start_ms: item.start_ms, trim_start_ms: action.trim_start_ms ?? 0, trim_end_ms: action.trim_end_ms ?? media.duration_ms, rate: action.rate ?? 1, volume: action.volume }); input++;
      }
    }
    if (tracks.length === 1) filters.push(`${tracks[0]}apad,atrim=duration=${duration}[a]`);
    else if (tracks.length > 1) filters.push(`${tracks.join('')}amix=inputs=${tracks.length}:normalize=0,apad,atrim=duration=${duration}[a]`);
    const filterScript = join(temporaryDirectory, 'filter-complex.txt');
    await writeFile(filterScript, filters.join(';'));
    const filterFlags = await ffmpegFilterScriptFlags();
    args.push(filterFlags.complex, filterScript, '-map', '[v]');
    if (tracks.length) args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
    const quality = options.quality ?? 'standard';
    const crf = mp4Crf[quality];
    args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', String(crf), '-t', String(duration), '-movflags', '+faststart');
    let compositor;
    if (plan.kind !== 'none') {
      compositor = await renderer!.compositeFrames(baseVideoFile, baseFilter, [...args, temporary], video, annotations, plan, frameCount, audioOrigin, temporaryDirectory, schedule.branding);
    } else {
      await execute('ffmpeg', [...args, temporary]);
      if (annotations.length) compositor = { renderer: 'canvas-skia', version: '1.1.1', frames: frameCount, composited_frames: 0, readback_frames: 0, mode: 'none' };
    }
    if (options.verify_timing) await decode(temporary);
    const properties = await probe(temporary);
    requireCondition(properties.width === video.width && properties.height === video.height && properties.has_audio === (tracks.length > 0) && Math.abs(properties.duration_ms - duration * 1000) <= 100, 'OUTPUT_MEDIA', 'Final media properties do not match the schedule', 7);
    const outputSha256 = await hashFile(temporary);
    let annotationEvidence;
    if (annotations.length && options.verify_timing) {
      let transformBaseFrame: ((frame: number, rgb24: Buffer) => Buffer) | undefined;
      if (hasFramedBranding && schedule.branding) {
        const { createCanvas, ImageData } = await import('@napi-rs/canvas');
        const srcCanvas = createCanvas(video.width, video.height);
        const srcCtx = srcCanvas.getContext('2d', { alpha: false });
        const dstCanvas = createCanvas(video.width, video.height);
        const dstCtx = dstCanvas.getContext('2d', { alpha: false });
        const rgba = new Uint8ClampedArray(video.width * video.height * 4);
        const outRgb = Buffer.alloc(video.width * video.height * 3);
        const brandingConfig = schedule.branding;
        transformBaseFrame = (frame: number, rgb24: Buffer) => {
          const scheduleTime = Math.max(0, frame * 1000 / video.fps - audioOrigin);
          const active = brandingAtTime(brandingConfig, scheduleTime);
          if (!active?.visible || active.mode !== 'frame') return rgb24;
          const layout = computeStageLayout(video, active);
          for (let i = 0, j = 0; i < rgb24.length; i += 3, j += 4) {
            rgba[j] = rgb24[i];
            rgba[j + 1] = rgb24[i + 1];
            rgba[j + 2] = rgb24[i + 2];
            rgba[j + 3] = 255;
          }
          srcCtx.putImageData(new ImageData(rgba, video.width, video.height), 0, 0);
          paintStageBackdrop(dstCtx, video, layout, active);
          const { x: fx, y: fy, width: fw, height: fh } = layout.content;
          dstCtx.save();
          traceRoundedRect(dstCtx, layout.content, layout.radiusPx);
          dstCtx.clip();
          dstCtx.imageSmoothingEnabled = true;
          dstCtx.imageSmoothingQuality = 'high';
          dstCtx.drawImage(srcCanvas, 0, 0, video.width, video.height, fx, fy, fw, fh);
          dstCtx.restore();
          const framed = dstCtx.getImageData(0, 0, video.width, video.height).data;
          for (let i = 0, j = 0; j < framed.length; i += 3, j += 4) {
            outRgb[i] = framed[j];
            outRgb[i + 1] = framed[j + 1];
            outRgb[i + 2] = framed[j + 2];
          }
          return outRgb;
        };
      }
      try {
        annotationEvidence = await verifyAnnotations(temporary, baseVideoFile, baseFilter, annotations, video, directory, output,
          frame => [
            ...renderer!.visibleFrameLayerBounds(layers, frame, video.fps, audioOrigin),
            ...(watermarkRect ? [watermarkRect] : []),
          ], outputSha256, transformBaseFrame);
      }
      catch (error) { await copyFile(temporary, join(directory, 'failed-composite.mp4')); throw error; }
    }
    const report = { version: 1, output, properties, quality, crf, watermark, ...(schedule.overlays?.length ? { image_overlays: schedule.overlays } : {}), decode: options.verify_timing ? 'passed' : 'not_evaluated', timing_status: visual.timing.status, ...(annotations.length ? { compositor, base_capture_timing: visual.timing.status, applied_annotations: annotations, final_composite: annotationEvidence ?? { status: 'not_evaluated', gaps: ['Final annotation frames were not verified. The user reviews the video.'] } } : {}), output_origin_delta_ms: originDelta, audio_origin_ms: audioOrigin, picture_lead_hold_ms: pictureLeadHold, final_hold: 'clone last content frame to scheduled end', trim_start_ms, trim_end_ms, mapping, transformations, editorial_review: 'user' };
    await saveJson(reportPath, report);
    await options.onPrepared?.({ output_sha256: outputSha256, report_sha256: await hashFile(reportPath) });
    try { await link(temporary, output); }
    catch (error) { requireCondition((error as NodeJS.ErrnoException).code !== 'EEXIST', 'OUTPUT_EXISTS', `Output already exists: ${output}`); throw error; }
    return { report, outputSha256 };
  } finally {
    try { if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true }); }
    finally { await rm(lock, { recursive: true }); }
  }
}
