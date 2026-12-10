import { geometryRequests } from './annotation-paint.js';
import type {
  Annotation,
  AnnotationGeometry,
  CardScene,
  DiagramScene,
  FlowScene,
  MediaScene,
  Schedule,
  ScheduleScene,
  Scene,
  SlideScene,
  Storyboard,
  VideoOutput,
  VisualArtifact,
} from './contracts.js';

export type DeckSceneWindow = {
  id: string;
  slide: string;
  full_start_ms: number;
  full_end_ms: number;
  deck_start_ms: number;
  deck_end_ms: number;
};

export type DeckProjection = {
  storyboard: Storyboard;
  schedule: Schedule;
  windows: DeckSceneWindow[];
};

export function isMediaScene(scene: Scene): scene is MediaScene {
  return 'media' in scene && scene.media !== undefined;
}

export function isSlideScene(scene: Scene): scene is SlideScene {
  return 'slide' in scene && scene.slide !== undefined;
}

export function isFlowScene(scene: Scene): scene is FlowScene {
  return 'flow' in scene && scene.flow !== undefined;
}

export function isCardScene(scene: Scene): scene is CardScene {
  return 'card' in scene && scene.card !== undefined;
}

export function isDiagramScene(scene: Scene): scene is DiagramScene {
  return 'diagram' in scene && scene.diagram !== undefined;
}

export function hasStandaloneMedia(story: Storyboard): boolean {
  return story.scenes.some(isMediaScene);
}

export function hasSlideScenes(story: Storyboard): boolean {
  return story.scenes.some(isSlideScene);
}

export function hasFlowScenes(story: Storyboard): boolean {
  return story.scenes.some(isFlowScene);
}

export function hasCardScenes(story: Storyboard): boolean {
  return story.scenes.some(isCardScene);
}

export function hasDiagramScenes(story: Storyboard): boolean {
  return story.scenes.some(isDiagramScene);
}

export function hasStandaloneMediaSchedule(schedule: Schedule): boolean {
  return Boolean(schedule.scenes?.some(scene => scene.kind === 'media'));
}

export function hasFlowScenesSchedule(schedule: Schedule): boolean {
  return Boolean(schedule.scenes?.some(scene => scene.kind === 'flow'));
}

export function hasCardScenesSchedule(schedule: Schedule): boolean {
  return Boolean(schedule.scenes?.some(scene => scene.kind === 'card'));
}

export function hasDiagramScenesSchedule(schedule: Schedule): boolean {
  return Boolean(schedule.scenes?.some(scene => scene.kind === 'diagram'));
}

export function needsSplicedAssembly(schedule: Schedule): boolean {
  return hasStandaloneMediaSchedule(schedule)
    || hasFlowScenesSchedule(schedule)
    || hasCardScenesSchedule(schedule)
    || hasDiagramScenesSchedule(schedule);
}

export function flowIdsInStoryboard(story: Storyboard): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const scene of story.scenes) {
    if (isFlowScene(scene) && !seen.has(scene.flow)) {
      seen.add(scene.flow);
      ordered.push(scene.flow);
    }
  }
  return ordered;
}

export function hasSlideScenesSchedule(schedule: Schedule): boolean {
  if (!schedule.scenes?.length) return true;
  return schedule.scenes.some(scene => scene.kind === 'slide');
}

export function cueOwners(story: Storyboard): Map<string, string> {
  const segmentScene = new Map<string, string>();
  const scenePlayScene = new Map<string, string>();
  const scenePlaysByMedia = new Map<string, string[]>();
  for (const scene of story.scenes) {
    for (const action of scene.actions) {
      if (action.type === 'speak') segmentScene.set(action.segment, scene.id);
      if (action.type === 'play') {
        scenePlayScene.set(action.id, scene.id);
        scenePlaysByMedia.set(action.media, [...(scenePlaysByMedia.get(action.media) ?? []), action.id]);
      }
    }
  }
  for (const cue of story.cues) {
    if ('media' in cue.at && cue.action.type === 'speak') {
      const playId = cue.at.play ?? scenePlaysByMedia.get(cue.at.media)?.[0];
      const sceneId = playId ? scenePlayScene.get(playId) : undefined;
      if (sceneId) segmentScene.set(cue.action.segment, sceneId);
    }
  }
  const owners = new Map<string, string>();
  for (const cue of story.cues) {
    let sceneId: string | undefined;
    if ('media' in cue.at) {
      const playId = cue.at.play ?? scenePlaysByMedia.get(cue.at.media)?.[0];
      sceneId = playId ? scenePlayScene.get(playId) : undefined;
    } else {
      sceneId = segmentScene.get(cue.at.segment);
    }
    if (sceneId) owners.set(cue.id, sceneId);
  }
  return owners;
}

