export interface Viewport {
  width: number;
  height: number;
}

export const defaultViewport: Viewport = { width: 1280, height: 720 };

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TransitionType = 'fade' | 'scale' | 'slide-up' | 'slide-left';

export interface LayerTransition {
  type: TransitionType;
  duration_ms: number;
}

export type EasingName = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';

export interface VisualMotionKeyframe {
  at_ms: number;
  box?: NormalizedBox;
  x?: number;
  y?: number;
  crop?: NormalizedBox;
  radius?: number;
  opacity?: number;
  scale?: number;
  rotation_deg?: number;
  easing?: EasingName;
}

export interface VisualMotion {
  interpolation?: 'linear' | 'smooth';
  keyframes: VisualMotionKeyframe[];
}

export interface VisualLayerBase {
  id: string;
  start_ms: number;
  end_ms: number;
  title?: string;
  box?: NormalizedBox;
  z?: number;
  space?: 'stage' | 'frame';
  opacity?: number;
  fit?: 'contain' | 'cover';
  crop?: NormalizedBox;
  radius?: number;
  shadow?: boolean;
  background?: string;
  enter?: LayerTransition;
  exit?: LayerTransition;
  motion?: VisualMotion;
}

export interface VideoPlaybackSegment {
  start_ms: number;
  end_ms: number;
  trim_start_ms?: number;
  rate?: number;
  muted?: boolean;
  volume?: number;
}

export interface HtmlVisualMediaTrack {
  target: string;
  segments: VideoPlaybackSegment[];
}

export interface HtmlVisual extends VisualLayerBase {
  kind: 'html';
  src: string;
  view?: string | number;
  steps?: Array<{
    at_ms: number;
    step: number | string;
  }>;
  media?: HtmlVisualMediaTrack[];
  interactive_on_pause?: boolean;
}

export interface SvgVisual extends VisualLayerBase {
  kind: 'svg';
  src: string;
}

export interface ImageVisualFrame {
  at_ms: number;
  src: string;
}

export interface ImageVisual extends VisualLayerBase {
  kind: 'image';
  src?: string;
  frames?: ImageVisualFrame[];
}

export interface VideoVisual extends VisualLayerBase {
  kind: 'video';
  src: string;
  segments?: VideoPlaybackSegment[];
  muted?: boolean;
  volume?: number;
}

export type WebVideoVisual =
  | HtmlVisual
  | SvgVisual
  | ImageVisual
  | VideoVisual;

export interface WebVideoAudioClip {
  id: string;
  kind?: 'speech' | 'sfx';
  src: string;
  start_ms: number;
  end_ms: number;
  duration_ms: number;
  trim_start_ms?: number;
  volume?: number;
  speaker?: string;
  text?: string;
}

export interface WebVideoSoundtrackDucking {
  gain: number;
  attack_ms?: number;
  release_ms?: number;
}

export interface WebVideoSoundtrack {
  src: string;
  duration_ms: number;
  volume?: number;
  fade_in_ms?: number;
  fade_out_ms?: number;
  ducking?: WebVideoSoundtrackDucking;
}

export interface WebVideoCaptionCue {
  index: number;
  start_ms: number;
  end_ms: number;
  text: string;
  speaker?: string;
}

export interface WebVideoCaptionTrack {
  lang: string;
  label: string;
  default?: boolean;
  vtt?: string;
  cues?: WebVideoCaptionCue[];
}

export interface EffectTarget {
  selector?: string;
  text?: string;
  occurrence?: number;
  box?: NormalizedBox;
  boxes?: NormalizedBox[];
}

export interface WebVideoCameraMove {
  id: string;
  start_ms: number;
  end_ms: number;
  visual?: string;
  target?: EffectTarget;
  padding?: { x: number; y: number };
  transition_ms?: number;
  easing?: EasingName;
}

export interface EffectBase {
  id: string;
  start_ms: number;
  end_ms: number;
  visual?: string;
  in_ms?: number;
  out_ms?: number;
}

export interface EffectWordSchedule {
  index: number;
  start_ms: number;
  end_ms: number;
}

export type EffectPoint =
  | { x: number; y: number; dwell_ms?: number }
  | { target: EffectTarget; anchor?: string; dwell_ms?: number };

export type EffectEndpoint =
  | { x: number; y: number }
  | { target: EffectTarget; anchor?: string };

export type StampIcon = 'check' | 'cross' | 'warning' | 'star' | 'info' | 'arrow-right';

export type WebVideoEffect =
  | (EffectBase & {
      kind: 'highlight';
      target: EffectTarget;
      color: string;
      opacity: number;
      blend?: 'source-over' | 'darken';
      radius?: number;
      padding?: { x: number; y: number };
      words?: EffectWordSchedule[];
    })
  | (EffectBase & {
      kind: 'underline';
      target: EffectTarget;
      color: string;
      opacity: number;
      blend?: 'source-over' | 'darken';
      style?: 'solid' | 'dashed';
      width: number;
      offset?: number;
      words?: EffectWordSchedule[];
    })
  | (EffectBase & {
      kind: 'spotlight';
      targets: EffectTarget[];
      color?: string;
      opacity: number;
      shape?: 'rounded-rect' | 'ellipse';
      radius?: number;
      softness?: number;
      padding?: { x: number; y: number };
    })
  | (EffectBase & {
      kind: 'laser';
      points: EffectPoint[];
      color: string;
      opacity: number;
      radius: number;
      glow?: number;
      trail_ms?: number;
      interpolation?: 'linear' | 'smooth';
    })
  | (EffectBase & {
      kind: 'arrow';
      from: EffectEndpoint;
      to: EffectEndpoint;
      color: string;
      opacity: number;
      width: number;
      curve?: number;
    })
  | (EffectBase & {
      kind: 'stamp';
      target: EffectTarget;
      anchor?: string;
      icon?: StampIcon;
      text?: string;
      color: string;
      background?: string;
      opacity?: number;
      scale?: number;
      rotation_deg?: number;
      motion?: 'fade' | 'pop';
    })
  | (EffectBase & {
      kind: 'cursor';
      color?: string;
      samples: Array<{ at_ms: number; x: number; y: number }>;
      clicks?: Array<{ at_ms: number; x: number; y: number; duration_ms?: number }>;
    });

