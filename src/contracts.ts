export type ProgressReporter = (operation: string) => void;
export type Voice = { provider: string; voice: string; options?: Record<string, unknown> };
export type Narration = { id: string; text: string } & ({ audio: string; voice?: never } | { audio?: never; voice?: Voice });
export type AlignmentSettings = { provider: 'auto' | 'echogarden' | 'none'; language?: string; engine?: 'whisper' };
export type PlayOverflow = 'continuous' | 'freeze' | 'fit_video';
export type PlayAction = {
  type: 'play';
  media: string;
  audio?: 'source' | 'muted';
  volume?: number;
  trim_start_ms?: number;
  trim_end_ms?: number;
  rate?: number;
  overflow?: PlayOverflow;
  min_rate?: number;
  max_rate?: number;
};
export type SpeakAction = { type: 'speak'; segment: string };
export type CameraPadding = { x: number; y: number };
export type CameraEasing = 'ease-in-out' | 'linear';
export type CameraTarget = AnnotationTarget | { type: 'slide' };
export type ResolvedCameraTarget = ResolvedAnnotationTarget | { type: 'slide' };
export type CameraAction = {
  type: 'camera';
  target: CameraTarget;
  fit?: 'contain' | 'cover';
  scale?: number;
  max_scale?: number;
  padding?: CameraPadding;
  transition_ms?: number;
  easing?: CameraEasing;
};
export type VisualAction =
  | { type: 'slide'; target: string; duration_ms?: number }
  | { type: 'reveal'; click: number; duration_ms?: number }
  | PlayAction
  | CameraAction;
export type Action = (VisualAction | SpeakAction | { type: 'hold'; duration_ms: number }) & { id: string };
export type PhraseCue = { segment: string; phrase: string; occurrence?: number; boundary: 'start' | 'end'; offset_ms?: number };
export type MediaCue = { media: string; time_ms: number; play?: string; offset_ms?: number };
export type PhraseAlign = { phrase: string; occurrence?: number; boundary: 'start' | 'end'; offset_ms?: number };
export type Cue =
  | { id: string; at: PhraseCue; action: VisualAction; align?: never }
  | { id: string; at: MediaCue; action: VisualAction; align?: never }
  | { id: string; at: MediaCue; action: SpeakAction; align?: PhraseAlign };
export type Rectangle = { x: number; y: number; width: number; height: number };
export type TextContainerTarget =
  | { type: 'element'; selector: string }
  | { type: 'shape'; id: number };
export type TextTarget = {
  type: 'text';
  container?: TextContainerTarget;
  text: string;
  occurrence?: number;
};
export type ResolvedTextTarget = TextTarget & {
  slice?: { start: number; end: number };
};
export type AnnotationTarget =
  | ({ type: 'region' } & Rectangle)
  | { type: 'element'; selector: string }
  | { type: 'role'; role: string; name?: string; exact?: boolean; occurrence?: number }
  | { type: 'shape'; id: number }
  | TextTarget;
export type ResolvedAnnotationTarget =
  | Exclude<AnnotationTarget, TextTarget>
  | ResolvedTextTarget;
export type GeometryTarget = ResolvedAnnotationTarget | { type: 'slide' };
export type WordFollowTokenMap = {
  text: string;
  occurrence?: number;
  phrase: string;
  phrase_occurrence?: number;
};
export type WordFollowTiming = {
  segment: string;
  phrase?: string;
  occurrence?: number;
  mode?: 'words' | 'phrase';
  offset_ms?: number;
  linger_ms?: number;
  tokens?: WordFollowTokenMap[];
};
export type AnnotationTiming =
  | { at: number | PhraseCue | MediaCue; duration_ms: number; follow?: never }
  | { follow: WordFollowTiming; at?: never; duration_ms?: never };