export function slideSceneCues(story: Storyboard): Storyboard['cues'] {
  const slideSceneIds = new Set(story.scenes.filter(isSlideScene).map(scene => scene.id));
  const owners = cueOwners(story);
  return story.cues.filter(cue => {
    const sceneId = owners.get(cue.id);
    return sceneId !== undefined && slideSceneIds.has(sceneId);
  });
}

export function deckMediaIds(story: Storyboard): Set<string> {
  const ids = new Set<string>();
  for (const scene of story.scenes) {
    if (!isSlideScene(scene)) continue;
    for (const action of scene.actions) {
      if (action.type === 'play') ids.add(action.media);
    }
  }
  for (const cue of slideSceneCues(story)) {
    if (cue.action.type === 'play') ids.add(cue.action.media);
  }
  return ids;
}

export function annotationHasDeckTarget(annotation: Annotation): boolean {
  const targets = annotation.target.type === 'path'
    ? annotation.target.points.flatMap(point => 'target' in point ? [point.target] : [])
    : annotation.target.type === 'connector'
      ? [annotation.target.from, annotation.target.to].flatMap(ep => 'target' in ep ? [ep.target] : [])
      : [annotation.target];
  return targets.some(target => target.type === 'element' || target.type === 'role' || target.type === 'shape' || target.type === 'text');
}

export function projectDeckSchedule(story: Storyboard, schedule: Schedule): DeckProjection | undefined {
  const scenes = schedule.scenes ?? [];
  const slideScenes = scenes.filter((scene): scene is Extract<ScheduleScene, { kind: 'slide' }> => scene.kind === 'slide');
  if (!slideScenes.length) return undefined;
  let deckCursor = 0;
  const windows: DeckSceneWindow[] = [];
  const byScene = new Map<string, DeckSceneWindow>();
  for (const scene of slideScenes) {
    const duration = scene.end_ms - scene.start_ms;
    const window: DeckSceneWindow = {
      id: scene.id,
      slide: scene.slide,
      full_start_ms: scene.start_ms,
      full_end_ms: scene.end_ms,
      deck_start_ms: deckCursor,
      deck_end_ms: deckCursor + duration,
    };
    windows.push(window);
    byScene.set(scene.id, window);
    deckCursor += duration;
  }
  const mapTime = (sceneId: string, fullMs: number) => {
    const win = byScene.get(sceneId)!;
    return win.deck_start_ms + (fullMs - win.full_start_ms);
  };
  const deckActions = schedule.actions
    .filter(item => byScene.has(item.scene))
    .map(item => ({
      ...item,
      start_ms: mapTime(item.scene, item.start_ms),
      end_ms: mapTime(item.scene, item.end_ms),
    }));
  const deckAnnotations = schedule.annotations
    .filter(ann => byScene.has(ann.scene))
    .map(ann => ({
      ...ann,
      start_ms: mapTime(ann.scene, ann.start_ms),
      end_ms: mapTime(ann.scene, ann.end_ms),
    }));
  const deckCamera = (schedule.camera ?? [])
    .filter(cam => byScene.has(cam.scene))
    .map(cam => ({
      ...cam,
      start_ms: mapTime(cam.scene, cam.start_ms),
      end_ms: mapTime(cam.scene, cam.end_ms),
    }));
  const usedMedia = deckMediaIds(story);
  for (const item of deckActions) {
    if (item.action.type === 'play') usedMedia.add(item.action.media);
  }
  const deckSchedule: Schedule = {
    version: 1,
    duration_ms: deckCursor,
    scenes: windows.map(win => ({ id: win.id, kind: 'slide', slide: win.slide, start_ms: win.deck_start_ms, end_ms: win.deck_end_ms })),
    actions: deckActions,
    media: schedule.media.filter(item => usedMedia.has(item.id)),
    annotations: deckAnnotations,
    ...(deckCamera.length ? { camera: deckCamera } : {}),
  };
  const slideSceneIds = new Set(windows.map(win => win.id));
  const deckStoryboard: Storyboard = {
    ...story,
    media: story.media.filter(item => usedMedia.has(item.id)),
    scenes: story.scenes.filter(isSlideScene),
    annotations: story.annotations.filter(ann => slideSceneIds.has(ann.scene)),
  };
  return { storyboard: deckStoryboard, schedule: deckSchedule, windows };
}

export function projectFlowStoryboard(story: Storyboard, flowId: string): Storyboard | undefined {
  const flowEntry = story.flows?.find(f => f.id === flowId);
  if (!flowEntry) return undefined;
  const matching = story.scenes.filter((scene): scene is FlowScene => isFlowScene(scene) && scene.flow === flowId);
  if (!matching.length) return undefined;
  const sceneIds = new Set(matching.map(scene => scene.id));
  const owners = cueOwners(story);
  return {
    ...story,
    ...('src' in flowEntry ? { deck: flowEntry.src } : { deck: undefined }),
    media: [],
    scenes: matching.map(({ flow: _flow, beat, ...rest }) => ({ ...rest, slide: beat })),
    cues: story.cues.filter(cue => {
      const owner = owners.get(cue.id);
      return owner !== undefined && sceneIds.has(owner);
    }),
    annotations: story.annotations.filter(ann => sceneIds.has(ann.scene)),
  };
}

