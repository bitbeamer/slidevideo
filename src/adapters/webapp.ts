import './browser-runtime.js';
import { chromium, type Browser, type BrowserContext, type CDPSession, type Locator, type Page } from 'playwright';
import { spawn, type ChildProcess } from 'node:child_process';
import { access, mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  defaultVideoOutput,
  normalizeSpeakerNotes,
  type AnnotationGeometry,
  type FlowDeclaration,
  type GeometryRequest,
  type KeyframeCursorEvent,
  type KeyframeFlowManifest,
  type KeyframeFrame,
  type ObservedEvent,
  type PresentationAdapter,
  type PresentationInspection,
  type ProductionOptions,
  type ProgressReporter,
  type Rectangle,
  type Schedule,
  type Storyboard,
  type Viewport,
  type VisualArtifact,
  type WebAppLocator,
  type WebAppOp,
  type WebAppServerConfig,
} from '../contracts.js';
import { geometryRequests } from '../annotation-paint.js';
import { planStaticSkips, remapCaptureTimestamps, type AppliedSkip, type DynamicWindow } from './capture-compression.js';
import { estimateOrigin, type Marker } from '../calibration.js';
import { digest, executionSignal, probe, saveJson } from '../media.js';
import { ProductionError, requireCondition } from '../errors.js';
import { executable } from '../executables.js';
import { isSlideScene, slideSceneCues } from '../standalone-media.js';

export type WebAppStepContext = {
  page: Page;
  context: BrowserContext;
  env: Readonly<Record<string, string | undefined>>;
  baseUrl: string;
  click: (target: string | Locator, options?: { glideMs?: number; pauseMs?: number; timeoutMs?: number }) => Promise<void>;
  hover: (target: string | Locator, options?: { glideMs?: number; timeoutMs?: number }) => Promise<void>;
};

export type WebAppStep = {
  id?: string;
  duration_ms?: number;
  run: (ctx: WebAppStepContext) => Promise<void> | void;
};

export type WebAppBeat = {
  id: string;
  notes?: string;
  duration_ms?: number;
  run?: (ctx: WebAppStepContext) => Promise<void> | void;
  steps?: WebAppStep[];
};

export type WebAppFlow = {
  url: string;
  locale?: string;
  cursor?: boolean | { color?: string };
  storage_state?: string;
  server?: WebAppServerConfig;
  setup?: (ctx: WebAppStepContext) => Promise<void> | void;
  beats: WebAppBeat[];
};

const targetIdPattern = /^[a-zA-Z][a-zA-Z0-9_-]*$/;
const capabilities = [
  'slide', 'reveal',
  'camera:slide', 'camera:region', 'camera:element', 'camera:role', 'camera:text',
  'highlight:region', 'highlight:element', 'highlight:role', 'highlight:text',
  'underline:region', 'underline:element', 'underline:role', 'underline:text',
  'spotlight:region', 'spotlight:element', 'spotlight:role', 'spotlight:text',
  'laser:path', 'laser:region', 'laser:element', 'laser:role', 'laser:text',
  'stamp:point', 'stamp:region', 'stamp:element', 'stamp:role', 'stamp:text',
  'arrow:connector', 'arrow:region', 'arrow:element', 'arrow:role', 'arrow:text',
];

function validateBaseUrl(raw: unknown, deck: string): string {
  requireCondition(typeof raw === 'string' && raw.trim().length > 0, 'DECK_SYNTAX', `Web app flow ${deck} requires a non-empty url string`);
  let parsed: URL;
  try { parsed = new URL(raw.trim()); }
  catch { throw new ProductionError('DECK_SYNTAX', `Web app flow ${deck} has invalid url`); }
  requireCondition(parsed.protocol === 'http:' || parsed.protocol === 'https:', 'DECK_SYNTAX', `Web app flow ${deck} url must use http:// or https://`);
  return parsed.href.replace(/\/+$/, '');
}

async function collectLocalModuleFiles(entryFile: string): Promise<string[]> {
  const visited = new Set<string>();
  const queue = [resolve(entryFile)];
  const importPattern = /(?:import|export)\s+(?:[^'"`]*?\s+from\s+)?['"](\.[^'"`]+)['"]|import\(\s*['"](\.[^'"`]+)['"]\s*\)/g;
  while (queue.length) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    let source: string;
    try { source = await readFile(current, 'utf8'); }
    catch { continue; }
    for (const match of source.matchAll(importPattern)) {
      const spec = match[1] ?? match[2];
      if (!spec) continue;
      const base = resolve(dirname(current), spec);
      for (const candidate of [base, `${base}.mjs`, `${base}.js`, `${base}.cjs`, `${base}.json`]) {
        try {
          const info = await stat(candidate);
          if (info.isFile()) {
            if (!visited.has(candidate)) queue.push(candidate);
            break;
          }
        } catch {}
      }
    }
  }
  return [...visited].sort();
}

const ignoredServerInputDirs = new Set(['.git', '.slidevideo', '.venv', 'node_modules', 'runs']);

async function collectServerInputFiles(server: WebAppServerConfig | undefined, owner: string): Promise<string[]> {
  if (!server?.inputs?.length) return [];
  const files = new Set<string>();
  const seenFiles = new Set<string>();
  const visitedDirs = new Set<string>();
  const walk = async (targetPath: string) => {
    let info;
    try { info = await stat(targetPath); }
    catch { throw new ProductionError('MISSING_INPUT', `Cannot read managed server input ${targetPath} referenced by ${owner}`); }
    if (info.isFile()) {
      const canonical = await realpath(targetPath);
      if (!seenFiles.has(canonical)) {
        seenFiles.add(canonical);
        files.add(targetPath);
      }
      return;
    }
    if (info.isDirectory()) {
      const canonical = await realpath(targetPath);
      if (visitedDirs.has(canonical)) return;
      visitedDirs.add(canonical);
      for (const entry of await readdir(targetPath, { withFileTypes: true })) {
        if ((entry.isDirectory() || entry.isSymbolicLink()) && ignoredServerInputDirs.has(entry.name)) continue;
        await walk(join(targetPath, entry.name));
      }
    }
  };
  for (const entry of server.inputs) await walk(entry);
  return [...files].sort();
}

function validateServerConfig(raw: unknown, baseDir: string | undefined, owner: string): WebAppServerConfig | undefined {
  if (raw === undefined) return undefined;
  requireCondition(raw && typeof raw === 'object', 'DECK_SYNTAX', `Web app flow ${owner} server must be an object`);
  const candidate = raw as Partial<WebAppServerConfig>;
  requireCondition(typeof candidate.command === 'string' && candidate.command.trim().length > 0, 'DECK_SYNTAX', `Web app flow ${owner} server.command must be a non-empty string`);
  requireCondition(candidate.cwd === undefined || (typeof candidate.cwd === 'string' && candidate.cwd.trim().length > 0), 'DECK_SYNTAX', `Web app flow ${owner} server.cwd must be a non-empty string`);
  const ready_url = candidate.ready_url !== undefined ? validateBaseUrl(candidate.ready_url, `${owner} server.ready_url`) : undefined;
  requireCondition(
    candidate.timeout_ms === undefined || (typeof candidate.timeout_ms === 'number' && Number.isFinite(candidate.timeout_ms) && candidate.timeout_ms > 0),
    'DECK_SYNTAX',
    `Web app flow ${owner} server.timeout_ms must be a positive number`,
  );
  requireCondition(
    candidate.inputs === undefined || (Array.isArray(candidate.inputs) && candidate.inputs.length > 0 && candidate.inputs.every(item => typeof item === 'string' && item.trim().length > 0)),
    'DECK_SYNTAX',
    `Web app flow ${owner} server.inputs must be a non-empty array of non-empty paths`,
  );
  const cwd = candidate.cwd ? (baseDir ? resolve(baseDir, candidate.cwd.trim()) : resolve(candidate.cwd.trim())) : undefined;
  const inputBase = cwd ?? baseDir;
  const inputs = candidate.inputs?.map(item => inputBase ? resolve(inputBase, item.trim()) : resolve(item.trim()));
  return {
    command: candidate.command.trim(),
    ...(cwd ? { cwd } : {}),
    ...(ready_url ? { ready_url } : {}),
    ...(candidate.timeout_ms !== undefined ? { timeout_ms: candidate.timeout_ms } : {}),
    ...(inputs ? { inputs } : {}),
  };
}

async function validateStorageStatePath(rawPath: string, baseDir: string | undefined, owner: string): Promise<string> {
  requireCondition(typeof rawPath === 'string' && rawPath.trim().length > 0, 'DECK_SYNTAX', `Web app flow ${owner} storage_state must be a non-empty path`);
  const storageState = baseDir ? resolve(baseDir, rawPath.trim()) : resolve(rawPath.trim());
  let info;
  try { info = await stat(storageState); }
  catch { throw new ProductionError('MISSING_DECK', `Cannot read storage_state ${rawPath} referenced by ${owner}`); }
  requireCondition(info.isFile(), 'DECK_SYNTAX', `storage_state ${rawPath} must be a regular file`, 3);
  if (process.platform !== 'win32') {
    requireCondition((info.mode & 0o077) === 0, 'CREDENTIAL_PERMISSIONS', `storage_state ${rawPath} must not be group- or world-accessible (run chmod 600)`, 3);
  }
  return storageState;
}

function validateOpLocator(op: WebAppLocator, required: boolean, label: string) {
  const hasAny = op.selector !== undefined || op.role !== undefined || op.text !== undefined;
  if (required) requireCondition(hasAny, 'DECK_SYNTAX', `${label} requires selector, role, or text`);
  if (op.name !== undefined) requireCondition(op.role !== undefined, 'DECK_SYNTAX', `${label} name requires role`);
}

