import { spawn, type ChildProcess } from 'node:child_process';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NativePreview } from '../preview/contracts.js';
import { nativePreview } from './powerpoint-preview.js';
import { defaultVideoOutput, defaultViewport, normalizeSpeakerNotes, type AnnotationGeometry, type GeometryRequest, type GeometryTarget, type ObservedEvent, type PresentationAdapter, type PresentationInspection, type ProductionOptions, type ProgressReporter, type Rectangle, type Schedule, type Storyboard, type VideoOutput, type Viewport, type VisualArtifact } from '../contracts.js';
import { deckMediaIds, isSlideScene, needsSplicedAssembly, projectDeckSchedule, slideSceneCues } from '../standalone-media.js';
import { geometryRequests } from '../annotation-paint.js';
import { planStaticSkips, remapCaptureTimestamps, type AppliedSkip, type DynamicWindow, type StaticSkip } from './capture-compression.js';
import { calibrate, estimateOrigin, type Marker, type Reference } from '../calibration.js';
import { executionSignal, hasStageDeadline, hashFile, json, probe, saveJson, videoFramePeriod } from '../media.js';
import { ProductionError, requireCondition } from '../errors.js';
import { packagePath } from '../installation.js';
import { executable } from '../executables.js';

type NativeEffect = { type: number; trigger: number; duration_ms: number; delay_ms: number; repeat_count: number; repeat_duration_ms: number; auto_reverse: number; exit: number; shape: number; paragraph: number };
type NativeShape = { id: number; name: string; bounds: Rectangle; unsupported: string[]; visible_from_click: number; text?: string | null; text_unsupported?: string[] };
type NativeSlide = { id: string; native_id: number; index: number; effects: NativeEffect[]; shapes: NativeShape[]; transition: number; transition_duration_ms: number; auto_advance: number; hidden: number; interactive: number; entry_duration_ms: number; clicks: number[]; notes?: string };
type NativeMedia = { id: string; native_id: number; shape: number; sha256: string; part: string; duration_ms: number; start_ms: number; end_ms: number; autoplay: number; loop: number; rewind: number; fullscreen: number; left: number; top: number; right: number; bottom: number };
type NativeDeck = { version: 1; kind: 'inspection'; deck_sha256: string; width: number; height: number; slides: NativeSlide[]; media: NativeMedia[]; unsupported: { slide: string; reason: string }[]; dependencies: Record<string, string> };
type NativeOperation = { id: string; scene: string; at_ms: number; end_ms: number; native_id: number } & (
  | { type: 'slide'; settle_ms: number }
  | { type: 'reveal'; click: number; settle_ms: number }
  | { type: 'play'; shape: number; source_duration_ms: number; trim_start_ms: number; trim_end_ms: number; frame_period_ms: number }
);
type NativeEvidence = { version: 1; kind: 'recording'; file: string; events: ObservedEvent[]; markers: Marker[]; references: Reference[]; annotation_geometry: AnnotationGeometry[]; applied_skips?: AppliedSkip[]; dependencies: Record<string, string> };
type NativeFailure = { code: string; message: string; location?: string };
type NativeRequest = { version: 1; mode: 'inspect' | 'record' | 'preview'; directory: string; deck: string; deck_sha256: string; parent_pid: number; operations?: NativeOperation[]; geometry_requests?: (GeometryRequest & { native_id: number })[]; media?: (NativeMedia & { src: string })[]; output?: VideoOutput; duration_ms?: number; verify_timing?: boolean; static_skips?: StaticSkip[]; ffmpeg?: string; ffprobe?: string };
const helper = packagePath('tools', 'powerpoint', 'powerpoint.ps1');
const powershell = 'powershell.exe';
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function waitBounded(completion: Promise<void>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { await Promise.race([completion, new Promise<void>(resolve => { timer = setTimeout(resolve, ms); })]); }
  finally { clearTimeout(timer); }
}
function nativeFailure(failure: NativeFailure): ProductionError {
  const input = ['MEDIA_SOURCE_MISMATCH', 'POWERPOINT_SOURCE_CHANGED'];
  const dependency = ['POWERPOINT_DEPENDENCY', 'POWERPOINT_BUSY', 'POWERPOINT_PACKAGE'];
  return new ProductionError(failure.code, failure.message, input.includes(failure.code) ? 2 : dependency.includes(failure.code) ? 3 : failure.code === 'INTERRUPTED' ? 130 : 5);
}
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function finite(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value); }
function rectangle(value: unknown): value is Rectangle { return object(value) && ['x', 'y', 'width', 'height'].every(key => finite(value[key])) && Number(value.width) > 0 && Number(value.height) > 0; }
function effectSpanMs(effect: NativeEffect): number {
  const cycleMs = effect.duration_ms * (effect.auto_reverse !== 0 ? 2 : 1);
  const countSpan = effect.repeat_count > 0 ? cycleMs * effect.repeat_count : cycleMs;
  if (effect.repeat_duration_ms > 0) {
    return Math.max(0, effect.repeat_count > 0 ? Math.min(countSpan, effect.repeat_duration_ms) : effect.repeat_duration_ms);
  }
  return Math.max(0, countSpan);
}
function slideEntrySettleMs(slide: NativeSlide): number {
  return Math.max(0, slide.transition_duration_ms) + Math.max(0, slide.entry_duration_ms);
}
function parseDeck(value: unknown): NativeDeck {
  requireCondition(object(value) && value.version === 1 && value.kind === 'inspection' && typeof value.deck_sha256 === 'string' && finite(value.width) && finite(value.height) && value.width > 0 && value.height > 0 && Array.isArray(value.slides) && value.slides.length > 0 && Array.isArray(value.media) && Array.isArray(value.unsupported) && object(value.dependencies), 'POWERPOINT_PROTOCOL', 'Native inspection returned an invalid catalog', 5);
  for (const slide of value.slides) {
    requireCondition(object(slide) && typeof slide.id === 'string' && (slide.notes === undefined || typeof slide.notes === 'string') && ['native_id', 'index', 'transition', 'transition_duration_ms', 'auto_advance', 'hidden', 'interactive'].every(key => finite(slide[key])) && Array.isArray(slide.effects) && Array.isArray(slide.shapes), 'POWERPOINT_PROTOCOL', 'Native inspection returned an invalid slide', 5);
    for (const shape of slide.shapes) {
      requireCondition(object(shape), 'POWERPOINT_PROTOCOL', 'Native inspection returned an invalid shape identity', 5);
      const bounds = shape.bounds;
      requireCondition(
        Number.isInteger(shape.id) &&
        typeof shape.name === 'string' &&
        object(bounds) &&
        ['x', 'y', 'width', 'height'].every(key => finite(bounds[key])) &&
        finite(shape.visible_from_click) &&
        Array.isArray(shape.unsupported) &&
        shape.unsupported.every(reason => typeof reason === 'string') &&
        (shape.text === undefined || shape.text === null || typeof shape.text === 'string') &&
        (shape.text_unsupported === undefined || (Array.isArray(shape.text_unsupported) && shape.text_unsupported.every(reason => typeof reason === 'string'))),
        'POWERPOINT_PROTOCOL',
        'Native inspection returned an invalid shape identity',
        5,
      );
    }
    for (const effect of slide.effects) requireCondition(object(effect) && ['type', 'trigger', 'duration_ms', 'delay_ms', 'repeat_count', 'repeat_duration_ms', 'auto_reverse', 'exit', 'shape', 'paragraph'].every(key => finite(effect[key])), 'POWERPOINT_PROTOCOL', 'Native inspection returned an invalid effect', 5);
  }
  for (const media of value.media) requireCondition(object(media) && typeof media.id === 'string' && typeof media.sha256 === 'string' && /^[a-f0-9]{64}$/.test(media.sha256) && typeof media.part === 'string' && ['native_id', 'shape', 'duration_ms', 'start_ms', 'end_ms', 'autoplay', 'loop', 'rewind', 'fullscreen', 'left', 'top', 'right', 'bottom'].every(key => finite(media[key])), 'POWERPOINT_PROTOCOL', 'Native inspection could not identify a complete embedded video. Linked, online or grouped media are unsupported.', 3);
  for (const item of value.unsupported) requireCondition(object(item) && typeof item.reason === 'string', 'POWERPOINT_PROTOCOL', 'Native inspection returned an invalid capability diagnostic', 5);
  for (const version of Object.values(value.dependencies)) requireCondition(typeof version === 'string', 'POWERPOINT_PROTOCOL', 'Native inspection returned invalid dependency versions', 5);
  const deck = value as NativeDeck;
  for (const slide of deck.slides) {
    slide.entry_duration_ms = 0;
    slide.clicks = [];
    let previousStart = 0; let previousEnd = 0;
    for (const effect of slide.effects) {
      if (effect.trigger === 1) { slide.clicks.push(0); previousStart = 0; previousEnd = 0; }
      const start = (effect.trigger === 3 ? previousEnd : previousStart) + effect.delay_ms;
      const end = start + effectSpanMs(effect);
      if (slide.clicks.length) slide.clicks[slide.clicks.length - 1] = Math.max(slide.clicks[slide.clicks.length - 1], end);
      else slide.entry_duration_ms = Math.max(slide.entry_duration_ms, end);
      previousStart = start; previousEnd = end;
    }
  }
  return deck;
}
function validTarget(value: unknown, expected: GeometryTarget): boolean {
  if (!object(value) || value.type !== expected.type) return false;
  switch (expected.type) {
    case 'slide': return true;
    case 'region': return value.x === expected.x && value.y === expected.y && value.width === expected.width && value.height === expected.height;
    case 'element': return value.selector === expected.selector;
    case 'role': return false;
    case 'shape': return value.id === expected.id;
    case 'text': {
      const containerMatches = expected.container === undefined
        ? value.container === undefined
        : object(value.container) && value.container.type === expected.container.type &&
          (expected.container.type === 'shape' ? value.container.id === expected.container.id : value.container.selector === expected.container.selector);
      const sliceMatches = expected.slice === undefined
        ? value.slice === undefined
        : object(value.slice) && value.slice.start === expected.slice.start && value.slice.end === expected.slice.end;
      return value.text === expected.text && value.occurrence === expected.occurrence && containerMatches && sliceMatches;
    }
  }
}
function requestLabel(request: GeometryRequest): string {
  return request.annotations.length === 1
    ? `Annotation ${request.annotations[0]}`
    : `Annotations ${request.annotations.join(', ')}`;
}
function parseEvidence(value: unknown, directory: string, verified: boolean, requests: GeometryRequest[], output: VideoOutput): NativeEvidence {
  requireCondition(object(value) && value.version === 1 && value.kind === 'recording' && value.file === join(directory, 'native.mp4') && Array.isArray(value.events) && Array.isArray(value.markers) && Array.isArray(value.references) && Array.isArray(value.annotation_geometry) && object(value.dependencies), 'POWERPOINT_PROTOCOL', 'Native recording returned invalid evidence', 5);
  requireCondition(value.annotation_geometry.length === requests.length, 'ANNOTATION_GEOMETRY', 'Native recording did not measure every target geometry interval', 5);
  for (const request of requests) {
    const label = `${requestLabel(request)} (${request.key}, ${request.slide}, visit ${request.visit})`;
    const matches = value.annotation_geometry.filter(item => object(item) && item.key === request.key && item.scene === request.scene && item.slide === request.slide && item.visit === request.visit && item.click === request.click && item.start_ms === request.start_ms && item.end_ms === request.end_ms);
    requireCondition(matches.length === 1, 'ANNOTATION_GEOMETRY', `${label} has missing or ambiguous native geometry`, 5);
    const geometry = matches[0];
    requireCondition(object(geometry) && validTarget(geometry.target, request.target), 'ANNOTATION_GEOMETRY', `${label} has invalid native target metadata`, 5);
    requireCondition(finite(geometry.observed_start_ms) && finite(geometry.observed_end_ms) && geometry.observed_start_ms >= request.start_ms && geometry.observed_start_ms < request.end_ms && geometry.observed_start_ms - request.start_ms <= 100 && geometry.observed_end_ms >= request.end_ms && geometry.observed_end_ms - request.end_ms <= 100 && Number.isInteger(geometry.samples) && Number(geometry.samples) >= 2, 'ANNOTATION_GEOMETRY', `${label} has incomplete native interval measurements`, 5);
    requireCondition(object(geometry.viewport) && geometry.viewport.width === output.width && geometry.viewport.height === output.height && rectangle(geometry.content) && geometry.content.x >= 0 && geometry.content.y >= 0 && geometry.content.x + geometry.content.width <= output.width && geometry.content.y + geometry.content.height <= output.height && Array.isArray(geometry.fragments) && (request.target.type === 'slide' ? geometry.fragments.length === 0 : request.target.type === 'region' ? geometry.fragments.length === 1 : geometry.fragments.length >= 1) && geometry.fragments.every(bounds => rectangle(bounds) && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 1.000001 && bounds.y + bounds.height <= 1.000001), 'ANNOTATION_GEOMETRY', `${label} has invalid native coordinate mapping`, 5);
  }
  for (const event of value.events) requireCondition(object(event) && typeof event.id === 'string' && typeof event.type === 'string' && finite(event.scheduled_ms) && finite(event.observed_ms) && (event.media_ms === undefined || finite(event.media_ms)), 'POWERPOINT_PROTOCOL', 'Native execution returned an invalid observed event', 5);
  const colors = verified ? ['#ff00ff', '#00ffff', '#ffff00', '#00ff00', '#ff0000', '#0000ff'] : ['#ff00ff', '#ffff00'];
  requireCondition(value.markers.length === colors.length, 'POWERPOINT_PROTOCOL', 'Native recording returned an incomplete marker sequence', 6);
  for (const [index, marker] of value.markers.entries()) requireCondition(object(marker) && marker.color === colors[index] && finite(marker.observed_ms) && finite(marker.rendered_by_ms) && finite(marker.paint_interval_ms) && marker.rendered_by_ms >= marker.observed_ms && marker.paint_interval_ms >= 0, 'POWERPOINT_PROTOCOL', 'Native marker has no measured paint interval', 6);
  for (const reference of value.references) requireCondition(object(reference) && typeof reference.id === 'string' && finite(reference.expected_ms) && typeof reference.before === 'string' && typeof reference.after === 'string' && ['transition', 'sample'].includes(String(reference.mode)) && finite(reference.frame_period_ms), 'POWERPOINT_PROTOCOL', 'Native verification returned an invalid reference', 6);
  if (value.applied_skips !== undefined) {
    requireCondition(Array.isArray(value.applied_skips), 'POWERPOINT_PROTOCOL', 'Native recording returned invalid static skip evidence', 5);
    for (const skip of value.applied_skips) {
      requireCondition(object(skip) && finite(skip.record_at_ms) && Number(skip.record_at_ms) >= 0 && finite(skip.skip_ms) && Number(skip.skip_ms) > 0, 'POWERPOINT_PROTOCOL', 'Native recording returned an invalid static skip entry', 5);
    }
  }
  for (const version of Object.values(value.dependencies)) requireCondition(typeof version === 'string', 'POWERPOINT_PROTOCOL', 'Native recording returned invalid dependency versions', 5);
  return value as NativeEvidence;
}

