import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas';
import {
  defaultViewport,
  type CardSpec,
  type KeyframeFlowManifest,
  type PlayerBundle,
  type PlayerBundleAudioCue,
  type PlayerBundleScene,
  type PresentationAdapter,
  type PresentationInspection,
  type ProgressReporter,
  type ResolvedOverlay,
  type Schedule,
  type SpeechManifest,
  type Viewport,
} from './contracts.js';
import { presentationAdapter, ttsAdapters } from './adapters/registry.js';
import { WebAppAdapter } from './adapters/webapp.js';
import { renderDiagramSvgAndGeometry, validateDiagramFile } from './adapters/diagram.js';
import {
  discoverDeckAssetFiles,
  injectStaticHtmlDeckBridge,
  rebaseRootRelativeDeckUrls,
  type StaticHtmlDeckDiagramRuntime,
} from './adapters/html-deck.js';
import { compileMarpHtml } from './adapters/marp.js';
import { resolveExcalidrawBundle, resolveMermaidBundle } from './diagram-renderer.js';
import { paintCard } from './branding-paint.js';
import { buildCaptionCues, buildPlayerChapters, writeCaptions } from './captions.js';
import { ProductionError, requireCondition } from './errors.js';
import { executable } from './executables.js';
import { packagePath } from './installation.js';
import { hashFile, json } from './media.js';
import { exportSoundtrack, validateMusicFile } from './soundtrack.js';
import { loadOverlayImage } from './overlay-assets.js';
import { validateSources, generateSpeech, resolveSpeechCache, speechKey, type VerifiedSpeech } from './speech.js';
import { BUNDLED_STAMP_FONTS, bundledFontPath, ensureStampFonts, measureStampText, stampFontInputFiles } from './stamp-fonts.js';
import {
  flowIdsInStoryboard,
  hasCardScenes,
  hasDiagramScenes,
  hasFlowScenes,
  hasSlideScenes,
  hasStandaloneMedia,
  isDiagramScene,
  projectDeckSchedule,
  projectFlowSchedule,
  projectFlowStoryboard,
} from './standalone-media.js';
import { presentationSocialMeta } from './playback.js';
import { loadStoryboard } from './storyboard.js';
import { resolveTiming } from './timing.js';
import {
  buildEmbedScript,
  buildEmbedSnippets,
  buildFlowWebPlayerHtml,
  buildFlowWebPlayerScript,
  type WebExportEmbedSnippets,
} from './web-export-assets.js';

export type WebBundleOptions = {
  storyboard: string;
  output?: string;
  cache?: string | false;
  retainedSpeechManifest?: string;
  sourceVideo?: string;
  viewport?: Viewport;
  offline?: boolean;
  publicUrl?: string;
  progress?: ProgressReporter;
};

export type WebBundleResult = {
  version: 1;
  command: 'build';
  status: 'completed';
  format: 'web';
  output_dir: string;
  bundle: string;
  index: string;
  poster: string;
  embed_script: string;
  embed: WebExportEmbedSnippets;
  public_url?: string;
  duration_ms: number;
  scenes: number;
  flows: number;
  audio_cues: number;
  caption_cues: number;
  overlays: number;
  warnings: string[];
};

export type NormalizedPublicBundleUrl = {
  canonicalUrl: string;
  baseDirUrl: string;
  posterUrl: string;
};

export function normalizePublicBundleUrl(raw: string): NormalizedPublicBundleUrl {
  const trimmed = raw.trim();
  requireCondition(trimmed.length > 0, 'OPTION', '--public-url requires a non-empty https:// URL');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ProductionError('OPTION', `--public-url is not a valid URL: ${raw}`);
  }
  requireCondition(
    parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.search && !parsed.hash,
    'OPTION',
    '--public-url must be an https:// URL without credentials, query parameters, or hash fragments',
  );
  let baseDirUrl: string;
  let canonicalUrl: string;
  if (/\/index\.html?$/i.test(parsed.pathname)) {
    canonicalUrl = parsed.toString();
    baseDirUrl = new URL('./', parsed).toString();
  } else {
    if (!parsed.pathname.endsWith('/')) parsed.pathname += '/';
    baseDirUrl = parsed.toString();
    canonicalUrl = baseDirUrl;
  }
  return {
    canonicalUrl,
    baseDirUrl,
    posterUrl: new URL('poster.jpg', baseDirUrl).toString(),
  };
}

function computePosterViewport(viewport: Viewport): Viewport {
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(viewport.width, viewport.height));
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return {
    width: even(viewport.width * scale),
    height: even(viewport.height * scale),
  };
}

function extractHtmlDocumentTitle(html: string): string | undefined {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!match) return undefined;
  const decoded = match[1]
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\s+-\s+Slidev$/i, '')
    .trim();
  return decoded || undefined;
}

const MAX_POSTER_BYTES = 280_000;

function resolveOpeningDeckSlideState(bundle: PlayerBundle): { slideIndex: number; click: number } {
  const slides = bundle.deck?.slides ?? [];
  const slideIndexById = new Map(slides.map(slide => [slide.id, slide.index]));
  const parseSlideIndex = (slideId: string | undefined, fallback: number): number => {
    if (!slideId) return fallback;
    const mapped = slideIndexById.get(slideId);
    if (mapped !== undefined) return mapped;
    const numeric = Number(slideId.replace(/^slide-/, ''));
    return Number.isInteger(numeric) && numeric >= 1 ? numeric : fallback;
  };
  const openingDeckScene = bundle.scenes.find(
    (scene): scene is Extract<PlayerBundleScene, { kind: 'html-deck' }> => scene.kind === 'html-deck',
  );
  const targetMs = openingDeckScene?.start_ms ?? 0;
  let slideIndex = parseSlideIndex(openingDeckScene?.slide, slides[0]?.index ?? 1);
  let click = 0;
  for (const item of bundle.schedule.actions) {
    if (item.start_ms > targetMs) break;
    if (item.action.type === 'slide') {
      slideIndex = parseSlideIndex(item.action.target, slideIndex);
      click = 0;
    } else if (item.action.type === 'reveal') {
      click = item.action.click;
    }
  }
  return { slideIndex, click };
}

async function encodePosterWithinLimit(
  sourceCanvas: Canvas,
  initialViewport: Viewport,
  maxBytes = MAX_POSTER_BYTES,
): Promise<{ jpeg: Buffer; viewport: Viewport }> {
  for (const quality of [82, 68, 56, 44, 34]) {
    const jpeg = await sourceCanvas.encode('jpeg', quality);
    if (jpeg.byteLength < maxBytes) {
      return { jpeg, viewport: initialViewport };
    }
  }
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  let currentViewport = initialViewport;
  let bestJpeg = await sourceCanvas.encode('jpeg', 34);
  for (let step = 0; step < 8; step++) {
    const nextViewport: Viewport = {
      width: even(currentViewport.width * 0.8),
      height: even(currentViewport.height * 0.8),
    };
    if (nextViewport.width === currentViewport.width && nextViewport.height === currentViewport.height) break;
    currentViewport = nextViewport;
    const scaled = createCanvas(currentViewport.width, currentViewport.height);
    const scaledCtx = scaled.getContext('2d');
    scaledCtx.drawImage(sourceCanvas, 0, 0, currentViewport.width, currentViewport.height);
    for (const quality of [72, 56, 42, 30]) {
      bestJpeg = await scaled.encode('jpeg', quality);
      if (bestJpeg.byteLength < maxBytes) {
        return { jpeg: bestJpeg, viewport: currentViewport };
      }
    }
  }
  requireCondition(bestJpeg.byteLength < maxBytes, 'POSTER_SIZE', `Generated poster exceeds ${maxBytes} bytes`);
  return { jpeg: bestJpeg, viewport: currentViewport };
}

