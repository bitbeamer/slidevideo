import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { type KeyframeFlowManifest, type PresentationAdapter, type PresentationInspection, type Schedule, type Viewport } from '../contracts.js';
import { presentationAdapter, ttsAdapters } from '../adapters/registry.js';
import { WebAppAdapter } from '../adapters/webapp.js';
import { ProductionError, requireCondition } from '../errors.js';
import { acceptTake } from './takes.js';
import { executionScope, hashFile } from '../media.js';
import { stageViewport, loadStoryboard } from '../storyboard.js';
import { buildCaptionCues, buildPlayerChapters } from '../captions.js';
import { loadOverlayImage } from '../overlay-assets.js';
import { resolvePreviewTiming } from '../timing.js';
import { resolveSpeechCache, type VerifiedSpeechAudio } from '../speech.js';
import { flowIdsInStoryboard, hasCardScenes, hasDiagramScenes, hasFlowScenes, hasSlideScenes, hasStandaloneMediaSchedule, isDiagramScene, projectDeckSchedule, projectFlowSchedule, projectFlowStoryboard } from '../standalone-media.js';
import { renderDiagramSvgAndGeometry, validateDiagramFile } from '../adapters/diagram.js';
import { BUNDLED_STAMP_FONTS, bundledFontPath } from '../stamp-fonts.js';
import type { PlayerConfig, PreviewAudioCue, PreviewBrowserVoiceCue, PreviewMediaSlice, PreviewScene, PreviewSession } from './contracts.js';
import { playerPage } from './view.js';

function send(res: ServerResponse, status: number, contentType: string, body: string | Buffer) {
  res.writeHead(status, { 'Content-Type': contentType });
  res.end(body);
}

function mediaContentType(format: string) {
  switch (format.toLowerCase().replace(/^\./, '')) {
    case 'mp3': return 'audio/mpeg';
    case 'wav': return 'audio/wav';
    case 'ogg': return 'audio/ogg';
    case 'm4a': return 'audio/mp4';
    case 'webm': return 'video/webm';
    case 'mp4': return 'video/mp4';
    case 'mov': return 'video/quicktime';
    case 'aac': return 'audio/aac';
    default: return 'application/octet-stream';
  }
}

