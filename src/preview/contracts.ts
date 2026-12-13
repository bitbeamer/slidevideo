import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AnnotationGeometry, CardSpec, DiagramTheme, KeyframeFlowManifest, PlayerBundleCaptionCue, PlayerChapter, Rectangle, ResolvedAnnotation, ResolvedBranding, ResolvedCamera, ResolvedOverlay } from '../contracts.js';

export interface NativePreview { request(req: IncomingMessage, res: ServerResponse): Promise<void> }
export type PreviewSession = { url: string } | NativePreview;

export type PreviewScene = {
  id: string;
  kind?: 'slide' | 'media' | 'flow' | 'card' | 'diagram';
  slide: string;
  title?: string;
  card?: CardSpec;
  diagram_svg_url?: string;
  diagram_theme?: DiagramTheme;
  diagram_geometry?: AnnotationGeometry[];
  flow?: string;
  media?: string;
  media_url?: string;
  start_ms: number;
  end_ms: number;
  deck_start_ms?: number;
  deck_end_ms?: number;
};

export type PreviewAudioCue = {
  segment: string;
  start_ms: number;
  end_ms: number;
  url: string;
};

export type PreviewMediaSlice = {
  media: string;
  scene: string;
  start_ms: number;
  end_ms: number;
  trim_start_ms: number;
  trim_end_ms: number;
  rate: number;
  audio?: 'source' | 'muted';
  volume?: number;
};

export type PreviewBrowserVoiceCue = {
  segment: string;
  start_ms: number;
  end_ms: number;
  text: string;
};

export type PlayerConfig = {
  deck: string;
  duration: number;
  width: number;
  height: number;
  approximate: string[];
  approximate_cues: string[];
  scenes: PreviewScene[];
  chapters?: PlayerChapter[];
  audio: PreviewAudioCue[];
  recordable?: { id: string; text: string }[];
  source_hash?: string;
  browser_voice_cues?: PreviewBrowserVoiceCue[];
  media?: PreviewMediaSlice[];
  flows?: Record<string, KeyframeFlowManifest>;
  standalone_annotations?: ResolvedAnnotation[];
  camera?: ResolvedCamera[];
  branding?: ResolvedBranding;
  overlays?: ResolvedOverlay[];
  captions?: PlayerBundleCaptionCue[];
  stage: { url: string } | { annotations: ResolvedAnnotation[]; camera?: ResolvedCamera[] } | { standalone: true };
};

export type NativeFrame = {
  position_ms: number;
  status: 'paused' | 'playing' | 'ended';
  viewport: { width: number; height: number };
  content: Rectangle;
  targets: { key: string; fragments: Rectangle[] }[];
  image: string;
};