class NativeSession {
  readonly child: ChildProcess;
  readonly completion: Promise<void>;
  private closePromise?: Promise<void>;
  private log = '';
  private exited = false;
  private spawnError?: Error;
  private sequence = 0;
  private readonly pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  private readonly cancel = () => { void this.close().catch(() => {}); };
  constructor(readonly directory: string, request: string) {
    this.child = spawn(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper, '-Request', request], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout?.setEncoding('utf8');
    let output = '';
    this.child.stdout?.on('data', data => {
      output += data.toString();
      let newline: number;
      while ((newline = output.indexOf('\n')) >= 0) {
        const line = output.slice(0, newline).trimEnd(); output = output.slice(newline + 1);
        if (!line.startsWith('SLIDEVIDEO_PREVIEW ')) { this.log += `${line}\n`; continue; }
        try {
          const message = JSON.parse(line.slice('SLIDEVIDEO_PREVIEW '.length)) as { id: number; state: unknown };
          this.pending.get(message.id)?.resolve(message.state); this.pending.delete(message.id);
        } catch { this.log += 'Invalid native preview response\n'; }
      }
    });
    this.child.stderr?.on('data', data => { this.log += data.toString(); });
    this.completion = new Promise(resolve => {
      this.child.once('error', error => { this.spawnError = error; this.exited = true; resolve(); });
      this.child.once('close', () => { this.exited = true; for (const request of this.pending.values()) request.reject(new ProductionError('POWERPOINT_NATIVE', 'The native preview worker exited. Close the preview and inspect its diagnostics.', 5)); this.pending.clear(); resolve(); });
    });
    process.once('SIGINT', this.cancel); process.once('SIGTERM', this.cancel);
  }
  async preview(command: string, positionMs?: number): Promise<unknown> {
    const id = ++this.sequence;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      requireCondition(!this.exited && this.child.stdin?.writable, 'POWERPOINT_SESSION', 'The native preview is closed', 5);
      return await new Promise<unknown>((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        timer = setTimeout(() => { this.pending.delete(id); reject(new ProductionError('POWERPOINT_TIMEOUT', 'Native preview did not respond within 15 seconds', 5)); }, 15000);
        this.child.stdin!.write(`${JSON.stringify({ id, command, ...(positionMs !== undefined ? { position_ms: positionMs } : {}) })}\n`, error => { if (error) { this.pending.delete(id); reject(error); } });
      });
    } catch (error) {
      let failure: NativeFailure;
      try { failure = await json<NativeFailure>(join(this.directory, 'failure.json')); }
      catch { throw error; }
      throw nativeFailure({ ...failure, message: `${failure.message} Diagnostics: ${this.directory}` });
    } finally { clearTimeout(timer); }
  }
  async waitFor(name: string, timeout?: number): Promise<unknown> {
    const deadline = timeout === undefined ? Number.POSITIVE_INFINITY : Date.now() + timeout;
    while (Date.now() < deadline) {
      executionSignal()?.throwIfAborted();
      try { return await json(join(this.directory, name)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      try { const failure = await json<NativeFailure>(join(this.directory, 'failure.json')); failure.message += ` Diagnostics: ${this.directory}`; throw nativeFailure(failure); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      requireCondition(!this.spawnError, 'POWERPOINT_DEPENDENCY', `Cannot start Windows PowerShell 5.1: ${this.spawnError?.message}`, 3);
      requireCondition(!this.exited, 'POWERPOINT_NATIVE', `Native helper exited before ${name}. See ${join(this.directory, 'powerpoint.log')}`, 5);
      await pause(25);
    }
    throw new ProductionError('POWERPOINT_TIMEOUT', `Native helper did not produce ${name} within ${timeout} ms. Diagnostics remain in ${this.directory}`, 5);
  }
  close(): Promise<void> {
    return this.closePromise ??= this.closeOnce();
  }
  private async closeOnce() {
    process.removeListener('SIGINT', this.cancel); process.removeListener('SIGTERM', this.cancel);
    await writeFile(join(this.directory, 'cancel'), 'cancel\n');
    await waitBounded(this.completion, 15000);
    const graceful = this.exited;
    if (!graceful) {
      let recorder: { pid: number; started_ticks: string; process_name: string } | undefined;
      try { recorder = await json(join(this.directory, 'recorder.json')); } catch {}
      if (recorder && Number.isInteger(recorder.pid) && /^\d+$/.test(recorder.started_ticks) && recorder.process_name) {
        const request = join(this.directory, 'stop-recorder.json');
        await saveJson(request, { version: 1, mode: 'stop-recorder', directory: this.directory, recorder_pid: recorder.pid, recorder_started_ticks: recorder.started_ticks, recorder_process_name: recorder.process_name });
        const stop = spawn(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper, '-Request', request], { windowsHide: true, stdio: 'ignore' });
        const finished = new Promise<void>(resolve => { stop.once('error', () => resolve()); stop.once('close', () => resolve()); });
        await waitBounded(finished, 10000);
        if (stop.exitCode === null) stop.kill();
      }
      this.child.kill();
      await waitBounded(this.completion, 5000);
      await saveJson(join(this.directory, 'cleanup-timeout.json'), { version: 1, gaps: ['The native worker did not respond to bounded cancellation. Fallback shutdown targeted only its owned helper and identity-checked recorder. PowerPoint was preserved because presentation-scoped cleanup could not be confirmed. Close the private slidevideo presentation manually if it remains open.'] });
    }
    await writeFile(join(this.directory, 'powerpoint.log'), this.log);
    if (this.spawnError) return;
    let cleanup: unknown;
    try { cleanup = await json(join(this.directory, 'cleanup.json')); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    requireCondition(graceful && object(cleanup) && Array.isArray(cleanup.gaps) && cleanup.gaps.length === 0, 'POWERPOINT_CLEANUP', `Native cleanup could not be confirmed. Preserve the diagnostics in ${this.directory} and close only the identified private presentation if necessary.`, 5);
  }
}

function isSupportedNativeEffect(deck: NativeDeck, slide: NativeSlide, effect: NativeSlide['effects'][number]): boolean {
  return [1, 2, 3].includes(effect.trigger) && effect.duration_ms >= 0 && effect.delay_ms >= 0 && effect.repeat_count >= 0 && effect.repeat_count <= 100 && effect.repeat_duration_ms >= 0 && effect.repeat_duration_ms <= 600000 && !deck.media.some(media => media.native_id === slide.native_id && media.shape === effect.shape);
}

function isSupportedNativeMedia(media: NativeDeck['media'][number]): boolean {
  return media.duration_ms > 0 && media.start_ms === 0 && Math.abs(media.end_ms - media.duration_ms) <= 1 && media.autoplay === 0 && media.loop === 0 && media.rewind === 0 && media.fullscreen === 0;
}

function deckCapabilityIssues(deck: NativeDeck): { slide?: string; reason: string }[] {
  const issues: { slide?: string; reason: string }[] = deck.unsupported.map(item => ({
    ...(item.slide ? { slide: item.slide } : {}),
    reason: item.reason,
  }));
  const counts = new Map<string, number>();
  for (const slide of deck.slides) if (slide.id) counts.set(slide.id, (counts.get(slide.id) ?? 0) + 1);
  for (const slide of deck.slides) {
    const label = slide.id || `slide-${slide.native_id}`;
    if (slide.id && (counts.get(slide.id) ?? 0) > 1) {
      issues.push({ slide: label, reason: `Slide name ${slide.id} is ambiguous; use slide-${slide.native_id}` });
    }
    if (slide.transition_duration_ms < 0 || slide.auto_advance !== 0 || slide.hidden !== 0 || slide.interactive !== 0) {
      issues.push({ slide: label, reason: 'Requires manual advancement, visible slides, finite transitions and no interactive animation sequences' });
    }
    for (const effect of slide.effects) {
      if (!isSupportedNativeEffect(deck, slide, effect)) {
        issues.push({ slide: label, reason: 'Contains an unsupported effect; only finite MainSequence animations without unbounded repeats, interactive triggers or video animations are supported' });
        break;
      }
    }
  }
  for (const media of deck.media) {
    if (!isSupportedNativeMedia(media)) {
      const owner = deck.slides.find(slide => slide.native_id === media.native_id);
      issues.push({ slide: owner ? (owner.id || `slide-${owner.native_id}`) : `slide-${media.native_id}`, reason: `Video ${media.id} requires full-source playback with no native trim, autoplay, loop, rewind or fullscreen transform` });
    }
  }
  return issues;
}

export class PowerPointAdapter implements PresentationAdapter {
  readonly id = 'powerpoint';
  readonly version = 'native-2';
  private deck?: NativeDeck;
  private session?: NativeSession;
  private cleanupPromise?: Promise<void>;
  private prepared?: { schedule: Schedule; directory: string; production: ProductionOptions };

  async inspect(file: string): Promise<PresentationInspection> {
    requireCondition(process.platform === 'win32', 'POWERPOINT_PLATFORM', 'PowerPoint .pptx playback requires Windows with installed desktop Microsoft PowerPoint. Run this storyboard locally on that Windows machine.', 3);
    requireCondition(extname(file).toLowerCase() === '.pptx', 'PRESENTATION_ADAPTER', `Unsupported presentation format ${extname(file)}`, 3);
    try { await access(file); } catch { throw new ProductionError('MISSING_DECK', `Cannot read deck ${file}`); }
    const directory = await mkdtemp(join(tmpdir(), 'slidevideo-powerpoint-'));
    const request = join(directory, 'request.json');
    await saveJson(request, { version: 1, mode: 'inspect', directory, deck: resolve(file), deck_sha256: await hashFile(file), parent_pid: process.pid } satisfies NativeRequest);
    const session = new NativeSession(directory, request);
    let completed = false;
    try {
      this.deck = parseDeck(await session.waitFor('result.json', 120000));
      completed = true;
      const unsupported = deckCapabilityIssues(this.deck);
      return {
        dimensions: { width: this.deck.width, height: this.deck.height },
        slides: this.deck.slides.map(slide => {
          const notes = normalizeSpeakerNotes(slide.notes);
          return {
            id: slide.id || `slide-${slide.native_id}`,
            ...(slide.id ? { alias: `slide-${slide.native_id}` } : {}),
            index: slide.index,
            clicks: slide.clicks.length,
            clicks_known: true,
            ...(slide.transition_duration_ms > 0 ? { transition_duration_ms: slide.transition_duration_ms } : {}),
            ...(slide.entry_duration_ms > 0 ? { entry_duration_ms: slide.entry_duration_ms } : {}),
            ...(slide.clicks.length ? { click_durations_ms: [...slide.clicks] } : {}),
            ...(notes ? { notes } : {}),
          };
        }),
        media_ids: [...new Set(this.deck.media.map(media => media.id))],
        ...(this.deck.media.length ? {
          media: this.deck.media.map(media => {
            const owner = this.deck!.slides.find(slide => slide.native_id === media.native_id);
            return {
              id: media.id,
              slide: owner ? (owner.id || `slide-${owner.native_id}`) : `slide-${media.native_id}`,
              sha256: media.sha256,
              duration_ms: media.duration_ms,
            };
          }),
        } : {}),
        files: [resolve(file), helper, packagePath('tools', 'powerpoint', 'Native.cs'), fileURLToPath(import.meta.url)],
        capabilities: ['slide', 'reveal', 'play', 'camera:slide', 'camera:region', 'camera:shape', 'camera:text', 'highlight:region', 'highlight:shape', 'highlight:text', 'underline:region', 'underline:shape', 'underline:text', 'spotlight:region', 'spotlight:shape', 'spotlight:text', 'laser:path', 'laser:region', 'laser:shape', 'laser:text', 'stamp:point', 'stamp:region', 'stamp:shape', 'stamp:text', 'arrow:connector', 'arrow:region', 'arrow:shape', 'arrow:text'],
        ...(unsupported.length ? { unsupported } : {}),
        annotation_targets: this.targets(),
      };
    } finally {
      await session.close();
      if (completed) await rm(directory, { recursive: true, force: true });
    }
  }

  private targets(): PresentationInspection['annotation_targets'] {
    return this.deck!.slides.map(slide => ({
      slide: slide.id || `slide-${slide.native_id}`,
      clicks: slide.clicks.length,
      targets: slide.shapes.map(shape => {
        const textPreview = shape.text ? ` Text: ${JSON.stringify(shape.text.slice(0, 120))}` : '';
        const textIssues = shape.text_unsupported?.length ? ` (text-range unsupported: ${shape.text_unsupported.join('; ')})` : '';
        return {
          identity: String(shape.id),
          description: `Slide ${slide.index} (native ${slide.native_id}), shape ${shape.id}: ${shape.name}. ${shape.unsupported.length ? `Unsupported: ${shape.unsupported.join('; ')}` : `Stationary whole shape, visible from click ${shape.visible_from_click}`}${textPreview}${textIssues}`,
        };
      }),
    }));
  }
  async inspectTargets(_deck: string, _viewport: Viewport): Promise<PresentationInspection['annotation_targets']> {
    requireCondition(this.deck, 'POWERPOINT_INSPECTION', 'Inspect the native deck before discovering annotation targets', 3);
    return this.targets();
  }

  private slide(id: string): NativeSlide {
    const slides = this.deck!.slides.filter(slide => slide.id === id || `slide-${slide.native_id}` === id);
    requireCondition(slides.length === 1, 'SLIDE_REFERENCE', `Native slide ${id} is missing or ambiguous. Use a unique authored Slide.Name or slide-<SlideID>.`);
    return slides[0];
  }
  async validate(story: Storyboard, _inspection: PresentationInspection, options?: { viewport?: Viewport; schedule?: Schedule }): Promise<void> {
    const deck = this.deck;
    const schedule = options?.schedule;
    requireCondition(deck, 'POWERPOINT_INSPECTION', 'Inspect the native deck before validation', 3);
    requireCondition(deck.unsupported.length === 0, 'POWERPOINT_CAPABILITY', deck.unsupported.map(item => `${item.slide ? `Slide ${item.slide}: ` : ''}${item.reason}`).join('\n'), 3);
    for (const slide of deck.slides) {
      requireCondition(slide.transition_duration_ms >= 0 && slide.auto_advance === 0 && slide.hidden === 0 && slide.interactive === 0, 'POWERPOINT_CAPABILITY', `Slide ${slide.id} requires manual advancement, visible slides, finite transitions and no interactive animation sequences`, 3);
      for (const effect of slide.effects) {
        requireCondition(isSupportedNativeEffect(deck, slide, effect), 'POWERPOINT_CAPABILITY', `Slide ${slide.id} contains an unsupported effect. Only finite MainSequence animations without unbounded repeats, interactive triggers or video animations are supported.`, 3);
      }
    }
    for (const media of deck.media) requireCondition(isSupportedNativeMedia(media), 'POWERPOINT_CAPABILITY', `Video ${media.id} requires full-source embedded media with no native trim, autoplay, loop, rewind or fullscreen transform`, 3);
    const slideScenes = story.scenes.filter(isSlideScene);
    const slideSceneIds = new Set(slideScenes.map(scene => scene.id));
    const usedDeckMedia = deckMediaIds(story);
    for (const declaration of story.media) {
      if (!usedDeckMedia.has(declaration.id)) continue;
      const candidates = deck.media.filter(media => media.id === declaration.id);
      requireCondition(candidates.length > 0, 'MEDIA_TARGET', `The native deck has no embedded video named ${declaration.id}`, 3);
      let hash: string;
      try { hash = await hashFile(declaration.src); } catch { throw new ProductionError('MISSING_MEDIA', `Cannot read media ${declaration.src}`); }
      requireCondition(candidates.every(media => media.sha256 === hash), 'MEDIA_SOURCE_MISMATCH', `Storyboard media ${declaration.id} does not match the exact embedded video bytes in the deck`);
    }
    for (const scene of slideScenes) this.slide(scene.slide);
    const actions = [...slideScenes.flatMap(scene => scene.actions), ...slideSceneCues(story).map(cue => ({ ...cue.action, id: cue.id }))];
    for (const action of actions) {
      if (action.type === 'slide') {
        const targetSlide = this.slide(action.target);
        const requiredSettle = slideEntrySettleMs(targetSlide);
        requireCondition((action.duration_ms ?? 0) + 0.1 >= requiredSettle, 'SLIDE_TRANSITION_DURATION', `Slide action ${action.id} must reserve at least ${requiredSettle} ms for ${targetSlide.id} transition and automatic entry animations`, 3);
      }
      if (action.type === 'play') {
        requireCondition((action.rate ?? 1) === 1, 'POWERPOINT_CAPABILITY', `Video action ${action.id} requires playback rate 1 in native PowerPoint playback`, 3);
        requireCondition((action.overflow ?? 'continuous') === 'continuous', 'POWERPOINT_CAPABILITY', `Video action ${action.id} uses overflow ${action.overflow}, which is not supported in native PowerPoint playback`, 3);
      }
    }
    for (const annotation of story.annotations) {
      if (!slideSceneIds.has(annotation.scene)) continue;
      const targets = annotation.target.type === 'path'
        ? annotation.target.points.flatMap(point => 'target' in point ? [point.target] : [])
        : annotation.target.type === 'connector'
          ? [annotation.target.from, annotation.target.to].flatMap(ep => 'target' in ep ? [ep.target] : [])
          : [annotation.target];
      for (const target of targets) {
        requireCondition(
          target.type !== 'element' && target.type !== 'role' && !(target.type === 'text' && target.container?.type === 'element'),
          'ANNOTATION_TARGET',
          `Annotation ${annotation.id} uses a browser selector or ARIA role target. PowerPoint requires an existing shape ID, text target, or normalized region.`,
          3,
        );
      }
    }
    const pptActions = [...slideScenes.flatMap(s => s.actions), ...slideSceneCues(story).map(c => ({ ...c.action, id: c.id }))];
    for (const action of pptActions) {
      if (action.type !== 'camera') continue;
      const target = action.target;
      requireCondition(
        target.type !== 'element' && target.type !== 'role' && !(target.type === 'text' && target.container?.type === 'element'),
        'CAMERA_TARGET',
        `Camera ${action.id} uses a browser selector or ARIA role target. PowerPoint requires an existing shape ID, text target, normalized region, or slide target.`,
        3,
      );
    }
    if (schedule) {
      const projection = needsSplicedAssembly(schedule) ? projectDeckSchedule(story, schedule) : undefined;
      const deckStory = projection?.storyboard ?? story;
      const deckSchedule = projection?.schedule ?? schedule;
      if (!needsSplicedAssembly(schedule) || projection) {
        this.operations(deckStory, deckSchedule);
        const validateSlideTarget = (
          ownerLabel: string,
          code: 'ANNOTATION_TARGET' | 'CAMERA_TARGET',
          slideId: string,
          click: number,
          target: import('../contracts.js').GeometryTarget | { type: 'point'; x: number; y: number },
        ) => {
          const slide = this.slide(slideId);
          if (target.type === 'shape') {
            const candidates = slide.shapes.filter(shape => shape.id === target.id);
            requireCondition(candidates.length === 1, code, `${ownerLabel}, slide ${slideId}: shape ${target.id} is missing or ambiguous`, 3);
            const shape = candidates[0];
            requireCondition(shape.unsupported.length === 0 && click >= shape.visible_from_click, code, `${ownerLabel}, slide ${slideId}, shape ${shape.id} (${shape.name}): ${shape.unsupported.join('; ') || `hidden until click ${shape.visible_from_click}`}`, 3);
          }
          if (target.type === 'text') {
            const needle = target.text.trim().replace(/\s+/g, ' ');
            let shapes: NativeShape[];
            if (target.container) {
              requireCondition(target.container.type === 'shape', code, `${ownerLabel}: PowerPoint text container requires a shape ID`, 3);
              const containerId = target.container.id;
              const candidates = slide.shapes.filter(shape => shape.id === containerId);
              requireCondition(candidates.length === 1, code, `${ownerLabel}, slide ${slideId}: shape ${containerId} is missing or ambiguous`, 3);
              const shape = candidates[0];
              const issues = [...shape.unsupported, ...(shape.text_unsupported ?? [])];
              requireCondition(issues.length === 0 && click >= shape.visible_from_click && Boolean(shape.text), code, `${ownerLabel}, slide ${slideId}, shape ${shape.id} (${shape.name}): ${issues.join('; ') || (click < shape.visible_from_click ? `hidden until click ${shape.visible_from_click}` : 'shape contains no text')}`, 3);
              shapes = [shape];
            } else {
              shapes = slide.shapes.filter(shape => shape.unsupported.length === 0 && (shape.text_unsupported ?? []).length === 0 && click >= shape.visible_from_click && Boolean(shape.text));
            }
            const matches: { shape: NativeShape; pos: number }[] = [];
            for (const shape of shapes) {
              const text = shape.text ?? '';
              let pos = text.indexOf(needle);
              while (pos >= 0) {
                matches.push({ shape, pos });
                pos = text.indexOf(needle, pos + 1);
              }
            }
            if (matches.length === 0) {
              const unsupportedMatch = !target.container
                ? slide.shapes.find(shape => shape.unsupported.length === 0 && (shape.text_unsupported ?? []).length > 0 && click >= shape.visible_from_click && (shape.text ?? '').includes(needle))
                : undefined;
              const detail = unsupportedMatch
                ? `shape ${unsupportedMatch.id} (${unsupportedMatch.name}): ${(unsupportedMatch.text_unsupported ?? []).join('; ')}`
                : `text ${JSON.stringify(needle)} not found in visible supported shapes`;
              requireCondition(false, code, `${ownerLabel}, slide ${slideId}: ${detail}`, 3);
            }
            requireCondition(target.occurrence !== undefined || matches.length === 1, code, `${ownerLabel}, slide ${slideId}: text ${JSON.stringify(needle)} matched ${matches.length} times; specify container or occurrence`, 3);
            const selected = matches[(target.occurrence ?? 1) - 1];
            requireCondition(selected !== undefined, code, `${ownerLabel}, slide ${slideId}: text occurrence ${target.occurrence} does not exist`, 3);
          }
        };
        for (const annotation of deckSchedule.annotations) {
          const targets = annotation.target.type === 'path'
            ? annotation.target.points.flatMap(point => 'target' in point ? [point.target] : [])
            : annotation.target.type === 'connector'
              ? [annotation.target.from, annotation.target.to].flatMap(ep => 'target' in ep ? [ep.target] : [])
              : [annotation.target];
          for (const target of targets) {
            validateSlideTarget(`Annotation ${annotation.id}`, 'ANNOTATION_TARGET', annotation.slide, annotation.click, target);
          }
        }
        for (const cam of deckSchedule.camera ?? []) {
          validateSlideTarget(`Camera ${cam.id}`, 'CAMERA_TARGET', cam.slide, cam.click, cam.target);
        }
      }
    }
    else if (!story.cues.some(cue => cue.action.type === 'slide' || cue.action.type === 'reveal')) {
      for (const scene of slideScenes) {
        let slide = this.slide(scene.slide); let click = 0;
        for (const action of scene.actions) {
          if (action.type === 'slide') { slide = this.slide(action.target); click = 0; }
          if (action.type === 'reveal') {
            requireCondition(action.click === click + 1 && action.click <= slide.clicks.length && (action.duration_ms ?? 0) + 0.1 >= slide.clicks[action.click - 1], 'REVEAL_TARGET', `Reveal ${action.id} must execute the next native click on ${slide.id} and include its complete duration`, 3); click = action.click;
          }
          if (action.type === 'play') requireCondition(deck.media.filter(media => media.native_id === slide.native_id && media.id === action.media).length === 1, 'MEDIA_TARGET', `Video ${action.media} is missing or ambiguous on slide ${slide.id}`, 3);
        }
      }
    }
  }
  private operations(story: Storyboard, schedule: Schedule): NativeOperation[] {
    const operations: NativeOperation[] = [];
    let slide: NativeSlide | undefined; let click = 0;
    for (const item of schedule.actions) {
      const action = item.action;
      if (action.type === 'slide') {
        slide = this.slide(action.target); click = 0;
        const requiredSettle = item.start_ms > 0 ? slideEntrySettleMs(slide) : slide.entry_duration_ms;
        if (item.start_ms > 0 && !item.id.endsWith(':slide')) {
          requireCondition((action.duration_ms ?? 0) + 0.1 >= requiredSettle, 'SLIDE_TRANSITION_DURATION', `Slide action ${item.id} must reserve at least ${requiredSettle} ms for ${slide.id} transition and automatic entry animations`, 3);
        }
        const settleMs = Math.max(action.duration_ms ?? 0, requiredSettle);
        requireCondition(item.start_ms + settleMs <= schedule.duration_ms + 0.1, 'SLIDE_TRANSITION_DURATION', `Slide ${item.id} requires ${settleMs} ms to settle on ${slide.id}, exceeding the resolved schedule duration`, 3);
        operations.push({ id: item.id, scene: item.scene, type: 'slide', at_ms: item.start_ms, end_ms: item.start_ms + settleMs, native_id: slide.native_id, settle_ms: settleMs });
      }
      if (action.type === 'reveal') {
        const durationMs = action.duration_ms ?? 0;
        requireCondition(slide && action.click === click + 1 && action.click <= slide.clicks.length && durationMs + 0.1 >= slide.clicks[action.click - 1], 'REVEAL_TARGET', `Reveal ${item.id} must execute the next native click and include its complete duration`, 3);
        operations.push({ id: item.id, scene: item.scene, type: 'reveal', at_ms: item.start_ms, end_ms: item.end_ms, native_id: slide.native_id, click: action.click, settle_ms: durationMs }); click = action.click;
      }
      if (action.type === 'play') {
        const candidates = this.deck!.media.filter(media => media.id === action.media && media.native_id === slide?.native_id);
        const declaration = story.media.find(media => media.id === action.media);
        const source = schedule.media.find(media => media.id === action.media);
        requireCondition(candidates.length === 1 && declaration && source, 'MEDIA_TARGET', `Video ${action.media} is missing or ambiguous on the active native slide`, 3);
        requireCondition(Math.abs(source.duration_ms - candidates[0].duration_ms) <= 100, 'MEDIA_SOURCE_MISMATCH', `Native video duration differs from source for ${action.media}`);
        const trimStart = action.trim_start_ms ?? 0;
        const trimEnd = action.trim_end_ms ?? source.duration_ms;
        operations.push({ id: item.id, scene: item.scene, type: 'play', at_ms: item.start_ms, end_ms: item.end_ms, native_id: candidates[0].native_id, shape: candidates[0].shape, source_duration_ms: source.duration_ms, trim_start_ms: trimStart, trim_end_ms: trimEnd, frame_period_ms: 0 });
      }
    }
    for (const [index, operation] of operations.entries()) for (const next of operations.slice(index + 1)) {
      const overlaps = operation.type === 'play' ? next.type === 'slide' || next.type === 'play' : next.type !== 'play';
      requireCondition(!overlaps || next.at_ms >= operation.end_ms, 'ACTION_CONFLICT', `Native operations ${operation.id} and ${next.id} overlap`);
    }
    return operations;
  }
  async prepare(story: Storyboard, schedule: Schedule, directory: string, production: ProductionOptions = { verify_timing: false, output: defaultVideoOutput }): Promise<void> {
    await this.openPlayback(story, schedule, directory, 'record', production.output, production.verify_timing);
    this.prepared = { schedule, directory: resolve(directory), production };
  }
  async startPreview(story: Storyboard, schedule: Schedule, directory: string, _parentOrigin?: string, viewport: Viewport = defaultViewport): Promise<NativePreview> {
    await this.openPlayback(story, schedule, directory, 'preview', { ...viewport, fps: defaultVideoOutput.fps }, false);
    return nativePreview((command, positionMs) => this.session!.preview(command, positionMs));
  }
  private async openPlayback(story: Storyboard, schedule: Schedule, directory: string, mode: 'record' | 'preview', output: VideoOutput, verifyTiming: boolean) {
    requireCondition(this.deck, 'POWERPOINT_INSPECTION', 'Inspect the native deck before playback', 3);
    requireCondition(!this.session, 'POWERPOINT_SESSION', 'This native adapter already owns a session', 5);
    directory = resolve(directory);
    await mkdir(directory, { recursive: true });
    const operations = this.operations(story, schedule);
    if (verifyTiming) for (const operation of operations) if (operation.type === 'play') {
      const clip = this.deck.media.find(media => media.native_id === operation.native_id && media.shape === operation.shape)!;
      operation.frame_period_ms = await videoFramePeriod(story.media.find(media => media.id === clip.id)!.src);
      requireCondition(operation.frame_period_ms > 0 && operation.frame_period_ms <= 100, 'SOURCE_FRAME_TIMING', `Cannot bound native video source frame timing for ${clip.id}`, 3);
    }
    const media = this.deck.media.flatMap(clip => {
      const source = story.media.find(media => media.id === clip.id);
      return source ? [{ ...clip, src: source.src }] : [];
    });
    const request = join(directory, 'request.json');
    const geometry_requests = geometryRequests(schedule).map(item => ({ ...item, native_id: this.slide(item.slide).native_id }));
    const static_skips = mode === 'record' && !verifyTiming
      ? planStaticSkips(
        operations.map<DynamicWindow>(operation => ({ start_ms: operation.at_ms, end_ms: operation.end_ms })),
        geometry_requests.flatMap(item => [item.start_ms, item.end_ms]),
        schedule.duration_ms,
      )
      : [];
    const capture = mode === 'record' ? { ffmpeg: executable('ffmpeg'), ffprobe: executable('ffprobe') } : {};
    await saveJson(request, { version: 1, mode, directory, deck: story.deck!, deck_sha256: this.deck.deck_sha256, parent_pid: process.pid, operations, geometry_requests, media, output, duration_ms: schedule.duration_ms, verify_timing: verifyTiming, static_skips, ...capture } satisfies NativeRequest);
    this.session = new NativeSession(directory, request);
    await this.session.waitFor('prepared.json', hasStageDeadline() ? undefined : 120000);
  }
  async execute(progress?: ProgressReporter): Promise<VisualArtifact> {
    requireCondition(this.session && this.prepared, 'POWERPOINT_SESSION', 'Prepare the native presentation before execution', 5);
    const { schedule, directory, production } = this.prepared;
    progress?.('Recording native PowerPoint presentation');
    await writeFile(join(directory, 'start'), 'start\n');
    const observed = parseEvidence(await this.session.waitFor('result.json', hasStageDeadline() ? undefined : schedule.duration_ms + 90000), directory, production.verify_timing, geometryRequests(schedule), production.output);
    const properties = await probe(observed.file);
    requireCondition(properties.width === production.output.width && properties.height === production.output.height && !properties.has_audio, 'CAPTURE_DIMENSIONS', 'Native capture must contain the requested audience dimensions and no audio', 5);
    progress?.(production.verify_timing ? 'Verifying captured timing' : 'Locating capture origin; per-cue timing verification skipped');
    const timing = production.verify_timing ? await calibrate(observed.file, observed.markers, observed.references, schedule.duration_ms, directory) : await estimateOrigin(observed.file, observed.markers, schedule.duration_ms, directory);
    let finalProperties = properties;
    if (!production.verify_timing && observed.applied_skips?.length) {
      await remapCaptureTimestamps(observed.file, timing.mapping.offset_ms, observed.applied_skips);
      finalProperties = await probe(observed.file);
    }
    const visual: VisualArtifact = { version: 1, file: observed.file, properties: finalProperties, events: observed.events, ...(observed.annotation_geometry.length ? { annotation_geometry: observed.annotation_geometry } : {}), origin: { method: production.verify_timing ? 'decoded_markers' : 'opening_markers', uncertainty_ms: timing.uncertainty_ms, mapping: timing.mapping }, timing, provenance: { adapter: this.id, version: this.version, dependencies: observed.dependencies } };
    await saveJson(join(directory, 'visual.json'), visual);
    requireCondition(!production.verify_timing || timing.status === 'accepted', 'TIMING_ACCEPTANCE', 'Native capture completed but decoded timing evidence failed. See calibration.json.', 6);
    return visual;
  }
  cleanup(): Promise<void> {
    return this.cleanupPromise ??= this.session?.close() ?? Promise.resolve();
  }
}