function validateWebAppOp(op: WebAppOp, label: string) {
  switch (op.op) {
    case 'navigate':
      validateBaseUrl(op.url, label);
      return;
    case 'click':
    case 'hover':
      validateOpLocator(op, true, label);
      return;
    case 'fill':
    case 'type':
      validateOpLocator(op, true, label);
      requireCondition((op.value !== undefined) !== (op.env !== undefined), 'DECK_SYNTAX', `${label} requires exactly one of value or env`);
      return;
    case 'press':
      validateOpLocator(op, false, label);
      return;
    case 'scroll':
      validateOpLocator(op, false, label);
      return;
    case 'select':
      validateOpLocator(op, true, label);
      requireCondition(op.value !== undefined || op.label !== undefined, 'DECK_SYNTAX', `${label} requires value or label`);
      return;
    case 'wait_for':
      validateOpLocator(op, false, label);
      requireCondition(
        op.selector !== undefined || op.role !== undefined || op.text !== undefined || op.url !== undefined,
        'DECK_SYNTAX',
        `${label} requires selector, role, text, or url`,
      );
      return;
    case 'wait':
      requireCondition(Number.isFinite(op.duration_ms) && op.duration_ms >= 0, 'DECK_SYNTAX', `${label} duration_ms must be non-negative`);
      return;
  }
}

function resolveOpLocator(page: Page, op: WebAppLocator): Locator {
  let loc: Locator;
  if (op.selector !== undefined) {
    loc = page.locator(op.selector);
  } else if (op.role !== undefined) {
    loc = page.getByRole(op.role as Parameters<Page['getByRole']>[0], op.name !== undefined ? { name: op.name } : undefined);
  } else {
    loc = page.getByText(op.text!);
  }
  return op.occurrence !== undefined ? loc.nth(op.occurrence - 1) : loc.first();
}

function resolveOpInputValue(op: { value?: string; env?: string }, env: Readonly<Record<string, string | undefined>>): string {
  if (op.value !== undefined) return op.value;
  const value = env[op.env!];
  requireCondition(value !== undefined && value.length > 0, 'MISSING_ENV', `Environment variable ${op.env} is not set for declarative web app flow`, 3);
  return value!;
}

function isPlaywrightTimeoutError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || /Timeout \d+ms exceeded/i.test(error.message));
}

async function runWebAppOps(ops: WebAppOp[], ctx: WebAppStepContext) {
  const { page, env } = ctx;
  for (const op of ops) {
    const timeout = 'timeout_ms' in op && op.timeout_ms !== undefined ? op.timeout_ms : 15000;
    switch (op.op) {
      case 'navigate':
        await page.goto(op.url, { waitUntil: op.wait_until ?? 'domcontentloaded', timeout });
        break;
      case 'click': {
        const loc = resolveOpLocator(page, op);
        if (op.optional) {
          try { await loc.waitFor({ state: 'visible', timeout }); }
          catch (error) {
            if (isPlaywrightTimeoutError(error)) break;
            throw error;
          }
        }
        await ctx.click(loc, { timeoutMs: timeout });
        break;
      }
      case 'hover': {
        const loc = resolveOpLocator(page, op);
        if (op.optional) {
          try { await loc.waitFor({ state: 'visible', timeout }); }
          catch (error) {
            if (isPlaywrightTimeoutError(error)) break;
            throw error;
          }
        }
        await ctx.hover(loc, { timeoutMs: timeout });
        break;
      }
      case 'fill': {
        const loc = resolveOpLocator(page, op);
        await loc.waitFor({ state: 'visible', timeout });
        if (op.clear) await loc.clear({ timeout });
        await loc.fill(resolveOpInputValue(op, env), { timeout });
        break;
      }
      case 'type': {
        const loc = resolveOpLocator(page, op);
        await loc.waitFor({ state: 'visible', timeout });
        await ctx.click(loc, { timeoutMs: timeout });
        await loc.pressSequentially(resolveOpInputValue(op, env), { delay: op.delay_ms ?? 35, timeout });
        break;
      }
      case 'press':
        if (op.selector !== undefined || op.role !== undefined || op.text !== undefined) {
          const loc = resolveOpLocator(page, op);
          await loc.press(op.key, { timeout });
        } else {
          await page.keyboard.press(op.key);
        }
        break;
      case 'scroll':
        if (op.selector !== undefined || op.role !== undefined || op.text !== undefined) {
          const loc = resolveOpLocator(page, op);
          await loc.scrollIntoViewIfNeeded({ timeout });
        } else {
          await page.evaluate(({ x, y, behavior }) => {
            window.scrollBy({ left: x, top: y, behavior });
          }, { x: op.x ?? 0, y: op.y ?? 400, behavior: op.behavior ?? 'smooth' });
        }
        break;
      case 'select': {
        const loc = resolveOpLocator(page, op);
        await loc.waitFor({ state: 'visible', timeout });
        await loc.selectOption(op.value !== undefined ? { value: op.value } : { label: op.label! }, { timeout });
        break;
      }
      case 'wait_for':
        try {
          if (op.url !== undefined) {
            await page.waitForURL(op.url, { timeout });
          }
          if (op.selector !== undefined || op.role !== undefined || op.text !== undefined) {
            const loc = resolveOpLocator(page, op);
            await loc.waitFor({ state: op.state ?? 'visible', timeout });
          }
        } catch (error) {
          if (op.optional && isPlaywrightTimeoutError(error)) break;
          throw error;
        }
        break;
      case 'wait':
        await page.waitForTimeout(op.duration_ms);
        break;
    }
  }
}

export async function compileDeclarativeFlow(decl: Extract<FlowDeclaration, { url: string }>): Promise<{ flow: WebAppFlow; storageState?: string }> {
  const label = `flow "${decl.id}"`;
  const url = validateBaseUrl(decl.url, label);
  const server = validateServerConfig(decl.server, undefined, label);
  const storageState = decl.storage_state !== undefined
    ? await validateStorageStatePath(decl.storage_state, undefined, label)
    : undefined;
  const setupOps = decl.setup ?? [];
  setupOps.forEach((op, idx) => validateWebAppOp(op, `${label} setup[${idx}]`));
  const ids = new Set<string>();
  const beats: WebAppBeat[] = decl.beats.map((beat, index) => {
    requireCondition(targetIdPattern.test(beat.id), 'SLIDE_ID', `Beat ${index + 1} in ${label} has invalid id ${beat.id}`);
    requireCondition(!ids.has(beat.id), 'SLIDE_ID', `Duplicate beat id ${beat.id} in ${label}`);
    ids.add(beat.id);
    const beatOps = beat.ops ?? [];
    beatOps.forEach((op, idx) => validateWebAppOp(op, `${label} beat "${beat.id}" ops[${idx}]`));
    const steps: WebAppStep[] = (beat.steps ?? []).map((step, stepIndex) => {
      step.ops.forEach((op, idx) => validateWebAppOp(op, `${label} beat "${beat.id}" step ${stepIndex + 1} ops[${idx}]`));
      return {
        ...(step.id ? { id: step.id } : {}),
        ...(step.duration_ms !== undefined ? { duration_ms: step.duration_ms } : {}),
        run: async ctx => { await runWebAppOps(step.ops, ctx); },
      };
    });
    const run = beatOps.length
      ? async (ctx: WebAppStepContext) => {
          if (ctx.page.url() === 'about:blank' && beatOps[0]?.op !== 'navigate') {
            await ctx.page.goto(url, { waitUntil: 'domcontentloaded' });
          }
          await runWebAppOps(beatOps, ctx);
        }
      : undefined;
    return {
      id: beat.id,
      ...(beat.notes !== undefined ? { notes: beat.notes } : {}),
      ...(beat.duration_ms !== undefined ? { duration_ms: beat.duration_ms } : {}),
      ...(run ? { run } : {}),
      steps,
    };
  });
  const setup = setupOps.length
    ? async (ctx: WebAppStepContext) => {
        if (setupOps[0]?.op !== 'navigate') {
          await ctx.page.goto(url, { waitUntil: 'domcontentloaded' });
        }
        await runWebAppOps(setupOps, ctx);
      }
    : undefined;
  return {
    flow: {
      url,
      locale: decl.locale?.trim(),
      cursor: decl.cursor,
      storage_state: decl.storage_state,
      ...(server ? { server } : {}),
      setup,
      beats,
    },
    storageState,
  };
}

export async function inspectWebAppFlow(decl: Extract<FlowDeclaration, { url: string }>): Promise<PresentationInspection> {
  const { flow, storageState } = await compileDeclarativeFlow(decl);
  const slides = flow.beats.map((beat, index) => {
    const notes = normalizeSpeakerNotes(beat.notes);
    const clickDurations = beat.steps?.length && beat.steps.some(step => step.duration_ms !== undefined)
      ? beat.steps.map(step => step.duration_ms ?? 0)
      : undefined;
    return {
      id: beat.id,
      index: index + 1,
      clicks: beat.steps?.length ?? 0,
      clicks_known: true,
      ...(beat.duration_ms !== undefined ? { transition_duration_ms: beat.duration_ms } : {}),
      ...(clickDurations ? { click_durations_ms: clickDurations } : {}),
      ...(notes ? { notes } : {}),
    };
  });
  const serverInputs = await collectServerInputFiles(flow.server, `flow "${decl.id}"`);
  const files = [...new Set([...(storageState ? [storageState] : []), ...serverInputs])];
  return { slides, media_ids: [], files, capabilities };
}