export interface WebVideoTranscriptWord {
  text: string;
  start_ms: number;
  end_ms: number;
}

export interface WebVideoTranscriptBlock {
  id: string;
  start_ms: number;
  end_ms: number;
  text: string;
  speaker?: string;
  words: WebVideoTranscriptWord[];
}

export interface WebVideoSnippet {
  kind: 'code' | 'terminal';
  label?: string;
  language?: string;
  code: string;
}

export interface WebVideoLink {
  label: string;
  url: string;
}

export interface WebVideoChapter {
  id: string;
  index: number;
  title: string;
  start_ms: number;
  end_ms: number;
  transcript: WebVideoTranscriptBlock[];
  snippets: WebVideoSnippet[];
  links: WebVideoLink[];
}

export interface WebVideoCut {
  id: string;
  label: string;
  chapters: string[];
}

export type WebVideoInteractionAction =
  | { type: 'resume' }
  | { type: 'seek'; chapter?: string; at_ms?: number }
  | { type: 'link'; url: string };

export interface WebVideoInteractionChoice {
  label: string;
  chapter?: string;
  at_ms?: number;
  url?: string;
}

export interface WebVideoInteraction {
  id: string;
  start_ms: number;
  end_ms: number;
  visual?: string;
  pause?: 'start' | 'end';
  kind: 'cta' | 'hotspot' | 'choice';
  label?: string;
  target?: EffectTarget;
  action?: WebVideoInteractionAction;
  choices?: WebVideoInteractionChoice[];
}

export interface WebVideoLocale {
  lang: string;
  label: string;
  src: string;
}

export interface WebVideoFileEntry {
  path: string;
  bytes?: number;
  sha256?: string;
}

export interface WebVideoManifest {
  version: 1;
  title?: string;
  description?: string;
  lang?: string;
  poster?: string;
  background?: string;
  accent?: string;
  generated_at?: string;
  viewport: Viewport;
  duration_ms: number;
  visuals: WebVideoVisual[];
  audio?: WebVideoAudioClip[];
  soundtrack?: WebVideoSoundtrack;
  captions?: WebVideoCaptionTrack[];
  camera?: WebVideoCameraMove[];
  effects?: WebVideoEffect[];
  chapters?: WebVideoChapter[];
  cuts?: WebVideoCut[];
  interactions?: WebVideoInteraction[];
  locales?: WebVideoLocale[];
  fonts?: string;
  files?: WebVideoFileEntry[];
}

// --- Framework-Neutral HTML Bridge Protocol (postMessage) ---

export interface WebVideoStepMediaSync {
  target: string;
  active: boolean;
  timeSec: number;
  playing: boolean;
  rate: number;
  muted: boolean;
  volume: number;
}

export interface WebVideoStepMessage {
  type: 'webvideo:step';
  view?: string | number;
  step?: number | string;
  seek: boolean;
  elapsedMs: number;
  playing: boolean;
  rate: number;
  muted: boolean;
  media?: WebVideoStepMediaSync[];
}

export interface WebVideoAppliedMessage {
  type: 'webvideo:applied';
  view?: string | number;
  step?: number | string;
}

export interface WebVideoMeasureRequestTarget {
  id: string;
  target: EffectTarget;
}

export interface WebVideoMeasureMessage {
  type: 'webvideo:measure';
  requestId: string;
  view?: string | number;
  step?: number | string;
  targets: WebVideoMeasureRequestTarget[];
}

export interface WebVideoMeasuredGeometry {
  box?: NormalizedBox;
  boxes?: NormalizedBox[];
  words?: NormalizedBox[];
}

export interface WebVideoGeometryMessage {
  type: 'webvideo:geometry';
  requestId: string;
  geometry: Record<string, WebVideoMeasuredGeometry>;
}

export interface WebVideoNavigateMessage {
  type: 'webvideo:navigate';
  view?: string | number;
  step?: number | string;
}

export interface WebVideoKeyMessage {
  type: 'webvideo:key';
  key: string;
  code?: string;
}

export function isWebVideoManifest(value: unknown): value is WebVideoManifest {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.version !== 1) return false;
  if (!Array.isArray(candidate.visuals)) return false;
  if (typeof candidate.duration_ms !== 'number' || !(candidate.duration_ms > 0)) return false;
  const vp = candidate.viewport as Record<string, unknown> | undefined;
  if (!vp || typeof vp.width !== 'number' || typeof vp.height !== 'number' || vp.width <= 0 || vp.height <= 0) {
    return false;
  }
  return true;
}