export type HighlightAppearance = {
  color: string; opacity: number; blend?: 'source-over' | 'darken';
  padding: { x: number; y: number };
  bottom_border?: { color: string; opacity: number; height: number };
};
export type HighlightAnnotationBase = {
  id: string; scene: string; effect: 'highlight'; target: AnnotationTarget;
  appearance: HighlightAppearance;
};
export type HighlightAnnotation = HighlightAnnotationBase & AnnotationTiming;
export type UnderlineAppearance = {
  color: string; opacity: number; blend?: 'source-over' | 'darken';
  style?: 'solid' | 'dashed';
  width: number; offset?: number; padding_x?: number;
};
export type UnderlineMotion = {
  type: 'wipe'; in_ms?: number; out_ms?: number;
};
export type UnderlineAnnotationBase = {
  id: string; scene: string; effect: 'underline'; target: AnnotationTarget;
  appearance: UnderlineAppearance; motion?: UnderlineMotion;
};
export type UnderlineAnnotation = UnderlineAnnotationBase & AnnotationTiming;
export type SpotlightPadding = { x: number; y: number };
export type SpotlightAppearance =
  | {
      color?: string; opacity: number;
      shape?: 'rounded-rect'; radius?: number; softness?: number;
      padding?: SpotlightPadding;
    }
  | {
      color?: string; opacity: number;
      shape: 'ellipse'; softness?: number;
      padding?: SpotlightPadding;
    };
export type SpotlightMotion = {
  type: 'fade'; in_ms?: number; out_ms?: number;
};
export type SpotlightAnnotationBase = {
  id: string; scene: string; effect: 'spotlight'; target: AnnotationTarget;
  appearance: SpotlightAppearance; motion?: SpotlightMotion;
};
export type SpotlightAnnotation = SpotlightAnnotationBase & AnnotationTiming;
export type LaserAnchor =
  | 'center'
  | 'top-left' | 'top' | 'top-right'
  | 'left' | 'right'
  | 'bottom-left' | 'bottom' | 'bottom-right';
export type LaserWaypoint =
  | { x: number; y: number; dwell_ms?: number }
  | { target: AnnotationTarget; anchor?: LaserAnchor; dwell_ms?: number };
export type ResolvedLaserWaypoint =
  | { x: number; y: number; dwell_ms?: number }
  | { target: ResolvedAnnotationTarget; anchor?: LaserAnchor; dwell_ms?: number };
export type LaserPathTarget = {
  type: 'path';
  points: LaserWaypoint[];
};
export type ResolvedLaserPathTarget = {
  type: 'path';
  points: ResolvedLaserWaypoint[];
};
export type LaserInterpolation = 'linear' | 'smooth';
export type LaserAppearance = {
  color?: string;
  opacity?: number;
  radius?: number;
  glow?: number;
  trail_ms?: number;
  interpolation?: LaserInterpolation;
};
export type LaserMotion = {
  type: 'fade';
  in_ms?: number;
  out_ms?: number;
};
export type LaserAnnotationBase = {
  id: string; scene: string; effect: 'laser'; target: LaserPathTarget;
  appearance?: LaserAppearance; motion?: LaserMotion;
};
export type LaserAnnotation = LaserAnnotationBase & AnnotationTiming;
export type TargetAnchor = LaserAnchor;
export type StampTarget =
  | AnnotationTarget
  | { type: 'point'; x: number; y: number };
export type ResolvedStampTarget =
  | ResolvedAnnotationTarget
  | { type: 'point'; x: number; y: number };
export type StampSymbol = 'check' | 'cross' | 'warning' | 'star' | 'info' | 'arrow-right';
export type StampFont = 'sans' | 'mono' | 'serif';
export type StampPadding = { x: number; y: number };
export type StampOffset = { x: number; y: number };
export type StampBorder = { color: string; opacity?: number; width?: number };
export type StampAppearance = {
  text?: string;
  symbol?: StampSymbol;
  font?: StampFont;
  size?: number;
  color?: string;
  opacity?: number;
  background?: string;
  background_opacity?: number;
  border?: StampBorder;
  radius?: number;
  padding?: StampPadding;
  anchor?: TargetAnchor;
  offset?: StampOffset;
  rotation_deg?: number;
  max_width?: number;
  align?: 'left' | 'center' | 'right';
  overflow?: 'error' | 'clip';
};
export type StampMotion =
  | { type: 'fade'; in_ms?: number; out_ms?: number }
  | { type: 'pop'; in_ms?: number; out_ms?: number; start_scale?: number };
export type StampAnnotationBase = {
  id: string; scene: string; effect: 'stamp'; target: StampTarget;
  appearance: StampAppearance; motion?: StampMotion;
};
export type StampAnnotation = StampAnnotationBase & AnnotationTiming;
export type ConnectorEndpoint =
  | { x: number; y: number; padding?: number }
  | { target: AnnotationTarget; anchor: TargetAnchor; padding?: number };
