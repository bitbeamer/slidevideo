import { createServer, type Server } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import {
  cameraEffects,
  geometryRequests,
} from '../annotation-paint.js';
import type {
  AnnotationGeometry,
  DiagramScene,
  DiagramTheme,
  FlowCapture,
  PresentationInspection,
  Schedule,
  VideoOutput,
  Viewport,
} from '../contracts.js';
import {
  buildDiagramHostHtml,
  diagramKind,
  diagramSourceDir,
  resolveExcalidrawBundle,
  resolveMermaidBundle,
  type DiagramKind,
} from '../diagram-renderer.js';
import { ProductionError } from '../errors.js';
import { executable } from '../executables.js';
import { packagePath } from '../installation.js';
import { executionSignal } from '../media.js';
import { startCdpScreencast } from './cdp-recorder.js';

export const DIAGRAM_CAPABILITIES = [
  'diagram:svg', 'diagram:mermaid', 'diagram:excalidraw',
  'camera:browser', 'camera:region', 'camera:element', 'camera:text', 'camera:slide',
  'highlight:region', 'highlight:element', 'highlight:text',
  'underline:region', 'underline:element', 'underline:text',
  'spotlight:region', 'spotlight:element', 'spotlight:text',
  'laser:path', 'laser:region', 'laser:element', 'laser:text',
  'stamp:point', 'stamp:region', 'stamp:element', 'stamp:text',
  'arrow:connector', 'arrow:region', 'arrow:element', 'arrow:text',
];

type DiagramServer = {
  origin: string;
  close(): Promise<void>;
};