export function projectFlowSchedule(story: Storyboard, schedule: Schedule, flowId: string): DeckProjection | undefined {
  const flowStoryboard = projectFlowStoryboard(story, flowId);
  if (!flowStoryboard) return undefined;
  const flowScenes = (schedule.scenes ?? []).filter(
    (scene): scene is Extract<ScheduleScene, { kind: 'flow' }> => scene.kind === 'flow' && scene.flow === flowId,
  );
  if (!flowScenes.length) return undefined;
  let flowCursor = 0;
  const windows: DeckSceneWindow[] = [];
  const byScene = new Map<string, DeckSceneWindow>();
  for (const scene of flowScenes) {
    const duration = scene.end_ms - scene.start_ms;
    const win: DeckSceneWindow = {
      id: scene.id,
      slide: scene.beat,
      full_start_ms: scene.start_ms,
      full_end_ms: scene.end_ms,
      deck_start_ms: flowCursor,
      deck_end_ms: flowCursor + duration,
    };
    windows.push(win);
    byScene.set(scene.id, win);
    flowCursor += duration;
  }
  const mapTime = (sceneId: string, fullMs: number) => {
    const win = byScene.get(sceneId)!;
    return win.deck_start_ms + (fullMs - win.full_start_ms);
  };
  const flowSchedule: Schedule = {
    version: 1,
    duration_ms: flowCursor,
    scenes: windows.map(win => ({ id: win.id, kind: 'slide', slide: win.slide, start_ms: win.deck_start_ms, end_ms: win.deck_end_ms })),
    actions: schedule.actions
      .filter(item => byScene.has(item.scene))
      .map(item => ({ ...item, start_ms: mapTime(item.scene, item.start_ms), end_ms: mapTime(item.scene, item.end_ms) })),
    media: [],
    annotations: schedule.annotations
      .filter(ann => byScene.has(ann.scene))
      .map(ann => ({ ...ann, start_ms: mapTime(ann.scene, ann.start_ms), end_ms: mapTime(ann.scene, ann.end_ms) })),
    ...(schedule.camera?.some(cam => byScene.has(cam.scene))
      ? {
          camera: schedule.camera
            .filter(cam => byScene.has(cam.scene))
            .map(cam => ({ ...cam, start_ms: mapTime(cam.scene, cam.start_ms), end_ms: mapTime(cam.scene, cam.end_ms) })),
        }
      : {}),
  };
  return { storyboard: flowStoryboard, schedule: flowSchedule, windows };
}

export function remapDeckVisualToFull(visual: VisualArtifact, windows: DeckSceneWindow[]): VisualArtifact {
  if (!visual.annotation_geometry?.length) return visual;
  const byScene = new Map(windows.map(win => [win.id, win]));
  const eps = 1e-6;
  const remapped: AnnotationGeometry[] = visual.annotation_geometry.map(entry => {
    const win = byScene.get(entry.scene);
    if (!win) return entry;
    const delta = win.full_start_ms - win.deck_start_ms;
    return {
      ...entry,
      start_ms: Math.max(0, entry.start_ms + delta - eps),
      end_ms: entry.end_ms + delta + eps,
      observed_start_ms: entry.observed_start_ms + delta,
      observed_end_ms: entry.observed_end_ms + delta + eps,
    };
  });
  return { ...visual, annotation_geometry: remapped };
}

export function standaloneAnnotationGeometry(schedule: Schedule, video: VideoOutput): AnnotationGeometry[] {
  const standaloneSceneIds = new Set((schedule.scenes ?? []).filter(scene => scene.kind === 'media' || scene.kind === 'card').map(scene => scene.id));
  if (!standaloneSceneIds.size) return [];
  const standaloneSchedule: Schedule = {
    ...schedule,
    annotations: schedule.annotations.filter(ann => standaloneSceneIds.has(ann.scene)),
    camera: (schedule.camera ?? []).filter(cam => standaloneSceneIds.has(cam.scene)),
  };
  if (!standaloneSchedule.annotations.length && !(standaloneSchedule.camera?.length)) return [];
  const fullRect = { x: 0, y: 0, width: video.width, height: video.height };
  return geometryRequests(standaloneSchedule).map(request => ({
    key: request.key,
    target: request.target,
    scene: request.scene,
    slide: request.slide,
    visit: request.visit,
    click: request.click,
    start_ms: request.start_ms,
    end_ms: request.end_ms,
    observed_start_ms: request.start_ms,
    observed_end_ms: request.end_ms,
    viewport: { width: video.width, height: video.height },
    content: fullRect,
    fragments: request.target.type === 'region'
      ? [{ x: request.target.x, y: request.target.y, width: request.target.width, height: request.target.height }]
      : [],
    samples: 2,
  }));
}