export type ResolvedConnectorEndpoint =
  | { x: number; y: number; padding?: number }
  | { target: ResolvedAnnotationTarget; anchor: TargetAnchor; padding?: number };
export type ConnectorTarget = {
  type: 'connector';
  from: ConnectorEndpoint;
  to: ConnectorEndpoint;
};
export type ResolvedConnectorTarget = {
  type: 'connector';
  from: ResolvedConnectorEndpoint;
  to: ResolvedConnectorEndpoint;
};
export type ArrowHead = 'filled' | 'open';
export type ArrowAppearance = {
  color?: string;
  opacity?: number;
  width?: number;
  style?: 'solid' | 'dashed';
  head?: ArrowHead;
  head_size?: number;
};
export type ArrowMotion =
  | { type: 'fade'; in_ms?: number; out_ms?: number }
  | { type: 'draw'; in_ms?: number; out_ms?: number };
export type ArrowAnnotationBase = {
  id: string; scene: string; effect: 'arrow'; target: ConnectorTarget;
  appearance?: ArrowAppearance; motion?: ArrowMotion;
};
export type ArrowAnnotation = ArrowAnnotationBase & AnnotationTiming;
export type Annotation = HighlightAnnotation | UnderlineAnnotation | SpotlightAnnotation | LaserAnnotation | StampAnnotation | ArrowAnnotation;
export type ResolvedAnnotationWindow = {
  start_ms: number; end_ms: number; slide: string; visit: string; click: number;
  cue_span?: { segment: string; start: number; end: number; form: string };
  source_id?: string;
};
export type ResolvedHighlightAnnotation = Omit<HighlightAnnotationBase, 'target'> & { target: ResolvedAnnotationTarget } & ResolvedAnnotationWindow;
export type ResolvedUnderlineAnnotation = Omit<UnderlineAnnotationBase, 'target'> & { target: ResolvedAnnotationTarget } & ResolvedAnnotationWindow;
export type ResolvedSpotlightAnnotation = Omit<SpotlightAnnotationBase, 'target'> & { target: ResolvedAnnotationTarget } & ResolvedAnnotationWindow;
export type ResolvedLaserAnnotation = Omit<LaserAnnotationBase, 'target'> & { target: ResolvedLaserPathTarget } & ResolvedAnnotationWindow;
export type ResolvedStampAnnotation = Omit<StampAnnotationBase, 'target'> & { target: ResolvedStampTarget } & ResolvedAnnotationWindow;
export type ResolvedArrowAnnotation = Omit<ArrowAnnotationBase, 'target'> & { target: ResolvedConnectorTarget } & ResolvedAnnotationWindow;
export type ResolvedAnnotation =
  | ResolvedHighlightAnnotation
  | ResolvedUnderlineAnnotation
  | ResolvedSpotlightAnnotation
  | ResolvedLaserAnnotation
  | ResolvedStampAnnotation
  | ResolvedArrowAnnotation;
export type ResolvedCamera = {
  id: string;
  scene: string;
  slide: string;
  visit: string;
  click: number;
  start_ms: number;
  transition_ms: number;
  end_ms: number;
  target: ResolvedCameraTarget;
  fit?: 'contain' | 'cover';
  scale?: number;
  max_scale?: number;
  padding?: CameraPadding;
  easing?: CameraEasing;
  cue_span?: { segment: string; start: number; end: number; form: string };
};
export type GeometryRequest = {
  key: string; target: GeometryTarget; scene: string; slide: string; visit: string; click: number;
  start_ms: number; end_ms: number; annotations: string[];
  allow_offscreen?: boolean;
  allow_rotated?: boolean;
};
export type AnnotationGeometry = Omit<GeometryRequest, 'annotations' | 'allow_offscreen' | 'allow_rotated'> & {
  observed_start_ms: number; observed_end_ms: number;
  viewport: { width: number; height: number }; content: Rectangle; fragments: Rectangle[]; samples: number;
};
export type OverlayBoundary = number | PhraseCue | MediaCue;
export type ImageOverlay = {
  id: string;
  src: string;
  box: Rectangle;
  opacity: number;
  scene?: string;
  hide_in_scenes?: string[];
  visible?: { start: OverlayBoundary; end: OverlayBoundary; fade_in_ms?: number; fade_out_ms?: number }[];
};
export type OverlayInterval = { start_ms: number; end_ms: number; fade_in_ms: number; fade_out_ms: number };
export type ResolvedOverlay = Pick<ImageOverlay, 'id' | 'src' | 'box' | 'opacity'> & {
  visible: OverlayInterval[];
  hidden: { start_ms: number; end_ms: number }[];
};
export type BrandingMode = 'corner' | 'header' | 'footer' | 'frame' | 'split';
export type BrandingCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type BrandingFont = StampFont;
export type Branding = {
  logo?: string;
  title?: string;
  subtitle?: string;
  mode?: BrandingMode;
  position?: BrandingCorner;
  accent?: string;
  background?: string;
  text?: string;
  font?: BrandingFont;
  opacity?: number;
  frame_radius?: number;
  frame_padding?: number;
  hide_in_scenes?: string[];
};
export type SceneBrandingOverride =
  | false
  | {
      mode?: BrandingMode;
      position?: BrandingCorner;
      title?: string;
      subtitle?: string;
      accent?: string;
      background?: string;
      text?: string;
      font?: BrandingFont;
      opacity?: number;
    };