function extractVideoPosterPng(videoPath: string, seekSec: number, workDir: string): string | undefined {
  let ffmpegPath: string;
  try {
    ffmpegPath = executable('ffmpeg');
  } catch {
    return undefined;
  }
  const pngOut = join(workDir, 'poster-frame.png');
  try {
    execFileSync(
      ffmpegPath,
      ['-y', '-ss', seekSec.toFixed(3), '-i', videoPath, '-frames:v', '1', pngOut],
      { stdio: 'ignore' },
    );
    return existsSync(pngOut) ? pngOut : undefined;
  } catch {
    return undefined;
  }
}

async function renderWebBundlePoster(params: {
  bundle: PlayerBundle;
  bundleDir: string;
  stageDir: string;
  workDir: string;
  deckAdapter?: PresentationAdapter;
  sourceVideo?: string;
  socialTitle: string;
  socialDescription: string;
}): Promise<Viewport> {
  const posterViewport = computePosterViewport(params.bundle.viewport);
  const canvas = createCanvas(posterViewport.width, posterViewport.height);
  const ctx = canvas.getContext('2d');
  const firstScene = params.bundle.scenes[0];
  let painted = false;

  const drawFittedSource = async (src: string | Buffer, background = '#0b0f19'): Promise<boolean> => {
    try {
      const img = await loadImage(src);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, posterViewport.width, posterViewport.height);
      const scale = Math.min(posterViewport.width / img.width, posterViewport.height / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const dx = (posterViewport.width - drawW) / 2;
      const dy = (posterViewport.height - drawH) / 2;
      ctx.drawImage(img, dx, dy, drawW, drawH);
      return true;
    } catch {
      return false;
    }
  };

  if (params.sourceVideo && existsSync(params.sourceVideo)) {
    const firstEndSec = ((firstScene?.end_ms ?? params.bundle.duration_ms) / 1000) * 0.5;
    const seekSec = Math.max(0, Math.min(1.5, firstEndSec));
    const extracted = extractVideoPosterPng(params.sourceVideo, seekSec, params.workDir);
    if (extracted) painted = await drawFittedSource(extracted);
  }

  if (!painted && firstScene?.kind === 'webapp-keyframes') {
    try {
      const flowManifest = await json<KeyframeFlowManifest>(join(params.bundleDir, firstScene.manifest));
      const firstFrame = flowManifest.frames?.[0]?.src;
      if (firstFrame) painted = await drawFittedSource(join(params.bundleDir, firstFrame));
    } catch {}
  }

  if (!painted && firstScene?.kind === 'diagram') {
    const bg = firstScene.theme === 'dark' ? '#0b0f19' : '#ffffff';
    painted = await drawFittedSource(join(params.bundleDir, firstScene.svg), bg);
  }

  const loadBundleBrandingLogo = async () => {
    if (!params.bundle.branding?.logo) return undefined;
    try {
      return await loadOverlayImage({ id: 'branding.logo', src: join(params.bundleDir, params.bundle.branding.logo) });
    } catch {
      return undefined;
    }
  };

  if (!painted && firstScene?.kind === 'media') {
    const mediaPath = join(params.bundleDir, firstScene.src);
    const playItem = params.bundle.schedule.actions.find(
      item => item.scene === firstScene.id && item.action.type === 'play',
    );
    const playAction = playItem && playItem.action.type === 'play' ? playItem.action : undefined;
    const trimStartMs = playAction?.trim_start_ms ?? 0;
    const rate = playAction?.rate ?? 1;
    const clipSpanMs = playItem
      ? Math.max(0, playItem.end_ms - playItem.start_ms)
      : Math.max(0, firstScene.end_ms - firstScene.start_ms);
    const offsetMs = Math.min(1000, clipSpanMs * 0.25);
    let sourceMs = trimStartMs + offsetMs * rate;
    if (playAction?.trim_end_ms !== undefined) {
      sourceMs = Math.min(sourceMs, Math.max(trimStartMs, playAction.trim_end_ms - 1));
    }
    const seekSec = Math.max(0, sourceMs / 1000);
    const extracted = extractVideoPosterPng(mediaPath, seekSec, params.workDir);
    if (extracted) painted = await drawFittedSource(extracted);
  }

  if (!painted && firstScene?.kind === 'card') {
    await ensureStampFonts();
    const cardLogo = await loadBundleBrandingLogo();
    paintCard(ctx, posterViewport, firstScene.card, params.bundle.branding, cardLogo, measureStampText);
    painted = true;
  }

  if (!painted && params.deckAdapter?.capturePoster && existsSync(join(params.stageDir, 'deck', 'index.html'))) {
    const { slideIndex, click } = resolveOpeningDeckSlideState(params.bundle);
    const pngBuffer = await params.deckAdapter.capturePoster({
      deckDir: join(params.stageDir, 'deck'),
      slideIndex,
      click,
      viewport: params.bundle.viewport,
    });
    if (pngBuffer) painted = await drawFittedSource(pngBuffer);
  }

  if (!painted) {
    await ensureStampFonts();
    const cardLogo = await loadBundleBrandingLogo();
    const fallbackCard: CardSpec = {
      layout: 'title',
      badge: 'SlideVideo',
      title: params.socialTitle,
      subtitle: params.socialDescription,
      background: '#0e151d',
      accent: '#d8ff69',
      text: '#f8fafc',
    };
    paintCard(ctx, posterViewport, fallbackCard, params.bundle.branding, cardLogo, measureStampText);
  }

  const encoded = await encodePosterWithinLimit(canvas, posterViewport);
  await writeFile(join(params.stageDir, 'poster.jpg'), encoded.jpeg);
  return encoded.viewport;
}

function safeFileSegment(id: string): string {
  return id.replace(/[^A-Za-z0-9._-]/g, '_');
}

type WebBundleInventory = {
  version: 1;
  format: 'web';
  files: string[];
};

async function canonicalizePath(targetPath: string): Promise<string> {
  const abs = resolve(targetPath);
  const tail: string[] = [];
  let current = abs;
  while (true) {
    try {
      const real = await realpath(current);
      return tail.length ? resolve(real, ...tail.reverse()) : real;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
      const parent = dirname(current);
      if (parent === current) return abs;
      tail.push(basename(current));
      current = parent;
    }
  }
}

