import { readFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { Ajv } from 'ajv';
import { defaultViewport, type Viewport } from './contracts.js';
import type { Action, BrandingFont, CameraAction, MediaCue, PhraseCue, Storyboard } from './contracts.js';
import { annotationHasDeckTarget, isCardScene, isDiagramScene, isFlowScene, isMediaScene, isSlideScene } from './standalone-media.js';
import { unsupportedStampGlyph } from './stamp-fonts.js';
import { requireCondition, ProductionError } from './errors.js';
import { isSafeLinkUrl } from './resource-extract.js';
import { providerName } from './executables.js';
import { hashFile, digest } from './media.js';
const validate = new Ajv({ allErrors: true }).compile<Storyboard>(JSON.parse(await readFile(fileURLToPath(new URL('../schemas/storyboard.v1.json', import.meta.url)), 'utf8')));
function normalizePhraseCue(cue: PhraseCue): PhraseCue {
  if (cue.offset_ms === undefined) cue.offset_ms = 0;
  return cue;
}
function normalizeActionDefaults(action: Action): void {
  if (action.type === 'slide' || action.type === 'reveal') {
    if (action.duration_ms === undefined) action.duration_ms = 0;
  } else if (action.type === 'play') {
    const audio = action.audio ?? 'source';
    action.audio = audio;
    action.volume = audio === 'muted' ? 0 : (action.volume ?? 1);
  }
}
export async function loadStoryboard(file: string): Promise<Storyboard> {
  let data: unknown;
  try { data = parse(await readFile(file, 'utf8')); } catch (error) { throw new ProductionError('STORYBOARD', `Cannot read storyboard: ${String(error)}`); }
  return validateStoryboard(data, file);
}
export function stageViewport(story: Pick<Storyboard, 'viewBox'>, fallback = defaultViewport): Viewport {
  return story.viewBox ?? fallback;
}

export function validateStoryboard(data: unknown, file: string): Storyboard {
  requireCondition(validate(data), 'SCHEMA', JSON.stringify(validate.errors));
  data.media = data.media ?? [];
  data.narration = data.narration ?? [];
  if (data.voice) data.voice.provider = providerName(data.voice.provider);
  for (const segment of data.narration) {
    if (segment.audio) segment.audio = resolve(dirname(file), segment.audio);
    const { voice } = segment;
    if (voice) voice.provider = providerName(voice.provider);
  }
  data.cues = data.cues ?? [];
  data.annotations = data.annotations ?? [];
  if (data.soundtrack) {
    if ('src' in data.soundtrack) {
      data.soundtrack.src = resolve(dirname(file), data.soundtrack.src);
    } else {
      const { preset, options = {}, accents = [] } = data.soundtrack.procedural;
      requireCondition(preset === 'ambient', 'SOUNDTRACK_PRESET', `Unsupported soundtrack preset "${preset}". This CLI supports "ambient".`);
      const [option] = Object.keys(options);
      requireCondition(option === undefined, 'SOUNDTRACK_OPTION', `Unsupported option "${option}" for soundtrack preset "${preset}".`);
      const cues = new Set(data.cues.map(cue => cue.id));
      for (const accent of accents) {
        requireCondition(accent.sound === 'bell', 'SOUNDTRACK_SOUND', `Unsupported sound "${accent.sound}" for soundtrack preset "${preset}". This preset supports "bell".`);
        requireCondition(cues.has(accent.cue), 'SOUNDTRACK_CUE', `Unknown soundtrack cue ${accent.cue}`);
      }
    }
  }
  for (const scene of data.scenes) {
    scene.actions = scene.actions ?? [];
    for (const action of scene.actions) normalizeActionDefaults(action);
  }
  for (const cue of data.cues) {
    if (!('media' in cue.at)) normalizePhraseCue(cue.at);
    normalizeActionDefaults(cue.action as Action);
  }
  for (const annotation of data.annotations) {
    if ('at' in annotation && annotation.at !== undefined && typeof annotation.at !== 'number' && !('media' in annotation.at)) {
      normalizePhraseCue(annotation.at);
    }
    if (annotation.effect === 'highlight') {
      const app = annotation.appearance ?? {};
      annotation.appearance = {
        ...app,
        color: app.color ?? '#fde047',
        opacity: app.opacity ?? 0.35,
        padding: app.padding ?? { x: 0, y: 0 },
      };
    } else if (annotation.effect === 'underline') {
      const app = annotation.appearance ?? {};
      annotation.appearance = {
        ...app,
        color: app.color ?? '#ef4444',
        opacity: app.opacity ?? 0.9,
        width: app.width ?? 0.004,
      };
    } else if (annotation.effect === 'spotlight') {
      const app = annotation.appearance ?? {};
      annotation.appearance = {
        ...app,
        color: app.color ?? '#0f172a',
        opacity: app.opacity ?? 0.65,
      };
    }
  }
  for (const overlay of data.overlays ?? []) {
    for (const interval of overlay.visible ?? []) {
      if (typeof interval.start !== 'number' && !('media' in interval.start)) normalizePhraseCue(interval.start);
      if (typeof interval.end !== 'number' && !('media' in interval.end)) normalizePhraseCue(interval.end);
    }
  }
  if (data.deck !== undefined) {
    requireCondition(
      !/^\.(mjs|js)$/i.test(extname(data.deck)),
      'FLOW_DECLARATION',
      'Playwright flows cannot be referenced via top-level deck; declare them under flows[] and reference them with scene.flow',
    );
    data.deck = resolve(dirname(file), data.deck);
  }
  requireCondition(data.deck !== undefined || !data.scenes.some(isSlideScene), 'DECK_REQUIRED', 'Storyboard with slide scenes requires a deck path');
  if (data.flows !== undefined) {
    data.flows = data.flows.map(flow => {
      if ('src' in flow) return { ...flow, src: resolve(dirname(file), flow.src) };
      const serverCwd = flow.server?.cwd ? resolve(dirname(file), flow.server.cwd) : undefined;
      const serverBase = serverCwd ?? dirname(file);
      return {
        ...flow,
        ...(flow.storage_state ? { storage_state: resolve(dirname(file), flow.storage_state) } : {}),
        ...(flow.server ? {
          server: {
            ...flow.server,
            ...(serverCwd ? { cwd: serverCwd } : {}),
            ...(flow.server.inputs ? { inputs: flow.server.inputs.map(item => resolve(serverBase, item)) } : {}),
          },
        } : {}),
      };
    });
  }
  data.media = data.media.map(media => ({ ...media, src: resolve(dirname(file), media.src) }));
  const ids = new Set<string>();
  for (const item of [...data.scenes, ...data.narration, ...data.media, ...(data.flows ?? []), ...data.cues, ...data.annotations, ...(data.overlays ?? []), ...data.scenes.flatMap(s => s.actions)]) {
    requireCondition(!ids.has(item.id), 'DUPLICATE_ID', `Duplicate stable ID ${item.id}`); ids.add(item.id);
  }
  const segments = new Set(data.narration.map(n => n.id));
  const spoken = new Set<string>();
  const segmentScene = new Map<string, string>();
  const mediaIds = new Set(data.media.map(m => m.id));
  const flowIds = new Set((data.flows ?? []).map(f => f.id));
  const mediaScenes = new Map<string, string>();
  const cardScenes = new Set<string>();
  const diagramScenes = new Set<string>();
  const scenePlays: { id: string; scene: string; media: string }[] = [];
  function validateTextGlyphs(ownerLabel: string, field: string, text: string, font: BrandingFont) {
    requireCondition(text.trim().length > 0, 'BRANDING_TEXT', `${ownerLabel}: ${field} cannot be empty or whitespace`);
    const badChar = unsupportedStampGlyph(text, font);
    requireCondition(
      badChar === undefined,
      'BRANDING_GLYPH',
      `${ownerLabel}: ${field} character ${JSON.stringify(badChar)} is not supported by the bundled ${font} font`,
    );
  }
  function validateCameraAction(ownerLabel: string, sceneId: string | undefined, action: CameraAction) {
    const context = { target: action.target };
    if (action.scale !== undefined && action.max_scale !== undefined) {
      requireCondition(action.scale <= action.max_scale, 'CAMERA_SCALE', `${ownerLabel}: camera scale (${action.scale}) exceeds max_scale (${action.max_scale})`, 2, context);
    }
    if (sceneId && (mediaScenes.has(sceneId) || cardScenes.has(sceneId))) {
      requireCondition(action.target.type === 'region' || action.target.type === 'slide', 'CAMERA_TARGET', `${ownerLabel}: scene ${sceneId} supports only normalized region or slide camera targets`, 2, context);
    }
    if (action.target.type === 'text') {
      requireCondition(action.target.text.trim().length > 0, 'CAMERA_TARGET', `${ownerLabel}: camera text target cannot be empty or whitespace`, 2, context);
    }
    if (action.target.type === 'region') {
      const { x, y, width, height } = action.target;
      requireCondition(x + width <= 1 && y + height <= 1, 'CAMERA_BOUNDS', `${ownerLabel}: camera region exceeds normalized slide bounds`, 2, context);
    }
  }
  for (const scene of data.scenes) {
    if (isFlowScene(scene)) {
      requireCondition(flowIds.has(scene.flow), 'FLOW_REFERENCE', `Scene ${scene.id}: unknown flow ${scene.flow}`);
      for (const action of scene.actions) {
        requireCondition(action.type !== 'play', 'MEDIA_TARGET', `Scene ${scene.id}: flow scenes do not support deck-embedded play actions; use a standalone media scene instead`);
      }
    }
    if (isMediaScene(scene)) {
      requireCondition(mediaIds.has(scene.media), 'MEDIA_REFERENCE', `Scene ${scene.id}: unknown media ${scene.media}`);
      mediaScenes.set(scene.id, scene.media);
      let hasPlay = false;
      for (const action of scene.actions) {
        const actionType = (action as { type: string }).type;
        requireCondition(actionType !== 'slide' && actionType !== 'reveal', 'MEDIA_SCENE_ACTION', `Scene ${scene.id}: standalone media scene does not support ${actionType} actions`);
        if (action.type === 'play') {
          requireCondition(action.media === scene.media, 'MEDIA_SCENE_ACTION', `Scene ${scene.id}: play action ${action.id} must reference scene media ${scene.media}`);
          hasPlay = true;
        }
      }
      requireCondition(hasPlay, 'MEDIA_SCENE_ACTION', `Standalone media scene ${scene.id} must include a play action for ${scene.media}`);
    }
    if (isCardScene(scene)) {
      cardScenes.add(scene.id);
      const cardFont = scene.card.font ?? data.branding?.font ?? 'sans';
      validateTextGlyphs(`Scene ${scene.id} card`, 'title', scene.card.title, cardFont);
      if (scene.card.subtitle !== undefined) validateTextGlyphs(`Scene ${scene.id} card`, 'subtitle', scene.card.subtitle, cardFont);
      if (scene.card.badge !== undefined) validateTextGlyphs(`Scene ${scene.id} card`, 'badge', scene.card.badge, cardFont);
      for (const action of scene.actions) {
        const actionType = (action as { type: string }).type;
        requireCondition(actionType !== 'slide' && actionType !== 'reveal' && actionType !== 'play', 'CARD_SCENE_ACTION', `Scene ${scene.id}: card scene does not support ${actionType} actions`);
      }
      requireCondition(scene.actions.length > 0 || (scene.duration_ms !== undefined && scene.duration_ms > 0), 'CARD_SCENE_DURATION', `Scene ${scene.id}: card scene needs at least one action or a positive duration_ms`);
    }
    if (isDiagramScene(scene)) {
      diagramScenes.add(scene.id);
      requireCondition(/\.(excalidraw|mmd|svg)$/i.test(extname(scene.diagram)), 'DIAGRAM_ASSET', `Scene ${scene.id}: diagram must be a .excalidraw, .mmd, or .svg file`);
      scene.diagram = resolve(dirname(file), scene.diagram);
      for (const action of scene.actions) {
        const actionType = (action as { type: string }).type;
        requireCondition(actionType !== 'slide' && actionType !== 'reveal' && actionType !== 'play', 'DIAGRAM_SCENE_ACTION', `Scene ${scene.id}: diagram scene does not support ${actionType} actions`);
      }
      requireCondition(scene.actions.length > 0 || (scene.duration_ms !== undefined && scene.duration_ms > 0), 'DIAGRAM_SCENE_DURATION', `Scene ${scene.id}: diagram scene needs at least one action or a positive duration_ms`);
    }
    if (scene.resources?.links) {
      for (const link of scene.resources.links) {
        requireCondition(isSafeLinkUrl(link.url), 'SCENE_RESOURCE_URL', `Scene ${scene.id}: link "${link.label}" has unsupported URL "${link.url}"`);
      }
    }
    for (const action of scene.actions) {
      if (action.type === 'speak') {
        requireCondition(segments.has(action.segment) && !spoken.has(action.segment), 'SEGMENT_REFERENCE', `Narration ${action.segment} must exist and be scheduled once`);
        spoken.add(action.segment);
        segmentScene.set(action.segment, scene.id);
      }
      if (action.type === 'play') {
        requireCondition(mediaIds.has(action.media), 'MEDIA_REFERENCE', `Unknown media ${action.media}`);
        const overflow = action.overflow ?? 'continuous';
        if (action.min_rate !== undefined || action.max_rate !== undefined) {
          requireCondition(overflow === 'fit_video', 'MEDIA_RATE_BOUNDS', `Play ${action.id}: min_rate and max_rate require overflow: fit_video`);
          const minRate = action.min_rate ?? 0.75;
          const maxRate = action.max_rate ?? 1.3;
          requireCondition(minRate <= maxRate, 'MEDIA_RATE_BOUNDS', `Play ${action.id}: min_rate (${minRate}) cannot exceed max_rate (${maxRate})`);
        }
        scenePlays.push({ id: action.id, scene: scene.id, media: action.media });
      }
      if (action.type === 'camera') {
        validateCameraAction(`Action ${action.id}`, scene.id, action);
      }
    }
  }
  function resolveMediaCueTarget(ownerLabel: string, at: { media: string; play?: string }, context?: Record<string, unknown>) {
    requireCondition(mediaIds.has(at.media), 'MEDIA_REFERENCE', `${ownerLabel}: unknown media ${at.media}`, 2, context);
    const matches = scenePlays.filter(entry => entry.media === at.media && (at.play === undefined || entry.id === at.play));
    if (at.play !== undefined) {
      requireCondition(matches.length === 1, 'MEDIA_CUE_TARGET', `${ownerLabel}: unknown play action ${at.play} for media ${at.media}`, 2, context);
      return matches[0];
    }
    requireCondition(matches.length > 0, 'MEDIA_CUE_TARGET', `${ownerLabel}: media ${at.media} has no scene play action`, 2, context);
    requireCondition(matches.length === 1, 'MEDIA_CUE_AMBIGUOUS', `${ownerLabel}: media ${at.media} is played multiple times; specify at.play`, 2, context);
    return matches[0];
  }
  for (const cue of data.cues) {
    if ('media' in cue.at) {
      const targetPlay = resolveMediaCueTarget(`Cue ${cue.id}`, cue.at);
      if (cue.action.type === 'speak') {
        requireCondition(segments.has(cue.action.segment) && !spoken.has(cue.action.segment), 'SEGMENT_REFERENCE', `Narration ${cue.action.segment} must exist and be scheduled once`);
        spoken.add(cue.action.segment);
        segmentScene.set(cue.action.segment, targetPlay.scene);
      }
    }
  }
  requireCondition(spoken.size === segments.size, 'UNSCHEDULED_NARRATION', 'Each narration segment must be scheduled exactly once');
  for (const cue of data.cues) {
    let cueScene: string | undefined;
    if ('media' in cue.at) {
      cueScene = resolveMediaCueTarget(`Cue ${cue.id}`, cue.at).scene;
    } else {
      requireCondition(segments.has(cue.at.segment), 'CUE_REFERENCE', `Cue ${cue.id} references unknown narration ${cue.at.segment}`);
      cueScene = segmentScene.get(cue.at.segment);
    }
    if (cue.action.type === 'play') {
      requireCondition(mediaIds.has(cue.action.media), 'MEDIA_REFERENCE', `Unknown media ${cue.action.media}`);
      requireCondition((cue.action.overflow ?? 'continuous') === 'continuous' && cue.action.min_rate === undefined && cue.action.max_rate === undefined, 'MEDIA_OVERFLOW', `Cue ${cue.id}: beat-synced overflow policies require a scene play action`);
    }
    if (cue.action.type === 'camera') {
      validateCameraAction(`Cue ${cue.id}`, cueScene, cue.action);
    }
    if (cueScene && mediaScenes.has(cueScene)) {
      requireCondition(cue.action.type !== 'slide' && cue.action.type !== 'reveal', 'MEDIA_SCENE_ACTION', `Cue ${cue.id}: standalone media scene ${cueScene} does not support ${cue.action.type} actions`);
      if (cue.action.type === 'play') {
        requireCondition(cue.action.media === mediaScenes.get(cueScene), 'MEDIA_SCENE_ACTION', `Cue ${cue.id}: play action must reference standalone scene media ${mediaScenes.get(cueScene)}`);
      }
    }
    if (cueScene && cardScenes.has(cueScene)) {
      requireCondition(cue.action.type !== 'slide' && cue.action.type !== 'reveal' && cue.action.type !== 'play', 'CARD_SCENE_ACTION', `Cue ${cue.id}: card scene ${cueScene} does not support ${cue.action.type} actions`);
    }
    if (cueScene && diagramScenes.has(cueScene)) {
      requireCondition(cue.action.type !== 'slide' && cue.action.type !== 'reveal' && cue.action.type !== 'play', 'DIAGRAM_SCENE_ACTION', `Cue ${cue.id}: diagram scene ${cueScene} does not support ${cue.action.type} actions`);
    }
  }
  for (const annotation of data.annotations) {
    const context = { annotation: annotation.id, target: annotation.target };
    requireCondition(data.scenes.some(scene => scene.id === annotation.scene), 'ANNOTATION_SCENE', `Annotation ${annotation.id}: unknown scene ${annotation.scene}`, 2, context);
    if (mediaScenes.has(annotation.scene) || cardScenes.has(annotation.scene)) {
      requireCondition(!annotationHasDeckTarget(annotation), 'ANNOTATION_TARGET', `Annotation ${annotation.id}: scene ${annotation.scene} supports only normalized region, point, path, and connector targets`, 2, context);
    }
    if ('at' in annotation && annotation.at !== undefined) {
      if (typeof annotation.at !== 'number') {
        if ('media' in annotation.at) {
          const targetPlay = resolveMediaCueTarget(`Annotation ${annotation.id}`, annotation.at, context);
          requireCondition(targetPlay.scene === annotation.scene, 'ANNOTATION_SCENE', `Annotation ${annotation.id}: media cue targets play ${targetPlay.id} in scene ${targetPlay.scene}, not ${annotation.scene}`, 2, context);
        } else {
          requireCondition(segments.has(annotation.at.segment), 'CUE_REFERENCE', `Annotation ${annotation.id}: unknown narration ${annotation.at.segment}`, 2, context);
        }
      }
    } else {
      const follow = annotation.follow;
      requireCondition(segments.has(follow.segment), 'CUE_REFERENCE', `Annotation ${annotation.id}: unknown narration ${follow.segment}`, 2, context);
      requireCondition(follow.phrase === undefined || follow.phrase.trim().length > 0, 'CUE_PHRASE_MISSING', `Annotation ${annotation.id}: follow phrase cannot be empty or whitespace`, 2, context);
      requireCondition(follow.occurrence === undefined || follow.phrase !== undefined, 'ANNOTATION_FOLLOW', `Annotation ${annotation.id}: follow occurrence requires an explicit phrase`, 2, context);
      const mode = follow.mode ?? 'words';
      if (mode === 'words') {
        requireCondition(annotation.target.type === 'text', 'ANNOTATION_FOLLOW', `Annotation ${annotation.id}: word-following mode requires a text target`, 2, context);
      } else {
        requireCondition(follow.tokens === undefined, 'ANNOTATION_FOLLOW', `Annotation ${annotation.id}: follow tokens require mode: words`, 2, context);
      }
      for (const token of follow.tokens ?? []) {
        requireCondition(token.text.trim().length > 0 && token.phrase.trim().length > 0, 'ANNOTATION_FOLLOW', `Annotation ${annotation.id}: follow token text and phrase cannot be whitespace`, 2, context);
      }
    }
    if (annotation.target.type === 'text') {
      requireCondition(annotation.target.text.trim().length > 0, 'ANNOTATION_TARGET', `Annotation ${annotation.id}: text target cannot be empty or whitespace`, 2, context);
    }
    if (annotation.target.type === 'region') {
      const { x, y, width, height } = annotation.target;
      requireCondition(x + width <= 1 && y + height <= 1, 'ANNOTATION_BOUNDS', `Annotation ${annotation.id}: region exceeds normalized slide bounds`, 2, context);
      if (annotation.effect === 'underline') {
        const top = y + height + (annotation.appearance.offset ?? 0);
        requireCondition(top < 1 && top + annotation.appearance.width > 0, 'ANNOTATION_BOUNDS', `Annotation ${annotation.id}: underline offset places stroke outside normalized slide bounds`, 2, context);
      }
    }
    if (annotation.effect === 'laser') {
      let totalDwell = 0;
      for (const point of annotation.target.points) {
        totalDwell += point.dwell_ms ?? 0;
        if ('target' in point) {
          if (point.target.type === 'text') {
            requireCondition(point.target.text.trim().length > 0, 'ANNOTATION_TARGET', `Annotation ${annotation.id}: laser waypoint text target cannot be empty or whitespace`, 2, context);
          }
          if (point.target.type === 'region') {
            const { x, y, width, height } = point.target;
            requireCondition(x + width <= 1 && y + height <= 1, 'ANNOTATION_BOUNDS', `Annotation ${annotation.id}: laser waypoint region exceeds normalized slide bounds`, 2, context);
          }
        }
      }
      if ('duration_ms' in annotation && annotation.duration_ms !== undefined) {
        const validDwell = annotation.target.points.length >= 2
          ? totalDwell < annotation.duration_ms
          : totalDwell <= annotation.duration_ms;
        requireCondition(validDwell, 'ANNOTATION_MOTION', `Annotation ${annotation.id}: laser waypoint dwell (${totalDwell} ms) leaves no traversal time within duration (${annotation.duration_ms} ms)`, 2, context);
      }
    }
    if (annotation.effect === 'stamp') {
      const text = annotation.appearance.text;
      if (text !== undefined) {
        requireCondition(text.trim().length > 0, 'STAMP_CONTENT', `Annotation ${annotation.id}: stamp text cannot be empty or whitespace`, 2, context);
        const font = annotation.appearance.font ?? 'sans';
        const badChar = unsupportedStampGlyph(text, font);
        requireCondition(
          badChar === undefined,
          'STAMP_GLYPH',
          `Annotation ${annotation.id}: character ${JSON.stringify(badChar)} is not supported by the bundled ${font} stamp font; use characters covered by the bundled font or appearance.symbol (check, cross, warning, star, info, arrow-right)`,
          2,
          context,
        );
      }
    }
    if (annotation.effect === 'arrow') {
      for (const [role, endpoint] of [['from', annotation.target.from], ['to', annotation.target.to]] as const) {
        if ('target' in endpoint) {
          if (endpoint.target.type === 'text') {
            requireCondition(endpoint.target.text.trim().length > 0, 'ANNOTATION_TARGET', `Annotation ${annotation.id}: arrow ${role} text target cannot be empty or whitespace`, 2, context);
          }
          if (endpoint.target.type === 'region') {
            const { x, y, width, height } = endpoint.target;
            requireCondition(x + width <= 1 && y + height <= 1, 'ANNOTATION_BOUNDS', `Annotation ${annotation.id}: arrow ${role} region exceeds normalized slide bounds`, 2, context);
          }
        }
      }
      if (!('target' in annotation.target.from) && !('target' in annotation.target.to)) {
        requireCondition(
          annotation.target.from.x !== annotation.target.to.x || annotation.target.from.y !== annotation.target.to.y,
          'ANNOTATION_GEOMETRY',
          `Annotation ${annotation.id}: arrow endpoints are coincident`,
          2,
          context,
        );
      }
    }
    if ((annotation.effect === 'underline' || annotation.effect === 'spotlight' || annotation.effect === 'laser' || annotation.effect === 'stamp' || annotation.effect === 'arrow') && annotation.motion && 'duration_ms' in annotation && annotation.duration_ms !== undefined) {
      const inMs = annotation.motion.in_ms ?? 0;
      const outMs = annotation.motion.out_ms ?? 0;
      requireCondition(inMs + outMs <= annotation.duration_ms, 'ANNOTATION_MOTION', `Annotation ${annotation.id}: ${annotation.motion.type} motion exceeds annotation duration`, 2, context);
    }
  }
  const scenes = new Set(data.scenes.map(scene => scene.id));
  const brandingFont: BrandingFont = data.branding?.font ?? 'sans';
  if (data.branding) {
    if (data.branding.logo !== undefined) {
      requireCondition(!isAbsolute(data.branding.logo) && /^(\.png|\.svg)$/i.test(extname(data.branding.logo)), 'BRANDING_ASSET', 'Branding logo: supply a storyboard-relative PNG or SVG path');
      data.branding.logo = resolve(dirname(file), data.branding.logo);
    }
    if (data.branding.position !== undefined) {
      requireCondition((data.branding.mode ?? 'corner') === 'corner', 'BRANDING_OPTION', 'Branding position is only valid when mode is corner');
    }
    if (data.branding.title !== undefined) validateTextGlyphs('Branding', 'title', data.branding.title, brandingFont);
    if (data.branding.subtitle !== undefined) validateTextGlyphs('Branding', 'subtitle', data.branding.subtitle, brandingFont);
    for (const hidden of data.branding.hide_in_scenes ?? []) {
      requireCondition(scenes.has(hidden), 'BRANDING_SCENE', `Branding hide_in_scenes: unknown scene ${hidden}`);
    }
  }
  for (const scene of data.scenes) {
    const effectiveFont: BrandingFont = (scene.branding && typeof scene.branding === 'object' && scene.branding.font)
      ? scene.branding.font
      : brandingFont;
    if (scene.title !== undefined) {
      validateTextGlyphs(`Scene ${scene.id}`, 'title', scene.title, effectiveFont);
    }
    if (scene.branding && typeof scene.branding === 'object') {
      const effectiveMode = scene.branding.mode ?? data.branding?.mode ?? 'corner';
      if (scene.branding.position !== undefined) {
        requireCondition(effectiveMode === 'corner', 'BRANDING_OPTION', `Scene ${scene.id} branding: position is only valid when mode is corner`);
      }
      if (scene.branding.title !== undefined) validateTextGlyphs(`Scene ${scene.id} branding`, 'title', scene.branding.title, effectiveFont);
      if (scene.branding.subtitle !== undefined) validateTextGlyphs(`Scene ${scene.id} branding`, 'subtitle', scene.branding.subtitle, effectiveFont);
    }
  }
  for (const overlay of data.overlays ?? []) {
    const { x, y, width, height } = overlay.box;
    requireCondition(x + width <= 1 && y + height <= 1, 'OVERLAY_BOUNDS', `Overlay ${overlay.id}: box exceeds the output frame`);
    requireCondition(!isAbsolute(overlay.src) && /^(\.png|\.svg)$/i.test(extname(overlay.src)), 'OVERLAY_ASSET', `Overlay ${overlay.id}: supply a storyboard-relative PNG or SVG path`);
    overlay.src = resolve(dirname(file), overlay.src);
    for (const scene of [overlay.scene, ...(overlay.hide_in_scenes ?? [])]) {
      requireCondition(scene === undefined || scenes.has(scene), 'OVERLAY_SCENE', `Overlay ${overlay.id}: unknown scene ${scene}`);
    }
    requireCondition(!overlay.scene || !overlay.hide_in_scenes, 'OVERLAY_SCENE', `Overlay ${overlay.id}: only video-wide overlays can hide in scenes`);
    for (const { start, end } of overlay.visible ?? []) {
      for (const boundary of [start, end] as (number | PhraseCue | MediaCue)[]) {
        if (typeof boundary === 'number') continue;
        if ('media' in boundary) {
          const targetPlay = resolveMediaCueTarget(`Overlay ${overlay.id}`, boundary);
          requireCondition(!overlay.scene || targetPlay.scene === overlay.scene,
            'OVERLAY_SCENE', `Overlay ${overlay.id}: media boundaries must refer to media in scene ${overlay.scene}`);
        } else {
          requireCondition(segments.has(boundary.segment), 'CUE_REFERENCE', `Overlay ${overlay.id}: unknown narration segment`);
          requireCondition(!overlay.scene || segmentScene.get(boundary.segment) === overlay.scene,
            'OVERLAY_SCENE', `Overlay ${overlay.id}: phrase boundaries must refer to narration in scene ${overlay.scene}`);
        }
      }
    }
  }
  return data;
}
export function declaredFlowEnvVars(story: Storyboard): string[] {
  const names = new Set<string>();
  for (const flow of story.flows ?? []) {
    if ('src' in flow) continue;
    const ops = [
      ...(flow.setup ?? []),
      ...flow.beats.flatMap(beat => [...(beat.ops ?? []), ...(beat.steps ?? []).flatMap(step => step.ops)]),
    ];
    for (const op of ops) {
      if ((op.op === 'fill' || op.op === 'type') && op.env) names.add(op.env.trim());
    }
  }
  return [...names].sort();
}
export async function fingerprint(storyboard: string, files: string[], envVars: string[] = [], env: NodeJS.ProcessEnv = process.env) {
  const inputs: Record<string, string> = {};
  for (const path of [...new Set([storyboard, ...files])].sort()) {
    try { inputs[path] = await hashFile(path); } catch { throw new ProductionError('MISSING_INPUT', `Cannot read required input ${path}`); }
  }
  const declaredEnv = [...new Set(envVars)].sort();
  if (declaredEnv.length === 0) {
    return { inputs, input_hash: digest(JSON.stringify(inputs)) };
  }
  const envHashes: Record<string, string> = {};
  for (const name of declaredEnv) {
    const value = env[name];
    envHashes[name] = digest(value === undefined ? 'unset' : `set:${value}`);
  }
  return { inputs, input_hash: digest(JSON.stringify({ inputs, env: envHashes })) };
}