export type ResolvedBrandingScene = {
  scene: string;
  start_ms: number;
  end_ms: number;
  visible: boolean;
  mode: BrandingMode;
  position: BrandingCorner;
  title?: string;
  subtitle?: string;
  scene_title?: string;
  accent: string;
  background: string;
  text: string;
  font: BrandingFont;
  opacity: number;
  frame_radius: number;
  frame_padding: number;
};
export type ResolvedBranding = {
  logo?: string;
  title?: string;
  subtitle?: string;
  mode: BrandingMode;
  position: BrandingCorner;
  accent: string;
  background: string;
  text: string;
  font: BrandingFont;
  opacity: number;
  frame_radius: number;
  frame_padding: number;
  scenes: ResolvedBrandingScene[];
};
export type CardLayout = 'title' | 'section' | 'outro';
export type CardSpec = {
  layout: CardLayout;
  title: string;
  subtitle?: string;
  badge?: string;
  accent?: string;
  background?: string;
  text?: string;
  font?: BrandingFont;
};
export type DiagramTheme = 'light' | 'dark';
export type MediaSceneAction = (PlayAction | CameraAction | SpeakAction | { type: 'hold'; duration_ms: number }) & { id: string };
export type CardSceneAction = (CameraAction | SpeakAction | { type: 'hold'; duration_ms: number }) & { id: string };
export type DiagramSceneAction = (CameraAction | SpeakAction | { type: 'hold'; duration_ms: number }) & { id: string };
export type SceneLink = {
  label: string;
  url: string;
  click?: number;
};
export type SceneSnippet = {
  language?: string;
  kind: 'terminal' | 'code';
  label?: string;
  code: string;
  copy_text?: string;
  click?: number;
};
export type SceneResources = {
  links?: SceneLink[];
  snippets?: SceneSnippet[];
};
export type AuthoredSceneResources = {
  links?: { label: string; url: string }[];
  snippets?: { label?: string; language?: string; kind?: 'terminal' | 'code'; code: string }[];
};
export type TranscriptWord = {
  text: string;
  start_ms: number;
  end_ms: number;
};
export type TranscriptBlock = {
  segment: string;
  start_ms: number;
  end_ms: number;
  text: string;
  approximate?: boolean;
  words: TranscriptWord[];
};
export type PlayerChapterKind = 'slide' | 'flow' | 'diagram' | 'card' | 'media';
export type PlayerChapter = {
  id: string;
  index: number;
  title: string;
  kind: PlayerChapterKind;
  start_ms: number;
  end_ms: number;
  transcript: TranscriptBlock[];
  links: SceneLink[];
  snippets: SceneSnippet[];
};
export type SlideScene = { id: string; slide: string; title?: string; branding?: SceneBrandingOverride; resources?: AuthoredSceneResources; media?: never; flow?: never; beat?: never; card?: never; diagram?: never; duration_ms?: number; actions: Action[] };
export type MediaScene = { id: string; media: string; title?: string; branding?: SceneBrandingOverride; resources?: AuthoredSceneResources; slide?: never; flow?: never; beat?: never; card?: never; diagram?: never; duration_ms?: number; actions: MediaSceneAction[] };
export type FlowScene = { id: string; flow: string; beat: string; title?: string; branding?: SceneBrandingOverride; resources?: AuthoredSceneResources; slide?: never; media?: never; card?: never; diagram?: never; duration_ms?: number; actions: Action[] };
export type CardScene = { id: string; card: CardSpec; title?: string; branding?: SceneBrandingOverride; resources?: AuthoredSceneResources; slide?: never; media?: never; flow?: never; beat?: never; diagram?: never; duration_ms?: number; actions: CardSceneAction[] };
export type DiagramScene = { id: string; diagram: string; theme?: DiagramTheme; title?: string; branding?: SceneBrandingOverride; resources?: AuthoredSceneResources; slide?: never; media?: never; flow?: never; beat?: never; card?: never; duration_ms?: number; actions: DiagramSceneAction[] };
export type Scene = SlideScene | MediaScene | FlowScene | CardScene | DiagramScene;
export type WebAppLocator = {
  selector?: string;
  role?: string;
  name?: string;
  text?: string;
  occurrence?: number;
};
export type WebAppOp =
  | { op: 'navigate'; url: string; wait_until?: 'load' | 'domcontentloaded' | 'networkidle'; timeout_ms?: number }
  | ({ op: 'click'; optional?: boolean; timeout_ms?: number } & WebAppLocator)
  | ({ op: 'fill'; value?: string; env?: string; clear?: boolean; timeout_ms?: number } & WebAppLocator)
  | ({ op: 'type'; value?: string; env?: string; delay_ms?: number; timeout_ms?: number } & WebAppLocator)
  | ({ op: 'press'; key: string; timeout_ms?: number } & WebAppLocator)
  | ({ op: 'hover'; optional?: boolean; timeout_ms?: number } & WebAppLocator)
  | ({ op: 'scroll'; x?: number; y?: number; behavior?: 'auto' | 'smooth'; timeout_ms?: number } & WebAppLocator)
  | ({ op: 'select'; value?: string; label?: string; timeout_ms?: number } & WebAppLocator)
  | ({ op: 'wait_for'; url?: string; state?: 'visible' | 'hidden' | 'attached'; optional?: boolean; timeout_ms?: number } & WebAppLocator)
  | { op: 'wait'; duration_ms: number };