export async function loadWebAppFlow(deck: string): Promise<{ flow: WebAppFlow; file: string; storageState?: string }> {
  const file = resolve(deck);
  try { await access(file); }
  catch { throw new ProductionError('MISSING_DECK', `Cannot read web app flow ${deck}`); }
  let imported: Record<string, unknown>;
  try {
    imported = await import(`${pathToFileURL(file).href}?v=${Date.now()}`) as Record<string, unknown>;
  } catch (error) {
    throw new ProductionError('DECK_SYNTAX', `Cannot load web app flow ${deck}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const candidate = (imported.default ?? imported.flow) as Partial<WebAppFlow> | undefined;
  requireCondition(candidate && typeof candidate === 'object', 'DECK_SYNTAX', `Web app flow ${deck} must export a default flow object`);
  const url = validateBaseUrl(candidate.url, deck);
  requireCondition(Array.isArray(candidate.beats) && candidate.beats.length > 0, 'DECK_SYNTAX', `Web app flow ${deck} requires a non-empty beats array`);
  requireCondition(candidate.locale === undefined || (typeof candidate.locale === 'string' && candidate.locale.trim().length > 0), 'DECK_SYNTAX', `Web app flow ${deck} locale must be a non-empty string`);
  requireCondition(
    candidate.cursor === undefined || typeof candidate.cursor === 'boolean' || (typeof candidate.cursor === 'object' && candidate.cursor !== null && (candidate.cursor.color === undefined || typeof candidate.cursor.color === 'string')),
    'DECK_SYNTAX',
    `Web app flow ${deck} cursor must be a boolean or { color?: string }`,
  );
  requireCondition(candidate.setup === undefined || typeof candidate.setup === 'function', 'DECK_SYNTAX', `Web app flow ${deck} setup must be a function`);
  const server = validateServerConfig(candidate.server, dirname(file), deck);
  let storageState: string | undefined;
  if (candidate.storage_state !== undefined) {
    storageState = await validateStorageStatePath(candidate.storage_state, dirname(file), deck);
  }
  const ids = new Set<string>();
  const beats: WebAppBeat[] = candidate.beats.map((beat, index) => {
    requireCondition(beat && typeof beat === 'object', 'DECK_SYNTAX', `Beat ${index + 1} in ${deck} must be an object`);
    requireCondition(typeof beat.id === 'string' && targetIdPattern.test(beat.id), 'SLIDE_ID', `Beat ${index + 1} in ${deck} has invalid id ${String(beat.id)}`);
    requireCondition(!ids.has(beat.id), 'SLIDE_ID', `Duplicate beat id ${beat.id} in ${deck}`);
    ids.add(beat.id);
    requireCondition(beat.run === undefined || typeof beat.run === 'function', 'DECK_SYNTAX', `Beat ${beat.id} run must be a function`);
    requireCondition(beat.notes === undefined || typeof beat.notes === 'string', 'DECK_SYNTAX', `Beat ${beat.id} notes must be a string`);
    requireCondition(beat.duration_ms === undefined || (typeof beat.duration_ms === 'number' && Number.isFinite(beat.duration_ms) && beat.duration_ms >= 0), 'DECK_SYNTAX', `Beat ${beat.id} duration_ms must be a non-negative number`);
    const steps: WebAppStep[] = (beat.steps ?? []).map((step, stepIndex) => {
      requireCondition(step && typeof step === 'object' && typeof step.run === 'function', 'DECK_SYNTAX', `Beat ${beat.id} step ${stepIndex + 1} must have a run function`);
      requireCondition(step.duration_ms === undefined || (typeof step.duration_ms === 'number' && Number.isFinite(step.duration_ms) && step.duration_ms >= 0), 'DECK_SYNTAX', `Beat ${beat.id} step ${stepIndex + 1} duration_ms must be a non-negative number`);
      return step;
    });
    return { ...beat, steps };
  });
  return { flow: { url, locale: candidate.locale?.trim(), cursor: candidate.cursor, storage_state: candidate.storage_state, ...(server ? { server } : {}), setup: candidate.setup, beats }, file, storageState };
}

export async function inspectWebApp(deck: string): Promise<PresentationInspection> {
  const { flow, file, storageState } = await loadWebAppFlow(deck);
  const slides = flow.beats.map((beat, index) => {
    const notes = normalizeSpeakerNotes(beat.notes);
    const clickDurations = beat.steps?.length && beat.steps.some(step => step.duration_ms !== undefined)
      ? beat.steps.map(step => step.duration_ms ?? 0)
      : undefined;
    return {
      id: beat.id,
      index: index + 1,
      clicks: beat.steps?.length ?? 0,
      clicks_known: true,
      ...(beat.duration_ms !== undefined ? { transition_duration_ms: beat.duration_ms } : {}),
      ...(clickDurations ? { click_durations_ms: clickDurations } : {}),
      ...(notes ? { notes } : {}),
    };
  });
  const moduleFiles = await collectLocalModuleFiles(file);
  const serverInputs = await collectServerInputFiles(flow.server, deck);
  const files = [...new Set([...moduleFiles, ...(storageState ? [storageState] : []), ...serverInputs])];
  return { slides, media_ids: [], files, capabilities };
}

export function validateWebApp(story: Storyboard, inspection: PresentationInspection, options?: { viewport?: Viewport; schedule?: Schedule }) {
  const schedule = options?.schedule;
  const slideScenes = story.scenes.filter(isSlideScene);
  const slideSceneIds = new Set(slideScenes.map(scene => scene.id));
  for (const scene of slideScenes) {
    requireCondition(inspection.slides.some(s => s.id === scene.slide), 'SLIDE_REFERENCE', `Scene ${scene.id} has unknown beat ${scene.slide}`);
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
        target.type !== 'shape' && !(target.type === 'text' && target.container?.type === 'shape'),
        'ANNOTATION_TARGET',
        `Annotation ${annotation.id} uses a PowerPoint shape target unsupported by WebApp flows`,
        3,
        { annotation: annotation.id },
      );
    }
  }
  const actions = [...slideScenes.flatMap(s => s.actions), ...slideSceneCues(story).map(c => ({ ...c.action, id: c.id }))];
  for (const action of actions) {
    if (action.type === 'slide') requireCondition(inspection.slides.some(s => s.id === action.target), 'SLIDE_REFERENCE', `Unknown beat ${action.target}`);
    if (action.type === 'play') requireCondition(false, 'MEDIA_TARGET', 'WebApp flow scenes do not support deck-embedded play actions; use a standalone media scene instead', 3);
    if (action.type === 'camera') {
      const target = action.target;
      requireCondition(
        target.type !== 'shape' && !(target.type === 'text' && target.container?.type === 'shape'),
        'CAMERA_TARGET',
        `Camera ${action.id} uses a PowerPoint shape target unsupported by WebApp flows`,
        3,
        { camera: action.id },
      );
    }
  }
  const slides = new Map(inspection.slides.map(slide => [slide.id, slide]));
  const sequence = schedule
    ? schedule.actions.filter(item => slideSceneIds.has(item.scene)).map(item => item.action)
    : slideScenes.flatMap(scene => [{ id: `${scene.id}:slide`, type: 'slide' as const, target: scene.slide, duration_ms: 0 }, ...scene.actions]);
  let active: string | undefined;
  let click = 0;
  let seenSlide = false;
  const pendingNavigation = !schedule && story.cues.some(cue => cue.action.type === 'slide');
  for (const action of sequence) {
    if (action.type === 'slide') {
      const slide = slides.get(action.target);
      if (schedule && seenSlide && slide?.transition_duration_ms) {
        requireCondition(
          (action.duration_ms ?? 0) >= slide.transition_duration_ms,
          'ACTION_DURATION',
          `Slide ${action.id} duration (${action.duration_ms} ms) is shorter than beat ${action.target} duration_ms (${slide.transition_duration_ms} ms)`,
          3,
          { action: action.id },
        );
      }
      seenSlide = true;
      active = action.target;
      click = 0;
    }
    if (action.type === 'reveal' && !pendingNavigation) {
      const slide = active ? slides.get(active) : undefined;
      requireCondition(slide && action.click <= slide.clicks && action.click > click, 'REVEAL_TARGET', `Reveal ${action.id} has unsupported step ${action.click} on beat ${active}`, 3, { action: action.id });
      const requiredDuration = slide!.click_durations_ms
        ? slide!.click_durations_ms.slice(click, action.click).reduce((sum, value) => sum + value, 0)
        : 0;
      if (requiredDuration > 0) {
        requireCondition(
          (action.duration_ms ?? 0) >= requiredDuration,
          'ACTION_DURATION',
          `Reveal ${action.id} duration (${action.duration_ms} ms) is shorter than step duration_ms (${requiredDuration} ms) on beat ${active}`,
          3,
          { action: action.id },
        );
      }
      click = action.click;
    }
  }
}

async function waitUntil(origin: number, targetMs: number) {
  const signal = executionSignal();
  while (true) {
    signal?.throwIfAborted();
    const remaining = targetMs - (performance.now() - origin);
    if (remaining <= 0) return;
    await new Promise<void>(resolveTimer => setTimeout(resolveTimer, Math.min(remaining, 100)));
  }
}

async function measureGeometry(page: Page, request: GeometryRequest, viewport: Viewport, observedMs: number): Promise<AnnotationGeometry> {
  const content: Rectangle = { x: 0, y: 0, width: viewport.width, height: viewport.height };
  const target = request.target;
  if (target.type === 'slide') {
    return {
      key: request.key, target, scene: request.scene, slide: request.slide, visit: request.visit, click: request.click,
      start_ms: request.start_ms, end_ms: request.end_ms,
      observed_start_ms: observedMs, observed_end_ms: observedMs,
      viewport, content, fragments: [], samples: 1,
    };
  }
  if (target.type === 'region') {
    return {
      key: request.key, target, scene: request.scene, slide: request.slide, visit: request.visit, click: request.click,
      start_ms: request.start_ms, end_ms: request.end_ms,
      observed_start_ms: observedMs, observed_end_ms: observedMs,
      viewport, content,
      fragments: [{ x: target.x, y: target.y, width: target.width, height: target.height }],
      samples: 1,
    };
  }
  if (target.type === 'role') {
    const locator = page.getByRole(
      target.role as Parameters<Page['getByRole']>[0],
      {
        ...(target.name !== undefined ? { name: target.name } : {}),
        ...(target.exact !== undefined ? { exact: target.exact } : {}),
      },
    );
    const count = await locator.count();
    const label = target.name !== undefined ? `role "${target.role}" (name "${target.name}")` : `role "${target.role}"`;
    requireCondition(count > 0, 'ANNOTATION_GEOMETRY', `Annotation geometry failed on beat ${request.slide}: ${label} matched 0 elements`, 5);
    requireCondition(
      target.occurrence !== undefined || count === 1,
      'ANNOTATION_GEOMETRY',
      `Annotation geometry failed on beat ${request.slide}: ${label} is ambiguous (${count} matches); specify occurrence`,
      5,
    );
    const occ = target.occurrence ?? 1;
    requireCondition(occ <= count, 'ANNOTATION_GEOMETRY', `Annotation geometry failed on beat ${request.slide}: ${label} occurrence ${occ} not found (${count} matches)`, 5);
    const box = await locator.nth(occ - 1).boundingBox();
    requireCondition(box && box.width > 0 && box.height > 0, 'ANNOTATION_GEOMETRY', `Annotation geometry failed on beat ${request.slide}: ${label} has empty bounds`, 5);
    return {
      key: request.key, target, scene: request.scene, slide: request.slide, visit: request.visit, click: request.click,
      start_ms: request.start_ms, end_ms: request.end_ms,
      observed_start_ms: observedMs, observed_end_ms: observedMs,
      viewport, content,
      fragments: [{
        x: box!.x / viewport.width,
        y: box!.y / viewport.height,
        width: box!.width / viewport.width,
        height: box!.height / viewport.height,
      }],
      samples: 1,
    };
  }
  const result = await page.evaluate(({ target, width, height }) => {
    const normalize = (rect: DOMRect) => ({
      x: rect.left / width,
      y: rect.top / height,
      width: rect.width / width,
      height: rect.height / height,
    });
    if (target.type === 'element') {
      const elements = Array.from(document.querySelectorAll(target.selector));
      if (elements.length !== 1) return { error: `Selector ${target.selector} matched ${elements.length} elements (expected 1)` };
      const rect = elements[0].getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return { error: `Selector ${target.selector} has empty bounds` };
      return { fragments: [normalize(rect)] };
    }
    if (target.type === 'text') {
      const root = target.container?.type === 'element'
        ? document.querySelector(target.container.selector)
        : document.body;
      if (!root) return { error: 'Text container not found' };
      const isVisibleElement = (el: Element | null) => {
        if (!el) return false;
        if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) {
          return false;
        }
        for (let cur: Element | null = el; cur; cur = cur.parentElement) {
          const style = getComputedStyle(cur);
          if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
        }
        return true;
      };
      const blockAncestor = (el: Element | null) => {
        for (let cur = el; cur; cur = cur.parentElement) {
          const display = getComputedStyle(cur).display;
          if (!display.startsWith('inline') && display !== 'contents') return cur;
        }
        return document.body;
      };
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      const nodes: { node: Text; start: number; end: number }[] = [];
      const normChars: string[] = [];
      const normToRaw: number[] = [];
      let rawLength = 0;
      let inSpace = false;
      let lastBlock: Element | null = null;
      let current = walker.nextNode();
      while (current) {
        if (current.nodeType === Node.ELEMENT_NODE) {
          const el = current as Element;
          if (el.tagName === 'BR' && isVisibleElement(el) && !inSpace && normChars.length > 0) {
            normChars.push(' ');
            normToRaw.push(-1);
            inSpace = true;
          }
          current = walker.nextNode();
          continue;
        }
        const textNode = current as Text;
        const parent = textNode.parentElement;
        const value = textNode.nodeValue ?? '';
        if (value && isVisibleElement(parent)) {
          const probeRange = document.createRange();
          probeRange.selectNodeContents(textNode);
          const hasRect = Array.from(probeRange.getClientRects()).some(r => r.width > 0 && r.height > 0);
          if (hasRect) {
            const block = blockAncestor(parent);
            if (lastBlock && block !== lastBlock && !inSpace && normChars.length > 0) {
              normChars.push(' ');
              normToRaw.push(-1);
              inSpace = true;
            }
            lastBlock = block;
            const start = rawLength;
            rawLength += value.length;
            nodes.push({ node: textNode, start, end: rawLength });
            for (let i = 0; i < value.length; i++) {
              const ch = value[i];
              if (/\s/.test(ch)) {
                if (!inSpace && normChars.length > 0) { normChars.push(' '); normToRaw.push(start + i); inSpace = true; }
              } else {
                normChars.push(ch); normToRaw.push(start + i); inSpace = false;
              }
            }
          }
        }
        current = walker.nextNode();
      }
      const normalized = normChars.join('').trimEnd();
      const needle = target.text.replace(/\s+/g, ' ').trim();
      const matches: number[] = [];
      let pos = 0;
      while ((pos = normalized.indexOf(needle, pos)) !== -1) {
        matches.push(pos);
        pos += 1;
      }
      const occurrence = target.occurrence ?? 1;
      if (matches.length === 0) return { error: `Visible text "${needle}" not found` };
      if (target.occurrence === undefined && matches.length > 1) return { error: `Visible text "${needle}" is ambiguous (${matches.length} matches)` };
      if (occurrence > matches.length) return { error: `Visible text "${needle}" occurrence ${occurrence} not found (${matches.length} matches)` };
      const baseStart = matches[occurrence - 1];
      let sliceStart = baseStart + (target.slice?.start ?? 0);
      let sliceEnd = baseStart + (target.slice?.end ?? needle.length);
      while (sliceStart < sliceEnd && normToRaw[sliceStart] < 0) sliceStart++;
      while (sliceEnd > sliceStart && normToRaw[sliceEnd - 1] < 0) sliceEnd--;
      if (sliceStart >= sliceEnd) return { error: `Unable to map text range for "${needle}"` };
      const rawStart = normToRaw[sliceStart];
      const rawEnd = normToRaw[sliceEnd - 1] + 1;
      const locate = (rawOffset: number) => {
        for (const entry of nodes) {
          if (rawOffset >= entry.start && rawOffset <= entry.end) return { node: entry.node, offset: rawOffset - entry.start };
        }
        return undefined;
      };
      const startPos = locate(rawStart);
      const endPos = locate(rawEnd);
      if (!startPos || !endPos) return { error: `Unable to map text range for "${needle}"` };
      const range = document.createRange();
      range.setStart(startPos.node, startPos.offset);
      range.setEnd(endPos.node, endPos.offset);
      const rects = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0);
      if (rects.length === 0) return { error: `Text "${needle}" has no visible client rects` };
      const lines: DOMRect[] = [];
      for (const r of rects) {
        const prev = lines[lines.length - 1];
        if (prev && Math.abs(r.top - prev.top) < Math.max(prev.height, r.height) * 0.5) {
          const left = Math.min(prev.left, r.left);
          const top = Math.min(prev.top, r.top);
          const right = Math.max(prev.right, r.right);
          const bottom = Math.max(prev.bottom, r.bottom);
          lines[lines.length - 1] = new DOMRect(left, top, right - left, bottom - top);
        } else {
          lines.push(r);
        }
      }
      return { fragments: lines.map(normalize) };
    }
    return { error: `Unsupported target type ${target.type}` };
  }, { target, width: viewport.width, height: viewport.height });

  if ('error' in result && result.error) {
    throw new ProductionError('ANNOTATION_GEOMETRY', `Annotation geometry failed on beat ${request.slide}: ${result.error}`, 5);
  }
  return {
    key: request.key, target, scene: request.scene, slide: request.slide, visit: request.visit, click: request.click,
    start_ms: request.start_ms, end_ms: request.end_ms,
    observed_start_ms: observedMs, observed_end_ms: observedMs,
    viewport, content, fragments: result.fragments ?? [], samples: 1,
  };
}

export class WebAppAdapter implements PresentationAdapter {
  id = 'webapp';
  version = '1';
  constructor(private readonly flowDecl?: FlowDeclaration) {}
  inspect = async (deck: string) =>
    this.flowDecl && !('src' in this.flowDecl) ? inspectWebAppFlow(this.flowDecl) : inspectWebApp(deck);
  validate = validateWebApp;

  private browser?: Browser;
  private context?: BrowserContext;
  private page?: Page;
  private cdp?: CDPSession;
  private encoder?: ChildProcess;
  private managedServer?: ChildProcess;
  private flow?: WebAppFlow;
  private schedule!: Schedule;
  private directory!: string;
  private production: ProductionOptions = { verify_timing: false, output: defaultVideoOutput };
  private initialBeatId?: string;
  private recordingStartMs = 0;
  private inFlightRequests = 0;
  private cleanupPromise?: Promise<void>;

  private async installActivityTracker(context: BrowserContext) {
    await context.addInitScript(() => {
      const pendingTimeouts = new Set<number>();
      const pendingIntervals = new Set<number>();
      const nativeSetTimeout = window.setTimeout.bind(window);
      const nativeClearTimeout = window.clearTimeout.bind(window);
      const nativeSetInterval = window.setInterval.bind(window);
      const nativeClearInterval = window.clearInterval.bind(window);
      window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        let id = 0;
        if (typeof handler === 'function') {
          id = nativeSetTimeout((...cbArgs: unknown[]) => {
            pendingTimeouts.delete(id);
            handler(...cbArgs);
          }, timeout, ...args);
        } else {
          id = nativeSetTimeout(handler, timeout, ...args);
        }
        pendingTimeouts.add(id);
        return id;
      }) as typeof window.setTimeout;
      window.clearTimeout = ((id?: number) => {
        if (typeof id === 'number') pendingTimeouts.delete(id);
        return nativeClearTimeout(id);
      }) as typeof window.clearTimeout;
      window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        const id = nativeSetInterval(handler, timeout, ...args);
        pendingIntervals.add(id);
        return id;
      }) as typeof window.setInterval;
      window.clearInterval = ((id?: number) => {
        if (typeof id === 'number') pendingIntervals.delete(id);
        return nativeClearInterval(id);
      }) as typeof window.clearInterval;
      (window as unknown as { __slidevideoHasPendingTimers?: () => boolean }).__slidevideoHasPendingTimers = () =>
        pendingTimeouts.size > 0 || pendingIntervals.size > 0;
    });
  }

  private async installCursorOverlay(context: BrowserContext, cursorOption: WebAppFlow['cursor']) {
    if (cursorOption === false) return;
    const rippleColor = (typeof cursorOption === 'object' && cursorOption?.color?.trim()) || '#2563eb';
    await context.addInitScript((color: string) => {
      const styleId = '__slidevideo_cursor_style';
      const cursorId = '__slidevideo_cursor';
      let cursorEl: HTMLDivElement | null = null;
      let lastRippleAt = 0;

      const ensure = () => {
        if (!document.documentElement) return null;
        if (!document.getElementById(styleId)) {
          const style = document.createElement('style');
          style.id = styleId;
          style.textContent = `
            #${cursorId} {
              position: fixed; left: 0; top: 0; width: 28px; height: 28px;
              margin-left: -4px; margin-top: -3px;
              pointer-events: none; z-index: 2147483646;
              opacity: 0; transform: translate3d(-100px, -100px, 0);
              transition: opacity 120ms ease, transform 40ms linear;
              filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.35));
            }
            #${cursorId}.sv-down svg { transform: scale(0.84); }
            #${cursorId} svg { transition: transform 90ms ease; display: block; }
            @keyframes __sv_ripple {
              0% { transform: translate(-50%, -50%) scale(0.25); opacity: 0.9; }
              100% { transform: translate(-50%, -50%) scale(1); opacity: 0; }
            }
            .__slidevideo_ripple {
              position: fixed; width: 54px; height: 54px; border-radius: 9999px;
              border: 3px solid ${color};
              background: color-mix(in srgb, ${color} 18%, transparent);
              pointer-events: none; z-index: 2147483645;
              animation: __sv_ripple 460ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
            }
          `;
          (document.head ?? document.documentElement).appendChild(style);
        }
        cursorEl = document.getElementById(cursorId) as HTMLDivElement | null;
        if (!cursorEl) {
          cursorEl = document.createElement('div');
          cursorEl.id = cursorId;
          cursorEl.innerHTML = `<svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4.5 3.5L22.5 14.2L14.3 16.1L10.6 24.1L4.5 3.5Z" fill="#111827" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/></svg>`;
          document.documentElement.appendChild(cursorEl);
        }
        return cursorEl;
      };

      const move = (x: number, y: number) => {
        const el = ensure();
        if (!el) return;
        el.style.opacity = '1';
        el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      };

      const clickEffect = (x: number, y: number) => {
        const now = performance.now();
        if (now - lastRippleAt < 60) return;
        lastRippleAt = now;
        const el = ensure();
        if (el) {
          move(x, y);
          el.classList.add('sv-down');
          setTimeout(() => el.classList.remove('sv-down'), 140);
        }
        if (!document.documentElement) return;
        const ripple = document.createElement('div');
        ripple.className = '__slidevideo_ripple';
        ripple.style.left = `${x}px`;
        ripple.style.top = `${y}px`;
        ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
        document.documentElement.appendChild(ripple);
      };

      window.addEventListener('pointermove', e => move(e.clientX, e.clientY), true);
      window.addEventListener('mousemove', e => move(e.clientX, e.clientY), true);
      window.addEventListener('pointerdown', e => clickEffect(e.clientX, e.clientY), true);
      window.addEventListener('mousedown', e => clickEffect(e.clientX, e.clientY), true);
    }, rippleColor);
  }

  private stepContext(): WebAppStepContext {
    const page = this.page!;
    const glideTo = async (target: string | Locator, glideMs = 280, timeoutMs = 15000) => {
      const locator = typeof target === 'string' ? page.locator(target) : target;
      await locator.waitFor({ state: 'visible', timeout: timeoutMs });
      await locator.scrollIntoViewIfNeeded({ timeout: timeoutMs });
      const box = await locator.boundingBox({ timeout: timeoutMs });
      if (box) {
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        const steps = Math.max(1, Math.round(glideMs / 16));
        await page.mouse.move(cx, cy, { steps });
      }
      return locator;
    };
    return {
      page,
      context: this.context!,
      env: { ...process.env },
      baseUrl: this.flow!.url,
      click: async (target, options) => {
        const timeoutMs = options?.timeoutMs ?? 15000;
        const locator = await glideTo(target, options?.glideMs ?? 280, timeoutMs);
        const pauseMs = options?.pauseMs ?? 120;
        if (pauseMs > 0) await new Promise<void>(resolveWait => setTimeout(resolveWait, pauseMs));
        await locator.click({ timeout: timeoutMs });
      },
      hover: async (target, options) => {
        const timeoutMs = options?.timeoutMs ?? 15000;
        const locator = await glideTo(target, options?.glideMs ?? 280, timeoutMs);
        await locator.hover({ timeout: timeoutMs });
      },
    };
  }

  private async resolveFlow(deck?: string): Promise<{ flow: WebAppFlow; storageState?: string }> {
    if (this.flowDecl && !('src' in this.flowDecl)) return compileDeclarativeFlow(this.flowDecl);
    return loadWebAppFlow(deck!);
  }

  private async startManagedServer(server: WebAppServerConfig, defaultUrl: string): Promise<void> {
    const readyUrl = server.ready_url ?? defaultUrl;
    const timeoutMs = server.timeout_ms ?? 30000;
    const signal = executionSignal();
    signal?.throwIfAborted();
    let alreadyResponding = false;
    try {
      await fetch(readyUrl, { method: 'GET', signal: AbortSignal.timeout(1000) });
      alreadyResponding = true;
    } catch {}
    if (alreadyResponding) {
      throw new ProductionError(
        'WEBAPP_SERVER',
        `Managed server ready_url ${readyUrl} is already responding before starting "${server.command}". Stop the existing server or use a different port.`,
        5,
      );
    }
    const proc = spawn(server.command, {
      cwd: server.cwd,
      shell: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.managedServer = proc;
    let output = '';
    const append = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-4000); };
    proc.stdout?.on('data', append);
    proc.stderr?.on('data', append);
    let exited: { code: number | null; signal: NodeJS.Signals | null } | undefined;
    let spawnError: Error | undefined;
    proc.once('error', error => { spawnError = error; });
    proc.once('close', (code, signal) => { exited = { code, signal }; });

    const deadline = performance.now() + timeoutMs;
    while (performance.now() < deadline) {
      signal?.throwIfAborted();
      if (spawnError) throw new ProductionError('WEBAPP_SERVER', `Failed to start managed server "${server.command}": ${spawnError.message}`, 5);
      if (exited) {
        const detail = output.trim() ? `: ${output.trim()}` : '';
        throw new ProductionError('WEBAPP_SERVER', `Managed server "${server.command}" exited before ${readyUrl} became ready (code=${exited.code}, signal=${exited.signal})${detail}`, 5);
      }
      try {
        const response = await fetch(readyUrl, { method: 'GET', signal: AbortSignal.timeout(2000) });
        if (response.status < 500) {
          if (exited || proc.exitCode !== null || proc.signalCode !== null) {
            const detail = output.trim() ? `: ${output.trim()}` : '';
            throw new ProductionError('WEBAPP_SERVER', `Managed server "${server.command}" exited while polling ${readyUrl}${detail}`, 5);
          }
          return;
        }
      } catch (error) {
        if (error instanceof ProductionError) throw error;
      }
      await new Promise<void>(resolveWait => setTimeout(resolveWait, 250));
    }
    const detail = output.trim() ? `: ${output.trim()}` : '';
    throw new ProductionError('WEBAPP_SERVER', `Managed server "${server.command}" did not become ready at ${readyUrl} within ${timeoutMs} ms${detail}`, 5);
  }

  private async stopManagedServer(): Promise<void> {
    const proc = this.managedServer;
    this.managedServer = undefined;
    if (!proc || proc.exitCode !== null) return;
    const killTree = (sig: NodeJS.Signals) => {
      try {
        if (process.platform === 'win32' && proc.pid) {
          spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
        } else if (process.platform !== 'win32' && proc.pid) {
          process.kill(-proc.pid, sig);
        } else {
          proc.kill(sig);
        }
      } catch {}
    };
    killTree('SIGTERM');
    await new Promise<void>(resolveExit => {
      if (proc.exitCode !== null) { resolveExit(); return; }
      const timer = setTimeout(() => { killTree('SIGKILL'); resolveExit(); }, 3000);
      proc.once('close', () => { clearTimeout(timer); resolveExit(); });
    });
  }

  async inspectTargets(deck: string, viewport: Viewport): Promise<PresentationInspection['annotation_targets']> {
    const { flow, storageState } = await this.resolveFlow(deck);
    this.flow = flow;
    try {
      if (flow.server) await this.startManagedServer(flow.server, flow.url);
      this.browser = await chromium.launch({
        executablePath: executable('browser'),
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
      });
      this.context = await this.browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
        ...(flow.locale ? { locale: flow.locale } : {}),
        ...(storageState ? { storageState } : {}),
      });
      this.page = await this.context.newPage();
      this.page.setDefaultNavigationTimeout(60000);
      const ctx = this.stepContext();
      if (flow.setup) await flow.setup(ctx);
      const results: NonNullable<PresentationInspection['annotation_targets']> = [];
      for (let index = 0; index < flow.beats.length; index++) {
        const beat = flow.beats[index];
        if (beat.run) await beat.run(ctx);
        else if (index === 0) await this.page.goto(flow.url);
        const targets = await this.page.evaluate(() => {
          const found: { identity: string; description: string }[] = [];
          const seen = new Set<string>();
          for (const el of Array.from(document.querySelectorAll('[id], [data-testid], button, a[href], input, h1, h2, h3'))) {
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) continue;
            const id = el.getAttribute('id');
            const testId = el.getAttribute('data-testid');
            const identity = id ? `#${id}` : testId ? `[data-testid="${testId}"]` : undefined;
            if (!identity || seen.has(identity)) continue;
            seen.add(identity);
            const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
            found.push({ identity, description: text || el.tagName.toLowerCase() });
          }
          return found;
        });
        results.push({ slide: beat.id, clicks: beat.steps?.length ?? 0, targets });
        for (const step of beat.steps ?? []) await step.run(ctx);
      }
      return results;
    } finally {
      await this.cleanup();
    }
  }

  async prepare(story: Storyboard, schedule: Schedule, directory: string, production: ProductionOptions = { verify_timing: false, output: defaultVideoOutput }) {
    requireCondition(!production.verify_timing, 'OPTION', '--verify-timing is not yet supported for WebApp flows', 3);
    const { flow, storageState } = await this.resolveFlow(story.deck);
    this.flow = flow;
    this.schedule = schedule;
    this.directory = directory;
    this.production = production;
    await mkdir(directory, { recursive: true });
    if (flow.server) await this.startManagedServer(flow.server, flow.url);
    this.browser = await chromium.launch({
      executablePath: executable('browser'),
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
    });
    const { width, height } = production.output;
    this.context = await this.browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
      ...(flow.locale ? { locale: flow.locale } : {}),
      ...(storageState ? { storageState } : {}),
    });
    await this.installActivityTracker(this.context);
    await this.installCursorOverlay(this.context, flow.cursor);
    this.inFlightRequests = 0;
    this.page = await this.context.newPage();
    this.page.on('request', () => { this.inFlightRequests++; });
    this.page.on('requestfinished', () => { this.inFlightRequests = Math.max(0, this.inFlightRequests - 1); });
    this.page.on('requestfailed', () => { this.inFlightRequests = Math.max(0, this.inFlightRequests - 1); });
    this.page.setDefaultNavigationTimeout(60000);
    const ctx = this.stepContext();
    if (flow.setup) await flow.setup(ctx);
    const firstSlide = schedule.actions.find(item => item.action.type === 'slide');
    const firstSlideAction = firstSlide?.action;
    if (firstSlideAction?.type === 'slide') {
      const beat = flow.beats.find(b => b.id === firstSlideAction.target);
      if (beat) {
        if (beat.run) await beat.run(ctx);
        else await this.page.goto(flow.url);
        this.initialBeatId = beat.id;
      }
    }
  }

  async execute(progress?: ProgressReporter): Promise<VisualArtifact> {
    progress?.('Recording web app flow');
    const page = this.page!;
    const flow = this.flow!;
    const ctx = this.stepContext();
    const beats = new Map(flow.beats.map(beat => [beat.id, beat]));
    const { width, height, fps } = this.production.output;
    const file = join(this.directory, 'native.mp4');

    let encoderStderr = '';
    const encoder = spawn(executable('ffmpeg'), [
      '-v', 'error', '-xerror', '-y',
      '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(fps), '-i', 'pipe:0',
      '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-bf', '0', '-pix_fmt', 'yuv420p',
      '-video_track_timescale', '90000',
      file,
    ], { stdio: ['pipe', 'ignore', 'pipe'] });
    this.encoder = encoder;
    encoder.stderr?.on('data', chunk => { encoderStderr = (encoderStderr + chunk.toString()).slice(-4000); });
    const encoderDone = new Promise<void>((resolveDone, rejectDone) => {
      encoder.once('error', error => rejectDone(new ProductionError('DEPENDENCY', `ffmpeg: ${error.message}`, 3)));
      encoder.once('close', code => code === 0
        ? resolveDone()
        : rejectDone(new ProductionError('CAPTURE_FAILED', `WebApp ffmpeg encoder exited ${code}: ${encoderStderr.trim()}`, 5)));
    });
    void encoderDone.catch(() => {});

    const writeChunk = async (buffer: Buffer) => {
      const stdin = encoder.stdin;
      if (!stdin || stdin.destroyed || stdin.writableEnded) return;
      if (!stdin.write(buffer)) {
        await new Promise<void>(resolveDrain => {
          const done = () => {
            stdin.off('drain', done);
            stdin.off('close', done);
            stdin.off('error', done);
            resolveDrain();
          };
          stdin.once('drain', done);
          stdin.once('close', done);
          stdin.once('error', done);
        });
      }
    };

    let screencastActive = true;
    let firstCaptureMs: number | undefined;
    let firstReceivedMs: number | undefined;
    let lastFrame: Buffer | undefined;
    let framesWritten = 0;
    let pausedWallMs = 0;
    let clampMaxElapsedMs: number | undefined;
    let writeChain = Promise.resolve();

    this.cdp = await this.context!.newCDPSession(page);
    this.cdp.on('Page.screencastFrame', (event: { data: string; metadata?: { timestamp?: number }; sessionId: number }) => {
      const receivedMs = performance.now();
      const captureMs = typeof event.metadata?.timestamp === 'number' && Number.isFinite(event.metadata.timestamp)
        ? event.metadata.timestamp * 1000
        : undefined;
      writeChain = writeChain.then(async () => {
        try {
          if (!screencastActive) return;
          const buffer = Buffer.from(event.data, 'base64');
          if (firstReceivedMs === undefined) {
            firstReceivedMs = receivedMs;
            firstCaptureMs = captureMs;
          }
          const elapsedMs = firstCaptureMs !== undefined && captureMs !== undefined
            ? Math.max(0, captureMs - firstCaptureMs - pausedWallMs)
            : Math.max(0, receivedMs - firstReceivedMs - pausedWallMs);
          if (clampMaxElapsedMs !== undefined && elapsedMs > clampMaxElapsedMs) {
            lastFrame = buffer;
            return;
          }
          const rawIndex = Math.round((elapsedMs * fps) / 1000);
          if (framesWritten > 0 && rawIndex < framesWritten) {
            lastFrame = buffer;
            return;
          }
          if (lastFrame && rawIndex > framesWritten) {
            const repeats = rawIndex - framesWritten;
            for (let i = 0; i < repeats; i++) await writeChunk(lastFrame);
            framesWritten = rawIndex;
          }
          await writeChunk(buffer);
          lastFrame = buffer;
          framesWritten++;
        } finally {
          await this.cdp?.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {});
        }
      });
    });
    await this.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: width,
      maxHeight: height,
      everyNthFrame: 1,
    });
    this.recordingStartMs = performance.now();

    // Paint two opening calibration markers (#ff00ff then #ffff00) for estimateOrigin()
    const showMarker = async (color: string): Promise<{ before: number; after: number }> => {
      const before = performance.now();
      await page.evaluate((hex) => {
        let el = document.getElementById('__slidevideo_marker');
        if (!el) {
          el = document.createElement('div');
          el.id = '__slidevideo_marker';
          Object.assign(el.style, {
            position: 'fixed', inset: '0', width: '100vw', height: '100vh',
            zIndex: '2147483647', pointerEvents: 'none',
          });
          document.documentElement.appendChild(el);
        }
        el.style.background = hex;
        return new Promise<void>(resolveRaf => requestAnimationFrame(() => requestAnimationFrame(() => resolveRaf())));
      }, color);
      const after = performance.now();
      await new Promise<void>(resolveWait => setTimeout(resolveWait, 300));
      return { before, after };
    };

    // Lead-in black frame ensures Playwright recordVideo captures a pre-marker frame (index >= 1 for #ff00ff)
    await showMarker('#000000');
    const m1 = await showMarker('#ff00ff');
    const m2 = await showMarker('#ffff00');
    await page.evaluate(() => {
      document.getElementById('__slidevideo_marker')?.remove();
      return new Promise<void>(resolveRaf => requestAnimationFrame(() => requestAnimationFrame(() => resolveRaf())));
    });
    const origin = performance.now();
    const markerScanSeconds = Math.max(10, Math.ceil((origin - this.recordingStartMs) / 1000) + 10);
    const markers: Marker[] = [
      { color: '#ff00ff', observed_ms: m1.before - origin, paint_interval_ms: m1.after - m1.before, rendered_by_ms: m1.after - origin },
      { color: '#ffff00', observed_ms: m2.before - origin, paint_interval_ms: m2.after - m2.before, rendered_by_ms: m2.after - origin },
    ];

    const events: ObservedEvent[] = [];
    const requests = geometryRequests(this.schedule);
    const pendingRequests = new Set(requests);
    const geometries: AnnotationGeometry[] = [];
    const plannedSkips = this.production.verify_timing
      ? []
      : planStaticSkips(
          this.schedule.actions.reduce<DynamicWindow[]>((windows, item) => {
            if (item.action.type === 'slide' || item.action.type === 'reveal') {
              windows.push({ start_ms: item.start_ms, end_ms: item.start_ms + Math.max(600, item.action.duration_ms ?? 0) });
            }
            return windows;
          }, []),
          requests.flatMap(request => [request.start_ms, request.end_ms]),
          this.schedule.duration_ms,
        );
    const appliedSkips: AppliedSkip[] = [];
    let skippedMs = 0;
    let skipIndex = 0;
    const virtualNow = () => performance.now() - origin - pausedWallMs + skippedMs;
    const isPageStatic = async (): Promise<boolean> => {
      if (this.inFlightRequests > 0) return false;
      const domStatic = await page.evaluate(async () => {
        const hasPendingTimers = () => Boolean((window as unknown as { __slidevideoHasPendingTimers?: () => boolean }).__slidevideoHasPendingTimers?.());
        const hasActiveMediaOrImages = () => {
          for (const media of document.querySelectorAll('video, audio')) {
            const el = media as HTMLMediaElement;
            if (!el.paused && !el.ended) return true;
          }
          for (const img of document.querySelectorAll('img')) {
            if (!img.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
            if (!img.complete && (img.currentSrc || img.getAttribute('src') || img.getAttribute('srcset'))) return true;
          }
          return false;
        };
        const hasRunningAnimation = () => document.getAnimations().some(animation => animation.playState === 'running' || animation.pending);
        if (hasPendingTimers() || hasActiveMediaOrImages() || hasRunningAnimation()) return false;
        let mutated = false;
        const observer = new MutationObserver(() => { mutated = true; });
        observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
        try {
          await new Promise<number>(resolve => requestAnimationFrame(resolve));
          await new Promise<number>(resolve => requestAnimationFrame(resolve));
        } finally {
          observer.disconnect();
        }
        return !mutated && !hasPendingTimers() && !hasActiveMediaOrImages() && !hasRunningAnimation();
      }).catch(() => false);
      return domStatic && this.inFlightRequests === 0;
    };
    const waitUntilSchedule = async (targetScheduleMs: number) => {
      while (skipIndex < plannedSkips.length && plannedSkips[skipIndex].schedule_end_ms <= targetScheduleMs) {
        const skip = plannedSkips[skipIndex];
        await waitUntil(origin + pausedWallMs, skip.schedule_start_ms - skippedMs);
        if (await isPageStatic()) {
          const remainingSkip = skip.schedule_end_ms - virtualNow();
          if (remainingSkip > 0) {
            const recordAtMs = performance.now() - origin - pausedWallMs;
            appliedSkips.push({ record_at_ms: recordAtMs, skip_ms: remainingSkip });
            skippedMs += remainingSkip;
          }
        }
        skipIndex++;
      }
      await waitUntil(origin + pausedWallMs, targetScheduleMs - skippedMs);
    };

    const runClampedAction = async (reservedMs: number, fn: () => Promise<void>): Promise<void> => {
      const startWallMs = performance.now();
      const baseElapsedMs = firstReceivedMs !== undefined ? Math.max(0, startWallMs - firstReceivedMs - pausedWallMs) : 0;
      clampMaxElapsedMs = baseElapsedMs + Math.max(0, reservedMs);
      try {
        await fn();
      } finally {
        const overrunMs = Math.max(0, (performance.now() - startWallMs) - Math.max(0, reservedMs));
        if (overrunMs > 0) pausedWallMs += overrunMs;
        clampMaxElapsedMs = undefined;
      }
    };

    let currentBeat: WebAppBeat | undefined = this.initialBeatId ? beats.get(this.initialBeatId) : undefined;
    let currentVisit: string | undefined;
    let currentClick = 0;
    let usedInitialBeat = false;

    const collectPendingForState = async (beatId: string | undefined, visitId: string | undefined, click: number, upToMs: number) => {
      if (!beatId || !visitId) return;
      const due = [...pendingRequests].filter(req => req.slide === beatId && req.visit === visitId && req.click === click && req.start_ms <= upToMs);
      if (!due.length) return;
      const points = due
        .flatMap(req => [
          { req, kind: 'start' as const, at: req.start_ms },
          { req, kind: 'end' as const, at: Math.min(req.end_ms, upToMs) },
        ])
        .sort((a, b) => a.at - b.at || (a.kind === 'start' ? -1 : 1));
      const started = new Map<GeometryRequest, AnnotationGeometry>();
      for (const point of points) {
        await waitUntilSchedule(point.at);
        const sample = await measureGeometry(page, point.req, this.production.output, virtualNow());
        if (point.kind === 'start') {
          started.set(point.req, sample);
        } else {
          const first = started.get(point.req);
          if (first) {
            const tolX = 2 / this.production.output.width;
            const tolY = 2 / this.production.output.height;
            const moved = first.fragments.length !== sample.fragments.length || first.fragments.some((rect, idx) => {
              const other = sample.fragments[idx];
              return Math.abs(rect.x - other.x) > tolX || Math.abs(rect.y - other.y) > tolY ||
                Math.abs(rect.width - other.width) > tolX || Math.abs(rect.height - other.height) > tolY;
            });
            requireCondition(!moved, 'ANNOTATION_GEOMETRY', `Annotation target ${point.req.key} moved during active interval on beat ${beatId}`, 5);
            geometries.push({
              ...first,
              observed_end_ms: Math.max(sample.observed_end_ms, point.req.end_ms),
              samples: 2,
            });
            pendingRequests.delete(point.req);
          }
        }
      }
    };

    const timelineItems = this.schedule.actions
      .filter(item => item.action.type === 'slide' || item.action.type === 'reveal')
      .sort((a, b) => a.start_ms - b.start_ms);

    for (const item of timelineItems) {
      await collectPendingForState(currentBeat?.id, currentVisit, currentClick, item.start_ms);
      await waitUntilSchedule(item.start_ms);
      if (item.action.type === 'slide') {
        const beat = beats.get(item.action.target);
        requireCondition(beat, 'SLIDE_REFERENCE', `Unknown beat ${item.action.target}`, 5);
        if (!usedInitialBeat && item.start_ms === 0 && beat.id === this.initialBeatId) {
          usedInitialBeat = true;
        } else if (beat.run) {
          await runClampedAction(Math.max(0, item.end_ms - item.start_ms), async () => { await beat.run!(ctx); });
        }
        const observedMs = virtualNow();
        currentBeat = beat;
        currentVisit = item.id;
        currentClick = 0;
        events.push({ id: item.id, type: 'slide', scheduled_ms: item.start_ms, observed_ms: observedMs });
      } else if (item.action.type === 'reveal') {
        requireCondition(currentBeat, 'REVEAL_TARGET', `Reveal ${item.id} has no active beat`, 5);
        const targetClick = item.action.click;
        await runClampedAction(Math.max(0, item.end_ms - item.start_ms), async () => {
          while (currentClick < targetClick) {
            const step = currentBeat!.steps?.[currentClick];
            requireCondition(step, 'REVEAL_TARGET', `Beat ${currentBeat!.id} has no step ${currentClick + 1}`, 5);
            await step.run(ctx);
            currentClick++;
          }
        });
        const observedMs = virtualNow();
        events.push({ id: item.id, type: 'reveal', scheduled_ms: item.start_ms, observed_ms: observedMs });
      }
    }

    // Collect any remaining geometry requests scheduled during the final state
    await collectPendingForState(currentBeat?.id, currentVisit, currentClick, Number.POSITIVE_INFINITY);

    await waitUntilSchedule(this.schedule.duration_ms + 300);

    const captureEndMs = performance.now();
    screencastActive = false;
    await this.cdp?.send('Page.stopScreencast').catch(() => {});
    await writeChain;
    await this.cdp?.detach().catch(() => {});
    this.cdp = undefined;
    if (lastFrame && firstReceivedMs !== undefined) {
      const totalTargetFrames = Math.max(framesWritten + 1, Math.round(((captureEndMs - firstReceivedMs - pausedWallMs) * fps) / 1000));
      const tailFrames = totalTargetFrames - framesWritten;
      for (let i = 0; i < tailFrames; i++) await writeChunk(lastFrame);
      framesWritten += tailFrames;
    }
    encoder.stdin?.end();
    await page.close();
    this.page = undefined;
    await this.context!.close();
    this.context = undefined;

    requireCondition(framesWritten >= 2, 'CAPTURE_FAILED', 'WebApp screencast produced insufficient frames', 5);
    await encoderDone;
    this.encoder = undefined;
    const rawStats = await stat(file).catch(() => undefined);
    requireCondition(rawStats && rawStats.size > 0, 'CAPTURE_FAILED', 'WebApp capture produced an empty recording', 5);

    await saveJson(join(this.directory, 'events.json'), { events, markers, failure: '', annotation_geometry: geometries, applied_skips: appliedSkips });
    if (requests.length) await saveJson(join(this.directory, 'annotation-geometry.json'), { version: 1, geometry: geometries, failure: '' });

    const timing = await estimateOrigin(file, markers, this.schedule.duration_ms, this.directory, markerScanSeconds);
    if (appliedSkips.length) {
      await remapCaptureTimestamps(file, timing.mapping.offset_ms, appliedSkips);
    }
    const properties = await probe(file);
    const artifact: VisualArtifact = {
      version: 1,
      file,
      properties,
      events,
      origin: { method: 'opening_markers', uncertainty_ms: timing.uncertainty_ms, mapping: timing.mapping },
      timing,
      ...(geometries.length ? { annotation_geometry: geometries } : {}),
      provenance: { adapter: this.id, version: this.version },
    };
    await saveJson(join(this.directory, 'visual.json'), artifact);
    return artifact;
  }

  async captureKeyframes(
    flowStory: Storyboard,
    globalFlowSchedule: Schedule,
    options: {
      flowId: string;
      framesDir: string;
      relativeFramesPrefix: string;
      viewport: Viewport;
      allowMissingGeometry?: boolean;
      progress?: ProgressReporter;
    },
  ): Promise<KeyframeFlowManifest> {
    this.cleanupPromise = undefined;
    const { flow, storageState } = await this.resolveFlow(flowStory.deck);
    const { width, height } = options.viewport;
    options.progress?.(`Capturing keyframe replay for flow "${options.flowId}"`);
    await mkdir(options.framesDir, { recursive: true });

    try {
      if (flow.server) await this.startManagedServer(flow.server, flow.url);
      this.browser = await chromium.launch({
        executablePath: executable('browser'),
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
      });
      this.context = await this.browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 1,
        ...(flow.locale ? { locale: flow.locale } : {}),
        ...(storageState ? { storageState } : {}),
      });
      this.page = await this.context.newPage();
      this.page.setDefaultNavigationTimeout(60000);
      const page = this.page;
      let inFlight = 0;
      page.on('request', () => { inFlight++; });
      page.on('requestfinished', () => { inFlight = Math.max(0, inFlight - 1); });
      page.on('requestfailed', () => { inFlight = Math.max(0, inFlight - 1); });

      const frames: KeyframeFrame[] = [];
      const cursor: KeyframeCursorEvent[] = [];
      const geometries: AnnotationGeometry[] = [];
      const writtenHashes = new Set<string>();
      const pendingRequests = new Set(geometryRequests(globalFlowSchedule));
      const beats = new Map(flow.beats.map(beat => [beat.id, beat]));

      const cursorEnabled = flow.cursor !== false;
      let recordingTimeline = false;
      let activeStartMs = 0;
      let activeEndMs = 0;
      let activeMaxMs = 0;
      let actionClicksInStep = 0;
      let lastClickAtMs: number | undefined;
      let activeBeatId = '';
      let activeClickIndex = 0;
      let stepCursorStart = 0;
      let stepFrameStart = 0;

      const redistributeStepTimings = () => {
        const stepCursors = cursor.slice(stepCursorStart);
        const stepFrames = frames.slice(stepFrameStart);
        const span = Math.max(0, activeMaxMs - activeStartMs);
        if (stepCursors.length > 1 && span > 0) {
          const hasCollision = stepCursors.some((ev, idx) => idx > 0 && ev.at_ms <= stepCursors[idx - 1].at_ms);
          if (hasCollision) {
            const slot = span / (stepCursors.length + 1);
            for (let idx = 0; idx < stepCursors.length; idx++) {
              stepCursors[idx].at_ms = Math.round(activeStartMs + slot * (idx + 1));
            }
          }
        }
        if (stepFrames.length > 1 && span > 0) {
          const hasCollision = stepFrames.some((fr, idx) => idx > 0 && fr.at_ms <= stepFrames[idx - 1].at_ms);
          if (hasCollision) {
            const slot = span / stepFrames.length;
            for (let idx = 0; idx < stepFrames.length; idx++) {
              stepFrames[idx].at_ms = Math.min(activeMaxMs, Math.round(activeStartMs + slot * (idx + 1)));
            }
          }
        }
      };

      const recordCursorTarget = async (target: string | Locator, kind: 'move' | 'click', timeoutMs = 15000): Promise<{ locator: Locator; eventAt?: number }> => {
        const locator = typeof target === 'string' ? page.locator(target) : target;
        await locator.waitFor({ state: 'visible', timeout: timeoutMs });
        await locator.scrollIntoViewIfNeeded({ timeout: timeoutMs });
        if (!recordingTimeline) return { locator };
        const box = await locator.boundingBox({ timeout: timeoutMs });
        if (box) {
          const x = Math.max(0, Math.min(1, (box.x + box.width / 2) / width));
          const y = Math.max(0, Math.min(1, (box.y + box.height / 2) / height));
          const span = Math.max(0, activeEndMs - activeStartMs);
          const glideOffset = Math.min(260, Math.round(span * 0.45));
          const rawEventAt = Math.round(activeStartMs + glideOffset + actionClicksInStep * 360);
          const prevCursorAt = cursor.length ? cursor[cursor.length - 1].at_ms : 0;
          const eventAt = Math.max(prevCursorAt, activeStartMs, Math.min(activeMaxMs, rawEventAt));
          actionClicksInStep++;
          if (cursorEnabled) cursor.push({ at_ms: eventAt, x, y, kind });
          if (kind === 'click') lastClickAtMs = eventAt;
          return { locator, eventAt };
        }
        return { locator };
      };

      const ctx: WebAppStepContext = {
        page,
        context: this.context,
        env: { ...process.env },
        baseUrl: flow.url,
        click: async (target, clickOptions) => {
          const timeoutMs = clickOptions?.timeoutMs ?? 15000;
          const { locator, eventAt } = await recordCursorTarget(target, 'click', timeoutMs);
          if (recordingTimeline && activeBeatId && eventAt !== undefined) {
            await captureFrame(Math.max(activeStartMs, eventAt - 1), activeBeatId, activeClickIndex);
          }
          await locator.click({ timeout: timeoutMs });
          if (recordingTimeline && activeBeatId && eventAt !== undefined) {
            await captureFrame(Math.min(activeMaxMs, eventAt + 80), activeBeatId, activeClickIndex);
          }
        },
        hover: async (target, hoverOptions) => {
          const timeoutMs = hoverOptions?.timeoutMs ?? 15000;
          const { locator, eventAt } = await recordCursorTarget(target, 'move', timeoutMs);
          if (recordingTimeline && activeBeatId && eventAt !== undefined) {
            await captureFrame(Math.max(activeStartMs, eventAt - 1), activeBeatId, activeClickIndex);
          }
          await locator.hover({ timeout: timeoutMs });
          if (recordingTimeline && activeBeatId && eventAt !== undefined) {
            await captureFrame(Math.min(activeMaxMs, eventAt + 80), activeBeatId, activeClickIndex);
          }
        },
      };

      const settlePaint = async () => {
        await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
        const netDeadline = performance.now() + 2000;
        while (inFlight > 0 && performance.now() < netDeadline) {
          await new Promise<void>(resolveWait => setTimeout(resolveWait, 80));
        }
        await page.evaluate(() => new Promise<void>(resolveQuiet => {
          let quietTimer: ReturnType<typeof setTimeout> | undefined;
          const maxTimer = setTimeout(() => {
            if (quietTimer) clearTimeout(quietTimer);
            observer.disconnect();
            resolveQuiet();
          }, 1500);
          const finishQuiet = () => {
            const finiteAnimations = document.getAnimations()
              .filter(anim => {
                if (anim.playState !== 'running' && !anim.pending) return false;
                const timing = anim.effect?.getComputedTiming();
                return timing && Number.isFinite(timing.iterations) && Number.isFinite(timing.endTime);
              })
              .map(anim => anim.finished.catch(() => {}));
            const waitAnims = finiteAnimations.length ? Promise.all(finiteAnimations) : Promise.resolve();
            void waitAnims.then(() => {
              clearTimeout(maxTimer);
              observer.disconnect();
              requestAnimationFrame(() => requestAnimationFrame(() => resolveQuiet()));
            });
          };
          const scheduleQuiet = () => {
            if (quietTimer) clearTimeout(quietTimer);
            quietTimer = setTimeout(finishQuiet, 250);
          };
          const observer = new MutationObserver(() => scheduleQuiet());
          observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
          scheduleQuiet();
        })).catch(() => {});
      };

      const captureFrame = async (atMs: number, beatId: string, click: number) => {
        await settlePaint();
        const bytes = await page.screenshot({ type: 'jpeg', quality: 88 });
        const sha256 = digest(bytes);
        const filename = `${sha256.slice(0, 16)}.jpg`;
        if (!writtenHashes.has(sha256)) {
          await writeFile(join(options.framesDir, filename), bytes);
          writtenHashes.add(sha256);
        }
        const prev = frames[frames.length - 1];
        const roundedMs = Math.max(prev ? prev.at_ms : 0, Math.round(atMs));
        const src = `${options.relativeFramesPrefix.replace(/\/$/, '')}/${filename}`;
        if (prev && prev.sha256 === sha256) {
          return;
        }
        frames.push({ at_ms: roundedMs, src, sha256, beat: beatId, click });
      };

      const collectGeometryForState = async (beatId: string, visitId: string, click: number) => {
        const due = [...pendingRequests].filter(req => req.slide === beatId && req.visit === visitId && req.click === click);
        for (const req of due) {
          try {
            const sample = await measureGeometry(page, req, options.viewport, req.start_ms);
            geometries.push({
              ...sample,
              observed_start_ms: req.start_ms,
              observed_end_ms: req.end_ms,
              samples: 2,
            });
          } catch (error) {
            if (!options.allowMissingGeometry) throw error;
            process.stderr.write(`[slidevideo] Warning: ${error instanceof Error ? error.message : String(error)}\n`);
          }
          pendingRequests.delete(req);
        }
      };

      if (flow.setup) await flow.setup(ctx);
      recordingTimeline = true;

      const timelineItems = globalFlowSchedule.actions
        .filter(item => item.action.type === 'slide' || item.action.type === 'reveal')
        .sort((a, b) => a.start_ms - b.start_ms);

      let currentBeat: WebAppBeat | undefined;
      let currentVisit = '';
      let currentClick = 0;

      for (let i = 0; i < timelineItems.length; i++) {
        const item = timelineItems[i];
        const nextItemStart = timelineItems[i + 1]?.start_ms ?? globalFlowSchedule.duration_ms;
        activeStartMs = item.start_ms;
        activeEndMs = Math.max(item.start_ms, item.end_ms);
        activeMaxMs = Math.max(item.start_ms, Math.min(activeEndMs > item.start_ms ? activeEndMs : nextItemStart, nextItemStart));
        actionClicksInStep = 0;
        lastClickAtMs = undefined;
        stepCursorStart = cursor.length;
        stepFrameStart = frames.length;

        if (item.action.type === 'slide') {
          const beat = beats.get(item.action.target);
          requireCondition(beat, 'SLIDE_REFERENCE', `Unknown beat ${item.action.target}`, 5);
          activeBeatId = beat.id;
          activeClickIndex = 0;
          if (beat.run) await beat.run(ctx);
          else if (!currentBeat) await page.goto(flow.url);
          currentBeat = beat;
          currentVisit = item.id;
          currentClick = 0;
          await captureFrame(lastClickAtMs !== undefined ? Math.min(activeMaxMs, lastClickAtMs + 80) : item.start_ms, beat.id, 0);
          redistributeStepTimings();
          await collectGeometryForState(beat.id, currentVisit, 0);
        } else if (item.action.type === 'reveal') {
          requireCondition(currentBeat, 'REVEAL_TARGET', `Reveal ${item.id} has no active beat`, 5);
          const targetClick = item.action.click;
          activeBeatId = currentBeat.id;
          while (currentClick < targetClick) {
            const step = currentBeat.steps?.[currentClick];
            requireCondition(step, 'REVEAL_TARGET', `Beat ${currentBeat.id} has no step ${currentClick + 1}`, 5);
            activeClickIndex = currentClick + 1;
            await step.run(ctx);
            currentClick++;
          }
          const frameAtMs = lastClickAtMs !== undefined ? Math.min(activeMaxMs, lastClickAtMs + 80) : item.start_ms;
          await captureFrame(frameAtMs, currentBeat.id, currentClick);
          redistributeStepTimings();
          await collectGeometryForState(currentBeat.id, currentVisit, currentClick);
        }
      }

      const cursorColor = typeof flow.cursor === 'object' && flow.cursor && typeof flow.cursor.color === 'string'
        ? flow.cursor.color
        : undefined;

      return {
        version: 1,
        flow: options.flowId,
        viewport: options.viewport,
        ...(cursorColor ? { cursor_color: cursorColor } : {}),
        frames,
        cursor,
        annotation_geometry: geometries,
      };
    } finally {
      await this.cleanup();
    }
  }

  async cleanup() {
    if (this.cleanupPromise) return this.cleanupPromise;
    this.cleanupPromise = (async () => {
      await this.cdp?.send('Page.stopScreencast').catch(() => {});
      await this.cdp?.detach().catch(() => {});
      this.cdp = undefined;
      if (this.encoder) {
        const proc = this.encoder;
        this.encoder = undefined;
        try { proc.stdin?.end(); } catch {}
        await new Promise<void>(resolveExit => {
          if (proc.exitCode !== null || proc.killed) { resolveExit(); return; }
          const timer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} resolveExit(); }, 5000);
          proc.once('close', () => { clearTimeout(timer); resolveExit(); });
        });
      }
      await this.page?.close().catch(() => {});
      this.page = undefined;
      await this.context?.close().catch(() => {});
      this.context = undefined;
      await this.browser?.close().catch(() => {});
      this.browser = undefined;
      await this.stopManagedServer();
    })();
    return this.cleanupPromise;
  }
}
