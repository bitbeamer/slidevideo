import type {
  Alignment,
  Annotation,
  MediaCue,
  OverlayBoundary,
  PhraseAlign,
  PhraseCue,
  PlayAction,
  ResolvedAnnotation,
  ResolvedAnnotationTarget,
  ResolvedBranding,
  ResolvedBrandingScene,
  ResolvedCamera,
  ResolvedConnectorTarget,
  ResolvedLaserPathTarget,
  ResolvedOverlay,
  ResolvedStampTarget,
  Schedule,
  ScheduleScene,
  ScheduledAction,
  SpeechManifest,
  Storyboard,
  TtsAdapter,
} from './contracts.js';
import {
  DEFAULT_BRANDING_ACCENT,
  DEFAULT_BRANDING_BACKGROUND,
  DEFAULT_BRANDING_FONT,
  DEFAULT_BRANDING_FRAME_PADDING,
  DEFAULT_BRANDING_FRAME_RADIUS,
  DEFAULT_BRANDING_MODE,
  DEFAULT_BRANDING_OPACITY,
  DEFAULT_BRANDING_POSITION,
  contrastTextColor,
} from './branding-paint.js';
import { isCardScene, isDiagramScene, isFlowScene, isMediaScene } from './standalone-media.js';
import { requireCondition } from './errors.js';
import { probe } from './media.js';
import { checkSpeech, previewSpeech, type SpeechTiming, type VerifiedSpeech, type VerifiedSpeechAudio } from './speech.js';
export type TimingOptions = {
  deckTransitions?: ReadonlyMap<string, number>;
  flowTransitions?: ReadonlyMap<string, ReadonlyMap<string, number>>;
};
export async function resolveTiming(story: Storyboard, speech: SpeechManifest, verified?: VerifiedSpeech, options?: TimingOptions): Promise<Schedule> {
  for (const asset of speech.assets) await checkSpeech(asset, verified);
  return resolveSchedule(story, speech.assets, options);
}
function approximateAlignment(text: string, durationMs: number): Alignment | null {
  if (text.length === 0) return null;
  const units = Array.from({ length: text.length }, (_, index) => ({
    text: text[index],
    start: index,
    end: index + 1,
    start_ms: (index / text.length) * durationMs,
    end_ms: ((index + 1) / text.length) * durationMs,
  }));
  return { form: 'original', granularity: 'character', text, units };
}
export async function resolvePreviewTiming(story: Storyboard, adapters: ReadonlyMap<string, TtsAdapter>, cache?: string, options?: TimingOptions): Promise<{ schedule: Schedule; approximate: string[]; approximateCues: string[]; audio: Map<string, VerifiedSpeechAudio>; speech: SpeechTiming[] }> {
  const assets: SpeechTiming[] = [];
  const approximate: string[] = [];
  const audio = new Map<string, VerifiedSpeechAudio>();
  for (const segment of story.narration) {
    const retained = await previewSpeech(segment, story, adapters, cache);
    if (retained) {
      if (!retained.timing.alignment?.units.length && (segment.audio || retained.timing.alignment_warning)) {
        approximate.push(segment.id);
        retained.timing.alignment = approximateAlignment(segment.text, retained.timing.duration_ms);
      }
      assets.push(retained.timing);
      if (retained.audio) audio.set(segment.id, retained.audio);
    } else {
      approximate.push(segment.id);
      const words = segment.text.trim().split(/\s+/).filter(Boolean).length;
      const durationMs = Math.max(1000, words * 60000 / 150);
      assets.push({
        id: segment.id,
        duration_ms: durationMs,
        transcript: { original: segment.text, normalized: segment.text },
        alignment: approximateAlignment(segment.text, durationMs),
      });
    }
  }
  const schedule = await resolveSchedule(story, assets, options);
  const approximateSet = new Set(approximate);
  const seenCues = new Set<string>();
  const approximateCues: string[] = [];
  const recordCue = (id: string) => {
    if (!seenCues.has(id)) {
      seenCues.add(id);
      approximateCues.push(id);
    }
  };
  for (const item of schedule.actions) {
    if (item.cue_span && approximateSet.has(item.cue_span.segment)) recordCue(item.id);
  }
  for (const annotation of schedule.annotations) {
    if (annotation.cue_span && approximateSet.has(annotation.cue_span.segment)) recordCue(annotation.source_id ?? annotation.id);
  }
  for (const overlay of story.overlays ?? []) {
    if (overlay.visible?.some(interval =>
      (typeof interval.start !== 'number' && !('media' in interval.start) && approximateSet.has(interval.start.segment))
      || (typeof interval.end !== 'number' && !('media' in interval.end) && approximateSet.has(interval.end.segment)),
    )) {
      recordCue(overlay.id);
    }
  }
  return { schedule, approximate, approximateCues, audio, speech: assets };
}
async function resolveSchedule(story: Storyboard, speech: SpeechTiming[], options?: TimingOptions): Promise<Schedule> {
  const media = await Promise.all(story.media.map(async item => ({ ...item, ...await probe(item.src) })));
  const assets = new Map(speech.map(asset => [asset.id, asset]));
  const actions: ScheduledAction[] = [];
  const segments = new Map<string, ScheduledAction>();
  let cursor = 0;
  const sceneRanges = new Map<string, { start: number; end: number }>();
  type PlaySlice = { mediaStart: number; mediaEnd: number; timeStart: number; timeEnd: number; rate: number };
  type ResolvedPlayTimeline = { id: string; scene: string; media: string; trimStart: number; trimEnd: number; slices: PlaySlice[]; endMs: number };
  const playTimelines = new Map<string, ResolvedPlayTimeline>();
  const playByMedia = new Map<string, ResolvedPlayTimeline[]>();

  function resolvePhraseOffset(ownerLabel: string, segmentId: string, spec: { phrase: string; occurrence?: number; boundary: 'start' | 'end'; offset_ms?: number }, context: Record<string, unknown>) {
    const asset = assets.get(segmentId)!;
    const alignment = asset.alignment;
    requireCondition(alignment && alignment.units.length > 0, 'CUE_ALIGNMENT_REQUIRED', asset.alignment_warning ?? `${ownerLabel} requires alignment for ${segmentId}. Install local alignment or use timed actions.`, 2, context);
    const matches: number[] = [];
    let pos = alignment.text.indexOf(spec.phrase);
    while (pos >= 0) { matches.push(pos); pos = alignment.text.indexOf(spec.phrase, pos + 1); }
    requireCondition(matches.length > 0, 'CUE_PHRASE_MISSING', `${ownerLabel}: phrase not found in ${alignment.form} transcript`, 2, context);
    requireCondition(spec.occurrence !== undefined || matches.length === 1, 'CUE_AMBIGUOUS', `${ownerLabel}: specify occurrence for repeated phrase`, 2, context);
    const start = matches[(spec.occurrence ?? 1) - 1];
    requireCondition(start !== undefined, 'CUE_OCCURRENCE', `${ownerLabel}: occurrence does not exist`, 2, context);
    const end = start + spec.phrase.length;
    const first = alignment.units.find(unit => unit.start === start);
    const last = alignment.units.find(unit => unit.end === end);
    requireCondition(first && last, 'CUE_BOUNDARY', `${ownerLabel}: exact phrase boundaries unavailable`, 2, context);
    const offset = (spec.boundary === 'start' ? first.start_ms : last.end_ms) + (spec.offset_ms ?? 0);
    return { offset, cue_span: { segment: segmentId, start, end, form: alignment.form } };
  }

  function resolveSpeechDuration(segmentId: string) {
    const asset = assets.get(segmentId);
    requireCondition(asset, 'MISSING_SPEECH', `Generate speech before resolving ${segmentId}`);
    requireCondition(asset.transcript.original === story.narration.find(n => n.id === segmentId)?.text, 'SPEECH_MISMATCH', `Speech text changed: ${segmentId}`);
    return asset.duration_ms;
  }

  const DEFAULT_CAMERA_TRANSITION_MS = 400;

  function duration(action: ScheduledAction['action']) {
    if (action.type === 'speak') return resolveSpeechDuration(action.segment);
    if (action.type === 'camera') return action.transition_ms ?? DEFAULT_CAMERA_TRANSITION_MS;
    if (action.type === 'play') {
      const clip = media.find(item => item.id === action.media)!;
      const start = action.trim_start_ms ?? 0; const end = action.trim_end_ms ?? clip.duration_ms;
      requireCondition(start < end && end <= clip.duration_ms, 'MEDIA_TRIM', `Invalid trim for ${action.id}`);
      requireCondition(action.audio !== 'source' || clip.has_audio, 'MEDIA_AUDIO', `Source audio missing for ${action.id}`);
      return (end - start) / (action.rate ?? 1);
    }
    return action.duration_ms ?? 0;
  }

  const scenePlayIds = new Map<string, string[]>();
  for (const scene of story.scenes) {
    for (const action of scene.actions) {
      if (action.type === 'play') {
        const list = scenePlayIds.get(action.media) ?? [];
        list.push(action.id);
        scenePlayIds.set(action.media, list);
      }
    }
  }
  function mediaCuePlayId(at: MediaCue) {
    return at.play ?? scenePlayIds.get(at.media)![0];
  }

  type MediaSpeakCue = Extract<Storyboard['cues'][number], { action: { type: 'speak' } }>;
  const speakCuesByPlay = new Map<string, { cue: MediaSpeakCue; order: number }[]>();
  for (const [order, cue] of story.cues.entries()) {
    if ('media' in cue.at && cue.action.type === 'speak') {
      const speakCue: MediaSpeakCue = { id: cue.id, at: cue.at, action: cue.action, ...(cue.align ? { align: cue.align } : {}) };
      const playId = mediaCuePlayId(speakCue.at);
      const list = speakCuesByPlay.get(playId) ?? [];
      list.push({ cue: speakCue, order });
      speakCuesByPlay.set(playId, list);
    }
  }

  function resolveScenePlay(sceneId: string, action: PlayAction & { id: string }, playStart: number): number {
    const clip = media.find(item => item.id === action.media)!;
    const trimStart = action.trim_start_ms ?? 0;
    const trimEnd = action.trim_end_ms ?? clip.duration_ms;
    requireCondition(trimStart < trimEnd && trimEnd <= clip.duration_ms, 'MEDIA_TRIM', `Invalid trim for ${action.id}`);
    requireCondition(action.audio !== 'source' || clip.has_audio, 'MEDIA_AUDIO', `Source audio missing for ${action.id}`);
    const baseRate = action.rate ?? 1;
    const overflow = action.overflow ?? 'continuous';
    const minRate = action.min_rate ?? 0.75;
    const maxRate = action.max_rate ?? 1.3;
    const boundSpeaks = speakCuesByPlay.get(action.id) ?? [];
    if (!boundSpeaks.length) {
      const endMs = playStart + (trimEnd - trimStart) / baseRate;
      const slice: PlaySlice = { mediaStart: trimStart, mediaEnd: trimEnd, timeStart: playStart, timeEnd: endMs, rate: baseRate };
      actions.push({ id: action.id, scene: sceneId, start_ms: playStart, end_ms: endMs, action });
      const timeline: ResolvedPlayTimeline = { id: action.id, scene: sceneId, media: action.media, trimStart, trimEnd, slices: [slice], endMs };
      playTimelines.set(action.id, timeline);
      playByMedia.set(action.media, [...(playByMedia.get(action.media) ?? []), timeline]);
      return endMs;
    }

    type Beat = {
      cue: Extract<Storyboard['cues'][number], { action: { type: 'speak' } }>;
      order: number;
      targetMediaMs: number;
      desiredMediaStartMs: number;
      leadMs: number;
      speechDurationMs: number;
      cue_span?: { segment: string; start: number; end: number; form: string };
    };
    const beats: Beat[] = boundSpeaks.map(({ cue, order }) => {
      const speechDurationMs = resolveSpeechDuration(cue.action.segment);
      const targetMediaMs = cue.at.time_ms + (cue.at.offset_ms ?? 0);
      const context = { cue: cue.id, media: cue.at.media, play: action.id, segment: cue.action.segment };
      requireCondition(
        targetMediaMs >= trimStart && targetMediaMs <= trimEnd,
        'MEDIA_CUE_RANGE',
        `Cue ${cue.id}: target ${Math.round(targetMediaMs)} ms lies outside ${action.media} [${Math.round(trimStart)}, ${Math.round(trimEnd)}] ms`,
        2,
        context,
      );
      let leadMs = 0;
      let cue_span: Beat['cue_span'];
      if (cue.align) {
        const aligned = resolvePhraseOffset(`Cue ${cue.id}`, cue.action.segment, cue.align as PhraseAlign, context);
        leadMs = aligned.offset;
        cue_span = aligned.cue_span;
      }
      const desiredMediaStartMs = targetMediaMs - leadMs * baseRate;
      requireCondition(
        desiredMediaStartMs >= trimStart - 1e-6,
        'MEDIA_CUE_RANGE',
        `Cue ${cue.id}: aligned phrase lead (${Math.round(leadMs)} ms) starts before ${action.media} clip start`,
        2,
        context,
      );
      return {
        cue,
        order,
        targetMediaMs,
        desiredMediaStartMs: Math.max(trimStart, desiredMediaStartMs),
        leadMs,
        speechDurationMs,
        cue_span,
      };
    });
    beats.sort((a, b) => a.desiredMediaStartMs - b.desiredMediaStartMs || a.order - b.order);

    const rawSlices: PlaySlice[] = [];
    let curMedia = trimStart;
    let curTime = playStart;
    let speechFreeAt = playStart;
    let prevAlignAnchorMedia: number | undefined;

    function fitInterval(intervalStartMedia: number, intervalEndMedia: number, intervalStartTime: number, intervalEndTime: number, label: string, context: Record<string, unknown>) {
      const totalMedia = intervalEndMedia - intervalStartMedia;
      const totalTime = intervalEndTime - intervalStartTime;
      requireCondition(totalMedia > 1e-6 && totalTime > 1e-6, 'MEDIA_BEAT_RATE', `${label}: cannot fit zero-length video interval to speech overrun`, 2, context);
      if (prevAlignAnchorMedia !== undefined && prevAlignAnchorMedia > intervalStartMedia + 1e-6) {
        const remMedia = intervalEndMedia - prevAlignAnchorMedia;
        const anchorTime = intervalStartTime + (prevAlignAnchorMedia - intervalStartMedia) / baseRate;
        const remTime = intervalEndTime - anchorTime;
        requireCondition(
          remMedia > 1e-6 && remTime > 1e-6,
          'MEDIA_BEAT_RATE',
          `${label}: cannot fit speech overrun without shifting aligned phrase at ${Math.round(prevAlignAnchorMedia)} ms`,
          2,
          context,
        );
        const fitted = remMedia / remTime;
        requireCondition(
          fitted >= minRate - 1e-6 && fitted <= maxRate + 1e-6,
          'MEDIA_BEAT_RATE',
          `${label}: required post-anchor playback rate ${fitted.toFixed(3)} is outside [${minRate}, ${maxRate}]`,
          2,
          context,
        );
        rawSlices.push({ mediaStart: intervalStartMedia, mediaEnd: prevAlignAnchorMedia, timeStart: intervalStartTime, timeEnd: anchorTime, rate: baseRate });
        rawSlices.push({ mediaStart: prevAlignAnchorMedia, mediaEnd: intervalEndMedia, timeStart: anchorTime, timeEnd: intervalEndTime, rate: Math.min(maxRate, Math.max(minRate, fitted)) });
        return;
      }
      const fittedRate = totalMedia / totalTime;
      requireCondition(
        fittedRate >= minRate - 1e-6 && fittedRate <= maxRate + 1e-6,
        'MEDIA_BEAT_RATE',
        `${label}: required playback rate ${fittedRate.toFixed(3)} is outside [${minRate}, ${maxRate}]`,
        2,
        context,
      );
      rawSlices.push({ mediaStart: intervalStartMedia, mediaEnd: intervalEndMedia, timeStart: intervalStartTime, timeEnd: intervalEndTime, rate: Math.min(maxRate, Math.max(minRate, fittedRate)) });
    }

    for (const beat of beats) {
      const mediaDelta = beat.desiredMediaStartMs - curMedia;
      const naturalArrival = curTime + mediaDelta / baseRate;
      const overrun = speechFreeAt - naturalArrival;
      const context = { cue: beat.cue.id, media: action.media, play: action.id, segment: beat.cue.action.segment, overrun_ms: Math.round(Math.max(0, overrun)) };
      if (overrun <= 1e-6) {
        if (mediaDelta > 1e-6) {
          rawSlices.push({ mediaStart: curMedia, mediaEnd: beat.desiredMediaStartMs, timeStart: curTime, timeEnd: naturalArrival, rate: baseRate });
        }
        curMedia = beat.desiredMediaStartMs;
        curTime = naturalArrival;
      } else if (overflow === 'continuous') {
        requireCondition(false, 'MEDIA_BEAT_OVERRUN', `Cue ${beat.cue.id}: previous narration overruns ${action.media} at ${Math.round(beat.targetMediaMs)} ms by ${Math.round(overrun)} ms`, 2, context);
      } else if (overflow === 'freeze') {
        if (mediaDelta > 1e-6) {
          rawSlices.push({ mediaStart: curMedia, mediaEnd: beat.desiredMediaStartMs, timeStart: curTime, timeEnd: naturalArrival, rate: baseRate });
        }
        curMedia = beat.desiredMediaStartMs;
        curTime = speechFreeAt;
      } else {
        fitInterval(curMedia, beat.desiredMediaStartMs, curTime, speechFreeAt, `Cue ${beat.cue.id}`, context);
        curMedia = beat.desiredMediaStartMs;
        curTime = speechFreeAt;
      }
      const speakItem: ScheduledAction = {
        id: beat.cue.id,
        scene: sceneId,
        start_ms: curTime,
        end_ms: curTime + beat.speechDurationMs,
        action: { ...beat.cue.action, id: beat.cue.id },
        ...(beat.cue_span ? { cue_span: beat.cue_span } : {}),
      };
      actions.push(speakItem);
      segments.set(beat.cue.action.segment, speakItem);
      speechFreeAt = speakItem.end_ms;
      prevAlignAnchorMedia = beat.leadMs > 0 ? beat.targetMediaMs : undefined;
    }

    const remMedia = trimEnd - curMedia;
    const naturalEnd = curTime + remMedia / baseRate;
    const tailOverrun = speechFreeAt - naturalEnd;
    let endMs = naturalEnd;
    if (tailOverrun <= 1e-6) {
      if (remMedia > 1e-6) {
        rawSlices.push({ mediaStart: curMedia, mediaEnd: trimEnd, timeStart: curTime, timeEnd: naturalEnd, rate: baseRate });
      }
      endMs = naturalEnd;
    } else if (overflow === 'continuous') {
      requireCondition(
        false,
        'MEDIA_BEAT_OVERRUN',
        `Play ${action.id}: narration overruns ${action.media} clip end (${Math.round(trimEnd)} ms) by ${Math.round(tailOverrun)} ms`,
        2,
        { play: action.id, media: action.media, overrun_ms: Math.round(tailOverrun) },
      );
    } else if (overflow === 'freeze') {
      if (remMedia > 1e-6) {
        rawSlices.push({ mediaStart: curMedia, mediaEnd: trimEnd, timeStart: curTime, timeEnd: naturalEnd, rate: baseRate });
      }
      endMs = speechFreeAt;
    } else {
      fitInterval(curMedia, trimEnd, curTime, speechFreeAt, `Play ${action.id}`, { play: action.id, media: action.media, overrun_ms: Math.round(tailOverrun) });
      endMs = speechFreeAt;
    }

    const merged: PlaySlice[] = [];
    for (const slice of rawSlices) {
      const prev = merged.at(-1);
      if (
        prev
        && Math.abs(prev.timeEnd - slice.timeStart) < 1e-6
        && Math.abs(prev.mediaEnd - slice.mediaStart) < 1e-6
        && Math.abs(prev.rate - slice.rate) < 1e-6
      ) {
        prev.mediaEnd = slice.mediaEnd;
        prev.timeEnd = slice.timeEnd;
      } else {
        merged.push({ ...slice });
      }
    }

    merged.forEach((slice, index) => {
      const sliceId = merged.length === 1 ? action.id : `${action.id}:slice-${index + 1}`;
      actions.push({
        id: sliceId,
        scene: sceneId,
        start_ms: slice.timeStart,
        end_ms: slice.timeEnd,
        action: {
          id: sliceId,
          type: 'play',
          media: action.media,
          audio: action.audio,
          volume: action.volume,
          trim_start_ms: slice.mediaStart,
          trim_end_ms: slice.mediaEnd,
          rate: slice.rate,
        },
      });
    });

    const timeline: ResolvedPlayTimeline = { id: action.id, scene: sceneId, media: action.media, trimStart, trimEnd, slices: merged, endMs };
    playTimelines.set(action.id, timeline);
    playByMedia.set(action.media, [...(playByMedia.get(action.media) ?? []), timeline]);
    return endMs;
  }

  function resolveMediaCueTime(ownerLabel: string, at: MediaCue, context: Record<string, unknown>) {
    const playId = mediaCuePlayId(at);
    const timeline = playTimelines.get(playId)!;
    const targetMediaMs = at.time_ms + (at.offset_ms ?? 0);
    requireCondition(
      targetMediaMs >= timeline.trimStart - 1e-6 && targetMediaMs <= timeline.trimEnd + 1e-6,
      'MEDIA_CUE_RANGE',
      `${ownerLabel}: target ${Math.round(targetMediaMs)} ms lies outside ${at.media} [${Math.round(timeline.trimStart)}, ${Math.round(timeline.trimEnd)}] ms`,
      2,
      context,
    );
    const clamped = Math.min(timeline.trimEnd, Math.max(timeline.trimStart, targetMediaMs));
    for (let i = 0; i < timeline.slices.length; i++) {
      const slice = timeline.slices[i];
      if (clamped >= slice.mediaStart - 1e-6 && clamped <= slice.mediaEnd + 1e-6) {
        if (Math.abs(clamped - slice.mediaEnd) < 1e-6) {
          const next = timeline.slices[i + 1];
          if (next && Math.abs(next.mediaStart - clamped) < 1e-6) {
            return { time: next.timeStart, scene: timeline.scene };
          }
        }
        return { time: slice.timeStart + (clamped - slice.mediaStart) / slice.rate, scene: timeline.scene };
      }
    }
    return { time: timeline.endMs, scene: timeline.scene };
  }

  const resolvedScenes: ScheduleScene[] = [];
  const mediaSceneMap = new Map<string, string>();
  const cardSceneSet = new Set<string>();
  const diagramSceneSet = new Set<string>();
  let seenDeckScene = false;
  const seenFlowScenes = new Set<string>();
  for (const scene of story.scenes) {
    const start = cursor;
    if (isMediaScene(scene)) {
      const clip = media.find(item => item.id === scene.media)!;
      requireCondition(clip.width > 0 && clip.height > 0, 'MEDIA_VIDEO_REQUIRED', `Standalone media scene ${scene.id} requires a video stream in ${scene.media}`);
      mediaSceneMap.set(scene.id, scene.media);
    } else if (isCardScene(scene)) {
      cardSceneSet.add(scene.id);
    } else if (isDiagramScene(scene)) {
      diagramSceneSet.add(scene.id);
    } else if (isFlowScene(scene)) {
      const transitionMs = seenFlowScenes.has(scene.flow) ? Math.max(0, options?.flowTransitions?.get(scene.flow)?.get(scene.beat) ?? 0) : 0;
      seenFlowScenes.add(scene.flow);
      actions.push({ id: `${scene.id}:slide`, scene: scene.id, start_ms: cursor, end_ms: cursor + transitionMs, action: { id: `${scene.id}:slide`, type: 'slide', target: scene.beat, duration_ms: transitionMs } });
      cursor += transitionMs;
    } else {
      const transitionMs = seenDeckScene ? Math.max(0, options?.deckTransitions?.get(scene.slide) ?? 0) : 0;
      seenDeckScene = true;
      actions.push({ id: `${scene.id}:slide`, scene: scene.id, start_ms: cursor, end_ms: cursor + transitionMs, action: { id: `${scene.id}:slide`, type: 'slide', target: scene.slide, duration_ms: transitionMs } });
      cursor += transitionMs;
    }
    for (const action of scene.actions) {
      if (action.type === 'play') {
        cursor = resolveScenePlay(scene.id, action, cursor);
        continue;
      }
      const item = { id: action.id, scene: scene.id, start_ms: cursor, end_ms: cursor + duration(action), action };
      actions.push(item); if (action.type === 'speak') segments.set(action.segment, item);
      cursor = item.end_ms;
    }
    if (scene.duration_ms !== undefined) {
      requireCondition(cursor - start <= scene.duration_ms, 'SCENE_DURATION', `Actions exceed fixed duration of scene ${scene.id}`);
      cursor = start + scene.duration_ms;
    }
    sceneRanges.set(scene.id, { start, end: cursor });
    const titleField = scene.title !== undefined ? { title: scene.title } : {};
    resolvedScenes.push(
      isMediaScene(scene)
        ? { id: scene.id, kind: 'media', media: scene.media, ...titleField, start_ms: start, end_ms: cursor }
        : isCardScene(scene)
          ? { id: scene.id, kind: 'card', card: scene.card, ...titleField, start_ms: start, end_ms: cursor }
          : isDiagramScene(scene)
            ? { id: scene.id, kind: 'diagram', diagram: scene.diagram, ...(scene.theme ? { theme: scene.theme } : {}), ...titleField, start_ms: start, end_ms: cursor }
            : isFlowScene(scene)
              ? { id: scene.id, kind: 'flow', flow: scene.flow, beat: scene.beat, ...titleField, start_ms: start, end_ms: cursor }
              : { id: scene.id, kind: 'slide', slide: scene.slide, ...titleField, start_ms: start, end_ms: cursor },
    );
  }
  function phrase(cue: { id: string; at: PhraseCue }, annotation?: ResolvedAnnotation['target']) {
    const segment = segments.get(cue.at.segment)!;
    const context = { cue: cue.id, segment: cue.at.segment, ...(annotation ? { annotation: cue.id, target: annotation } : {}) };
    const { offset, cue_span } = resolvePhraseOffset(`Cue ${cue.id}`, cue.at.segment, cue.at, context);
    const time = segment.start_ms + offset;
    return { time, segment, context, cue_span };
  }
  for (const cue of story.cues) {
    if ('media' in cue.at) {
      if (cue.action.type === 'speak') continue;
      const context = { cue: cue.id, media: cue.at.media, ...(cue.at.play ? { play: cue.at.play } : {}) };
      const { time, scene } = resolveMediaCueTime(`Cue ${cue.id}`, cue.at, context);
      const action = { ...cue.action, id: cue.id };
      const endTime = time + duration(action);
      requireCondition(time >= 0 && endTime <= cursor, 'CUE_RANGE', `Cue ${cue.id} lies outside production`, 2, context);
      actions.push({ id: cue.id, scene, start_ms: time, end_ms: endTime, action });
      continue;
    }
    const { time, segment, context, cue_span } = phrase({ id: cue.id, at: cue.at });
    const action = { ...cue.action, id: cue.id };
    const endTime = time + duration(action);
    requireCondition(time >= 0 && endTime <= cursor, 'CUE_RANGE', `Cue ${cue.id} lies outside production`, 2, context);
    actions.push({ id: cue.id, scene: segment.scene, start_ms: time, end_ms: endTime, action, cue_span });
  }
  actions.sort((a, b) => a.start_ms - b.start_ms);
  let activeSlide = ''; let lastClick = 0;
  for (let index = 0; index < actions.length; index++) {
    const item = actions[index];
    if (item.action.type === 'play' && mediaSceneMap.has(item.scene)) {
      const range = sceneRanges.get(item.scene)!;
      requireCondition(
        item.start_ms >= range.start - 1e-6 && item.end_ms <= range.end + 1e-6,
        'MEDIA_SCENE_RANGE',
        `Play ${item.id} exceeds standalone media scene ${item.scene} bounds [${Math.round(range.start)}, ${Math.round(range.end)}] ms`,
      );
    }
    if (item.action.type === 'slide') { activeSlide = item.action.target; lastClick = 0; }
    if (item.action.type === 'reveal') {
      requireCondition(item.action.click > lastClick, 'REVEAL_ORDER', `Reveal ${item.id} must advance clicks on ${activeSlide}`); lastClick = item.action.click;
    }
    for (const other of actions.slice(index + 1)) {
      const visual = ['slide', 'reveal'];
      const competing = visual.includes(item.action.type) && visual.includes(other.action.type) || item.action.type === 'play' && other.action.type === 'play' && item.action.media === other.action.media;
      requireCondition(!competing || other.start_ms >= item.end_ms && !(other.start_ms === item.start_ms && other.action.type === item.action.type), 'ACTION_CONFLICT', `Conflicting actions ${item.id} and ${other.id}`);
      if (item.action.type === 'play' && other.action.type === 'slide') requireCondition(other.start_ms >= item.end_ms, 'MEDIA_NAVIGATION', `Slide ${other.id} interrupts media ${item.id}`);
    }
  }
  const visuals = actions.filter(item => item.action.type === 'slide' || item.action.type === 'reveal');
  const usedIds = new Set<string>([
    ...story.scenes.map(s => s.id),
    ...story.narration.map(n => n.id),
    ...story.media.map(m => m.id),
    ...story.cues.map(c => c.id),
    ...(story.overlays ?? []).map(o => o.id),
    ...story.scenes.flatMap(s => s.actions.map(a => a.id)),
  ]);
  const normalizeSpaces = (value: string) => value.trim().replace(/\s+/g, ' ');
  const wordPattern = /[\p{L}\p{N}]+(?:['’\-/.,][\p{L}\p{N}]+)*/gu;
  const tokenizeWords = (value: string) => [...value.matchAll(wordPattern)].map(match => ({
    text: match[0],
    start: match.index!,
    end: match.index! + match[0].length,
  }));
  const canonicalWord = (value: string) => value.normalize('NFC').replace(/’/g, "'").toLowerCase();
  function findExactMatch(
    haystack: string,
    needle: string,
    occurrence: number | undefined,
    codes: { missing: string; ambiguous: string; occurrence: string },
    label: string,
    context: Record<string, unknown>,
  ): number {
    const matches: number[] = [];
    let pos = haystack.indexOf(needle);
    while (pos >= 0) {
      matches.push(pos);
      pos = haystack.indexOf(needle, pos + 1);
    }
    requireCondition(matches.length > 0, codes.missing, `${label}: ${JSON.stringify(needle)} not found`, 2, context);
    requireCondition(occurrence !== undefined || matches.length === 1, codes.ambiguous, `${label}: specify occurrence for repeated ${JSON.stringify(needle)}`, 2, context);
    const start = matches[(occurrence ?? 1) - 1];
    requireCondition(start !== undefined, codes.occurrence, `${label}: occurrence ${occurrence} does not exist`, 2, context);
    return start;
  }
  function buildResolvedAnnotation(
    annotation: Annotation,
    resolvedId: string,
    sourceId: string | undefined,
    target: ResolvedAnnotationTarget | ResolvedLaserPathTarget | ResolvedStampTarget | ResolvedConnectorTarget,
    segmentScene: string,
    time: number,
    end: number,
    cue_span: { segment: string; start: number; end: number; form: string } | undefined,
    context: Record<string, unknown>,
  ): ResolvedAnnotation {
    requireCondition(!usedIds.has(resolvedId), 'DUPLICATE_ID', `Duplicate resolved annotation ID ${resolvedId}`, 2, context);
    usedIds.add(resolvedId);
    requireCondition(end > time, 'ANNOTATION_DURATION', `Annotation ${resolvedId}: interval must have positive duration`, 2, context);
    const range = sceneRanges.get(annotation.scene)!;
    requireCondition(segmentScene === annotation.scene && time >= range.start && end <= range.end, 'ANNOTATION_RANGE', `Annotation ${resolvedId}: interval must fit its narration scene ${annotation.scene}`, 2, context);
    let slideTarget: string;
    let visitId: string;
    let click = 0;
    if (mediaSceneMap.has(annotation.scene)) {
      slideTarget = mediaSceneMap.get(annotation.scene)!;
      visitId = `${annotation.scene}:media`;
    } else if (cardSceneSet.has(annotation.scene)) {
      slideTarget = annotation.scene;
      visitId = `${annotation.scene}:card`;
    } else if (diagramSceneSet.has(annotation.scene)) {
      slideTarget = annotation.scene;
      visitId = `${annotation.scene}:diagram`;
    } else {
      const preceding = visuals.filter(item => item.start_ms <= time);
      const slide = preceding.findLast(item => item.action.type === 'slide')!;
      const state = preceding.at(-1)!;
      requireCondition(time >= state.end_ms && !visuals.some(item => item.start_ms > time && item.start_ms < end), 'ANNOTATION_STATE', `Annotation ${resolvedId}: interval must fit one settled slide visit and reveal state`, 2, context);
      click = state.action.type === 'reveal' ? state.action.click : 0;
      requireCondition(slide.action.type === 'slide', 'ANNOTATION_STATE', `Annotation ${resolvedId}: no active slide`, 2, context);
      slideTarget = slide.action.target;
      visitId = slide.id;
    }
    const windowFields = {
      start_ms: time,
      end_ms: end,
      slide: slideTarget,
      visit: visitId,
      click,
      ...(cue_span ? { cue_span } : {}),
      ...(sourceId ? { source_id: sourceId } : {}),
    };
    if (annotation.effect === 'laser') {
      const pathTarget = target as ResolvedLaserPathTarget;
      const totalDwell = pathTarget.points.reduce((sum, pt) => sum + (pt.dwell_ms ?? 0), 0);
      const validDwell = pathTarget.points.length >= 2 ? totalDwell < end - time : totalDwell <= end - time;
      requireCondition(validDwell, 'ANNOTATION_MOTION', `Annotation ${resolvedId}: laser waypoint dwell (${Math.round(totalDwell)} ms) leaves no traversal time within resolved duration (${Math.round(end - time)} ms)`, 2, context);
      if (annotation.motion) {
        const inMs = annotation.motion.in_ms ?? 0;
        const outMs = annotation.motion.out_ms ?? 0;
        requireCondition(inMs + outMs <= end - time, 'ANNOTATION_MOTION', `Annotation ${resolvedId}: fade motion exceeds resolved duration (${Math.round(end - time)} ms)`, 2, context);
      }
      return {
        id: resolvedId,
        scene: annotation.scene,
        effect: 'laser',
        target: pathTarget,
        ...(annotation.appearance ? { appearance: annotation.appearance } : {}),
        ...(annotation.motion ? { motion: annotation.motion } : {}),
        ...windowFields,
      };
    }
    if (annotation.effect === 'stamp') {
      if (annotation.motion) {
        const inMs = annotation.motion.in_ms ?? 0;
        const outMs = annotation.motion.out_ms ?? 0;
        requireCondition(inMs + outMs <= end - time, 'ANNOTATION_MOTION', `Annotation ${resolvedId}: ${annotation.motion.type} motion exceeds resolved duration (${Math.round(end - time)} ms)`, 2, context);
      }
      return {
        id: resolvedId,
        scene: annotation.scene,
        effect: 'stamp',
        target: target as ResolvedStampTarget,
        appearance: annotation.appearance,
        ...(annotation.motion ? { motion: annotation.motion } : {}),
        ...windowFields,
      };
    }
    if (annotation.effect === 'arrow') {
      if (annotation.motion) {
        const inMs = annotation.motion.in_ms ?? 0;
        const outMs = annotation.motion.out_ms ?? 0;
        requireCondition(inMs + outMs <= end - time, 'ANNOTATION_MOTION', `Annotation ${resolvedId}: ${annotation.motion.type} motion exceeds resolved duration (${Math.round(end - time)} ms)`, 2, context);
      }
      return {
        id: resolvedId,
        scene: annotation.scene,
        effect: 'arrow',
        target: target as ResolvedConnectorTarget,
        ...(annotation.appearance ? { appearance: annotation.appearance } : {}),
        ...(annotation.motion ? { motion: annotation.motion } : {}),
        ...windowFields,
      };
    }
    const singleTarget = target as ResolvedAnnotationTarget;
    if (annotation.effect === 'underline') {
      if (annotation.motion) {
        const inMs = annotation.motion.in_ms ?? 0;
        const outMs = annotation.motion.out_ms ?? 0;
        requireCondition(inMs + outMs <= end - time, 'ANNOTATION_MOTION', `Annotation ${resolvedId}: wipe motion exceeds resolved duration (${Math.round(end - time)} ms)`, 2, context);
      }
      return {
        id: resolvedId,
        scene: annotation.scene,
        effect: 'underline',
        target: singleTarget,
        appearance: annotation.appearance,
        ...(annotation.motion ? { motion: annotation.motion } : {}),
        ...windowFields,
      };
    }
    if (annotation.effect === 'spotlight') {
      if (annotation.motion) {
        const inMs = annotation.motion.in_ms ?? 0;
        const outMs = annotation.motion.out_ms ?? 0;
        requireCondition(inMs + outMs <= end - time, 'ANNOTATION_MOTION', `Annotation ${resolvedId}: fade motion exceeds resolved duration (${Math.round(end - time)} ms)`, 2, context);
      }
      return {
        id: resolvedId,
        scene: annotation.scene,
        effect: 'spotlight',
        target: singleTarget,
        appearance: annotation.appearance,
        ...(annotation.motion ? { motion: annotation.motion } : {}),
        ...windowFields,
      };
    }
    return {
      id: resolvedId,
      scene: annotation.scene,
      effect: 'highlight',
      target: singleTarget,
      appearance: annotation.appearance,
      ...windowFields,
    };
  }
  const annotations: ResolvedAnnotation[] = story.annotations.flatMap((annotation): ResolvedAnnotation[] => {
    const normalizeTarget = (t: Annotation['target']): ResolvedAnnotationTarget | ResolvedLaserPathTarget | ResolvedStampTarget | ResolvedConnectorTarget => {
      if (t.type === 'path') {
        return {
          ...t,
          points: t.points.map(pt => 'target' in pt && pt.target.type === 'text'
            ? { ...pt, target: { ...pt.target, text: normalizeSpaces(pt.target.text) } }
            : pt),
        };
      }
      if (t.type === 'connector') {
        const normalizeEndpoint = <E extends Annotation['target'] extends never ? never : typeof t.from>(ep: E) =>
          'target' in ep && ep.target.type === 'text'
            ? { ...ep, target: { ...ep.target, text: normalizeSpaces(ep.target.text) } }
            : ep;
        return {
          ...t,
          from: normalizeEndpoint(t.from),
          to: normalizeEndpoint(t.to),
        };
      }
      return t.type === 'text' ? { ...t, text: normalizeSpaces(t.text) } : t;
    };
    const normalizedTarget = normalizeTarget(annotation.target);
    if ('at' in annotation && annotation.at !== undefined) {
      if (typeof annotation.at === 'number') {
        const range = sceneRanges.get(annotation.scene)!;
        const time = range.start + annotation.at;
        const context = { annotation: annotation.id, scene: annotation.scene, target: normalizedTarget };
        return [buildResolvedAnnotation(annotation, annotation.id, undefined, normalizedTarget, annotation.scene, time, time + annotation.duration_ms, undefined, context)];
      }
      if ('media' in annotation.at) {
        const context = { annotation: annotation.id, scene: annotation.scene, media: annotation.at.media, ...(annotation.at.play ? { play: annotation.at.play } : {}), target: normalizedTarget };
        const { time, scene } = resolveMediaCueTime(`Annotation ${annotation.id}`, annotation.at, context);
        return [buildResolvedAnnotation(annotation, annotation.id, undefined, normalizedTarget, scene, time, time + annotation.duration_ms, undefined, context)];
      }
      const { time, segment, context, cue_span } = phrase({ id: annotation.id, at: annotation.at }, normalizedTarget);
      return [buildResolvedAnnotation(annotation, annotation.id, undefined, normalizedTarget, segment.scene, time, time + annotation.duration_ms, cue_span, context)];
    }
    const follow = annotation.follow;
    const segment = segments.get(follow.segment)!;
    const asset = assets.get(follow.segment)!;
    const alignment = asset.alignment;
    const context = { annotation: annotation.id, segment: follow.segment, target: normalizedTarget };
    requireCondition(alignment && alignment.units.length > 0, 'CUE_ALIGNMENT_REQUIRED', asset.alignment_warning ?? `Annotation ${annotation.id} requires alignment for ${follow.segment}. Install local alignment or use a timed annotation.`, 2, context);
    const offsetMs = follow.offset_ms ?? 0;
    const lingerMs = follow.linger_ms ?? 180;
    const extendWithLinger = (startMs: number, rawEndMs: number) => {
      if (lingerMs <= 0) return rawEndMs;
      const range = sceneRanges.get(annotation.scene);
      if (!range || rawEndMs > range.end) return rawEndMs;
      const nextVisual = visuals.find(item => item.start_ms > startMs);
      if (nextVisual && rawEndMs > nextVisual.start_ms) return rawEndMs;
      let ceiling = Math.min(range.end, nextVisual ? nextVisual.start_ms : Infinity);
      if (rawEndMs <= cursor - 70) ceiling = Math.min(ceiling, cursor - 70);
      return Math.max(rawEndMs, Math.min(rawEndMs + lingerMs, ceiling));
    };
    const windowStart = follow.phrase !== undefined
      ? findExactMatch(alignment.text, follow.phrase, follow.occurrence, { missing: 'CUE_PHRASE_MISSING', ambiguous: 'CUE_AMBIGUOUS', occurrence: 'CUE_OCCURRENCE' }, `Annotation ${annotation.id}`, context)
      : 0;
    const windowEnd = follow.phrase !== undefined ? windowStart + follow.phrase.length : alignment.text.length;
    requireCondition(windowEnd > windowStart, 'CUE_PHRASE_MISSING', `Annotation ${annotation.id}: empty spoken transcript`, 2, context);
    const spanTiming = (spanStart: number, spanEnd: number, label: string) => {
      const first = alignment.units.find(unit => unit.start === spanStart);
      const last = alignment.units.find(unit => unit.end === spanEnd);
      requireCondition(first && last, 'CUE_BOUNDARY', `Annotation ${annotation.id}: exact aligned boundaries unavailable for ${label}`, 2, context);
      const start_ms = segment.start_ms + first.start_ms + offsetMs;
      const end_ms = segment.start_ms + last.end_ms + offsetMs;
      requireCondition(end_ms > start_ms, 'ANNOTATION_DURATION', `Annotation ${annotation.id}: aligned interval for ${label} has zero or negative duration`, 2, context);
      return { start_ms, end_ms, cue_span: { segment: follow.segment, start: spanStart, end: spanEnd, form: alignment.form } };
    };
    const mode = follow.mode ?? 'words';
    if (mode === 'phrase') {
      const phraseStart = follow.phrase !== undefined ? windowStart : alignment.units[0].start;
      const phraseEnd = follow.phrase !== undefined ? windowEnd : alignment.units.at(-1)!.end;
      const timing = spanTiming(phraseStart, phraseEnd, follow.phrase ? JSON.stringify(follow.phrase) : follow.segment);
      const endMs = extendWithLinger(timing.start_ms, timing.end_ms);
      return [buildResolvedAnnotation(annotation, annotation.id, annotation.id, normalizedTarget, segment.scene, timing.start_ms, endMs, timing.cue_span, context)];
    }
    requireCondition(normalizedTarget.type === 'text', 'ANNOTATION_FOLLOW', `Annotation ${annotation.id}: word-following mode requires a text target`, 2, context);
    const spokenWindow = alignment.text.slice(windowStart, windowEnd);
    type WordInterval = { slice: { start: number; end: number }; start_ms: number; end_ms: number; cue_span: { segment: string; start: number; end: number; form: string } };
    const intervals: WordInterval[] = [];
    if (follow.tokens) {
      let prevSpokenEnd = -1;
      for (const [idx, token] of follow.tokens.entries()) {
        const dispNeedle = normalizeSpaces(token.text);
        const dispStart = findExactMatch(
          normalizedTarget.text,
          dispNeedle,
          token.occurrence,
          { missing: 'FOLLOW_TEXT_MISSING', ambiguous: 'FOLLOW_AMBIGUOUS', occurrence: 'FOLLOW_OCCURRENCE' },
          `Annotation ${annotation.id} token ${idx + 1} text`,
          context,
        );
        const relSpoken = findExactMatch(
          spokenWindow,
          token.phrase,
          token.phrase_occurrence,
          { missing: 'CUE_PHRASE_MISSING', ambiguous: 'CUE_AMBIGUOUS', occurrence: 'CUE_OCCURRENCE' },
          `Annotation ${annotation.id} token ${idx + 1} phrase`,
          context,
        );
        const absStart = windowStart + relSpoken;
        const absEnd = absStart + token.phrase.length;
        requireCondition(absStart >= prevSpokenEnd, 'ANNOTATION_ORDER', `Annotation ${annotation.id}: follow tokens must advance monotonically in speech`, 2, context);
        prevSpokenEnd = absEnd;
        const timing = spanTiming(absStart, absEnd, JSON.stringify(token.phrase));
        intervals.push({ slice: { start: dispStart, end: dispStart + dispNeedle.length }, ...timing });
      }
    } else {
      const displayWords = tokenizeWords(normalizedTarget.text);
      const spokenWords = tokenizeWords(spokenWindow);
      requireCondition(displayWords.length > 0 && spokenWords.length > 0, 'ANNOTATION_FOLLOW', `Annotation ${annotation.id}: target text and spoken phrase must contain words`, 2, context);
      requireCondition(
        displayWords.length === spokenWords.length,
        'FOLLOW_TEXT_MISMATCH',
        `Annotation ${annotation.id}: display text has ${displayWords.length} words but spoken phrase has ${spokenWords.length} words; supply follow.tokens for editorial differences`,
        2,
        context,
      );
      for (let i = 0; i < displayWords.length; i++) {
        requireCondition(
          canonicalWord(displayWords[i].text) === canonicalWord(spokenWords[i].text),
          'FOLLOW_TEXT_MISMATCH',
          `Annotation ${annotation.id}: word ${i + 1} differs between display (${JSON.stringify(displayWords[i].text)}) and speech (${JSON.stringify(spokenWords[i].text)}); supply follow.tokens for editorial differences`,
          2,
          context,
        );
        const timing = spanTiming(windowStart + spokenWords[i].start, windowStart + spokenWords[i].end, JSON.stringify(spokenWords[i].text));
        intervals.push({ slice: { start: displayWords[i].start, end: displayWords[i].end }, ...timing });
      }
    }
    for (let i = 0; i < intervals.length - 1; i++) {
      const cur = intervals[i];
      const next = intervals[i + 1];
      requireCondition(next.start_ms > cur.start_ms, 'ANNOTATION_ORDER', `Annotation ${annotation.id}: aligned word intervals must strictly advance in start time`, 2, context);
      if (cur.end_ms > next.start_ms) {
        cur.end_ms = next.start_ms;
        requireCondition(cur.end_ms > cur.start_ms, 'ANNOTATION_DURATION', `Annotation ${annotation.id}: overlapping word boundaries collapsed word ${i + 1} to zero duration`, 2, context);
      }
    }
    if (lingerMs > 0) {
      for (let i = 0; i < intervals.length; i++) {
        const cur = intervals[i];
        let targetEnd = extendWithLinger(cur.start_ms, cur.end_ms);
        if (i < intervals.length - 1) {
          const next = intervals[i + 1];
          targetEnd = Math.min(targetEnd, next.start_ms);
          const range = sceneRanges.get(annotation.scene);
          const nextVisual = visuals.find(item => item.start_ms > cur.start_ms);
          const ceiling = Math.min(range?.end ?? Infinity, nextVisual ? nextVisual.start_ms : Infinity);
          if (next.start_ms <= ceiling && next.start_ms > targetEnd && next.start_ms - targetEnd < 75) {
            targetEnd = next.start_ms;
          }
        }
        cur.end_ms = targetEnd;
      }
    }
    return intervals.map((item, idx) =>
      buildResolvedAnnotation(
        annotation,
        `${annotation.id}:${idx + 1}`,
        annotation.id,
        { ...normalizedTarget, slice: item.slice },
        segment.scene,
        item.start_ms,
        item.end_ms,
        item.cue_span,
        context,
      ),
    );
  });
  const cameraDrafts: (ResolvedCamera & { visit_end_ms: number })[] = [];
  for (const item of actions) {
    if (item.action.type !== 'camera') continue;
    const cam = item.action;
    const transition_ms = cam.transition_ms ?? DEFAULT_CAMERA_TRANSITION_MS;
    const range = sceneRanges.get(item.scene)!;
    let slideTarget: string;
    let visitId: string;
    let click = 0;
    let visitEnd = range.end;
    if (mediaSceneMap.has(item.scene)) {
      slideTarget = mediaSceneMap.get(item.scene)!;
      visitId = `${item.scene}:media`;
    } else if (cardSceneSet.has(item.scene)) {
      slideTarget = item.scene;
      visitId = `${item.scene}:card`;
    } else if (diagramSceneSet.has(item.scene)) {
      slideTarget = item.scene;
      visitId = `${item.scene}:diagram`;
    } else {
      const preceding = visuals.filter(v => v.start_ms <= item.start_ms);
      const slide = preceding.findLast(v => v.action.type === 'slide');
      const state = preceding.at(-1);
      requireCondition(slide !== undefined && slide.action.type === 'slide' && state !== undefined, 'CAMERA_STATE', `Camera ${item.id}: no active slide`, 2, { camera: item.id });
      requireCondition(item.start_ms >= state.end_ms, 'CAMERA_STATE', `Camera ${item.id}: must start after slide or reveal settles`, 2, { camera: item.id });
      const nextSlide = visuals.find(v => v.action.type === 'slide' && v.start_ms > item.start_ms);
      visitEnd = nextSlide ? Math.min(nextSlide.start_ms, range.end) : range.end;
      const crossingReveal = visuals.find(v => v.action.type === 'reveal' && v.start_ms > item.start_ms && v.start_ms < item.start_ms + transition_ms);
      requireCondition(!crossingReveal, 'CAMERA_STATE', `Camera ${item.id}: transition cannot cross reveal ${crossingReveal?.id}`, 2, { camera: item.id });
      click = state.action.type === 'reveal' ? state.action.click : 0;
      slideTarget = slide.action.target;
      visitId = slide.id;
    }
    requireCondition(item.start_ms < visitEnd - 1e-6 && item.start_ms + transition_ms <= visitEnd + 1e-6, 'CAMERA_RANGE', `Camera ${item.id}: must start before slide visit ends and fit its transition within the active visit`, 2, { camera: item.id });
    const target = cam.target.type === 'text' ? { ...cam.target, text: normalizeSpaces(cam.target.text) } : cam.target;
    cameraDrafts.push({
      id: item.id,
      scene: item.scene,
      slide: slideTarget,
      visit: visitId,
      click,
      start_ms: item.start_ms,
      transition_ms,
      end_ms: visitEnd,
      visit_end_ms: visitEnd,
      target,
      ...(cam.fit !== undefined ? { fit: cam.fit } : {}),
      ...(cam.scale !== undefined ? { scale: cam.scale } : {}),
      ...(cam.max_scale !== undefined ? { max_scale: cam.max_scale } : {}),
      ...(cam.padding !== undefined ? { padding: cam.padding } : {}),
      ...(cam.easing !== undefined ? { easing: cam.easing } : {}),
      ...(item.cue_span ? { cue_span: item.cue_span } : {}),
    });
  }
  const mergedCamera: ResolvedCamera[] = [];
  const lastByVisit = new Map<string, ResolvedCamera>();
  for (const draft of cameraDrafts) {
    const visitKey = `${draft.scene}\0${draft.visit}`;
    const prev = lastByVisit.get(visitKey);
    if (prev) {
      requireCondition(
        draft.start_ms > prev.start_ms + 1e-6 && draft.start_ms >= prev.start_ms + prev.transition_ms - 1e-6,
        'CAMERA_OVERLAP',
        `Camera transitions ${prev.id} (${Math.round(prev.start_ms)}..${Math.round(prev.start_ms + prev.transition_ms)} ms) and ${draft.id} (${Math.round(draft.start_ms)} ms) overlap`,
        2,
        { camera: [prev.id, draft.id] },
      );
      prev.end_ms = draft.start_ms;
    }
    const { visit_end_ms: _visitEnd, ...resolved } = draft;
    mergedCamera.push(resolved);
    lastByVisit.set(visitKey, resolved);
  }
  const camera: ResolvedCamera[] = [];
  for (const entry of mergedCamera) {
    if (mediaSceneMap.has(entry.scene) || cardSceneSet.has(entry.scene) || diagramSceneSet.has(entry.scene)) {
      camera.push(entry);
      continue;
    }
    const reveals = visuals.filter(
      v => v.action.type === 'reveal' && v.start_ms > entry.start_ms && v.start_ms < entry.end_ms,
    );
    if (reveals.length === 0) {
      camera.push(entry);
      continue;
    }
    let segStart = entry.start_ms;
    let segClick = entry.click;
    let segTransition = entry.transition_ms;
    let segIndex = 0;
    for (const rev of reveals) {
      if (rev.start_ms > segStart) {
        camera.push({
          ...entry,
          id: segIndex === 0 ? entry.id : `${entry.id}:r${segIndex}`,
          click: segClick,
          start_ms: segStart,
          transition_ms: segTransition,
          end_ms: rev.start_ms,
        });
        segIndex++;
      }
      segStart = rev.end_ms;
      segClick = rev.action.type === 'reveal' ? rev.action.click : segClick;
      segTransition = 0;
    }
    if (entry.end_ms > segStart) {
      camera.push({
        ...entry,
        id: segIndex === 0 ? entry.id : `${entry.id}:r${segIndex}`,
        click: segClick,
        start_ms: segStart,
        transition_ms: segTransition,
        end_ms: entry.end_ms,
      });
    }
  }
  requireCondition(cursor > 0, 'EMPTY_PRODUCTION', 'Production needs a positive duration');
  const overlays: ResolvedOverlay[] = (story.overlays ?? []).map(overlay => {
    const { id, src, box, opacity } = overlay;
    const scope = overlay.scene ? sceneRanges.get(overlay.scene)! : { start: 0, end: cursor };
    const at = (boundary: OverlayBoundary) => {
      if (typeof boundary === 'number') return scope.start + boundary;
      if ('media' in boundary) return resolveMediaCueTime(`Overlay ${id}`, boundary, { overlay: id, media: boundary.media, ...(boundary.play ? { play: boundary.play } : {}) }).time;
      return phrase({ id, at: boundary }).time;
    };
    const visible = overlay.visible
      ? overlay.visible.map(interval => ({
        start_ms: at(interval.start), end_ms: at(interval.end),
        fade_in_ms: interval.fade_in_ms ?? 0, fade_out_ms: interval.fade_out_ms ?? 0,
      })).sort((a, b) => a.start_ms - b.start_ms)
      : [{ start_ms: scope.start, end_ms: scope.end, fade_in_ms: 0, fade_out_ms: 0 }];
    for (const [index, interval] of visible.entries()) {
      const { start_ms, end_ms, fade_in_ms, fade_out_ms } = interval;
      requireCondition(start_ms >= scope.start && end_ms <= scope.end && start_ms < end_ms &&
        fade_in_ms + fade_out_ms <= end_ms - start_ms &&
        (index === 0 || start_ms >= visible[index - 1].end_ms),
      'OVERLAY_RANGE', `Overlay ${id}: intervals must fit their scope, allow both fades, and avoid overlap`);
    }
    const hidden = (overlay.hide_in_scenes ?? []).map(scene => {
      const range = sceneRanges.get(scene)!;
      return { start_ms: range.start, end_ms: range.end };
    });
    return { id, src, box, opacity, visible, hidden };
  });
  let branding: ResolvedBranding | undefined;
  const hasAnyBranding = Boolean(story.branding) || story.scenes.some(scene => scene.branding && typeof scene.branding === 'object');
  if (hasAnyBranding) {
    const base = story.branding ?? {};
    const baseMode = base.mode ?? DEFAULT_BRANDING_MODE;
    const basePosition = base.position ?? DEFAULT_BRANDING_POSITION;
    const baseAccent = base.accent ?? DEFAULT_BRANDING_ACCENT;
    const baseBackground = base.background ?? DEFAULT_BRANDING_BACKGROUND;
    const baseText = base.text ?? contrastTextColor(baseBackground);
    const baseFont = base.font ?? DEFAULT_BRANDING_FONT;
    const baseOpacity = base.opacity ?? DEFAULT_BRANDING_OPACITY;
    const baseFrameRadius = base.frame_radius ?? DEFAULT_BRANDING_FRAME_RADIUS;
    const baseFramePadding = base.frame_padding ?? DEFAULT_BRANDING_FRAME_PADDING;
    const hiddenSet = new Set(base.hide_in_scenes ?? []);
    const brandingScenes: ResolvedBrandingScene[] = story.scenes.map(scene => {
      const range = sceneRanges.get(scene.id)!;
      const override = scene.branding;
      const isCard = isCardScene(scene);
      const visible = override === false
        ? false
        : override && typeof override === 'object'
          ? true
          : isCard
            ? false
            : Boolean(story.branding) && !hiddenSet.has(scene.id);
      const ov = override && typeof override === 'object' ? override : undefined;
      const bg = ov?.background ?? baseBackground;
      const txt = ov?.text ?? (ov?.background ? contrastTextColor(bg) : baseText);
      const title = ov?.title ?? base.title;
      const subtitle = ov?.subtitle ?? base.subtitle;
      return {
        scene: scene.id,
        start_ms: range.start,
        end_ms: range.end,
        visible,
        mode: ov?.mode ?? baseMode,
        position: ov?.position ?? basePosition,
        ...(title !== undefined ? { title } : {}),
        ...(subtitle !== undefined ? { subtitle } : {}),
        ...(scene.title !== undefined ? { scene_title: scene.title } : {}),
        accent: ov?.accent ?? baseAccent,
        background: bg,
        text: txt,
        font: ov?.font ?? baseFont,
        opacity: ov?.opacity ?? baseOpacity,
        frame_radius: baseFrameRadius,
        frame_padding: baseFramePadding,
      };
    });
    branding = {
      ...(base.logo !== undefined ? { logo: base.logo } : {}),
      ...(base.title !== undefined ? { title: base.title } : {}),
      ...(base.subtitle !== undefined ? { subtitle: base.subtitle } : {}),
      mode: baseMode,
      position: basePosition,
      accent: baseAccent,
      background: baseBackground,
      text: baseText,
      font: baseFont,
      opacity: baseOpacity,
      frame_radius: baseFrameRadius,
      frame_padding: baseFramePadding,
      scenes: brandingScenes,
    };
  }
  const includeScenes = mediaSceneMap.size > 0
    || cardSceneSet.size > 0
    || diagramSceneSet.size > 0
    || resolvedScenes.some(scene => scene.kind === 'flow')
    || Boolean(branding)
    || Boolean(story.soundtrack && 'procedural' in story.soundtrack)
    || story.scenes.some(scene => scene.title !== undefined);
  return {
    version: 1, annotations,
    ...(camera.length ? { camera } : {}),
    ...(includeScenes ? { scenes: resolvedScenes } : {}),
    duration_ms: cursor, actions, media: media.map(({ id, src, duration_ms, has_audio }) => ({ id, src, duration_ms, has_audio })),
    ...(overlays.length ? { overlays } : {}),
    ...(branding ? { branding } : {}),
  };
}