export type WebAppServerConfig = {
  command: string;
  cwd?: string;
  ready_url?: string;
  timeout_ms?: number;
  inputs?: string[];
};
export type DeclarativeFlowStep = { id?: string; duration_ms?: number; ops: WebAppOp[] };
export type DeclarativeFlowBeat = { id: string; notes?: string; duration_ms?: number; ops?: WebAppOp[]; steps?: DeclarativeFlowStep[] };
export type FlowDeclaration =
  | { id: string; src: string }
  | {
      id: string;
      url: string;
      locale?: string;
      cursor?: boolean | { color?: string };
      storage_state?: string;
      server?: WebAppServerConfig;
      setup?: WebAppOp[];
      beats: DeclarativeFlowBeat[];
    };
export type ProceduralScore = {
  preset: string;
  options?: Record<string, unknown>;
  seed?: number;
  accents?: { cue: string; sound: string }[];
};
export type Soundtrack = {
  volume_db?: number;
  fade_in_ms?: number;
  fade_out_ms?: number;
} & ({ src: string; loop?: boolean } | { procedural: ProceduralScore });
export type Storyboard = {
  /** Logical stage in CSS pixels. */
  viewBox?: Viewport;
  soundtrack?: Soundtrack;
  mix?: { narration_db?: number; limiter?: number };
  version: 1; deck?: string; voice?: Voice; alignment?: AlignmentSettings;
  branding?: Branding;
  flows?: FlowDeclaration[];
  media: { id: string; src: string }[];
  narration: Narration[];
  scenes: Scene[];
  cues: Cue[];
  annotations: Annotation[];
  overlays?: ImageOverlay[];
};
export type Alignment = { form: 'original' | 'normalized'; granularity: 'character' | 'word' | 'phrase'; text: string; units: { text: string; start: number; end: number; start_ms: number; end_ms: number }[] };
export type SpeechAsset = {
  id: string; key: string; audio: string; sha256: string; format: string; duration_ms: number;
  transcript: { original: string; normalized: string };
  alignment: Alignment | null;
  timing_provenance?: { provider: 'echogarden'; version: string; engine: 'whisper'; model: string; language: string; key: string };
  alignment_warning?: string;
  provenance: { provider: 'recording'; adapter: 'local'; version: '1' }
    | { adapter: string; version: string; provider: string; voice: string; options: Record<string, unknown>; endpoint?: string; generated_at: string };
};
export type SpeechManifest = { version: 1; assets: SpeechAsset[] };
export type ScheduledAction = {
  id: string; scene: string; start_ms: number; end_ms: number;
  action: Action | ({ id: string } & VisualAction);
  cue_span?: { segment: string; start: number; end: number; form: string };
};
export type ScheduleScene =
  | { id: string; kind: 'slide'; slide: string; title?: string; start_ms: number; end_ms: number }
  | { id: string; kind: 'media'; media: string; title?: string; start_ms: number; end_ms: number }
  | { id: string; kind: 'flow'; flow: string; beat: string; title?: string; start_ms: number; end_ms: number }
  | { id: string; kind: 'card'; card: CardSpec; title?: string; start_ms: number; end_ms: number }
  | { id: string; kind: 'diagram'; diagram: string; theme?: DiagramTheme; title?: string; start_ms: number; end_ms: number };