function isSameOrAncestor(candidate: string, target: string): boolean {
  const a = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  const b = process.platform === 'win32' ? target.toLowerCase() : target;
  const rel = relative(a, b);
  return rel === '' || (rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\') && !isAbsolute(rel));
}

function isValidRelativeBundleEntry(entry: unknown): entry is string {
  if (typeof entry !== 'string' || !entry || entry.startsWith('/') || entry.includes('\\')) return false;
  const parts = entry.split('/');
  return parts.every(part => part.length > 0 && part !== '.' && part !== '..');
}

async function collectBundleFiles(rootDir: string, currentDir = rootDir, out: string[] = []): Promise<string[]> {
  const entries = await readdir(currentDir);
  for (const name of entries) {
    const full = join(currentDir, name);
    const st = await lstat(full);
    if (st.isDirectory()) {
      await collectBundleFiles(rootDir, full, out);
    } else if (st.isFile()) {
      out.push(relative(rootDir, full).split(/[/\\]/).join('/'));
    }
  }
  return out;
}

async function writeBundleInventory(stageDir: string): Promise<void> {
  const files = await collectBundleFiles(stageDir);
  if (!files.includes('slidevideo/inventory.json')) files.push('slidevideo/inventory.json');
  files.sort();
  const inventory: WebBundleInventory = { version: 1, format: 'web', files };
  await writeFile(join(stageDir, 'slidevideo', 'inventory.json'), JSON.stringify(inventory, null, 2) + '\n', 'utf8');
}

async function verifyReplaceableWebOutputDir(outputDir: string): Promise<void> {
  const topEntries = await readdir(outputDir);
  if (topEntries.length === 0) return;

  const svDir = join(outputDir, 'slidevideo');
  const inventoryPath = join(svDir, 'inventory.json');
  const bundlePath = join(svDir, 'bundle.json');
  const svStat = await lstat(svDir).catch(() => undefined);
  const invStat = await lstat(inventoryPath).catch(() => undefined);
  const bunStat = await lstat(bundlePath).catch(() => undefined);
  requireCondition(
    Boolean(svStat?.isDirectory() && invStat?.isFile() && bunStat?.isFile()),
    'OUTPUT_EXISTS',
    `Refusing to overwrite non-empty directory without a SlideVideo web bundle inventory: ${outputDir}`,
  );

  let inventory: WebBundleInventory | undefined;
  let bundle: { version?: unknown; format?: unknown } | undefined;
  try {
    inventory = JSON.parse(await readFile(inventoryPath, 'utf8')) as WebBundleInventory;
    bundle = JSON.parse(await readFile(bundlePath, 'utf8')) as { version?: unknown; format?: unknown };
  } catch {
    throw new ProductionError('OUTPUT_EXISTS', `Refusing to overwrite directory with unreadable bundle inventory: ${outputDir}`);
  }
  requireCondition(
    bundle?.version === 1
      && bundle?.format === 'web'
      && inventory?.version === 1
      && inventory?.format === 'web'
      && Array.isArray(inventory.files)
      && inventory.files.length > 0
      && inventory.files.every(isValidRelativeBundleEntry),
    'OUTPUT_EXISTS',
    `Refusing to overwrite non-empty directory with invalid bundle inventory: ${outputDir}`,
  );

  const allowedFiles = new Set(inventory.files);
  requireCondition(
    allowedFiles.has('slidevideo/inventory.json')
      && allowedFiles.has('slidevideo/bundle.json')
      && allowedFiles.has('index.html'),
    'OUTPUT_EXISTS',
    `Refusing to overwrite directory with incomplete bundle inventory: ${outputDir}`,
  );

  const allowedDirs = new Set<string>();
  for (const file of allowedFiles) {
    const parts = file.split('/');
    for (let i = 1; i < parts.length; i++) {
      allowedDirs.add(parts.slice(0, i).join('/'));
    }
  }

  const walk = async (curDir: string): Promise<void> => {
    const entries = await readdir(curDir);
    for (const name of entries) {
      const full = join(curDir, name);
      const relPosix = relative(outputDir, full).split(/[/\\]/).join('/');
      const st = await lstat(full);
      if (st.isDirectory()) {
        requireCondition(
          allowedDirs.has(relPosix),
          'OUTPUT_EXISTS',
          `Refusing to overwrite ${outputDir}: contains unrelated directory ${relPosix}`,
        );
        await walk(full);
      } else if (st.isFile()) {
        requireCondition(
          allowedFiles.has(relPosix),
          'OUTPUT_EXISTS',
          `Refusing to overwrite ${outputDir}: contains unrelated file ${relPosix}`,
        );
      } else {
        throw new ProductionError(
          'OUTPUT_EXISTS',
          `Refusing to overwrite ${outputDir}: contains non-bundle entry ${relPosix}`,
        );
      }
    }
  };
  await walk(outputDir);
}

async function assertSafeWebOutputDestination(
  outputDir: string,
  protectedPaths: readonly string[],
  speechCacheDir?: string,
): Promise<boolean> {
  const outputParent = dirname(outputDir);
  requireCondition(
    outputParent !== outputDir,
    'OUTPUT_PROTECTED',
    `Web build output directory cannot be a filesystem root: ${outputDir}`,
  );

  const canonicalOutput = await canonicalizePath(outputDir);
  for (const protectedPath of protectedPaths) {
    const canonicalProtected = await canonicalizePath(protectedPath);
    requireCondition(
      !isSameOrAncestor(canonicalOutput, canonicalProtected),
      'OUTPUT_PROTECTED',
      `Web build output directory ${outputDir} cannot be or contain source path ${protectedPath}`,
    );
  }
  if (speechCacheDir) {
    const canonicalCache = await canonicalizePath(speechCacheDir);
    requireCondition(
      !isSameOrAncestor(canonicalCache, canonicalOutput),
      'OUTPUT_PROTECTED',
      `Web build output directory ${outputDir} cannot be inside speech cache ${speechCacheDir}`,
    );
  }

  let outputStat;
  try {
    outputStat = await lstat(outputDir);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
    outputStat = undefined;
  }

  if (outputStat) {
    requireCondition(
      outputStat.isDirectory(),
      'OUTPUT_INVALID',
      `Web build output path exists and is not a directory: ${outputDir}`,
    );
    await verifyReplaceableWebOutputDir(outputDir);
    return true;
  }

  let ancestor = outputParent;
  while (true) {
    let lstatEntry;
    try {
      lstatEntry = await lstat(ancestor);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
      const parent = dirname(ancestor);
      if (parent === ancestor) break;
      ancestor = parent;
      continue;
    }
    const targetStat = lstatEntry.isSymbolicLink()
      ? await stat(ancestor).catch(() => undefined)
      : lstatEntry;
    requireCondition(
      Boolean(targetStat?.isDirectory()),
      'OUTPUT_INVALID',
      `Cannot create web build output inside non-directory path: ${ancestor}`,
    );
    break;
  }
  return false;
}

function buildBundleScenes(
  schedule: Schedule,
  flowManifests: Map<string, string>,
  diagramExports: Map<string, { svg: string; annotation_geometry?: import('./contracts.js').AnnotationGeometry[] }> = new Map(),
  mediaExports: Map<string, string> = new Map(),
  deckAdapterId: 'slidev' | 'reveal' | 'marp' = 'slidev',
): PlayerBundleScene[] {
  if (schedule.scenes?.length) {
    return schedule.scenes.map(scene => {
      const titleField = scene.title !== undefined ? { title: scene.title } : {};
      if (scene.kind === 'flow') {
        return {
          id: scene.id,
          kind: 'webapp-keyframes' as const,
          flow: scene.flow,
          beat: scene.beat,
          manifest: flowManifests.get(scene.flow) ?? `flows/${safeFileSegment(scene.flow)}/manifest.json`,
          start_ms: scene.start_ms,
          end_ms: scene.end_ms,
          ...titleField,
        };
      }
      if (scene.kind === 'card') {
        return {
          id: scene.id,
          kind: 'card' as const,
          card: scene.card,
          start_ms: scene.start_ms,
          end_ms: scene.end_ms,
          ...titleField,
        };
      }
      if (scene.kind === 'diagram') {
        const exported = diagramExports.get(scene.id);
        return {
          id: scene.id,
          kind: 'diagram' as const,
          diagram: scene.diagram,
          svg: exported?.svg ?? `diagrams/${safeFileSegment(scene.id)}.svg`,
          ...(scene.theme ? { theme: scene.theme } : {}),
          ...(exported?.annotation_geometry?.length ? { annotation_geometry: exported.annotation_geometry } : {}),
          start_ms: scene.start_ms,
          end_ms: scene.end_ms,
          ...titleField,
        };
      }
      if (scene.kind === 'media') {
        const src = mediaExports.get(scene.media);
        if (!src) {
          throw new ProductionError('EXPORT_CAPABILITY', `Exported media asset missing for ${scene.media}.`, 3);
        }
        return {
          id: scene.id,
          kind: 'media' as const,
          media: scene.media,
          src,
          start_ms: scene.start_ms,
          end_ms: scene.end_ms,
          ...titleField,
        };
      }
      if (scene.kind === 'slide') {
        return {
          id: scene.id,
          kind: 'html-deck' as const,
          adapter: deckAdapterId,
          src: 'deck/index.html',
          slide: scene.slide,
          start_ms: scene.start_ms,
          end_ms: scene.end_ms,
          ...titleField,
        };
      }
      throw new ProductionError('EXPORT_CAPABILITY', 'Unsupported scene kind in static web build.', 3);
    });
  }
  const slideActions = schedule.actions.filter(item => item.action.type === 'slide');
  return slideActions.map((item, index) => {
    const target = item.action.type === 'slide' ? item.action.target : '';
    const isSceneStart = item.id === `${item.scene}:slide`;
    return {
      id: isSceneStart ? item.scene : `${item.scene} · ${target}`,
      kind: 'html-deck' as const,
      adapter: deckAdapterId,
      src: 'deck/index.html',
      slide: target,
      start_ms: item.start_ms,
      end_ms: slideActions[index + 1]?.start_ms ?? schedule.duration_ms,
    };
  });
}

function transitionMap(inspection: PresentationInspection) {
  return new Map(
    inspection.slides
      .filter(slide => (slide.transition_duration_ms ?? 0) > 0)
      .map(slide => [slide.id, slide.transition_duration_ms!]),
  );
}

async function runSlidevStaticBuild(entry: string, outDir: string): Promise<void> {
  const script = packagePath('dist', 'adapters', 'slidev-build.js');
  await new Promise<void>((resolveBuild, rejectBuild) => {
    const child = spawn(process.execPath, [script, entry, outDir, './'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    let stderr = '';
    let stdout = '';
    child.stdout?.on('data', chunk => { stdout += String(chunk); });
    child.stderr?.on('data', chunk => { stderr += String(chunk); });
    child.once('error', error => {
      rejectBuild(new ProductionError('SLIDEV_BUILD', `Failed to start Slidev static build: ${error.message}`, 3));
    });
    child.once('exit', code => {
      if (code === 0) {
        resolveBuild();
        return;
      }
      const detail = (stderr || stdout).trim();
      const match = detail.match(/^\[([A-Z0-9_]+)\]\s*(.+)$/m);
      if (match) {
        rejectBuild(new ProductionError(match[1], match[2].trim(), code === 2 ? 2 : 3));
        return;
      }
      rejectBuild(new ProductionError('SLIDEV_BUILD', `Slidev static build failed${detail ? `: ${detail}` : ''}`, 3));
    });
  });
}

export async function buildWebBundle(options: WebBundleOptions): Promise<WebBundleResult> {
  const source = resolve(options.storyboard);
  const viewport = options.viewport ?? defaultViewport;
  const normalizedPublicUrl = options.publicUrl !== undefined ? normalizePublicBundleUrl(options.publicUrl) : undefined;
  options.progress?.('Validating storyboard for static web build');
  const story = await loadStoryboard(source);

  const deckAdapter = story.deck ? presentationAdapter(story.deck) : undefined;
  const isSlidevDeck = deckAdapter?.id === 'slidev';
  const isWebAppDeck = deckAdapter?.id === 'webapp';
  const htmlDeckAdapter: 'reveal' | 'marp' | undefined =
    deckAdapter?.id === 'reveal' || deckAdapter?.id === 'marp' ? deckAdapter.id : undefined;
  const isHtmlDeck = Boolean(htmlDeckAdapter);
  const deckAdapterId: 'slidev' | 'reveal' | 'marp' = htmlDeckAdapter ?? 'slidev';

  if (deckAdapter) {
    requireCondition(
      isSlidevDeck || isWebAppDeck || isHtmlDeck,
      'EXPORT_CAPABILITY',
      `Adapter ${deckAdapter.id} is not supported by static web build. Use slidevideo build --format mp4 for MP4 output.`,
      3,
    );
  }
  requireCondition(
    ((isSlidevDeck || isHtmlDeck) && hasSlideScenes(story))
      || hasFlowScenes(story)
      || hasCardScenes(story)
      || hasDiagramScenes(story)
      || hasStandaloneMedia(story)
      || isWebAppDeck,
    'EXPORT_CAPABILITY',
    'Static web build requires a Slidev, Reveal.js, or Marp deck, Playwright flow scenes, card scenes, diagram scenes, or standalone media scenes.',
    3,
  );

  const recordings = await validateSources(story, ttsAdapters, true);

  let inspection: PresentationInspection | undefined;
  if ((isSlidevDeck || isHtmlDeck) && deckAdapter) {
    inspection = await deckAdapter.inspect(story.deck!);
    if (hasSlideScenes(story)) {
      await deckAdapter.validate(story, inspection, { viewport });
    }
  }

  const flowIds = flowIdsInStoryboard(story);
  const flowDecls = new Map((story.flows ?? []).map(flow => [flow.id, flow]));
  const flowInspections = new Map<string, PresentationInspection>();

  if (isWebAppDeck && deckAdapter && hasSlideScenes(story)) {
    const deckFlowInspection = await deckAdapter.inspect(story.deck!);
    await deckAdapter.validate(story, deckFlowInspection, { viewport });
    flowInspections.set('__deck__', deckFlowInspection);
  }

  for (const flowId of flowIds) {
    const flowStory = projectFlowStoryboard(story, flowId)!;
    const flowAdapter = new WebAppAdapter(flowDecls.get(flowId));
    const flowInspection = await flowAdapter.inspect(flowStory.deck ?? '');
    flowAdapter.validate(flowStory, flowInspection, { viewport });
    flowInspections.set(flowId, flowInspection);
  }

  const diagramScenes = story.scenes.filter(isDiagramScene);
  for (const diagramScene of diagramScenes) {
    await validateDiagramFile(diagramScene.diagram);
  }

  const warnings: string[] = [];
  if (inspection?.slides.some(slide => slide.clicks_known === false)) {
    warnings.push('Some slides have dynamic click bounds; verify click reveals in slidev or slidevideo dev.');
  }

  const outputDir = resolve(options.output ?? join(dirname(source), 'slidevideo-web'));
  const outputParent = dirname(outputDir);
  const speechCacheDir = resolveSpeechCache(source, options.cache);
  const musicFile = story.soundtrack && 'src' in story.soundtrack ? story.soundtrack.src : undefined;
  if (musicFile) await validateMusicFile(musicFile);
  const protectedPaths = [
    ...(musicFile ? [musicFile] : []),
    ...recordings,
    source,
    dirname(source),
    ...(story.deck ? [resolve(story.deck), dirname(resolve(story.deck))] : []),
    ...(inspection?.files ?? []),
    ...[...flowInspections.values()].flatMap(item => item.files),
    ...diagramScenes.map(scene => scene.diagram),
    ...story.media.map(media => media.src),
    ...(story.overlays ?? []).map(overlay => overlay.src),
    ...(story.branding?.logo ? [story.branding.logo] : []),
    ...stampFontInputFiles(story.annotations, story.branding, story.scenes),
    ...(speechCacheDir ? [speechCacheDir] : []),
    ...(options.retainedSpeechManifest ? [resolve(options.retainedSpeechManifest)] : []),
  ];
  await assertSafeWebOutputDestination(outputDir, protectedPaths, speechCacheDir);

  const workDir = await mkdtemp(join(tmpdir(), 'slidevideo-web-build-'));
  let stageDir: string | undefined;
  try {
    const verifiedSpeech: VerifiedSpeech = new Map();
    let speech: SpeechManifest;
    if (options.retainedSpeechManifest) {
      options.progress?.('Reusing verified run speech');
      const manifestPath = resolve(options.retainedSpeechManifest);
      const manifestDir = dirname(manifestPath);
      const loaded = await json<SpeechManifest>(manifestPath);
      requireCondition(
        loaded?.version === 1 && Array.isArray(loaded.assets),
        'SPEECH_INPUT',
        `Invalid retained speech manifest: ${manifestPath}`,
      );
      const loadedById = new Map(loaded.assets.map(asset => [asset.id, asset]));
      const assets = await Promise.all(story.narration.map(async segment => {
        const asset = loadedById.get(segment.id);
        requireCondition(asset, 'SPEECH_INPUT', `Retained speech manifest is missing segment ${segment.id}`);
        const voice = segment.voice ?? story.voice!;
        const expectedKey = segment.audio ? await hashFile(segment.audio) : speechKey(segment, voice, ttsAdapters.get(voice.provider)!);
        requireCondition(
          asset.key === expectedKey && (!segment.audio || asset.sha256 === expectedKey) && asset.transcript.original === segment.text,
          'SPEECH_MISMATCH',
          `Retained speech does not match segment ${segment.id}`,
        );
        return { ...asset, audio: resolve(manifestDir, asset.audio) };
      }));
      speech = { version: 1, assets };
    } else {
      const speechDir = join(workDir, 'speech');
      speech = await generateSpeech(
        story,
        speechDir,
        ttsAdapters,
        speechCacheDir,
        options.progress,
        verifiedSpeech,
      );
    }

    options.progress?.('Resolving storyboard timing');
    const deckFlowInspection = flowInspections.get('__deck__');
    const declaredFlowTransitions = new Map(
      [...flowInspections.entries()]
        .filter(([id]) => id !== '__deck__')
        .map(([id, insp]) => [id, transitionMap(insp)]),
    );
    const timingOptions = (deckFlowInspection || declaredFlowTransitions.size)
      ? {
          ...(deckFlowInspection ? { deckTransitions: transitionMap(deckFlowInspection) } : {}),
          ...(declaredFlowTransitions.size ? { flowTransitions: declaredFlowTransitions } : {}),
        }
      : undefined;
    for (const asset of speech.assets) if (asset.alignment_warning) warnings.push(asset.alignment_warning);
    const schedule = await resolveTiming(story, speech, verifiedSpeech, timingOptions);

    if ((isSlidevDeck || isHtmlDeck) && deckAdapter && inspection && hasSlideScenes(story)) {
      const deckProjection = flowIds.length ? projectDeckSchedule(story, schedule) : undefined;
      if (deckProjection) {
        await deckAdapter.validate(deckProjection.storyboard, inspection, { viewport, schedule: deckProjection.schedule });
      } else {
        await deckAdapter.validate(story, inspection, { viewport, schedule });
      }
    }
    if (isWebAppDeck && deckAdapter && flowInspections.has('__deck__')) {
      const deckProjection = flowIds.length ? projectDeckSchedule(story, schedule) : undefined;
      if (deckProjection) {
        await deckAdapter.validate(deckProjection.storyboard, flowInspections.get('__deck__')!, { viewport, schedule: deckProjection.schedule });
      } else {
        await deckAdapter.validate(story, flowInspections.get('__deck__')!, { viewport, schedule });
      }
    }
    for (const [flowId, flowInspection] of flowInspections) {
      if (flowId === '__deck__') continue;
      const flowProjection = projectFlowSchedule(story, schedule, flowId);
      if (flowProjection) {
        new WebAppAdapter(flowDecls.get(flowId)).validate(flowProjection.storyboard, flowInspection, {
          viewport,
          schedule: flowProjection.schedule,
        });
      }
    }

    const overlaySources = story.overlays ?? [];
    for (const overlay of overlaySources) {
      await loadOverlayImage(overlay);
    }
    if (story.branding?.logo) {
      await loadOverlayImage({ id: 'branding.logo', src: story.branding.logo });
    }

    await mkdir(outputParent, { recursive: true });
    stageDir = await mkdtemp(join(outputParent, '.slidevideo-web-stage-'));

    options.progress?.('Writing static interactive web player');
    await writeFile(join(stageDir, 'player.js'), buildFlowWebPlayerScript(), 'utf8');
    await mkdir(join(stageDir, 'runtime'), { recursive: true });
    await copyFile(packagePath('dist', 'annotation-paint.js'), join(stageDir, 'runtime', 'annotation-paint.js'));
    await copyFile(packagePath('dist', 'branding-paint.js'), join(stageDir, 'runtime', 'branding-paint.js'));
    await copyFile(packagePath('dist', 'browser-stage.js'), join(stageDir, 'runtime', 'browser-stage.js'));
    await copyFile(packagePath('dist', 'companion-ui.js'), join(stageDir, 'runtime', 'companion-ui.js'));

    if (isSlidevDeck && story.deck && hasSlideScenes(story)) {
      options.progress?.('Building static Slidev deck');
      const deckOutDir = join(stageDir, 'deck');
      await runSlidevStaticBuild(story.deck, deckOutDir);
      await rm(join(deckOutDir, 'slidevideo'), { recursive: true, force: true });
    } else if (isHtmlDeck && htmlDeckAdapter && story.deck && hasSlideScenes(story)) {
      options.progress?.(`Bundling static ${htmlDeckAdapter} deck`);
      const deckOutDir = join(stageDir, 'deck');
      await mkdir(deckOutDir, { recursive: true });
      const rawDeckPath = resolve(story.deck);
      const rawDeckDir = dirname(rawDeckPath);
      const rawSource = await readFile(rawDeckPath, 'utf8');
      const renderedHtml = htmlDeckAdapter === 'marp'
        ? await compileMarpHtml(rawDeckPath)
        : rawSource;
      const usesDiagrams = renderedHtml.includes('<slidevideo-diagram');
      let diagramRuntime: StaticHtmlDeckDiagramRuntime | undefined;
      if (usesDiagrams) {
        await copyFile(packagePath('dist', 'diagram-element.js'), join(stageDir, 'runtime', 'diagram-element.js'));
        let mermaidPath: string | undefined;
        let excalidrawBundle: { path: string; isModule: boolean } | undefined;
        try { mermaidPath = resolveMermaidBundle(rawDeckDir); } catch {}
        try { excalidrawBundle = resolveExcalidrawBundle(rawDeckDir); } catch {}
        if (mermaidPath || excalidrawBundle) {
          await mkdir(join(stageDir, 'runtime', 'vendor'), { recursive: true });
        }
        if (mermaidPath) {
          await copyFile(mermaidPath, join(stageDir, 'runtime', 'vendor', 'mermaid.js'));
        }
        if (excalidrawBundle) {
          await copyFile(excalidrawBundle.path, join(stageDir, 'runtime', 'vendor', 'excalidraw.js'));
        }
        diagramRuntime = {
          hasMermaid: Boolean(mermaidPath),
          mermaidIsModule: Boolean(mermaidPath?.endsWith('.mjs')),
          hasExcalidraw: Boolean(excalidrawBundle),
          excalidrawIsModule: Boolean(excalidrawBundle?.isModule),
        };
      }
      const canonicalDeckDir = await realpath(rawDeckDir);
      const bridgedHtml = rebaseRootRelativeDeckUrls(
        injectStaticHtmlDeckBridge(renderedHtml, htmlDeckAdapter, diagramRuntime),
        'index.html',
        canonicalDeckDir,
      );
      await writeFile(join(deckOutDir, 'index.html'), bridgedHtml, 'utf8');
      const textAssetExts = new Set(['.css', '.js', '.mjs', '.html', '.htm', '.svg']);
      const discovered = discoverDeckAssetFiles(rawDeckPath, rawSource);
      for (const assetPath of discovered.slice(1)) {
        const rel = relative(rawDeckDir, assetPath);
        if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue;
        const normalizedRel = rel.replace(/\\/g, '/').replace(/^\.\//, '');
        if (normalizedRel.toLowerCase() === 'index.html') continue;
        let canonicalAsset: string;
        try {
          canonicalAsset = await realpath(assetPath);
        } catch {
          continue;
        }
        const canonicalRel = relative(canonicalDeckDir, canonicalAsset);
        if (!canonicalRel || canonicalRel.startsWith('..') || isAbsolute(canonicalRel)) continue;
        const dest = join(deckOutDir, rel);
        await mkdir(dirname(dest), { recursive: true });
        if (textAssetExts.has(extname(canonicalAsset).toLowerCase())) {
          const assetText = await readFile(canonicalAsset, 'utf8');
          await writeFile(dest, rebaseRootRelativeDeckUrls(assetText, rel, canonicalDeckDir), 'utf8');
        } else {
          await copyFile(canonicalAsset, dest);
        }
      }
    }

    const bundleDir = join(stageDir, 'slidevideo');
    await mkdir(bundleDir, { recursive: true });
    await writeFile(join(stageDir, 'embed.js'), buildEmbedScript(viewport), 'utf8');

    options.progress?.('Writing static web playback bundle');

    const flowManifests = new Map<string, string>();
    if (isWebAppDeck && hasSlideScenes(story)) {
      const safeFlowId = '__deck__';
      const flowDir = join(bundleDir, 'flows', safeFlowId);
      const framesDir = join(flowDir, 'frames');
      const flowAdapter = new WebAppAdapter();
      const deckProjection = flowIds.length ? projectDeckSchedule(story, schedule) : undefined;
      let primarySchedule = schedule;
      if (schedule.scenes?.length && flowIds.length) {
        const primarySceneIds = new Set(
          schedule.scenes
            .filter(scene => scene.kind === 'slide')
            .map(scene => scene.id),
        );
        const primaryCamera = (schedule.camera ?? []).filter(cam => primarySceneIds.has(cam.scene));
        primarySchedule = {
          version: 1,
          duration_ms: schedule.duration_ms,
          scenes: schedule.scenes.filter(scene => primarySceneIds.has(scene.id)),
          actions: schedule.actions.filter(item => primarySceneIds.has(item.scene)),
          media: [],
          annotations: schedule.annotations.filter(ann => primarySceneIds.has(ann.scene)),
          ...(primaryCamera.length ? { camera: primaryCamera } : {}),
        };
      }
      const manifest = await flowAdapter.captureKeyframes(deckProjection?.storyboard ?? story, primarySchedule, {
        flowId: safeFlowId,
        framesDir,
        relativeFramesPrefix: `flows/${safeFlowId}/frames`,
        viewport,
        progress: options.progress,
      });
      const relativeManifest = `flows/${safeFlowId}/manifest.json`;
      await writeFile(join(bundleDir, relativeManifest), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
      flowManifests.set('__deck__', relativeManifest);
    }
    for (const flowId of flowIds) {
      const flowStory = projectFlowStoryboard(story, flowId)!;
      const flowSceneIds = new Set(
        (schedule.scenes ?? [])
          .filter(scene => scene.kind === 'flow' && scene.flow === flowId)
          .map(scene => scene.id),
      );
      const flowCamera = (schedule.camera ?? []).filter(cam => flowSceneIds.has(cam.scene));
      const globalFlowSchedule: Schedule = {
        version: 1,
        duration_ms: schedule.duration_ms,
        scenes: (schedule.scenes ?? []).filter(scene => flowSceneIds.has(scene.id)),
        actions: schedule.actions.filter(item => flowSceneIds.has(item.scene)),
        media: [],
        annotations: schedule.annotations.filter(ann => flowSceneIds.has(ann.scene)),
        ...(flowCamera.length ? { camera: flowCamera } : {}),
      };
      const safeFlowId = safeFileSegment(flowId);
      const flowDir = join(bundleDir, 'flows', safeFlowId);
      const framesDir = join(flowDir, 'frames');
      const flowAdapter = new WebAppAdapter(flowDecls.get(flowId));
      const manifest = await flowAdapter.captureKeyframes(flowStory, globalFlowSchedule, {
        flowId,
        framesDir,
        relativeFramesPrefix: `flows/${safeFlowId}/frames`,
        viewport,
        progress: options.progress,
      });
      const relativeManifest = `flows/${safeFlowId}/manifest.json`;
      await writeFile(join(bundleDir, relativeManifest), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
      flowManifests.set(flowId, relativeManifest);
    }

    const diagramExports = new Map<string, { svg: string; annotation_geometry?: import('./contracts.js').AnnotationGeometry[] }>();
    if (diagramScenes.length) {
      const diagramsDir = join(bundleDir, 'diagrams');
      await mkdir(diagramsDir, { recursive: true });
      for (const diagramScene of diagramScenes) {
        options.progress?.(`Rendering diagram ${diagramScene.id} for static export`);
        const rendered = await renderDiagramSvgAndGeometry(diagramScene, schedule, viewport);
        const filename = `${safeFileSegment(diagramScene.id)}.svg`;
        await writeFile(join(diagramsDir, filename), rendered.svg, 'utf8');
        diagramExports.set(diagramScene.id, {
          svg: `diagrams/${filename}`,
          ...(rendered.annotation_geometry.length ? { annotation_geometry: rendered.annotation_geometry } : {}),
        });
      }
    }

    const mediaExports = new Map<string, string>();
    if (hasStandaloneMedia(story)) {
      const mediaDir = join(bundleDir, 'media');
      const mediaById = new Map(story.media.map(item => [item.id, item]));
      for (const scene of schedule.scenes ?? []) {
        if (scene.kind !== 'media' || mediaExports.has(scene.media)) continue;
        const decl = mediaById.get(scene.media);
        if (!decl) continue;
        await mkdir(mediaDir, { recursive: true });
        const ext = extname(decl.src).toLowerCase() || '.mp4';
        const filename = `${safeFileSegment(decl.id)}${ext}`;
        await copyFile(decl.src, join(mediaDir, filename));
        mediaExports.set(decl.id, `media/${filename}`);
      }
    }

    const audioDir = join(bundleDir, 'audio');
    const soundtrack = story.soundtrack
      ? await exportSoundtrack(story.soundtrack, schedule, workDir, audioDir, speechCacheDir)
      : undefined;
    const assetById = new Map(speech.assets.map(asset => [asset.id, asset]));
    const copiedSegments = new Map<string, string>();
    const audioCues: PlayerBundleAudioCue[] = [];
    for (const item of schedule.actions) {
      if (item.action.type !== 'speak') continue;
      const asset = assetById.get(item.action.segment);
      if (!asset) continue;
      let relativeSrc = copiedSegments.get(asset.id);
      if (!relativeSrc) {
        await mkdir(audioDir, { recursive: true });
        const filename = `${safeFileSegment(asset.id)}-${asset.sha256.slice(0, 12)}.${asset.format}`;
        await copyFile(asset.audio, join(audioDir, filename));
        relativeSrc = `audio/${filename}`;
        copiedSegments.set(asset.id, relativeSrc);
      }
      audioCues.push({
        segment: asset.id,
        start_ms: item.start_ms,
        end_ms: item.end_ms,
        src: relativeSrc,
        duration_ms: asset.duration_ms,
        text: asset.transcript.original,
      });
    }

    const overlays: ResolvedOverlay[] = [];
    if (schedule.overlays?.length) {
      const overlaysDir = join(bundleDir, 'overlays');
      await mkdir(overlaysDir, { recursive: true });
      for (const overlay of schedule.overlays) {
        const ext = extname(overlay.src).toLowerCase() || '.png';
        const filename = `${safeFileSegment(overlay.id)}${ext}`;
        await copyFile(overlay.src, join(overlaysDir, filename));
        overlays.push({ ...overlay, src: `overlays/${filename}` });
      }
    }

    let bundleBranding = schedule.branding;
    if (schedule.branding?.logo) {
      const brandingDir = join(bundleDir, 'branding');
      await mkdir(brandingDir, { recursive: true });
      const ext = extname(schedule.branding.logo).toLowerCase() || '.png';
      const filename = `logo${ext}`;
      await copyFile(schedule.branding.logo, join(brandingDir, filename));
      bundleBranding = { ...schedule.branding, logo: `branding/${filename}` };
    }

    const captionCues = buildCaptionCues(schedule, speech, 0);
    let captionsVtt: string | undefined;
    if (captionCues.length > 0) {
      await writeCaptions(schedule, speech, 'vtt', join(bundleDir, 'captions'), 0);
      captionsVtt = 'captions.vtt';
    }

    let fontsManifest: string | undefined;
    const neededFonts = new Set<string>();
    for (const ann of schedule.annotations) {
      if (ann.effect === 'stamp' && ann.appearance.text !== undefined) {
        neededFonts.add(ann.appearance.font ?? 'sans');
      }
    }
    if (bundleBranding) {
      neededFonts.add(bundleBranding.font);
    }
    for (const scene of schedule.scenes ?? []) {
      if (scene.kind === 'card') {
        neededFonts.add(scene.card.font ?? bundleBranding?.font ?? 'sans');
      }
    }
    if (neededFonts.size > 0) {
      const fontsDir = join(bundleDir, 'fonts');
      await mkdir(fontsDir, { recursive: true });
      const manifestSpecs = [];
      for (const spec of BUNDLED_STAMP_FONTS) {
        if (!neededFonts.has(spec.key)) continue;
        for (const entry of spec.files) {
          const fontSource = bundledFontPath(entry.file);
          if (!fontSource) throw new ProductionError('STAMP_FONT', `Bundled stamp font is missing: ${entry.file}`, 3);
          await copyFile(fontSource, join(fontsDir, entry.file));
        }
        manifestSpecs.push({ family: spec.family, files: spec.files });
      }
      await writeFile(join(fontsDir, 'manifest.json'), JSON.stringify(manifestSpecs, null, 2) + '\n', 'utf8');
      fontsManifest = 'fonts/manifest.json';
    }

    const bundleSchedule: Schedule = {
      version: schedule.version,
      duration_ms: schedule.duration_ms,
      actions: schedule.actions,
      annotations: schedule.annotations,
      camera: schedule.camera,
      scenes: schedule.scenes?.map(scene => scene.kind === 'diagram'
        ? { ...scene, diagram: basename(scene.diagram) }
        : scene),
      media: schedule.media.map(item => ({ ...item, src: basename(item.src) })),
      ...(overlays.length ? { overlays } : {}),
      ...(bundleBranding ? { branding: bundleBranding } : {}),
    };
    const scenes: PlayerBundleScene[] = isWebAppDeck
      ? (bundleSchedule.scenes?.length
          ? bundleSchedule.scenes.map(scene => {
              const titleField = scene.title !== undefined ? { title: scene.title } : {};
              if (scene.kind === 'flow') {
                return {
                  id: scene.id,
                  kind: 'webapp-keyframes' as const,
                  flow: scene.flow,
                  beat: scene.beat,
                  manifest: flowManifests.get(scene.flow) ?? `flows/${safeFileSegment(scene.flow)}/manifest.json`,
                  start_ms: scene.start_ms,
                  end_ms: scene.end_ms,
                  ...titleField,
                };
              }
              if (scene.kind === 'card') {
                return {
                  id: scene.id,
                  kind: 'card' as const,
                  card: scene.card,
                  start_ms: scene.start_ms,
                  end_ms: scene.end_ms,
                  ...titleField,
                };
              }
              if (scene.kind === 'diagram') {
                const exported = diagramExports.get(scene.id);
                return {
                  id: scene.id,
                  kind: 'diagram' as const,
                  diagram: scene.diagram,
                  svg: exported?.svg ?? `diagrams/${safeFileSegment(scene.id)}.svg`,
                  ...(scene.theme ? { theme: scene.theme } : {}),
                  ...(exported?.annotation_geometry?.length ? { annotation_geometry: exported.annotation_geometry } : {}),
                  start_ms: scene.start_ms,
                  end_ms: scene.end_ms,
                  ...titleField,
                };
              }
              if (scene.kind === 'slide') {
                return {
                  id: scene.id,
                  kind: 'webapp-keyframes' as const,
                  flow: 'flow',
                  beat: scene.slide,
                  manifest: flowManifests.get('__deck__')!,
                  start_ms: scene.start_ms,
                  end_ms: scene.end_ms,
                  ...titleField,
                };
              }
              if (scene.kind === 'media') {
                const src = mediaExports.get(scene.media);
                if (!src) {
                  throw new ProductionError('EXPORT_CAPABILITY', `Exported media asset missing for ${scene.media}.`, 3);
                }
                return {
                  id: scene.id,
                  kind: 'media' as const,
                  media: scene.media,
                  src,
                  start_ms: scene.start_ms,
                  end_ms: scene.end_ms,
                  ...titleField,
                };
              }
              throw new ProductionError('EXPORT_CAPABILITY', 'Unsupported scene kind in static export.', 3);
            })
          : buildBundleScenes(bundleSchedule, flowManifests, diagramExports, mediaExports, deckAdapterId).map(scene => {
              if (scene.kind === 'webapp-keyframes' || scene.kind === 'card' || scene.kind === 'diagram' || scene.kind === 'media') return scene;
              return {
                id: scene.id,
                kind: 'webapp-keyframes' as const,
                flow: 'flow',
                beat: scene.slide,
                manifest: flowManifests.get('__deck__')!,
                start_ms: scene.start_ms,
                end_ms: scene.end_ms,
              };
            }))
      : buildBundleScenes(bundleSchedule, flowManifests, diagramExports, mediaExports, deckAdapterId);

    const chapters = buildPlayerChapters(story, bundleSchedule, speech.assets, { inspection });
    const bundle: PlayerBundle = {
      version: 1,
      format: 'web',
      generated_at: new Date().toISOString(),
      viewport,
      duration_ms: bundleSchedule.duration_ms,
      ...((isSlidevDeck || isHtmlDeck) && inspection ? {
        deck: {
          file: basename(story.deck!),
          slides: inspection.slides.map(slide => ({
            id: slide.id,
            index: slide.index,
            clicks: slide.clicks,
            clicks_known: slide.clicks_known !== false,
          })),
        },
      } : {}),
      scenes,
      chapters,
      schedule: bundleSchedule,
      audio: audioCues,
      ...(soundtrack ? { soundtrack } : {}),
      captions: {
        ...(captionsVtt ? { vtt: captionsVtt } : {}),
        cues: captionCues,
      },
      overlays,
      ...(bundleBranding ? { branding: bundleBranding } : {}),
      ...(fontsManifest ? { fonts: fontsManifest } : {}),
    };

    let deckTitle: string | undefined;
    const compiledDeckIndex = join(stageDir, 'deck', 'index.html');
    if (existsSync(compiledDeckIndex)) {
      try {
        deckTitle = extractHtmlDocumentTitle(await readFile(compiledDeckIndex, 'utf8'));
      } catch {}
    }
    const social = presentationSocialMeta(bundle, { deckTitle });
    options.progress?.('Rendering social preview poster');
    const posterViewport = await renderWebBundlePoster({
      bundle,
      bundleDir,
      stageDir,
      workDir,
      deckAdapter,
      sourceVideo: options.sourceVideo,
      socialTitle: social.label,
      socialDescription: social.description,
    });
    await writeFile(
      join(stageDir, 'runtime', 'init.js'),
      `if (new URLSearchParams(location.search).get('background') === 'transparent') document.documentElement.classList.add('sv-transparent');\n`,
      'utf8',
    );
    const html = buildFlowWebPlayerHtml(social.page, viewport, {
      offline: options.offline || Boolean(story.soundtrack),
      ogTitle: social.label,
      description: social.description,
      canonicalUrl: normalizedPublicUrl?.canonicalUrl,
      posterUrl: normalizedPublicUrl?.posterUrl ?? './poster.jpg',
      posterWidth: posterViewport.width,
      posterHeight: posterViewport.height,
      initScriptUrl: './runtime/init.js',
    });
    await writeFile(join(stageDir, 'index.html'), html, 'utf8');
    await writeFile(join(stageDir, '404.html'), html, 'utf8');
    await writeFile(join(bundleDir, 'bundle.json'), JSON.stringify(bundle, null, 2) + '\n', 'utf8');
    await writeBundleInventory(stageDir);

    const lockDir = join(outputParent, `.${basename(outputDir)}.slidevideo-lock`);
    let acquiredLock = false;
    try {
      await mkdir(lockDir);
      acquiredLock = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new ProductionError('OUTPUT_LOCKED', `Another build owns web output destination ${outputDir} (or remove stale lock ${lockDir}).`);
      }
      throw error;
    }
    try {
      const outputExists = await assertSafeWebOutputDestination(outputDir, protectedPaths, speechCacheDir);
      if (outputExists) {
        const swapBackup = `${outputDir}.bak-${process.pid}-${Date.now()}`;
        await rename(outputDir, swapBackup);
        try {
          await rename(stageDir, outputDir);
          stageDir = undefined;
        } catch (swapError) {
          try {
            await rename(swapBackup, outputDir);
          } catch (restoreError) {
            const swapMsg = swapError instanceof Error ? swapError.message : String(swapError);
            const restoreMsg = restoreError instanceof Error ? restoreError.message : String(restoreError);
            throw new ProductionError(
              'EXPORT_SWAP_FAILED',
              `Failed to install web bundle at ${outputDir} (${swapMsg}) and could not restore backup (${restoreMsg}). Previous contents remain at ${swapBackup}`,
              2,
              { backup_dir: swapBackup },
            );
          }
          throw swapError;
        }
        await rm(swapBackup, { recursive: true, force: true }).catch(() => {});
      } else {
        await rename(stageDir, outputDir);
        stageDir = undefined;
      }
    } finally {
      if (acquiredLock) await rm(lockDir, { recursive: true, force: true }).catch(() => {});
    }

    return {
      version: 1,
      command: 'build',
      status: 'completed',
      format: 'web',
      output_dir: outputDir,
      bundle: join(outputDir, 'slidevideo', 'bundle.json'),
      index: join(outputDir, 'index.html'),
      poster: join(outputDir, 'poster.jpg'),
      embed_script: join(outputDir, 'embed.js'),
      embed: buildEmbedSnippets(viewport, normalizedPublicUrl?.baseDirUrl),
      ...(normalizedPublicUrl ? { public_url: normalizedPublicUrl.canonicalUrl } : {}),
      duration_ms: bundle.duration_ms,
      scenes: bundle.scenes.length,
      flows: flowManifests.size,
      audio_cues: bundle.audio.length,
      caption_cues: bundle.captions.cues.length,
      overlays: bundle.overlays.length,
      warnings,
    };
  } finally {
    if (stageDir) await rm(stageDir, { recursive: true, force: true }).catch(() => {});
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
