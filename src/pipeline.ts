import { mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { defaultVideoOutput, defaultViewport, type FrameRate, type PresentationInspection, type ProductionOptions, type Schedule, type SpeechManifest, type Storyboard, type VideoOutput, type Viewport, type VisualArtifact, type Stage, type ProgressReporter } from './contracts.js';
import { stageViewport, loadStoryboard, fingerprint, declaredFlowEnvVars } from './storyboard.js';
import { flowIdsInStoryboard, hasDiagramScenes, hasDiagramScenesSchedule, hasFlowScenesSchedule, hasSlideScenes, isDiagramScene, needsSplicedAssembly, projectDeckSchedule, projectFlowSchedule, projectFlowStoryboard } from './standalone-media.js';
import { presentationAdapter, ttsAdapters } from './adapters/registry.js';
import { WebAppAdapter } from './adapters/webapp.js';
import { DIAGRAM_CAPABILITIES, diagramInspectionEntry, inspectDiagramScene, recordDiagramScene, validateDiagramFile } from './adapters/diagram.js';
import { validateSources, generateSpeech, resolveSpeechCache, type VerifiedSpeech } from './speech.js';
import { resolveTiming } from './timing.js';
import { Run, createDefaultRunDirectory, filesIn } from './run.js';
import { scoreVersion, validateMusicFile } from './soundtrack.js';
import { digest, json, saveJson, execute, executionScope } from './media.js';
import { assemble, checkMp4Quality, type Mp4Quality } from './assembly.js';
import { writeCaptions, type CaptionSelection } from './captions.js';
import { stampFontInputFiles } from './stamp-fonts.js';
import { requireCondition, ProductionError } from './errors.js';
export type InspectInput = { kind: 'storyboard'; storyboard: string; viewport?: Viewport } | { kind: 'deck'; deck: string; viewport?: Viewport };
export type Options = { command: string; storyboard?: string; inspect?: InspectInput; viewport?: Viewport; fps?: FrameRate; quality?: Mp4Quality; run?: string; cache?: string | false; output?: string; captions?: CaptionSelection; resume?: boolean; export?: string; verify_timing?: boolean; watermark?: boolean; timeout_ms?: number; progress?: ProgressReporter; onRunResolved?: (directory: string) => void };
const baseStageTimeoutMs = 180_000;
function defaultStageTimeoutMs(stage: Stage, story: Storyboard, options: { schedule?: Schedule; video: VideoOutput; verifyTiming: boolean }): number {
  if (stage === 'tts') return Math.max(baseStageTimeoutMs, 60_000 + story.narration.length * 90_000);
  if (stage === 'resolve') return baseStageTimeoutMs;
  const duration = options.schedule?.duration_ms ?? 0;
  if (stage === 'record') {
    return options.verifyTiming
      ? Math.ceil(duration * 2) + 240_000
      : Math.ceil(duration * 1.25) + baseStageTimeoutMs;
  }
  const pixelScale = Math.max(1, (options.video.width * options.video.height) / (1920 * 1080));
  const hasEffects = (options.schedule?.annotations.length ?? 0) > 0
    || (options.schedule?.overlays?.length ?? 0) > 0
    || Boolean(options.schedule?.branding);
  return Math.ceil(duration * pixelScale * (options.verifyTiming || hasEffects ? 2 : 1)) + baseStageTimeoutMs;
}
function stageTimeoutError(stage: Stage, deadline: number, plannedDurationMs?: number) {
  const minutes = Number((deadline / 60_000).toFixed(2));
  const detail = plannedDurationMs !== undefined
    ? `${stage} exceeded its ${minutes} min timeout (${deadline} ms) for ${plannedDurationMs} ms planned playback`
    : `${stage} exceeded its ${minutes} min timeout (${deadline} ms)`;
  const context: Record<string, unknown> = {
    stage,
    timeout_ms: deadline,
    timeout_minutes: minutes,
    ...(plannedDurationMs !== undefined ? { planned_duration_ms: plannedDurationMs } : {}),
  };
  return new ProductionError('STAGE_TIMEOUT', detail, stage === 'tts' ? 4 : stage === 'record' ? 5 : 7, context);
}
export async function produce(options: Options) {
  let run: Run | undefined;
  let lock: string | undefined;
  let activeAdapter: ReturnType<typeof presentationAdapter> | undefined;
  let interrupted = false;
  const controller = new AbortController();
  const interrupt = () => { interrupted = true; controller.abort(); void activeAdapter?.cleanup().catch(() => {}); };
  process.once('SIGINT', interrupt); process.once('SIGTERM', interrupt);
  try {
    options.progress?.('Validating inputs');
    if (options.command === 'inspect' && options.inspect?.kind === 'deck') {
      const target = options.inspect;
      const deck = resolve(target.deck);
      const adapter = presentationAdapter(deck);
      requireCondition(adapter.inspectTargets, 'ANNOTATION_CAPABILITY', `Adapter ${adapter.id} does not expose annotation targets`, 3);
      activeAdapter = adapter;
      try {
        const { inspection, annotation_targets } = await executionScope.run({ signal: controller.signal, bounded: false }, async () => {
          const inspected = await adapter.inspect(deck);
          const viewport = target.viewport ?? inspected.dimensions ?? defaultViewport;
          const targets = await adapter.inspectTargets!(deck, viewport);
          return { inspection: inspected, annotation_targets: targets };
        });
        controller.signal.throwIfAborted();
        const warnings: string[] = [];
        if (inspection.slides.some(slide => slide.clicks_known === false)) warnings.push('Slides without explicit click bounds require runtime reveal checks before recording.');
        if ((inspection.unsupported?.length ?? 0) > 0) warnings.push('Deck contains unsupported native features. Adjust the deck before production.');
        return { version: 1, command: options.command, status: 'completed', artifacts: {} as Record<string, string>, warnings, completed_stages: [] as string[], run_id: undefined as string | undefined, run_dir: undefined as string | undefined, timing_status: 'not_evaluated', inspection: { ...inspection, annotation_targets } };
      } finally { await adapter.cleanup(); activeAdapter = undefined; }
    }
    if (options.command === 'assemble') {
      requireCondition(options.run, 'RUN_REQUIRED', 'assemble requires --run');
      try { options.storyboard = (await json<Run['manifest']>(join(resolve(options.run), 'manifest.json'))).storyboard; }
      catch { throw new ProductionError('RUN_MANIFEST', 'assemble needs a readable run manifest'); }
    }
    requireCondition(options.storyboard, 'STORYBOARD_REQUIRED', `${options.command} requires --storyboard`);
    const source = resolve(options.storyboard);
    const story = await loadStoryboard(source);
    const overlays = story.overlays ?? [];
    const adapter = hasSlideScenes(story) ? presentationAdapter(story.deck!) : undefined;
    const viewBox = stageViewport(story);
    const initialViewport = options.command === 'inspect'
      ? (options.inspect?.kind === 'storyboard' ? options.inspect.viewport : undefined) ?? story.viewBox ?? options.viewport ?? defaultViewport
      : options.command === 'validate'
        ? story.viewBox ?? options.viewport ?? defaultViewport
        : undefined;
    const inspection: PresentationInspection = adapter
      ? await adapter.inspect(story.deck!)
      : { slides: [], media_ids: [], files: [], capabilities: ['standalone-media'] };
    if (adapter) await adapter.validate(story, inspection, initialViewport ? { viewport: initialViewport } : undefined);
    const flowInspections = new Map<string, PresentationInspection>();
    const flowDecls = new Map((story.flows ?? []).map(flow => [flow.id, flow]));
    for (const flowId of flowIdsInStoryboard(story)) {
      const flowStory = projectFlowStoryboard(story, flowId)!;
      const flowAdapter = new WebAppAdapter(flowDecls.get(flowId));
      const flowInspection = await flowAdapter.inspect(flowStory.deck ?? '');
      flowAdapter.validate(flowStory, flowInspection, initialViewport ? { viewport: initialViewport } : undefined);
      flowInspections.set(flowId, flowInspection);
    }
    const diagramScenes = story.scenes.filter(isDiagramScene);
    for (const diagramScene of diagramScenes) {
      await validateDiagramFile(diagramScene.diagram);
    }
    const enforceProviderPolicy = ['validate', 'tts', 'build'].includes(options.command);
    const recordings = await validateSources(story, ttsAdapters, enforceProviderPolicy);
    const result = { version: 1, command: options.command, status: 'completed', artifacts: {} as Record<string, string>, warnings: story.cues.length || story.annotations.length ||
      overlays.some(overlay => overlay.visible?.some(interval => typeof interval.start !== 'number' || typeof interval.end !== 'number')) ? ['Phrase cues require paired speech alignment at resolution.'] : [], completed_stages: [] as string[], run_id: undefined as string | undefined, run_dir: undefined as string | undefined, timing_status: 'not_evaluated' };
    if (story.cues.some(cue => cue.action.type === 'slide')) result.warnings.push('Phrase-driven navigation requires reveal target checks after resolution.');
    if (inspection.slides.some(slide => slide.clicks_known === false)) result.warnings.push('Slides without explicit click bounds require runtime reveal checks before recording.');
    if (options.command === 'inspect') {
      const annotation_targets: NonNullable<PresentationInspection['annotation_targets']> = [];
      const slides = [...inspection.slides];
      const files = [...inspection.files];
      const capabilities = [...inspection.capabilities];
      const flow_capabilities: Record<string, string[]> = {};
      if (adapter) {
        requireCondition(adapter.inspectTargets, 'ANNOTATION_CAPABILITY', `Adapter ${adapter.id} does not expose annotation targets`, 3);
        activeAdapter = adapter;
        try {
          const deckTargets = await executionScope.run({ signal: controller.signal, bounded: false }, () => adapter.inspectTargets!(story.deck!, initialViewport!));
          controller.signal.throwIfAborted();
          if (deckTargets) annotation_targets.push(...deckTargets);
        }
        finally { await adapter.cleanup(); activeAdapter = undefined; }
      }
      for (const flowId of flowIdsInStoryboard(story)) {
        const flowStory = projectFlowStoryboard(story, flowId)!;
        const flowInspection = flowInspections.get(flowId);
        if (flowInspection) {
          slides.push(...flowInspection.slides.map(slide => ({ ...slide, flow: flowId })));
          flow_capabilities[flowId] = [...flowInspection.capabilities];
          for (const cap of flowInspection.capabilities) {
            if (!capabilities.includes(cap)) capabilities.push(cap);
          }
          for (const file of flowInspection.files) {
            if (!files.includes(file)) files.push(file);
          }
        }
        const flowAdapter = new WebAppAdapter(flowDecls.get(flowId));
        activeAdapter = flowAdapter;
        try {
          const flowTargets = await executionScope.run({ signal: controller.signal, bounded: false }, () => flowAdapter.inspectTargets!(flowStory.deck ?? '', initialViewport!));
          controller.signal.throwIfAborted();
          if (flowTargets) annotation_targets.push(...flowTargets.map(group => ({ flow: flowId, ...group })));
        }
        finally { await flowAdapter.cleanup(); activeAdapter = undefined; }
      }
      for (const diagramScene of diagramScenes) {
        slides.push(diagramInspectionEntry(diagramScene));
        for (const cap of DIAGRAM_CAPABILITIES) {
          if (!capabilities.includes(cap)) capabilities.push(cap);
        }
        if (!files.includes(diagramScene.diagram)) files.push(diagramScene.diagram);
        const diagramTargets = await executionScope.run(
          { signal: controller.signal, bounded: false },
          () => inspectDiagramScene(diagramScene, initialViewport!),
        );
        controller.signal.throwIfAborted();
        annotation_targets.push({ slide: diagramScene.id, clicks: 0, targets: diagramTargets.targets });
      }
      return {
        ...result,
        inspection: {
          ...inspection,
          slides,
          files,
          capabilities,
          ...(Object.keys(flow_capabilities).length ? { flow_capabilities } : {}),
          annotation_targets,
        },
      };
    }
    const flowFiles = [...flowInspections.values()].flatMap(item => item.files);
    const flowEnvVars = declaredFlowEnvVars(story);
    const brandingLogo = story.branding?.logo;
    const musicFile = story.soundtrack && 'src' in story.soundtrack ? story.soundtrack.src : undefined;
    if (musicFile) await validateMusicFile(musicFile);
    const inputs = [
      ...(musicFile ? [musicFile] : []),
      ...recordings,
      ...inspection.files,
      ...flowFiles,
      ...diagramScenes.map(scene => scene.diagram),
      ...story.media.map(media => media.src),
      ...overlays.map(overlay => overlay.src),
      ...(brandingLogo ? [brandingLogo] : []),
      ...stampFontInputFiles(story.annotations, story.branding, story.scenes),
    ];
    if (options.command === 'validate') {
      const fingerprints = await fingerprint(source, inputs, flowEnvVars);
      await validateOverlayAssets(fingerprints.inputs);
      controller.signal.throwIfAborted();
      return { ...result, viewBox };
    }
    async function validateOverlayAssets(hashes: Record<string, string>) {
      if (!overlays.length && !brandingLogo) return;
      const { loadOverlayImage } = await import('./overlay-assets.js');
      const assets = new Map(overlays.map(overlay => [overlay.src, overlay]));
      for (const overlay of assets.values()) await loadOverlayImage(overlay, hashes[overlay.src]);
      if (brandingLogo) await loadOverlayImage({ id: 'branding.logo', src: brandingLogo }, hashes[brandingLogo]);
    }
    const cdpOnlyAdapter = adapter?.id === 'webapp' || adapter?.id === 'reveal' || adapter?.id === 'marp';
    if (options.verify_timing && ['build', 'record'].includes(options.command)) {
      requireCondition(!cdpOnlyAdapter && flowInspections.size === 0 && !hasDiagramScenes(story), 'OPTION', '--verify-timing is not supported for WebApp flows, HTML/Marp decks, or standalone diagram scenes', 3);
    }
    const allowDefaultRun = (options.command === 'build' && !options.resume) || options.command === 'tts';
    requireCondition(
      options.run || allowDefaultRun,
      'RUN_REQUIRED',
      options.command === 'build' && options.resume ? 'build --resume requires --run' : `${options.command} requires --run`,
    );
    let directory: string;
    if (options.run) {
      directory = resolve(options.run);
      if (options.command === 'build' && !options.resume) {
        let entries: string[] = [];
        try { entries = await readdir(directory); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
        requireCondition(entries.length === 0, 'NEW_RUN_REQUIRED', 'build requires a new or empty directory. Use --resume for unchanged inputs.');
        if (adapter) await adapter.validate(story, inspection, { viewport: adapter.id === 'powerpoint' ? options.viewport ?? viewBox : viewBox });
      }
      await mkdir(directory, { recursive: true });
    } else {
      if (options.command === 'build' && adapter) {
        await adapter.validate(story, inspection, { viewport: adapter.id === 'powerpoint' ? options.viewport ?? viewBox : viewBox });
      }
      directory = await createDefaultRunDirectory();
    }
    result.run_dir = directory;
    options.onRunResolved?.(directory);
    lock = join(directory, '.lock');
    try { await mkdir(lock); } catch { lock = undefined; throw new ProductionError('RUN_LOCKED', 'Another invocation owns this run, or an interrupted process left .lock.'); }
    const fingerprints = await fingerprint(source, inputs, flowEnvVars);
    if (options.command === 'build' || options.command === 'record') await validateOverlayAssets(fingerprints.inputs);
    const generator = story.soundtrack && 'procedural' in story.soundtrack ? scoreVersion : undefined;
    const inputHash = generator ? digest(JSON.stringify([fingerprints.input_hash, generator])) : fingerprints.input_hash;
    run = await Run.open(directory, source, fingerprints.inputs, inputHash);
    if (generator) run.manifest.versions.soundtrack = generator;
    result.run_id = run.manifest.run_id;
    const recordedMode = run.manifest.verify_timing ?? (run.manifest.stages.record ? true : undefined);
    const recordedVideo = run.manifest.video;
    const video: VideoOutput = {
      width: options.viewport?.width ?? recordedVideo?.width ?? story.viewBox?.width ?? defaultVideoOutput.width,
      height: options.viewport?.height ?? recordedVideo?.height ?? story.viewBox?.height ?? defaultVideoOutput.height,
      fps: options.fps ?? recordedVideo?.fps ?? defaultVideoOutput.fps,
    };
    const production: ProductionOptions = { viewBox, verify_timing: options.verify_timing ?? recordedMode ?? false, output: video, watermark: options.watermark === true };
    if (['build', 'record', 'assemble'].includes(options.command)) {
      if (['build', 'record'].includes(options.command) && production.verify_timing) {
        requireCondition(!cdpOnlyAdapter && flowInspections.size === 0 && !hasDiagramScenes(story), 'OPTION', '--verify-timing is not supported for WebApp flows, HTML/Marp decks, or standalone diagram scenes', 3);
      }
      requireCondition(recordedMode === undefined || recordedMode === production.verify_timing, 'RUN_MODE_MISMATCH', 'Timing verification differs from this run. Start a new run directory.');
      if (story.viewBox || adapter?.id !== 'powerpoint') {
        requireCondition(viewBox.width * video.height === viewBox.height * video.width,
          'OPTION', 'MP4 dimensions must match the storyboard viewBox aspect ratio');
      }
      requireCondition(
        recordedVideo === undefined || (recordedVideo.width === video.width && recordedVideo.height === video.height && recordedVideo.fps === video.fps),
        'RUN_MODE_MISMATCH',
        'Output dimensions or frame rate differ from this run. Start a new run directory.',
      );
      if (adapter && !(options.command === 'build' && !options.resume) && (options.command !== 'assemble' || recordedVideo !== undefined)) {
        await adapter.validate(story, inspection, { viewport: adapter.id === 'powerpoint' ? video : viewBox });
      }
      if (options.command === 'build' || options.command === 'record') {
        run.manifest.verify_timing = production.verify_timing;
        run.manifest.video = video;
        await run.save();
      } else if (recordedMode !== undefined) {
        run.manifest.verify_timing = production.verify_timing;
        await run.save();
      }
      options.progress?.(production.verify_timing ? 'Timing verification enabled' : 'Timing verification skipped; the user reviews the video');
    }
    requireCondition(!options.output || !run.manifest.output || resolve(options.output) === run.manifest.output, 'OUTPUT_MISMATCH', 'Run is bound to a different output path');
    const speechPath = join(directory, 'speech/manifest.json');
    const schedulePath = join(directory, 'timing/schedule.json');
    const visualPath = join(directory, 'recording/visual.json');
    const reportPath = join(directory, 'assembly/report.json');
    const resolveViewport = adapter?.id === 'powerpoint' ? video : viewBox;
    const verifiedSpeech: VerifiedSpeech = new Map();
    const transitionMap = (insp: PresentationInspection) => new Map(
      insp.slides.filter(slide => (slide.transition_duration_ms ?? 0) > 0).map(slide => [slide.id, slide.transition_duration_ms!]),
    );
    const timingOptions = {
      ...(adapter?.id === 'webapp' ? { deckTransitions: transitionMap(inspection) } : {}),
      ...(flowInspections.size ? { flowTransitions: new Map([...flowInspections.entries()].map(([id, insp]) => [id, transitionMap(insp)])) } : {}),
    };
    const resolveSchedule = async () => {
      const schedule = await resolveTiming(story, await json<SpeechManifest>(speechPath), verifiedSpeech, timingOptions);
      if (adapter) await adapter.validate(story, inspection, { viewport: resolveViewport, schedule });
      for (const [flowId, flowInspection] of flowInspections) {
        const flowProjection = projectFlowSchedule(story, schedule, flowId);
        if (flowProjection) new WebAppAdapter(flowDecls.get(flowId)).validate(flowProjection.storyboard, flowInspection, { viewport: resolveViewport, schedule: flowProjection.schedule });
      }
      return schedule;
    };
    const selected: Stage[] = options.command === 'build' ? ['tts', 'resolve', 'record', 'assemble'] : [options.command as Stage];
    const runBounded = async (targetStage: Stage, deadline: number, plannedDurationMs: number | undefined, work: () => Promise<void>) => {
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; controller.abort(); void activeAdapter?.cleanup().catch(() => {}); }, deadline);
      try {
        try { await executionScope.run({ signal: controller.signal, bounded: true }, work); }
        catch (error) {
          if (timedOut) throw stageTimeoutError(targetStage, deadline, plannedDurationMs);
          throw error;
        }
        if (timedOut) throw stageTimeoutError(targetStage, deadline, plannedDurationMs);
        controller.signal.throwIfAborted();
      } finally { clearTimeout(timer); }
    };
    for (const stage of selected) {
      const reused = run.manifest.stages[stage]?.status === 'completed';
      const labels: Record<Stage, string> = { tts: 'Speech generation', resolve: 'Timing resolution', record: 'Presentation preparation', assemble: 'Assembly and encoding' };
      options.progress?.(reused ? `Verifying saved ${stage}` : labels[stage]);
      if (interrupted) throw new ProductionError('INTERRUPTED', 'Production interrupted', 130);
      if (stage !== 'tts') await run.verify('tts');
      if (stage === 'record' && run.manifest.stages.resolve?.status === 'completed') await run.verify('resolve');
      if (stage === 'assemble') {
        await run.verify('resolve'); await run.verify('record');
      }
      if (stage === 'record' && run.manifest.stages.record?.status !== 'completed') {
        let existing: string[] = [];
        try { existing = await filesIn(join(directory, 'recording')); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
        requireCondition(existing.length === 0, 'RECORD_RETRY_NEW_RUN', 'Recording evidence already exists. Start a new run to preserve this attempt.');
      }
      let schedule: Schedule | undefined;
      if (stage === 'record' && !reused) {
        const resolveDeadline = options.timeout_ms ?? defaultStageTimeoutMs('resolve', story, { video, verifyTiming: production.verify_timing });
        if (run.manifest.stages.resolve?.status === 'completed') {
          await runBounded('resolve', resolveDeadline, undefined, async () => {
            const resolved = await resolveSchedule();
            await run!.verify('resolve');
            requireCondition(JSON.stringify(resolved) === JSON.stringify(await json(schedulePath)), 'SCHEDULE_MISMATCH', 'Resolved schedule changed');
          });
        } else {
          await run.stage('resolve', [schedulePath], () => runBounded('resolve', resolveDeadline, undefined, async () => {
            await saveJson(schedulePath, await resolveSchedule());
          }));
        }
        schedule = await json<Schedule>(schedulePath);
      } else if (stage === 'assemble' && !reused) {
        schedule = await json<Schedule>(schedulePath);
      }
      const artifacts: string[] = [];
      const prehashed: Record<string, string> = {};
      const operation = async () => {
        if (stage === 'tts') {
          const speech = await generateSpeech(story, join(directory, 'speech'), ttsAdapters, resolveSpeechCache(source, options.cache), options.progress, verifiedSpeech, fingerprints.inputs);
          for (const asset of speech.assets) if (asset.alignment_warning) result.warnings.push(asset.alignment_warning);
          artifacts.push(speechPath, ...speech.assets.map(asset => asset.audio));
        }
        if (stage === 'resolve') {
          await saveJson(schedulePath, await resolveSchedule()); artifacts.push(schedulePath);
        }
        if (stage === 'record') {
          let visual: VisualArtifact;
          if (!adapter) {
            const mapping = { offset_ms: 0, rate: 1, trim_start_ms: 0, trim_end_ms: schedule!.duration_ms };
            visual = {
              version: 1,
              file: '',
              properties: { width: video.width, height: video.height, duration_ms: schedule!.duration_ms, fps: video.fps, has_audio: false },
              events: [],
              origin: { method: 'opening_markers', uncertainty_ms: 0, mapping },
              timing: { version: 1, status: 'not_evaluated', target_ms: 100, uncertainty_ms: 0, mapping, checks: [], coverage: [], gaps: ['Standalone scenes are assembled directly from source media or flow captures without deck capture.'] },
              provenance: { adapter: 'standalone-media', version: '1' },
            };
            run!.manifest.versions['presentation:standalone-media'] = '1';
          } else {
            const projection = needsSplicedAssembly(schedule!) ? projectDeckSchedule(story, schedule!) : undefined;
            const recordStory = projection?.storyboard ?? story;
            const recordSchedule = projection?.schedule ?? schedule!;
            activeAdapter = adapter;
            let recordError: unknown;
            try {
              await adapter.prepare(recordStory, recordSchedule, join(directory, 'recording'), production);
              visual = await adapter.execute(options.progress);
              requireCondition(visual.timing.status !== 'failed' && (!production.verify_timing || visual.timing.status === 'accepted'), 'TIMING_ACCEPTANCE', 'Presentation artifact has no required timing result', 6);
              artifacts.push(visual.file, ...visual.timing.checks.map(check => check.evidence));
              Object.assign(run!.manifest.versions, visual.provenance.dependencies, { [`presentation:${visual.provenance.adapter}`]: visual.provenance.version });
            } catch (error) {
              recordError = error;
              throw error;
            } finally {
              try { await adapter.cleanup(); }
              catch (cleanupError) { if (!recordError && !interrupted && !controller.signal.aborted) throw cleanupError; }
              finally { activeAdapter = undefined; }
            }
          }
          if (hasFlowScenesSchedule(schedule!)) {
            const flowCaptures: NonNullable<VisualArtifact['flow_captures']> = {};
            for (const flowId of flowIdsInStoryboard(story)) {
              const flowProjection = projectFlowSchedule(story, schedule!, flowId);
              if (!flowProjection) continue;
              const flowAdapter = new WebAppAdapter(flowDecls.get(flowId));
              activeAdapter = flowAdapter;
              let flowError: unknown;
              try {
                await flowAdapter.prepare(flowProjection.storyboard, flowProjection.schedule, join(directory, 'recording', `flow-${flowId}`), production);
                const flowVisual = await flowAdapter.execute(options.progress);
                flowCaptures[flowId] = {
                  file: flowVisual.file,
                  mapping: flowVisual.origin!.mapping,
                  ...(flowVisual.annotation_geometry?.length ? { annotation_geometry: flowVisual.annotation_geometry } : {}),
                };
                artifacts.push(flowVisual.file);
                run!.manifest.versions[`presentation:${flowVisual.provenance.adapter}`] = flowVisual.provenance.version;
              } catch (error) {
                flowError = error;
                throw error;
              } finally {
                try { await flowAdapter.cleanup(); }
                catch (cleanupError) { if (!flowError && !interrupted && !controller.signal.aborted) throw cleanupError; }
                finally { activeAdapter = undefined; }
              }
            }
            visual = { ...visual, flow_captures: flowCaptures };
          }
          if (hasDiagramScenesSchedule(schedule!)) {
            const diagramCaptures: NonNullable<VisualArtifact['diagram_captures']> = {};
            for (const diagramScene of diagramScenes) {
              options.progress?.(`Recording diagram scene ${diagramScene.id}`);
              const recorded = await recordDiagramScene(
                diagramScene,
                schedule!,
                join(directory, 'recording', 'diagrams'),
                video, viewBox,
              );
              diagramCaptures[diagramScene.id] = recorded.capture;
              artifacts.push(recorded.capture.file);
            }
            run!.manifest.versions['presentation:diagram'] = '1';
            visual = { ...visual, diagram_captures: diagramCaptures };
          }
          await saveJson(visualPath, visual);
          artifacts.push(visualPath, ...await filesIn(join(directory, 'recording')));
          run!.manifest.versions.ffmpeg = (await execute('ffmpeg', ['-version'])).toString().split('\n')[0];
        }
        if (stage === 'assemble') {
          requireCondition(run!.manifest.video, 'RUN_MANIFEST', 'Run manifest has no recorded video output settings. Start a new run directory.');
          const output = resolve(options.output ?? run!.manifest.output ?? join(directory, 'final.mp4'));
          requireCondition(!run!.manifest.output || run!.manifest.output === output, 'OUTPUT_MISMATCH', 'Run is bound to a different output path');
          try {
            const { outputSha256 } = await assemble(schedule!, await json<SpeechManifest>(speechPath), await json<VisualArtifact>(visualPath), join(directory, 'assembly'), output, {
              soundtrackCache: resolveSpeechCache(source, options.cache),
              ...production, soundtrack: story.soundtrack, mix: story.mix, quality: options.quality, inputHashes: run!.manifest.inputs,
              pending: run!.manifest.output === output ? run!.manifest.pending_assembly : undefined,
              onPrepared: async record => {
                run!.manifest.pending_assembly = record;
                await run!.save();
              },
              onOutputReserved: async () => {
                delete run!.manifest.pending_assembly;
                run!.manifest.output = output;
                await run!.save();
              },
            });
            prehashed[output] = outputSha256;
          }
          catch (error) { if (error instanceof ProductionError && error.exitCode === 3) throw new ProductionError('ASSEMBLY', error.message, 7); throw error; }
          artifacts.push(output, reportPath, ...await filesIn(join(directory, 'assembly')));
        }
      };
      if (stage === 'assemble' && reused) {
        await run.verify('assemble');
        const previousReport = await json<{ watermark?: boolean; quality: Mp4Quality }>(reportPath);
        checkMp4Quality(options.quality, previousReport.quality);
        requireCondition(
          Boolean(previousReport.watermark) === Boolean(production.watermark),
          'RUN_MODE_MISMATCH',
          'Watermark mode differs from this run. Start a new run directory.',
        );
      }
      const deadline = options.timeout_ms ?? defaultStageTimeoutMs(stage, story, { schedule, video, verifyTiming: production.verify_timing });
      const plannedDurationMs = schedule?.duration_ms;
      await run.stage(stage, artifacts, () => runBounded(stage, deadline, plannedDurationMs, operation), prehashed);
      options.progress?.(`${reused ? 'Reused' : 'Completed'} ${stage}`);
    }
    if (options.export) { await run.verify('resolve'); await run.exportSchedule(options.export, await json<Schedule>(schedulePath)); }
    result.completed_stages = Object.entries(run.manifest.stages).filter(([, value]) => value?.status === 'completed').map(([key]) => key);
    if (result.completed_stages.includes('tts')) result.artifacts.speech = speechPath;
    if (result.completed_stages.includes('resolve')) result.artifacts.schedule = schedulePath;
    if (result.completed_stages.includes('record')) { result.artifacts.capture = visualPath; result.timing_status = (await json<VisualArtifact>(visualPath)).timing.status; }
    if (result.completed_stages.includes('assemble')) result.artifacts.video = run.manifest.output!;
    const captionSelection: CaptionSelection = options.captions
      ?? (result.completed_stages.includes('assemble') && story.narration.length > 0 ? 'both' : 'none');
    if (captionSelection !== 'none') {
      await run.verify('tts');
      await run.verify('resolve');
      const schedule = await json<Schedule>(schedulePath);
      const speech = await json<SpeechManifest>(speechPath);
      if (result.completed_stages.includes('assemble') && run.manifest.output) {
        let audioOriginMs = 0;
        try {
          const report = await json<{ audio_origin_ms?: number }>(reportPath);
          if (typeof report.audio_origin_ms === 'number' && Number.isFinite(report.audio_origin_ms)) audioOriginMs = report.audio_origin_ms;
        } catch {}
        const externalOutput = dirname(run.manifest.output) !== directory;
        const writeBesideOutput = !externalOutput || options.captions !== undefined;
        const basePath = writeBesideOutput ? run.manifest.output.replace(/\.mp4$/i, '') : join(directory, 'final');
        const written = await writeCaptions(schedule, speech, captionSelection, basePath, audioOriginMs, {
          protectExisting: externalOutput && writeBesideOutput,
          owned: run.manifest.captions,
          onPublished: async (path, hash) => {
            (run!.manifest.captions ??= {})[path] = hash;
            await run!.save();
          },
        });
        if (written.vtt) result.artifacts.captions_vtt = written.vtt;
        if (written.srt) result.artifacts.captions_srt = written.srt;
      } else {
        const basePath = join(directory, 'timing', 'captions');
        const written = await writeCaptions(schedule, speech, captionSelection, basePath, 0);
        if (written.vtt) result.artifacts.captions_vtt = written.vtt;
        if (written.srt) result.artifacts.captions_srt = written.srt;
      }
    }
    if (result.completed_stages.includes('record') && result.timing_status === 'not_evaluated') result.warnings.push(result.completed_stages.includes('assemble') ? 'Timing was not verified. The delivered video is ready for user review.' : 'Timing was not verified. Assemble the capture to produce the video.');
    return result;
  } catch (error) {
    if (interrupted) throw new ProductionError('INTERRUPTED', 'Production interrupted', 130);
    throw error;
  } finally {
    process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt);
    if (lock) await rm(lock, { recursive: true });
  }
}