export type Schedule = { version: 1; duration_ms: number; scenes?: ScheduleScene[]; actions: ScheduledAction[]; media: { id: string; src: string; duration_ms: number; has_audio: boolean }[]; annotations: ResolvedAnnotation[]; camera?: ResolvedCamera[]; overlays?: ResolvedOverlay[]; branding?: ResolvedBranding };
export type ObservedEvent = { id: string; type: string; scheduled_ms: number; observed_ms: number; media_ms?: number; error?: string };
export type MediaProperties = { width: number; height: number; duration_ms: number; fps: number; has_audio: boolean };
export type CaptureMapping = { offset_ms: number; rate: number; trim_start_ms: number; trim_end_ms: number; offset_min_ms?: number; offset_max_ms?: number };
export type TimingEvidence = {
  version: 1; status: 'accepted' | 'failed' | 'not_evaluated'; target_ms: number; uncertainty_ms: number;
  mapping: CaptureMapping;
  checks: { id: string; expected_ms: number; observed_ms: number; error_ms: number; evidence: string; frame_index?: number; capture_ms?: number; uncertainty_ms?: number; bracket_start_ms?: number; bracket_end_ms?: number }[];
  coverage: string[]; gaps: string[];
};
export type Viewport = { width: number; height: number };
export type FrameRate = 15 | 24 | 30 | 60;
export type VideoOutput = Viewport & { fps: FrameRate };
export const defaultViewport: Viewport = { width: 1920, height: 1080 };
export const defaultVideoOutput: VideoOutput = { width: 1920, height: 1080, fps: 30 };
export type CaptureOrigin = { method: 'opening_markers' | 'decoded_markers'; uncertainty_ms: number; mapping: CaptureMapping };
export type ProductionOptions = { viewBox?: Viewport; verify_timing: boolean; output: VideoOutput; watermark?: boolean };
export type FlowCapture = { file: string; mapping: CaptureMapping; annotation_geometry?: AnnotationGeometry[] };
export type VisualArtifact = { version: 1; file: string; properties: MediaProperties; events: ObservedEvent[]; origin?: CaptureOrigin; timing: TimingEvidence; annotation_geometry?: AnnotationGeometry[]; camera_mode?: 'browser' | 'compositor'; flow_captures?: Record<string, FlowCapture>; diagram_captures?: Record<string, FlowCapture>; provenance: { adapter: string; version: string; dependencies?: Record<string, string> } };
export interface TtsAdapter {
  readonly format: 'mp3' | 'wav';
  id: string; version: string;
  readonly concurrency?: number;
  endpoint?(): string | undefined;
  validate(voice: Voice): void;
  synthesize(segment: Narration, voice: Voice, destination: string): Promise<Omit<SpeechAsset, 'key'>>;
}
export function normalizeSpeakerNotes(raw: string | null | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const normalized = raw.replace(/\r\n?/g, '\n').trim();
  return normalized.length > 0 ? normalized : undefined;
}
export type PresentationInspection = {
  dimensions?: Viewport;
  slides: { id: string; flow?: string; alias?: string; index: number; clicks: number; clicks_known?: boolean; transition_duration_ms?: number; entry_duration_ms?: number; click_durations_ms?: number[]; notes?: string; resources?: SceneResources }[];
  media_ids: string[];
  media?: { id: string; slide: string; sha256: string; duration_ms: number }[];
  files: string[];
  capabilities: string[];
  flow_capabilities?: Record<string, string[]>;
  unsupported?: { slide?: string; reason: string }[];
  annotation_targets?: { flow?: string; slide: string; clicks?: number; targets: { identity: string; description: string }[] }[];
};
export interface PresentationAdapter {
  id: string; version: string;
  inspect(deck: string): Promise<PresentationInspection>;
  inspectTargets?(deck: string, viewport: Viewport): Promise<PresentationInspection['annotation_targets']>;
  validate(storyboard: Storyboard, inspection: PresentationInspection, options?: { viewport?: Viewport; schedule?: Schedule }): void | Promise<void>;
  startPreview?(storyboard: Storyboard, schedule: Schedule, directory: string, parentOrigin: string, viewport: Viewport): Promise<import('./preview/contracts.js').PreviewSession>;
  updatePreview?(storyboard: Storyboard, schedule: Schedule, directory: string, parentOrigin: string, viewport: Viewport): Promise<void>;
  capturePoster?(options: { deckDir: string; slideIndex: number; click?: number; viewport: Viewport }): Promise<Buffer | undefined>;
  prepare(storyboard: Storyboard, schedule: Schedule, directory: string, options?: ProductionOptions): Promise<void>;
  execute(progress?: ProgressReporter): Promise<VisualArtifact>;
  cleanup(): Promise<void>;
}
export type Stage = 'tts' | 'resolve' | 'record' | 'assemble';
export type RunManifest = {
  version: 1; run_id: string; created_at: string; storyboard: string; input_hash: string;
  inputs: Record<string, string>; versions: Record<string, string>;
  stages: Partial<Record<Stage, { status: 'running' | 'completed' | 'failed'; artifacts: Record<string, string>; error?: { code: string; message: string } }>>;
  verify_timing?: boolean;
  video?: VideoOutput;
  output?: string;
  pending_assembly?: { output_sha256: string; report_sha256: string };
  captions?: Record<string, string>;
};
export type WebVideoScene =
  | { id: string; kind: 'html-deck'; adapter: 'slidev' | 'reveal' | 'marp'; src: string; slide: string; start_ms: number; end_ms: number; title?: string }
  | { id: string; kind: 'media'; media: string; src: string; start_ms: number; end_ms: number; title?: string }
  | { id: string; kind: 'webapp-keyframes'; flow: string; beat: string; manifest: string; start_ms: number; end_ms: number; title?: string }
  | { id: string; kind: 'card'; card: CardSpec; start_ms: number; end_ms: number; title?: string }
  | { id: string; kind: 'diagram'; diagram: string; svg: string; theme?: DiagramTheme; annotation_geometry?: AnnotationGeometry[]; start_ms: number; end_ms: number; title?: string };
