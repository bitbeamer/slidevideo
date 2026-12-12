import { spawn } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  defaultViewport,
  type PlayerBundle,
  type PlayerBundleAudioCue,
  type PlayerBundleScene,
  type PresentationInspection,
  type ProgressReporter,
  type ResolvedOverlay,
  type Schedule,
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
import { buildCaptionCues, buildPlayerChapters, writeCaptions } from './captions.js';
import { ProductionError, requireCondition } from './errors.js';
import { requireProviderAllowed } from './executables.js';
import { packagePath } from './installation.js';
import { loadOverlayImage } from './overlay-assets.js';
import { generateSpeech, resolveSpeechCache, type VerifiedSpeech } from './speech.js';
import { BUNDLED_STAMP_FONTS, bundledFontPath } from './stamp-fonts.js';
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
import { loadStoryboard } from './storyboard.js';
import { resolveTiming } from './timing.js';
import {
  buildEmbedScript,
  buildEmbedSnippets,
  buildFlowWebPlayerHtml,
  buildFlowWebPlayerScript,
  type WebExportEmbedSnippets,
} from './web-export-assets.js';

export type ExportFormat = 'slidev' | 'web';

export type ExportBundleOptions = {
  storyboard: string;
  format?: ExportFormat;
  output?: string;
  cache?: string | false;
  viewport?: Viewport;
  progress?: ProgressReporter;
};

export type ExportBundleResult = {
  version: 1;
  command: 'export';
  status: 'completed';
  format: ExportFormat;
  output_dir: string;
  bundle: string;
  index?: string;
  embed_script?: string;
  embed?: WebExportEmbedSnippets;
  duration_ms: number;
  scenes: number;
  flows: number;
  audio_cues: number;
  caption_cues: number;
  overlays: number;
  warnings: string[];
};

function safeFileSegment(id: string): string {
  return id.replace(/[^A-Za-z0-9._-]/g, '_');
}