async function startDiagramServer(diagramPath: string, theme: DiagramTheme): Promise<{ server: DiagramServer; kind: DiagramKind }> {
  const kind = diagramKind(diagramPath);
  const fromDir = diagramSourceDir(diagramPath);
  const mermaidPath = kind === 'mermaid' ? resolveMermaidBundle(fromDir) : undefined;
  const excalidrawBundle = kind === 'excalidraw' ? resolveExcalidrawBundle(fromDir) : undefined;
  const sourceContent = await readFile(diagramPath);
  const diagramElementJs = await readFile(packagePath('dist', 'diagram-element.js'));
  const browserStageJs = await readFile(packagePath('dist', 'browser-stage.js'));
  const annotationPaintJs = await readFile(packagePath('dist', 'annotation-paint.js'));
  const mermaidBytes = mermaidPath ? await readFile(mermaidPath) : undefined;
  const excalidrawBytes = excalidrawBundle ? await readFile(excalidrawBundle.path) : undefined;

  const html = buildDiagramHostHtml({
    kind,
    theme,
    sourceUrl: '/diagram/source',
    ...(mermaidPath ? { mermaidScriptUrl: '/vendor/mermaid.js', mermaidIsModule: mermaidPath.endsWith('.mjs') } : {}),
    ...(excalidrawBundle ? { excalidrawScriptUrl: '/vendor/excalidraw.js', excalidrawIsModule: excalidrawBundle.isModule } : {}),
    diagramElementScriptUrl: '/runtime/diagram-element.js',
  });

  const server: Server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    if (pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (pathname === '/diagram/source') {
      const ct = kind === 'svg' ? 'image/svg+xml' : kind === 'excalidraw' ? 'application/json' : 'text/plain; charset=utf-8';
      res.writeHead(200, { 'Content-Type': ct });
      res.end(sourceContent);
      return;
    }
    if (pathname === '/runtime/diagram-element.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end(diagramElementJs);
      return;
    }
    if (pathname === '/runtime/browser-stage.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end(browserStageJs);
      return;
    }
    if (pathname === '/runtime/annotation-paint.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end(annotationPaintJs);
      return;
    }
    if (pathname === '/vendor/mermaid.js' && mermaidBytes) {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end(mermaidBytes);
      return;
    }
    if (pathname === '/vendor/excalidraw.js' && excalidrawBytes) {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end(excalidrawBytes);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  const addr = server.address();
  if (!addr || typeof addr !== 'object') throw new ProductionError('DIAGRAM_SERVER', 'Failed to bind diagram server', 3);
  return {
    kind,
    server: {
      origin: `http://127.0.0.1:${addr.port}`,
      close: () => new Promise<void>(resolveClose => { server.closeAllConnections(); server.close(() => resolveClose()); }),
    },
  };
}

async function openDiagramPage(origin: string, viewport: Viewport, deviceScaleFactor = 1): Promise<{ browser: Browser; page: Awaited<ReturnType<Browser['newPage']>> }> {
  const browser = await chromium.launch({ headless: true, executablePath: executable('browser') });
  try {
    const context = await browser.newContext({ viewport, deviceScaleFactor });
    const page = await context.newPage();
    await page.goto(origin, { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean((window as unknown as { __diagramReady?: boolean; __diagramError?: string }).__diagramReady || (window as unknown as { __diagramError?: string }).__diagramError), { timeout: 20000 });
    const err = await page.evaluate(() => (window as unknown as { __diagramError?: string }).__diagramError || '');
    if (err) throw new ProductionError('DIAGRAM_RENDER', `Failed to render diagram: ${err}`, 5);
    return { browser, page };
  } catch (error) {
    await browser.close().catch(() => {});
    throw error;
  }
}

export async function inspectDiagramScene(
  scene: Pick<DiagramScene, 'id' | 'diagram' | 'theme'>,
  viewport: Viewport,
): Promise<{ targets: { identity: string; description: string }[]; svg: string }> {
  const { server } = await startDiagramServer(scene.diagram, scene.theme ?? 'light');
  let browser: Browser | undefined;
  try {
    const opened = await openDiagramPage(server.origin, viewport);
    browser = opened.browser;
    const result = await opened.page.evaluate(async () => {
      const { inspectStageTargets } = await import('/runtime/browser-stage.js' as string);
      const host = {
        getStage: () => {
          const viewportEl = document.getElementById('diagram-viewport')!;
          const stageEl = document.getElementById('diagram-stage')!;
          return { viewport: viewportEl, stage: stageEl, cameraTarget: stageEl };
        },
      };
      const targets = inspectStageTargets(host, 1) as { identity: string; description: string }[];
      const svg = (window as unknown as { __diagramSvg(): string }).__diagramSvg();
      return { targets, svg };
    });
    return result;
  } finally {
    await browser?.close().catch(() => {});
    await server.close();
  }
}

function sceneScheduleSlice(schedule: Schedule, sceneId: string): { sceneSchedule: Schedule; startMs: number; durationMs: number } {
  const entry = (schedule.scenes ?? []).find(s => s.id === sceneId);
  const startMs = entry?.start_ms ?? 0;
  const endMs = entry?.end_ms ?? schedule.duration_ms;
  const durationMs = Math.max(0, endMs - startMs);
  const annotations = schedule.annotations
    .filter(ann => ann.scene === sceneId)
    .map(ann => ({ ...ann, start_ms: ann.start_ms - startMs, end_ms: ann.end_ms - startMs }));
  const camera = (schedule.camera ?? [])
    .filter(cam => cam.scene === sceneId)
    .map(cam => ({ ...cam, start_ms: cam.start_ms - startMs, end_ms: cam.end_ms - startMs }));
  const sceneSchedule: Schedule = {
    version: 1,
    duration_ms: durationMs,
    actions: schedule.actions
      .filter(a => a.scene === sceneId)
      .map(a => ({ ...a, start_ms: a.start_ms - startMs, end_ms: a.end_ms - startMs })),
    media: [],
    annotations,
    ...(camera.length ? { camera } : {}),
  };
  return { sceneSchedule, startMs, durationMs };
}

async function measureDiagramGeometry(
  page: Awaited<ReturnType<Browser['newPage']>>,
  sceneSchedule: Schedule,
  sceneId: string,
): Promise<AnnotationGeometry[]> {
  const requests = geometryRequests(sceneSchedule);
  if (!requests.length) return [];
  const measured = await page.evaluate(async (reqs: typeof requests) => {
    const { measureStageRequest } = await import('/runtime/browser-stage.js' as string);
    const host = {
      getStage: () => {
        const viewportEl = document.getElementById('diagram-viewport')!;
        const stageEl = document.getElementById('diagram-stage')!;
        return { viewport: viewportEl, stage: stageEl, cameraTarget: stageEl };
      },
    };
    const results: AnnotationGeometry[] = [];
    for (const req of reqs) {
      const m = measureStageRequest(host, req, { slide: req.slide, visit: req.visit, click: req.click, index: 1 });
      results.push({
        key: req.key,
        target: req.target,
        scene: req.scene,
        slide: req.slide,
        visit: req.visit,
        click: req.click,
        start_ms: req.start_ms,
        end_ms: req.end_ms,
        observed_start_ms: req.start_ms,
        observed_end_ms: req.end_ms,
        viewport: m.viewport,
        content: m.content,
        fragments: m.fragments,
        samples: 2,
      });
    }
    return results;
  }, requests);
  return measured.map(entry => ({ ...entry, scene: sceneId }));
}

export async function renderDiagramSvgAndGeometry(
  scene: Pick<DiagramScene, 'id' | 'diagram' | 'theme'>,
  schedule: Schedule,
  viewport: Viewport,
): Promise<{ svg: string; annotation_geometry: AnnotationGeometry[] }> {
  const { server } = await startDiagramServer(scene.diagram, scene.theme ?? 'light');
  let browser: Browser | undefined;
  try {
    const opened = await openDiagramPage(server.origin, viewport);
    browser = opened.browser;
    const { sceneSchedule, startMs } = sceneScheduleSlice(schedule, scene.id);
    const localGeo = await measureDiagramGeometry(opened.page, sceneSchedule, scene.id);
    const globalGeo = localGeo.map(entry => ({
      ...entry,
      start_ms: entry.start_ms + startMs,
      end_ms: entry.end_ms + startMs,
      observed_start_ms: entry.observed_start_ms + startMs,
      observed_end_ms: entry.observed_end_ms + startMs,
    }));
    const svg = await opened.page.evaluate(() => (window as unknown as { __diagramSvg(): string }).__diagramSvg());
    return { svg, annotation_geometry: globalGeo };
  } finally {
    await browser?.close().catch(() => {});
    await server.close();
  }
}

export async function recordDiagramScene(
  scene: Pick<DiagramScene, 'id' | 'diagram' | 'theme'>,
  schedule: Schedule,
  directory: string,
  video: VideoOutput,
  stage: Viewport = video,
): Promise<{ capture: FlowCapture; svg: string }> {
  const signal = executionSignal();
  signal?.throwIfAborted();
  await mkdir(directory, { recursive: true });
  const { server } = await startDiagramServer(scene.diagram, scene.theme ?? 'light');
  let browser: Browser | undefined;
  try {
    const opened = await openDiagramPage(server.origin, stage, video.width / stage.width);
    browser = opened.browser;
    const { sceneSchedule, durationMs } = sceneScheduleSlice(schedule, scene.id);
    const requests = geometryRequests(sceneSchedule);
    const preCameraGeometry = sceneSchedule.camera?.length
      ? await measureDiagramGeometry(opened.page, sceneSchedule, scene.id)
      : [];
    const cameras = cameraEffects(sceneSchedule.camera ?? [], preCameraGeometry);
    const svg = await opened.page.evaluate(() => (window as unknown as { __diagramSvg(): string }).__diagramSvg());

    const safeId = scene.id.replace(/[^A-Za-z0-9._-]/g, '_');
    const outFile = join(directory, `diagram-${safeId}.mp4`);
    const screencast = await startCdpScreencast(opened.page, outFile, video);
    let observedGeometry: AnnotationGeometry[] = [];
    try {
      const playbackResult = await opened.page.evaluate(async ({
        reqs,
        cams,
        totalMs,
        epochMs,
        sceneId,
      }: {
        reqs: ReturnType<typeof geometryRequests>;
        cams: typeof cameras;
        totalMs: number;
        epochMs: number;
        sceneId: string;
      }) => {
        const { activeViewTransform } = await import('/runtime/annotation-paint.js' as string);
        const { applyStageCamera, measureStageRequest } = await import('/runtime/browser-stage.js' as string);
        const viewportEl = document.getElementById('diagram-viewport')!;
        const stageEl = document.getElementById('diagram-stage')!;
        const elements = { viewport: viewportEl, stage: stageEl, cameraTarget: stageEl };
        const host = { getStage: () => elements };
        const rectClose = (
          a: { x: number; y: number; width: number; height: number },
          b: { x: number; y: number; width: number; height: number },
          eps = 0.005,
        ) => Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps && Math.abs(a.width - b.width) <= eps && Math.abs(a.height - b.height) <= eps;

        type Obs = {
          viewport: { width: number; height: number };
          content: { x: number; y: number; width: number; height: number };
          fragments: { x: number; y: number; width: number; height: number }[];
          observed_start_ms: number;
          observed_end_ms: number;
          samples: number;
          closed: boolean;
        };
        const obsMap = new Map<number, Obs>();
        let movedError = '';

        const sample = (elapsed: number, forceClosing: boolean) => {
          if (movedError) return;
          const cameraActive = Boolean(cams.length && activeViewTransform(cams, elapsed));
          for (let i = 0; i < reqs.length; i++) {
            const req = reqs[i];
            const obs = obsMap.get(i);
            if (obs?.closed) continue;
            const inWindow = elapsed >= req.start_ms && elapsed < req.end_ms;
            const atOrPastEnd = elapsed >= req.end_ms;
            const isClosing = Boolean(obs && (atOrPastEnd || (forceClosing && elapsed >= req.start_ms)));
            if (!((!obs && inWindow) || isClosing)) continue;
            if (cameraActive && obs) {
              obs.observed_end_ms = elapsed;
              obs.samples++;
              if (isClosing) obs.closed = true;
              continue;
            }
            const m = measureStageRequest(host, req, { slide: sceneId, visit: req.visit, click: req.click, index: 1 });
            if (!obs) {
              obsMap.set(i, {
                viewport: m.viewport,
                content: m.content,
                fragments: m.fragments,
                observed_start_ms: elapsed,
                observed_end_ms: elapsed,
                samples: 1,
                closed: false,
              });
            } else {
              if (!cameraActive) {
                const moved = obs.fragments.length !== m.fragments.length
                  || !rectClose(obs.content, m.content, 2)
                  || obs.fragments.some((frag, idx) => !rectClose(frag, m.fragments[idx]));
                if (moved) {
                  movedError = `DiagramAdapter: target ${req.key} moved during scene ${sceneId}`;
                  return;
                }
              }
              obs.observed_end_ms = elapsed;
              obs.samples++;
              if (isClosing) obs.closed = true;
            }
          }
        };

        const origin = epochMs - performance.timeOrigin;
        await new Promise<void>((resolve, reject) => {
          const step = () => {
            try {
              const elapsed = performance.now() - origin;
              sample(elapsed, false);
              if (movedError) { resolve(); return; }
              if (cams.length > 0) {
                applyStageCamera(elements, activeViewTransform(cams, elapsed));
              }
              if (elapsed >= totalMs) {
                sample(elapsed, true);
                resolve();
                return;
              }
              requestAnimationFrame(step);
            } catch (error) {
              reject(error);
            }
          };
          requestAnimationFrame(step);
        });

        return {
          movedError,
          observations: reqs.map((_req, i) => {
            const obs = obsMap.get(i);
            return obs ? { index: i, ...obs } : null;
          }),
        };
      }, { reqs: requests, cams: cameras, totalMs: durationMs, epochMs: screencast.epochMs, sceneId: scene.id });

      if (playbackResult.movedError) {
        throw new ProductionError('ANNOTATION_TARGET_MOVED', playbackResult.movedError, 5);
      }
      observedGeometry = requests.map((req, idx) => {
        const obs = playbackResult.observations[idx];
        const fallback = preCameraGeometry[idx];
        const chosen = obs ?? fallback;
        if (!chosen) {
          throw new ProductionError('ANNOTATION_GEOMETRY', `DiagramAdapter: target ${req.key} was never observed during playback`, 5);
        }
        return {
          key: req.key,
          target: req.target,
          scene: req.scene,
          slide: req.slide,
          visit: req.visit,
          click: req.click,
          start_ms: req.start_ms,
          end_ms: req.end_ms,
          observed_start_ms: obs ? obs.observed_start_ms : req.start_ms,
          observed_end_ms: obs ? obs.observed_end_ms : req.end_ms,
          viewport: chosen.viewport,
          content: chosen.content,
          fragments: chosen.fragments,
          samples: obs ? obs.samples : 1,
        };
      });
    } finally {
      await screencast.stop();
    }

    return {
      svg,
      capture: {
        file: outFile,
        mapping: { offset_ms: 0, rate: 1, trim_start_ms: 0, trim_end_ms: durationMs },
        ...(observedGeometry.length ? { annotation_geometry: observedGeometry } : {}),
      },
    };
  } finally {
    await browser?.close().catch(() => {});
    await server.close();
  }
}

export async function validateDiagramFile(diagramPath: string): Promise<void> {
  const kind = diagramKind(diagramPath);
  const fromDir = diagramSourceDir(diagramPath);
  if (kind === 'mermaid') resolveMermaidBundle(fromDir);
  if (kind === 'excalidraw') resolveExcalidrawBundle(fromDir);
  if (kind === 'svg') {
    const content = await readFile(diagramPath, 'utf8');
    const refPattern = /<(?:image|use)\b[^>]*\b(?:xlink:)?href\s*=\s*["']([^"']+)["']/gi;
    let match: RegExpExecArray | null;
    while ((match = refPattern.exec(content)) !== null) {
      const ref = (match[1] ?? '').trim();
      if (!ref || ref.startsWith('#') || /^data:/i.test(ref)) continue;
      throw new ProductionError(
        'DIAGRAM_SVG_RESOURCE',
        `SVG diagram ${diagramPath} references external resource "${ref}". Inline external images as data: URIs so diagram renders and exports remain self-contained.`,
        2,
      );
    }
  }
}

export function diagramInspectionEntry(scene: DiagramScene): PresentationInspection['slides'][number] {
  return {
    id: scene.id,
    index: 1,
    clicks: 0,
    clicks_known: true,
    alias: extname(scene.diagram).toLowerCase(),
  };
}