export type WebVideoAudioCue = {
  segment: string;
  start_ms: number;
  end_ms: number;
  src: string;
  duration_ms: number;
  text: string;
};
export type WebVideoCaptionCue = {
  index: number;
  start_ms: number;
  end_ms: number;
  text: string;
};
export type WebVideoDeckSlide = {
  id: string;
  index: number;
  clicks: number;
  clicks_known: boolean;
};
export type WebVideoManifest = {
  version: 1;
  format: 'web';
  generated_at: string;
  viewport: Viewport;
  duration_ms: number;
  deck?: {
    file: string;
    slides: WebVideoDeckSlide[];
  };
  scenes: WebVideoScene[];
  chapters?: PlayerChapter[];
  schedule: Schedule;
  audio: WebVideoAudioCue[];
  soundtrack?: { src: string; duration_ms: number; volume: number };
  captions: {
    vtt?: string;
    cues: WebVideoCaptionCue[];
  };
  overlays: ResolvedOverlay[];
  branding?: ResolvedBranding;
  fonts?: string;
};
export type KeyframeFrame = {
  at_ms: number;
  src: string;
  sha256: string;
  beat: string;
  click: number;
};
export type KeyframeCursorEvent = {
  at_ms: number;
  x: number;
  y: number;
  kind: 'move' | 'click';
};
export type KeyframeFlowManifest = {
  version: 1;
  flow: string;
  viewport: Viewport;
  cursor_color?: string;
  frames: KeyframeFrame[];
  cursor: KeyframeCursorEvent[];
  annotation_geometry: AnnotationGeometry[];
};