async function sendRangeFile(req: IncomingMessage, res: ServerResponse, filePath: string, format: string) {
  const { size } = await stat(filePath);
  const contentType = mediaContentType(format);
  const range = req.headers.range;
  const pipeStream = (start: number, end: number) => {
    const stream = createReadStream(filePath, { start, end });
    res.once('close', () => stream.destroy());
    stream.once('error', () => { if (!res.destroyed) res.destroy(); });
    stream.pipe(res);
  };
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match || (!match[1] && !match[2]) || size === 0) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }
    let start: number;
    let end: number;
    if (!match[1]) {
      const suffix = Number(match[2]);
      if (suffix === 0) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` });
        res.end();
        return;
      }
      start = Math.max(0, size - suffix);
      end = size - 1;
    } else {
      start = Number(match[1]);
      end = match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
    }
    if (start >= size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=3600',
    });
    pipeStream(start, end);
    return;
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
  });
  if (size === 0) { res.end(); return; }
  pipeStream(0, size - 1);
}

export async function servePreview(
  storyboard: string,
  cache: string | false | undefined,
  port: number,
  previewSize: Viewport | undefined,
  ready: (url: string, approximate: string[], approximateCues: string[]) => void,
  bindHost = '127.0.0.1',
) {
  let origin = '';
  let config: PlayerConfig | undefined;
  let session: PreviewSession | undefined;
  let adapter: PresentationAdapter | undefined;
  let activeDeck: string | undefined;
  let activeSlideSignature: string | undefined;
  let activeSessionDir: string | undefined;
  let directory: string | undefined;
  let audioFiles = new Map<string, VerifiedSpeechAudio>();
  let mediaFiles = new Map<string, string>();
  let flowFrameFiles = new Map<string, string>();
  let diagramSvgs = new Map<string, string>();
  let overlayFiles = new Map<string, string>();
  let brandingLogoFile: string | undefined;
  let activeFlowsRoot: string | undefined;
  let revision = 1;
  let unavailable = false;
  let reloading: Promise<void> | undefined;
  let preserveDiagnostics = false;
  const source = resolve(storyboard);
  const controller = new AbortController();
  const stop = () => controller.abort();

  async function prepareState(nextRevision: number) {
    const sourceHash = await hashFile(source);
    const story = await loadStoryboard(source);
    const viewport = stageViewport(story, previewSize);
    const nextOverlayFiles = new Map<string, string>();
    for (const overlay of story.overlays ?? []) {
      await loadOverlayImage(overlay);
      nextOverlayFiles.set(overlay.id, overlay.src);
    }
    if (story.branding?.logo) {
      await loadOverlayImage({ id: 'branding.logo', src: story.branding.logo });
    }
    const needsDeck = hasSlideScenes(story);
    const nextAdapter = needsDeck ? presentationAdapter(story.deck!) : undefined;
    if (nextAdapter) requireCondition(nextAdapter.startPreview, 'PREVIEW_CAPABILITY', `Adapter ${nextAdapter.id} does not support preview`, 3);
    const inspection = nextAdapter ? await nextAdapter.inspect(story.deck!) : undefined;
    if (nextAdapter && inspection) await nextAdapter.validate(story, inspection, { viewport });
    const flowIds = flowIdsInStoryboard(story);
    const flowDecls = new Map((story.flows ?? []).map(flow => [flow.id, flow]));
    const flowInspections = new Map<string, PresentationInspection>();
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
    const transitionMap = (insp: PresentationInspection) => new Map(
      insp.slides.filter(slide => (slide.transition_duration_ms ?? 0) > 0).map(slide => [slide.id, slide.transition_duration_ms!]),
    );
    const timingOptions = flowInspections.size
      ? { flowTransitions: new Map([...flowInspections.entries()].map(([id, insp]) => [id, transitionMap(insp)])) }
      : undefined;
    const { schedule, approximate, approximateCues, audio: verifiedAudio, speech: previewSpeech } = await resolvePreviewTiming(story, ttsAdapters, resolveSpeechCache(source, cache), timingOptions);
    const hasStandalone = hasStandaloneMediaSchedule(schedule) || hasFlowScenes(story) || hasCardScenes(story) || hasDiagramScenes(story);
    const projection = hasStandalone && needsDeck ? projectDeckSchedule(story, schedule) : undefined;
    if (nextAdapter && inspection) {
      if (projection) await nextAdapter.validate(projection.storyboard, inspection, { viewport, schedule: projection.schedule });
      else await nextAdapter.validate(story, inspection, { viewport, schedule });
    }
    for (const [flowId, flowInspection] of flowInspections) {
      const flowProjection = projectFlowSchedule(story, schedule, flowId);
      if (flowProjection) {
        new WebAppAdapter(flowDecls.get(flowId)).validate(flowProjection.storyboard, flowInspection, { viewport, schedule: flowProjection.schedule });
      }
    }
    const nextMediaFiles = new Map(schedule.media.map(item => [item.id, item.src]));
    let scenes: PreviewScene[];
    if (schedule.scenes?.length) {
      const deckByScene = new Map((projection?.windows ?? []).map(win => [win.id, win]));
      scenes = schedule.scenes.map(scene => {
        const titleField = scene.title !== undefined ? { title: scene.title } : {};
        if (scene.kind === 'media') {
          return {
            id: scene.id,
            kind: 'media',
            slide: scene.media,
            ...titleField,
            media: scene.media,
            media_url: `/media/${encodeURIComponent(scene.media)}?v=${nextRevision}`,
            start_ms: scene.start_ms,
            end_ms: scene.end_ms,
          };
        }
        if (scene.kind === 'card') {
          return {
            id: scene.id,
            kind: 'card',
            slide: scene.id,
            ...titleField,
            card: scene.card,
            start_ms: scene.start_ms,
            end_ms: scene.end_ms,
          };
        }
        if (scene.kind === 'diagram') {
          return {
            id: scene.id,
            kind: 'diagram',
            slide: scene.id,
            ...titleField,
            diagram_svg_url: `/diagram-svg/${encodeURIComponent(scene.id)}?v=${nextRevision}`,
            ...(scene.theme ? { diagram_theme: scene.theme } : {}),
            start_ms: scene.start_ms,
            end_ms: scene.end_ms,
          };
        }
        if (scene.kind === 'flow') {
          return {
            id: scene.id,
            kind: 'flow',
            slide: scene.beat,
            ...titleField,
            flow: scene.flow,
            start_ms: scene.start_ms,
            end_ms: scene.end_ms,
          };
        }
        const win = deckByScene.get(scene.id);
        return {
          id: scene.id,
          kind: 'slide',
          slide: scene.slide,
          ...titleField,
          start_ms: scene.start_ms,
          end_ms: scene.end_ms,
          ...(win ? { deck_start_ms: win.deck_start_ms, deck_end_ms: win.deck_end_ms } : {}),
        };
      });
    } else {
      const slideActions = schedule.actions.filter(item => item.action.type === 'slide');
      scenes = slideActions.map((item, index) => {
        const target = item.action.type === 'slide' ? item.action.target : '';
        const isSceneStart = item.id === `${item.scene}:slide`;
        return {
          id: isSceneStart ? item.scene : `${item.scene} · ${target}`,
          kind: 'slide',
          slide: target,
          start_ms: item.start_ms,
          end_ms: slideActions[index + 1]?.start_ms ?? schedule.duration_ms,
        };
      });
    }
    const audio: PreviewAudioCue[] = [];
    const browserVoiceCues: PreviewBrowserVoiceCue[] = [];
    const narrationById = new Map(story.narration.map(seg => [seg.id, seg.text]));
    for (const item of schedule.actions) {
      if (item.action.type === 'speak') {
        if (verifiedAudio.has(item.action.segment)) {
          audio.push({
            segment: item.action.segment,
            start_ms: item.start_ms,
            end_ms: item.end_ms,
            url: `/audio/${encodeURIComponent(item.action.segment)}?v=${nextRevision}`,
          });
        } else {
          const text = narrationById.get(item.action.segment);
          if (text) {
            browserVoiceCues.push({
              segment: item.action.segment,
              start_ms: item.start_ms,
              end_ms: item.end_ms,
              text,
            });
          }
        }
      }
    }
    const media: PreviewMediaSlice[] = [];
    for (const item of schedule.actions) {
      if (item.action.type === 'play') {
        const rate = item.action.rate ?? 1;
        const trimStart = item.action.trim_start_ms ?? 0;
        const trimEnd = item.action.trim_end_ms ?? (trimStart + (item.end_ms - item.start_ms) * rate);
        media.push({
          media: item.action.media,
          scene: item.scene,
          start_ms: item.start_ms,
          end_ms: item.end_ms,
          trim_start_ms: trimStart,
          trim_end_ms: trimEnd,
          rate,
          audio: item.action.audio,
          volume: item.action.volume,
        });
      }
    }
    const nonDeckSceneIds = new Set((schedule.scenes ?? []).filter(scene => scene.kind === 'media' || scene.kind === 'flow' || scene.kind === 'card' || scene.kind === 'diagram').map(scene => scene.id));
    const standaloneAnnotations = schedule.annotations.filter(ann => nonDeckSceneIds.has(ann.scene));
    const chapters = buildPlayerChapters(story, schedule, previewSpeech, { inspection, approximate });
    const captions = buildCaptionCues(schedule, { assets: previewSpeech }, 0);
    return {
      story, sourceHash, viewport,
      schedule,
      approximate,
      approximateCues,
      verifiedAudio,
      nextMediaFiles,
      nextOverlayFiles,
      needsDeck,
      nextAdapter,
      slideSignature: inspection?.slides.map(slide => `${slide.id}:${slide.clicks}:${slide.clicks_known ?? true}`).join('\0'),
      projection,
      flowIds,
      flowDecls,
      diagramScenes,
      scenes,
      chapters,
      captions,
      audio,
      browserVoiceCues,
      media,
      standaloneAnnotations,
    };
  }

  async function commitState(prepared: Awaited<ReturnType<typeof prepareState>>, nextRevision: number) {
    const { viewport } = prepared;
    const nextDiagramSvgs = new Map<string, string>();
    const diagramGeometryByScene = new Map<string, NonNullable<PreviewScene['diagram_geometry']>>();
    for (const diagramScene of prepared.diagramScenes) {
      const rendered = await renderDiagramSvgAndGeometry(diagramScene, prepared.schedule, viewport);
      nextDiagramSvgs.set(diagramScene.id, rendered.svg);
      if (rendered.annotation_geometry.length) {
        diagramGeometryByScene.set(diagramScene.id, rendered.annotation_geometry);
      }
    }
    const scenesWithDiagrams = prepared.scenes.map(scene =>
      scene.kind === 'diagram' && diagramGeometryByScene.has(scene.id)
        ? { ...scene, diagram_geometry: diagramGeometryByScene.get(scene.id) }
        : scene,
    );
    const previousAdapter = adapter;
    const previousSessionDir = activeSessionDir;
    const reuse = Boolean(prepared.needsDeck && adapter?.updatePreview && activeSessionDir
      && activeDeck === prepared.story.deck && activeSlideSignature === prepared.slideSignature
      && session && 'url' in session);
    const exclusiveSwap = adapter?.id === 'powerpoint' && prepared.nextAdapter?.id === 'powerpoint';
    const nextSessionDir = reuse ? activeSessionDir : prepared.needsDeck ? join(directory!, `session-${nextRevision}`) : undefined;
    let nextSession = reuse ? session : undefined;
    const nextFlows: Record<string, KeyframeFlowManifest> = {};
    const nextFlowFrameFiles = new Map<string, string>();
    const nextFlowsRoot = join(directory!, `flows-${nextRevision}`);
    try {
      for (const flowId of prepared.flowIds) {
        const flowStory = projectFlowStoryboard(prepared.story, flowId)!;
        const flowSceneIds = new Set(
          (prepared.schedule.scenes ?? [])
            .filter(scene => scene.kind === 'flow' && scene.flow === flowId)
            .map(scene => scene.id),
        );
        const flowCamera = (prepared.schedule.camera ?? []).filter(cam => flowSceneIds.has(cam.scene));
        const globalFlowSchedule: Schedule = {
          version: 1,
          duration_ms: prepared.schedule.duration_ms,
          scenes: (prepared.schedule.scenes ?? []).filter(scene => flowSceneIds.has(scene.id)),
          actions: prepared.schedule.actions.filter(item => flowSceneIds.has(item.scene)),
          media: [],
          annotations: prepared.schedule.annotations.filter(ann => flowSceneIds.has(ann.scene)),
          ...(flowCamera.length ? { camera: flowCamera } : {}),
        };
        const safeFlowId = flowId.replace(/[^A-Za-z0-9._-]/g, '_');
        const framesDir = join(nextFlowsRoot, safeFlowId, 'frames');
        const prefix = `/flow-frames/${nextRevision}/${encodeURIComponent(safeFlowId)}`;
        const flowAdapter = new WebAppAdapter(prepared.flowDecls.get(flowId));
        const manifest = await flowAdapter.captureKeyframes(flowStory, globalFlowSchedule, {
          flowId,
          framesDir,
          relativeFramesPrefix: prefix,
          viewport,
          allowMissingGeometry: true,
        });
        nextFlows[flowId] = manifest;
        for (const frame of manifest.frames) {
          const filename = basename(frame.src);
          nextFlowFrameFiles.set(frame.src, join(framesDir, filename));
        }
      }
      if (prepared.needsDeck) {
        const story = prepared.projection?.storyboard ?? prepared.story;
        const schedule = prepared.projection?.schedule ?? prepared.schedule;
        if (reuse && adapter?.updatePreview && activeSessionDir) {
          await adapter.updatePreview(story, schedule, activeSessionDir, origin, viewport);
        } else {
          if (exclusiveSwap) {
            unavailable = true;
            session = undefined;
            adapter = undefined;
            await previousAdapter?.cleanup();
          }
          nextSession = await prepared.nextAdapter!.startPreview!(story, schedule, nextSessionDir!, origin, viewport);
        }
      }
      const previewBranding = prepared.schedule.branding
        ? {
            ...prepared.schedule.branding,
            ...(prepared.story.branding?.logo ? { logo: `/branding-logo?v=${nextRevision}` } : {}),
          }
        : undefined;
      const previewOverlays = prepared.schedule.overlays?.length
        ? prepared.schedule.overlays.map(ov => ({
            ...ov,
            src: `/overlay/${encodeURIComponent(ov.id)}?v=${nextRevision}`,
          }))
        : undefined;
      const nextConfig: PlayerConfig = {
        deck: prepared.story.deck ? basename(prepared.story.deck) : basename(source),
        width: viewport.width,
        height: viewport.height,
        duration: prepared.schedule.duration_ms,
        approximate: prepared.approximate,
        approximate_cues: prepared.approximateCues,
        scenes: scenesWithDiagrams,
        chapters: prepared.chapters,
        audio: prepared.audio,
        ...(loopbackOnly ? {
          recordable: prepared.story.narration.map(({ id, text }) => ({ id, text })),
          source_hash: prepared.sourceHash,
        } : {}),
        ...(prepared.browserVoiceCues.length ? { browser_voice_cues: prepared.browserVoiceCues } : {}),
        media: prepared.media,
        ...(Object.keys(nextFlows).length ? { flows: nextFlows } : {}),
        ...(prepared.standaloneAnnotations.length ? { standalone_annotations: prepared.standaloneAnnotations } : {}),
        ...(prepared.schedule.camera?.length ? { camera: prepared.schedule.camera } : {}),
        ...(previewBranding ? { branding: previewBranding } : {}),
        ...(previewOverlays ? { overlays: previewOverlays } : {}),
        ...(prepared.captions.length ? { captions: prepared.captions } : {}),
        stage: !nextSession
          ? { standalone: true }
          : 'url' in nextSession
            ? { url: nextSession.url }
            : {
                annotations: prepared.projection?.schedule.annotations ?? prepared.schedule.annotations,
                ...((prepared.projection?.schedule.camera ?? prepared.schedule.camera)?.length
                  ? { camera: prepared.projection?.schedule.camera ?? prepared.schedule.camera }
                  : {}),
              },
      };
      config = nextConfig;
    } catch (error) {
      await prepared.nextAdapter?.cleanup().catch(() => {});
      if (!reuse && nextSessionDir) await rm(nextSessionDir, { recursive: true, force: true }).catch(() => {});
      await rm(nextFlowsRoot, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
    session = nextSession;
    adapter = reuse ? previousAdapter : prepared.nextAdapter;
    activeDeck = prepared.story.deck;
    activeSlideSignature = prepared.slideSignature;
    activeSessionDir = nextSessionDir;
    unavailable = false;
    const previousFlowsRoot = activeFlowsRoot;
    audioFiles = prepared.verifiedAudio;
    mediaFiles = prepared.nextMediaFiles;
    flowFrameFiles = nextFlowFrameFiles;
    diagramSvgs = nextDiagramSvgs;
    overlayFiles = prepared.nextOverlayFiles;
    brandingLogoFile = prepared.story.branding?.logo;
    activeFlowsRoot = prepared.flowIds.length ? nextFlowsRoot : undefined;
    if (!reuse && !exclusiveSwap) await previousAdapter?.cleanup().catch(() => {});
    if (reuse) await prepared.nextAdapter?.cleanup().catch(() => {});
    if (!reuse && previousSessionDir) await rm(previousSessionDir, { recursive: true, force: true }).catch(() => {});
    if (previousFlowsRoot && previousFlowsRoot !== activeFlowsRoot) {
      await rm(previousFlowsRoot, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function reloadPreview() {
    if (reloading) return reloading;
    reloading = (async () => {
      const nextRevision = ++revision;
      const prepared = await prepareState(nextRevision);
      await commitState(prepared, nextRevision);
    })().finally(() => { reloading = undefined; });
    return reloading;
  }

  const rawBindHost = bindHost.startsWith('[') && bindHost.endsWith(']') ? bindHost.slice(1, -1) : bindHost;
  const loopbackOnly = rawBindHost === '127.0.0.1' || rawBindHost === 'localhost' || rawBindHost === '::1';

  function isAllowedHost(host: string | undefined): host is string {
    if (!host) return false;
    try {
      const parsed = new URL(`http://${host}`);
      if (parsed.host !== host) return false;
      if (!loopbackOnly) return true;
      return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
    } catch {
      return false;
    }
  }

  let saving = false;
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    const host = req.headers.host;
    if (!isAllowedHost(host) || (req.method === 'POST' && req.headers.origin !== `http://${host}`)) {
      return send(res, 403, 'text/plain', 'Open the local preview URL printed by SlideVideo.');
    }
    const requestOrigin = `http://${host}`;
    if (!config) return send(res, 503, 'text/plain', 'Preparing presentation');
    const { pathname } = new URL(req.url ?? '/', requestOrigin);
    if (loopbackOnly && pathname.startsWith('/take/') && req.method === 'POST') {
      if (saving || reloading || req.headers['if-match'] !== config.source_hash) return send(res, 409, 'text/plain', 'Reload the preview and try again.');
      saving = true;
      try {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          requireCondition(size <= 64 * 1024 * 1024, 'TAKE', 'Take too long. Record a shorter segment.');
          chunks.push(chunk);
        }
        await acceptTake(source, req.headers['if-match']!, decodeURIComponent(pathname.slice(6)), Buffer.concat(chunks));
        return send(res, 200, 'application/json', '{}');
      } catch (error) {
        return send(res, 400, 'text/plain', error instanceof Error ? error.message : 'Could not save recording.');
      } finally { saving = false; }
    }
    if (pathname === '/reload' && req.method === 'POST') {
      try {
        await reloadPreview();
        return send(res, 200, 'application/json', JSON.stringify({ ok: true }));
      } catch (error) {
        return send(res, 400, 'text/plain', error instanceof Error ? error.message : String(error));
      }
    }
    if (unavailable) return send(res, 503, 'text/plain', 'PowerPoint preview unavailable. Retry the reload.');
    if (pathname.startsWith('/native/') && session && 'request' in session) return session.request(req, res);
    if (req.method !== 'GET') return send(res, 405, 'text/plain', 'Method not allowed');
    if (pathname === '/') return send(res, 200, 'text/html; charset=utf-8', playerPage);
    if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (pathname === '/config.json') {
      let responseConfig = config;
      if (!loopbackOnly && 'url' in config.stage) {
        try {
          const reqHostname = new URL(requestOrigin).hostname;
          const stageUrl = new URL(config.stage.url);
          if (stageUrl.hostname === '127.0.0.1' || stageUrl.hostname === '0.0.0.0' || stageUrl.hostname === 'localhost' || stageUrl.hostname === '[::1]' || stageUrl.hostname === '[::]') {
            stageUrl.hostname = reqHostname;
            responseConfig = { ...config, stage: { url: stageUrl.toString() } };
          }
        } catch {}
      }
      if (responseConfig.chapters?.length) {
        const assetBase = 'url' in responseConfig.stage ? responseConfig.stage.url : undefined;
        responseConfig = {
          ...responseConfig,
          chapters: responseConfig.chapters.map(chapter => ({
            ...chapter,
            links: chapter.links.flatMap(link => {
              if (/^(?:https?:|mailto:)/i.test(link.url)) return [link];
              if (!assetBase) return [];
              try {
                return [{ ...link, url: new URL(link.url, assetBase).toString() }];
              } catch {
                return [];
              }
            }),
          })),
        };
      }
      return send(res, 200, 'application/json', JSON.stringify(responseConfig));
    }
    if (['/preview/player.js', '/preview/recorder.js', '/playback.js', '/annotation-paint.js', '/branding-paint.js', '/companion-ui.js'].includes(pathname)) {
      return send(res, 200, 'text/javascript', await readFile(new URL('..' + pathname, import.meta.url)));
    }
    if (pathname === '/branding-logo') {
      if (!brandingLogoFile) return send(res, 404, 'text/plain', 'Not found');
      const contentType = extname(brandingLogoFile).toLowerCase() === '.svg' ? 'image/svg+xml' : 'image/png';
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return send(res, 200, contentType, await readFile(brandingLogoFile));
    }
    if (pathname.startsWith('/overlay/')) {
      let overlayId: string;
      try { overlayId = decodeURIComponent(pathname.slice('/overlay/'.length)); }
      catch { return send(res, 400, 'text/plain', 'Invalid overlay id'); }
      const filePath = overlayFiles.get(overlayId);
      if (!filePath) return send(res, 404, 'text/plain', 'Not found');
      const ext = extname(filePath).toLowerCase();
      const contentType = ext === '.svg' ? 'image/svg+xml' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return send(res, 200, contentType, await readFile(filePath));
    }
    if (pathname === '/fonts/manifest.json') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return send(res, 200, 'application/json', JSON.stringify(BUNDLED_STAMP_FONTS));
    }
    if (pathname.startsWith('/fonts/')) {
      const fontName = pathname.slice('/fonts/'.length);
      const fontFile = bundledFontPath(fontName);
      if (!fontFile) return send(res, 404, 'text/plain', 'Not found');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return send(res, 200, 'font/woff2', await readFile(fontFile));
    }
    if (pathname.startsWith('/audio/')) {
      let segment: string;
      try { segment = decodeURIComponent(pathname.slice('/audio/'.length)); }
      catch { return send(res, 400, 'text/plain', 'Invalid audio segment'); }
      const file = audioFiles.get(segment);
      if (!file) return send(res, 404, 'text/plain', 'Not found');
      return sendRangeFile(req, res, file.path, file.format);
    }
    if (pathname.startsWith('/flow-frames/')) {
      const file = flowFrameFiles.get(pathname);
      if (!file) return send(res, 404, 'text/plain', 'Not found');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return send(res, 200, 'image/jpeg', await readFile(file));
    }
    if (pathname.startsWith('/diagram-svg/')) {
      let sceneId: string;
      try { sceneId = decodeURIComponent(pathname.slice('/diagram-svg/'.length)); }
      catch { return send(res, 400, 'text/plain', 'Invalid diagram scene ID'); }
      const svg = diagramSvgs.get(sceneId);
      if (!svg) return send(res, 404, 'text/plain', 'Not found');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return send(res, 200, 'image/svg+xml; charset=utf-8', svg);
    }
    if (pathname.startsWith('/media/')) {
      let mediaId: string;
      try { mediaId = decodeURIComponent(pathname.slice('/media/'.length)); }
      catch { return send(res, 400, 'text/plain', 'Invalid media ID'); }
      const file = mediaFiles.get(mediaId);
      if (!file) return send(res, 404, 'text/plain', 'Not found');
      return sendRangeFile(req, res, file, extname(file) || 'mp4');
    }
    send(res, 404, 'text/plain', 'Not found');
  }
  const server = createServer((req, res) => {
    void handle(req, res).catch(error => {
      preserveDiagnostics = true;
      if (res.headersSent) res.destroy();
      else send(res, 500, 'text/plain', error instanceof Error ? error.message : String(error));
    });
  });
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await executionScope.run({ signal: controller.signal, bounded: false }, async () => {
      const prepared = await prepareState(revision);
      controller.signal.throwIfAborted();
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, rawBindHost, resolve);
      });
      const address = server.address();
      requireCondition(address && typeof address === 'object', 'PREVIEW_SERVER', 'Could not bind the preview port', 3);
      const urlHost = rawBindHost.includes(':') ? `[${rawBindHost}]` : rawBindHost;
      origin = `http://${urlHost}:${address.port}`;
      directory = await mkdtemp(join(tmpdir(), 'slidevideo-preview-'));
      controller.signal.throwIfAborted();
      await commitState(prepared, revision);
      controller.signal.throwIfAborted();
      ready(origin, prepared.approximate, prepared.approximateCues);
      await new Promise<void>(resolve => controller.signal.addEventListener('abort', () => resolve(), { once: true }));
    });
  } catch (error) {
    if (controller.signal.aborted) throw new ProductionError('INTERRUPTED', 'Preview startup interrupted', 130);
    preserveDiagnostics = adapter?.id === 'powerpoint';
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') throw new ProductionError('PREVIEW_PORT', `Preview port ${port} is in use. Choose another --port.`, 3);
    throw error;
  } finally {
    try {
      if (server.listening) {
        const closed = new Promise<void>(resolve => server.close(() => resolve()));
        server.closeAllConnections();
        await closed;
      }
      await adapter?.cleanup();
      if (directory && !preserveDiagnostics) await rm(directory, { recursive: true, force: true });
    } finally {
      process.removeListener('SIGINT', stop);
      process.removeListener('SIGTERM', stop);
    }
  }
}