function buildBundleScenes(
  schedule: Schedule,
  flowManifests: Map<string, string>,
  diagramExports: Map<string, { svg: string; annotation_geometry?: import('./contracts.js').AnnotationGeometry[] }> = new Map(),
  mediaExports: Map<string, string> = new Map(),
  htmlDeckAdapter?: 'reveal' | 'marp',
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
          diagram: basename(scene.diagram),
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
        if (htmlDeckAdapter) {
          return {
            id: scene.id,
            kind: 'html-deck' as const,
            adapter: htmlDeckAdapter,
            src: 'deck/index.html',
            slide: scene.slide,
            start_ms: scene.start_ms,
            end_ms: scene.end_ms,
            ...titleField,
          };
        }
        return {
          id: scene.id,
          kind: 'slidev' as const,
          slide: scene.slide,
          start_ms: scene.start_ms,
          end_ms: scene.end_ms,
          ...titleField,
        };
      }
      throw new ProductionError('EXPORT_CAPABILITY', 'Unsupported scene kind in static export.', 3);
    });
  }
  const slideActions = schedule.actions.filter(item => item.action.type === 'slide');
  return slideActions.map((item, index) => {
    const target = item.action.type === 'slide' ? item.action.target : '';
    const isSceneStart = item.id === `${item.scene}:slide`;
    if (htmlDeckAdapter) {
      return {
        id: isSceneStart ? item.scene : `${item.scene} · ${target}`,
        kind: 'html-deck' as const,
        adapter: htmlDeckAdapter,
        src: 'deck/index.html',
        slide: target,
        start_ms: item.start_ms,
        end_ms: slideActions[index + 1]?.start_ms ?? schedule.duration_ms,
      };
    }
    return {
      id: isSceneStart ? item.scene : `${item.scene} · ${target}`,
      kind: 'slidev' as const,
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

export async function exportBundle(options: ExportBundleOptions): Promise<ExportBundleResult> {
  const format: ExportFormat = options.format ?? 'slidev';
  const source = resolve(options.storyboard);
  const viewport = options.viewport ?? defaultViewport;
  options.progress?.(format === 'web' ? 'Validating storyboard for static web export' : 'Validating storyboard and Slidev deck');
  const story = await loadStoryboard(source);

  const deckAdapter = story.deck ? presentationAdapter(story.deck) : undefined;
  const isSlidevDeck = deckAdapter?.id === 'slidev';
  const isWebAppDeck = deckAdapter?.id === 'webapp';
  const htmlDeckAdapter: 'reveal' | 'marp' | undefined =
    deckAdapter?.id === 'reveal' || deckAdapter?.id === 'marp' ? deckAdapter.id : undefined;
  const isHtmlDeck = Boolean(htmlDeckAdapter);

  if (format === 'slidev') {
    requireCondition(
      !hasStandaloneMedia(story),
      'EXPORT_CAPABILITY',
      'Standalone MP4 scenes are not supported in Slidev export. Use slidevideo export --web or slidevideo build.',
      3,
    );
    requireCondition(
      Boolean(story.deck) && (hasSlideScenes(story) || hasFlowScenes(story)),
      'EXPORT_CAPABILITY',
      'Slidev static export requires a Slidev (.md) presentation deck.',
      3,
    );
    requireCondition(
      isSlidevDeck,
      'EXPORT_CAPABILITY',
      `Adapter ${deckAdapter?.id ?? 'unknown'} is not supported by Slidev static export. Use slidevideo export --web or slidevideo build.`,
      3,
    );
  } else {
    if (deckAdapter) {
      requireCondition(
        isSlidevDeck || isWebAppDeck || isHtmlDeck,
        'EXPORT_CAPABILITY',
        `Adapter ${deckAdapter.id} is not supported by static web export. Use slidevideo build for MP4 output.`,
        3,
      );
    }
    if (isSlidevDeck) {
      requireCondition(
        !hasStandaloneMedia(story),
        'EXPORT_CAPABILITY',
        'Standalone MP4 scenes combined with a Slidev deck are not yet supported in static web export. Use slidevideo build for MP4 output.',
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
      'Static web export requires a Slidev, Reveal.js, or Marp deck, Playwright flow scenes, card scenes, diagram scenes, or standalone media scenes.',
      3,
    );
  }

  if (story.voice) requireProviderAllowed(story.voice.provider);
  for (const segment of story.narration) {
    const voice = segment.voice ?? story.voice;
    requireCondition(voice, 'VOICE_REQUIRED', `Narration ${segment.id} needs a voice`);
    const tts = ttsAdapters.get(voice.provider);
    requireCondition(tts, 'TTS_ADAPTER', `Unsupported TTS provider ${voice.provider}`, 3);
    requireProviderAllowed(voice.provider);
    tts.validate(voice);
  }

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
    warnings.push('Some slides have dynamic click bounds; verify click reveals in slidev or slidevideo play.');
  }

  const outputDir = resolve(
    options.output ?? (format === 'web' ? join(dirname(source), 'slidevideo-web') : join(dirname(story.deck!), 'public', 'slidevideo')),
  );
  const outputParent = dirname(outputDir);
  const workDir = await mkdtemp(join(tmpdir(), 'slidevideo-export-'));
  let stageDir: string | undefined;
  let backupDir: string | undefined;
  try {
    const speechDir = join(workDir, 'speech');
    const verifiedSpeech: VerifiedSpeech = new Map();
    const speech = await generateSpeech(
      story,
      speechDir,
      ttsAdapters,
      resolveSpeechCache(source, options.cache),
      options.progress,
      verifiedSpeech,
    );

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

    const assetById = new Map(speech.assets.map(asset => [asset.id, asset]));
    const overlaySources = story.overlays ?? [];
    for (const overlay of overlaySources) {
      await loadOverlayImage(overlay);
    }
    if (story.branding?.logo) {
      await loadOverlayImage({ id: 'branding.logo', src: story.branding.logo });
    }

    await mkdir(outputParent, { recursive: true });
    stageDir = await mkdtemp(join(outputParent, '.slidevideo-export-stage-'));

    let bundleDir = stageDir;
    if (format === 'web') {
      if (isSlidevDeck) {
        options.progress?.('Building static Slidev web app');
        await runSlidevStaticBuild(story.deck!, stageDir);
        await rm(join(stageDir, 'slidevideo'), { recursive: true, force: true });
      } else {
        options.progress?.('Writing static interactive web player');
        const pageTitle = basename(source, extname(source));
        const html = buildFlowWebPlayerHtml(pageTitle, viewport);
        await writeFile(join(stageDir, 'index.html'), html, 'utf8');
        await writeFile(join(stageDir, '404.html'), html, 'utf8');
        await writeFile(join(stageDir, 'player.js'), buildFlowWebPlayerScript(), 'utf8');
        await mkdir(join(stageDir, 'runtime'), { recursive: true });
        await copyFile(packagePath('dist', 'annotation-paint.js'), join(stageDir, 'runtime', 'annotation-paint.js'));
        await copyFile(packagePath('dist', 'branding-paint.js'), join(stageDir, 'runtime', 'branding-paint.js'));
        await copyFile(packagePath('dist', 'browser-stage.js'), join(stageDir, 'runtime', 'browser-stage.js'));
        await copyFile(packagePath('dist', 'companion-ui.js'), join(stageDir, 'runtime', 'companion-ui.js'));
        if (isHtmlDeck && htmlDeckAdapter && story.deck) {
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
      }
      bundleDir = join(stageDir, 'slidevideo');
      await mkdir(bundleDir, { recursive: true });
      await writeFile(join(stageDir, 'embed.js'), buildEmbedScript(viewport), 'utf8');
    }

    options.progress?.(format === 'web' ? 'Writing static web playback bundle' : 'Writing static Slidev playback bundle');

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
      ...schedule,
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
                  diagram: basename(scene.diagram),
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
          : buildBundleScenes(bundleSchedule, flowManifests, diagramExports, mediaExports, htmlDeckAdapter).map(scene => {
              if (scene.kind === 'webapp-keyframes' || scene.kind === 'card' || scene.kind === 'diagram' || scene.kind === 'media' || scene.kind === 'html-deck') return scene;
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
      : buildBundleScenes(bundleSchedule, flowManifests, diagramExports, mediaExports, htmlDeckAdapter);

    const chapters = buildPlayerChapters(story, bundleSchedule, speech.assets, { inspection });
    const bundle: PlayerBundle = {
      version: 1,
      format,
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
      captions: {
        ...(captionsVtt ? { vtt: captionsVtt } : {}),
        cues: captionCues,
      },
      overlays,
      ...(bundleBranding ? { branding: bundleBranding } : {}),
      ...(fontsManifest ? { fonts: fontsManifest } : {}),
    };

    await writeFile(join(bundleDir, 'bundle.json'), JSON.stringify(bundle, null, 2) + '\n', 'utf8');

    const managedEntries = new Set(['audio', 'media', 'overlays', 'branding', 'fonts', 'flows', 'diagrams', 'captions.vtt', 'bundle.json']);
    const outputExists = await stat(outputDir).then(() => true, () => false);
    if (outputExists) {
      if (format === 'slidev') {
        for (const entry of await readdir(outputDir)) {
          if (managedEntries.has(entry)) continue;
          await cp(join(outputDir, entry), join(stageDir, entry), { recursive: true });
        }
      }
      backupDir = `${outputDir}.bak-${process.pid}-${Date.now()}`;
      await rename(outputDir, backupDir);
      try {
        await rename(stageDir, outputDir);
        stageDir = undefined;
      } catch (error) {
        await rename(backupDir, outputDir).catch(() => {});
        backupDir = undefined;
        throw error;
      }
      await rm(backupDir, { recursive: true, force: true }).catch(() => {});
      backupDir = undefined;
    } else {
      await rename(stageDir, outputDir);
      stageDir = undefined;
    }

    const bundlePath = format === 'web'
      ? join(outputDir, 'slidevideo', 'bundle.json')
      : join(outputDir, 'bundle.json');

    return {
      version: 1,
      command: 'export',
      status: 'completed',
      format,
      output_dir: outputDir,
      bundle: bundlePath,
      ...(format === 'web' ? {
        index: join(outputDir, 'index.html'),
        embed_script: join(outputDir, 'embed.js'),
        embed: buildEmbedSnippets(viewport),
      } : {}),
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
    if (backupDir) await rm(backupDir, { recursive: true, force: true }).catch(() => {});
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function exportSlidevBundle(options: Omit<ExportBundleOptions, 'format'>): Promise<ExportBundleResult> {
  return exportBundle({ ...options, format: 'slidev' });
}
