import {readFile,writeFile} from 'node:fs/promises';

const string = {type: 'string'};
const number = {type: 'number'};
const ms = {type: 'number', minimum: 0};
const integer = {type: 'integer', minimum: 0};
const object = (properties, required = Object.keys(properties)) => ({type: 'object', properties, required, additionalProperties: false});
const array = items => ({type: 'array', items});
const ref = name => ({$ref: `#/definitions/${name}`});

const unit = object({text: string, start: integer, end: integer, start_ms: ms, end_ms: ms});
const alignment = object({form: {enum: ['original', 'normalized']}, granularity: {enum: ['character', 'word', 'phrase']}, text: string, units: array(unit)});
const speech = object({
  id: string, key: string, audio: string, sha256: string,
  format: {type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]*$'},
  duration_ms: ms,
  transcript: object({original: string, normalized: string}),
  alignment: {anyOf: [{type: 'null'}, alignment]},
  alignment_warning: string,
  timing_provenance: object({
    provider: {const: 'echogarden'}, version: string, engine: {const: 'whisper'},
    model: string, language: string, key: string,
  }),
  provenance: {
    oneOf: [
      object({provider: {const: 'recording'}, adapter: {const: 'local'}, version: {const: '1'}}),
      object({
        adapter: string, version: string, provider: string, voice: string,
        options: {type: 'object'}, endpoint: string, generated_at: string,
      }, ['adapter', 'version', 'provider', 'voice', 'options', 'generated_at']),
    ],
  },
}, ['id', 'key', 'audio', 'sha256', 'format', 'duration_ms', 'transcript', 'alignment', 'provenance']);
const video = object({
  width: {type: 'integer', minimum: 640, maximum: 3840, multipleOf: 2},
  height: {type: 'integer', minimum: 360, maximum: 2160, multipleOf: 2},
  fps: {enum: [15, 24, 30, 60]},
});
const hexColor = {type: 'string', pattern: '^#[0-9a-fA-F]{6}$'};
const brandingMode = {enum: ['corner', 'header', 'footer', 'frame', 'split']};
const brandingCorner = {enum: ['top-left', 'top-right', 'bottom-left', 'bottom-right']};
const brandingFont = {enum: ['sans', 'mono', 'serif']};
const diagramTheme = {enum: ['light', 'dark']};
const cardSpec = object({
  layout: {enum: ['title', 'section', 'outro']},
  title: {type: 'string', minLength: 1},
  subtitle: {type: 'string', minLength: 1},
  badge: {type: 'string', minLength: 1},
  accent: hexColor,
  background: hexColor,
  text: hexColor,
  font: brandingFont,
}, ['layout', 'title']);
const resolvedBrandingScene = object({
  scene: string,
  start_ms: ms,
  end_ms: ms,
  visible: {type: 'boolean'},
  mode: brandingMode,
  position: brandingCorner,
  title: string,
  subtitle: string,
  scene_title: string,
  accent: hexColor,
  background: hexColor,
  text: hexColor,
  font: brandingFont,
  opacity: {type: 'number', exclusiveMinimum: 0, maximum: 1},
  frame_radius: {type: 'number', minimum: 0, maximum: 0.08},
  frame_padding: {type: 'number', minimum: 0.02, maximum: 0.15},
}, ['scene', 'start_ms', 'end_ms', 'visible', 'mode', 'position', 'accent', 'background', 'text', 'font', 'opacity', 'frame_radius', 'frame_padding']);
const resolvedBranding = object({
  logo: string,
  title: string,
  subtitle: string,
  mode: brandingMode,
  position: brandingCorner,
  accent: hexColor,
  background: hexColor,
  text: hexColor,
  font: brandingFont,
  opacity: {type: 'number', exclusiveMinimum: 0, maximum: 1},
  frame_radius: {type: 'number', minimum: 0, maximum: 0.08},
  frame_padding: {type: 'number', minimum: 0.02, maximum: 0.15},
  scenes: array(resolvedBrandingScene),
}, ['mode', 'position', 'accent', 'background', 'text', 'font', 'opacity', 'frame_radius', 'frame_padding', 'scenes']);
const scheduleScene = {
  oneOf: [
    object({id: string, kind: {const: 'slide'}, slide: string, title: string, start_ms: ms, end_ms: ms}, ['id', 'kind', 'slide', 'start_ms', 'end_ms']),
    object({id: string, kind: {const: 'media'}, media: string, title: string, start_ms: ms, end_ms: ms}, ['id', 'kind', 'media', 'start_ms', 'end_ms']),
    object({id: string, kind: {const: 'flow'}, flow: string, beat: string, title: string, start_ms: ms, end_ms: ms}, ['id', 'kind', 'flow', 'beat', 'start_ms', 'end_ms']),
    object({id: string, kind: {const: 'card'}, card: cardSpec, title: string, start_ms: ms, end_ms: ms}, ['id', 'kind', 'card', 'start_ms', 'end_ms']),
    object({id: string, kind: {const: 'diagram'}, diagram: string, theme: diagramTheme, title: string, start_ms: ms, end_ms: ms}, ['id', 'kind', 'diagram', 'start_ms', 'end_ms']),
  ],
};

const storyboardDoc = JSON.parse(await readFile('schemas/storyboard.v1.json', 'utf8'));
const sbDefs = storyboardDoc.definitions;

// Resolve $ref entries from storyboard definitions for schedule / webvideo schemas
const resolveRef = node => {
  if (!node || typeof node !== 'object') return node;
  if (typeof node.$ref === 'string' && node.$ref.startsWith('#/definitions/')) {
    return resolveRef(sbDefs[node.$ref.slice('#/definitions/'.length)]);
  }
  return node;
};

const authoredTargets = resolveRef(sbDefs.AnnotationTarget).oneOf.map(resolveRef);
const resolvedTargetVariants = authoredTargets.map(target => {
  const props = {...target.properties};
  if (props.container?.$ref) props.container = resolveRef(props.container);
  return props.type.const === 'text'
    ? object({...props, slice: object({start: integer, end: {type: 'integer', minimum: 1}})}, target.required)
    : object(props, target.required);
});

const scheduleDefs = {
  StableId: sbDefs.StableId,
  HexColor: sbDefs.HexColor,
  TextContainerTarget: sbDefs.TextContainerTarget,
  ResolvedAnnotationTarget: {oneOf: resolvedTargetVariants},
  ResolvedCameraTarget: {oneOf: [object({type: {const: 'slide'}}), ...resolvedTargetVariants]},
  ResolvedStampTarget: {
    oneOf: [
      ref('ResolvedAnnotationTarget'),
      object({type: {const: 'point'}, x: {type: 'number', minimum: 0, maximum: 1}, y: {type: 'number', minimum: 0, maximum: 1}}),
    ],
  },
  HighlightAppearance: sbDefs.HighlightAppearance,
  UnderlineAppearance: sbDefs.UnderlineAppearance,
  SpotlightAppearance: sbDefs.SpotlightAppearance,
  LaserAppearance: sbDefs.LaserAppearance,
  StampAppearance: sbDefs.StampAppearance,
  ArrowAppearance: sbDefs.ArrowAppearance,
};

const {id: overlayId, src: overlaySrc, box: overlayBox, opacity: overlayOpacity} = sbDefs.Overlay.properties;
const resolvedOverlay = object({
  id: overlayId, src: overlaySrc, box: overlayBox, opacity: overlayOpacity,
  visible: array(object({start_ms: ms, end_ms: ms, fade_in_ms: ms, fade_out_ms: ms})),
  hidden: array(object({start_ms: ms, end_ms: ms})),
});

const resolvedAnnotationId = {type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_-]*(?::[1-9][0-9]*)?$'};
const authoredList = sbDefs.Annotation.oneOf;
const resolvedByEffect = new Map();
for (const variant of authoredList) {
  const effectConst = variant.properties.effect.const;
  if (resolvedByEffect.has(effectConst)) continue;
  const {at: _at, duration_ms: _dur, follow: _follow, ...baseProps} = variant.properties;
  const baseReq = variant.required.filter(k => !['at', 'duration_ms', 'follow'].includes(k));
  const resolvedEffectTarget = effectConst === 'laser'
    ? (() => {
        const lt = resolveRef(baseProps.target);
        return object({
          ...lt.properties,
          points: {
            ...lt.properties.points,
            items: {
              oneOf: lt.properties.points.items.oneOf.map(wp =>
                wp.properties.target ? object({...wp.properties, target: ref('ResolvedAnnotationTarget')}, wp.required) : wp,
              ),
            },
          },
        }, lt.required);
      })()
    : effectConst === 'stamp'
      ? ref('ResolvedStampTarget')
      : effectConst === 'arrow'
        ? (() => {
            const ct = resolveRef(baseProps.target);
            const mapEnd = ep => ep.properties.target ? object({...ep.properties, target: ref('ResolvedAnnotationTarget')}, ep.required) : ep;
            return object({
              ...ct.properties,
              from: {oneOf: ct.properties.from.oneOf.map(mapEnd)},
              to: {oneOf: ct.properties.to.oneOf.map(mapEnd)},
            }, ct.required);
          })()
        : ref('ResolvedAnnotationTarget');
  resolvedByEffect.set(effectConst, object(
    {
      ...baseProps,
      id: resolvedAnnotationId,
      target: resolvedEffectTarget,
      start_ms: ms,
      end_ms: ms,
      slide: string,
      visit: string,
      click: integer,
      cue_span: object({segment: string, start: integer, end: integer, form: string}),
      source_id: string,
    },
    [...baseReq, 'start_ms', 'end_ms', 'slide', 'visit', 'click'],
  ));
}

const resolvedCamera = object({
  id: string,
  scene: string,
  slide: string,
  visit: string,
  click: integer,
  start_ms: ms,
  transition_ms: ms,
  end_ms: ms,
  target: ref('ResolvedCameraTarget'),
  fit: {enum: ['contain', 'cover']},
  scale: {type: 'number', exclusiveMinimum: 0, maximum: 16},
  max_scale: {type: 'number', exclusiveMinimum: 0, maximum: 16},
  padding: object({x: {type: 'number', minimum: 0, maximum: 0.5}, y: {type: 'number', minimum: 0, maximum: 0.5}}),
  easing: {enum: ['ease-in-out', 'linear']},
  cue_span: object({segment: string, start: integer, end: integer, form: string}),
}, ['id', 'scene', 'slide', 'visit', 'click', 'start_ms', 'transition_ms', 'end_ms', 'target']);

const scheduleSchema = {
  definitions: scheduleDefs,
  ...object({
    version: {const: 1},
    duration_ms: ms,
    scenes: array(scheduleScene),
    actions: array(object({
      id: string, scene: string, start_ms: ms, end_ms: ms,
      action: {type: 'object'},
      cue_span: object({segment: string, start: integer, end: integer, form: string}),
    }, ['id', 'scene', 'start_ms', 'end_ms', 'action'])),
    media: array(object({id: string, src: string, duration_ms: ms, has_audio: {type: 'boolean'}})),
    annotations: array({oneOf: [...resolvedByEffect.values()]}),
    camera: array(resolvedCamera),
    overlays: array(resolvedOverlay),
    branding: resolvedBranding,
  }, ['version', 'duration_ms', 'actions', 'media', 'annotations']),
};

const bundleViewport = object({
  width: {type: 'integer', minimum: 640, maximum: 3840, multipleOf: 2},
  height: {type: 'integer', minimum: 360, maximum: 2160, multipleOf: 2},
});
const bundleScene = {
  oneOf: [
    object({id: string, kind: {const: 'html-deck'}, adapter: {enum: ['slidev', 'reveal', 'marp']}, src: string, slide: string, start_ms: ms, end_ms: ms, title: string}, ['id', 'kind', 'adapter', 'src', 'slide', 'start_ms', 'end_ms']),
    object({id: string, kind: {const: 'media'}, media: string, src: string, start_ms: ms, end_ms: ms, title: string}, ['id', 'kind', 'media', 'src', 'start_ms', 'end_ms']),
    object({id: string, kind: {const: 'webapp-keyframes'}, flow: string, beat: string, manifest: string, start_ms: ms, end_ms: ms, title: string}, ['id', 'kind', 'flow', 'beat', 'manifest', 'start_ms', 'end_ms']),
    object({id: string, kind: {const: 'card'}, card: cardSpec, start_ms: ms, end_ms: ms, title: string}, ['id', 'kind', 'card', 'start_ms', 'end_ms']),
    object({id: string, kind: {const: 'diagram'}, diagram: string, svg: string, theme: diagramTheme, annotation_geometry: {type: 'array', items: {type: 'object'}}, start_ms: ms, end_ms: ms, title: string}, ['id', 'kind', 'diagram', 'svg', 'start_ms', 'end_ms']),
  ],
};
const bundleAudioCue = object({segment: string, start_ms: ms, end_ms: ms, src: string, duration_ms: ms, text: string});
const bundleCaptionCue = object({index: {type: 'integer', minimum: 1}, start_ms: ms, end_ms: ms, text: string});
const bundleDeckSlide = object({id: string, index: {type: 'integer', minimum: 1}, clicks: integer, clicks_known: {type: 'boolean'}});
const bundleSceneLink = object({label: string, url: string, click: integer}, ['label', 'url']);
const bundleSceneSnippet = object({language: string, kind: {enum: ['terminal', 'code']}, label: string, code: string, copy_text: string, click: integer}, ['kind', 'code']);
const bundleTranscriptWord = object({text: string, start_ms: ms, end_ms: ms});
const bundleTranscriptBlock = object({segment: string, start_ms: ms, end_ms: ms, text: string, approximate: {type: 'boolean'}, words: array(bundleTranscriptWord)}, ['segment', 'start_ms', 'end_ms', 'text', 'words']);
const bundleChapter = object({
  id: string,
  index: {type: 'integer', minimum: 1},
  title: string,
  kind: {enum: ['slide', 'flow', 'diagram', 'card', 'media']},
  start_ms: ms,
  end_ms: ms,
  transcript: array(bundleTranscriptBlock),
  links: array(bundleSceneLink),
  snippets: array(bundleSceneSnippet),
});

const {definitions: _unusedScheduleDefs, ...scheduleBody} = scheduleSchema;
const artifacts = {
  'speech': object({version: {const: 1}, assets: array(speech)}),
  'schedule': scheduleSchema,
  'timing-evidence': object({
    version: {const: 1},
    status: {enum: ['accepted', 'failed', 'not_evaluated']},
    target_ms: ms,
    uncertainty_ms: ms,
    mapping: object({offset_ms: number, rate: number, trim_start_ms: ms, trim_end_ms: ms, offset_min_ms: number, offset_max_ms: number}, ['offset_ms', 'rate', 'trim_start_ms', 'trim_end_ms']),
    checks: array(object({id: string, expected_ms: number, observed_ms: number, error_ms: number, evidence: string, frame_index: integer, capture_ms: ms, uncertainty_ms: ms, bracket_start_ms: number, bracket_end_ms: number}, ['id', 'expected_ms', 'observed_ms', 'error_ms', 'evidence'])),
    coverage: array(string),
    gaps: array(string),
  }),
  'run-manifest': object({
    version: {const: 1}, run_id: string, created_at: string, storyboard: string, input_hash: string,
    inputs: {type: 'object', additionalProperties: string},
    versions: {type: 'object', additionalProperties: string},
    stages: {type: 'object', additionalProperties: object({status: {enum: ['running', 'completed', 'failed']}, artifacts: {type: 'object', additionalProperties: string}, error: object({code: string, message: string})}, ['status', 'artifacts'])},
    verify_timing: {type: 'boolean'},
    video,
    output: string,
  }, ['version', 'run_id', 'created_at', 'storyboard', 'input_hash', 'inputs', 'versions', 'stages']),
  'webvideo': {
    definitions: scheduleDefs,
    ...object({
      version: {const: 1},
      format: {const: 'web'},
      generated_at: string,
      viewport: bundleViewport,
      duration_ms: ms,
      deck: object({file: string, slides: array(bundleDeckSlide)}),
      scenes: array(bundleScene),
      chapters: array(bundleChapter),
      schedule: scheduleBody,
      audio: array(bundleAudioCue),
      soundtrack: object({src: string, duration_ms: ms, volume: {type: 'number', minimum: 0, maximum: 1}}),
      captions: object({vtt: string, cues: array(bundleCaptionCue)}, ['cues']),
      overlays: array(resolvedOverlay),
      branding: resolvedBranding,
      fonts: string,
    }, ['version', 'format', 'generated_at', 'viewport', 'duration_ms', 'scenes', 'schedule', 'audio', 'captions', 'overlays']),
  },
};

for (const [name, schema] of Object.entries(artifacts)) {
  await writeFile(
    `schemas/${name}.v1.json`,
    JSON.stringify({$schema: 'http://json-schema.org/draft-07/schema#', $id: `https://${name === 'webvideo' ? 'webvideo' : 'slidevideo'}.dev/schemas/${name}.v1.json`, ...schema}, null, 2) + '\n',
  );
}

const rectangle = object({x: number, y: number, width: {type: 'number', exclusiveMinimum: 0}, height: {type: 'number', exclusiveMinimum: 0}});
const rawTargets = [object({type: {const: 'slide'}}), ...resolvedTargetVariants];
const uniqueTargets = [...new Map(rawTargets.map(item => [JSON.stringify(item), item])).values()];
const fragmentCounts = kind => kind === 'slide' ? {maxItems: 0} : kind === 'region' ? {minItems: 1, maxItems: 1} : {minItems: 1};
const geometry = {
  ...object({
    key: string, target: {type: 'object'}, scene: string, slide: string, visit: string, click: integer,
    start_ms: ms, end_ms: ms, observed_start_ms: ms, observed_end_ms: ms,
    viewport: object({width: number, height: number}), content: rectangle, fragments: array(rectangle), samples: {type: 'integer', minimum: 2},
  }),
  oneOf: uniqueTargets.map(target => ({
    properties: {
      target,
      fragments: {...array(rectangle), ...fragmentCounts(target.properties.type.const)},
    },
  })),
};
await writeFile(
  'schemas/annotation-geometry.v1.json',
  JSON.stringify({$schema: 'http://json-schema.org/draft-07/schema#', $id: 'https://slidevideo.dev/schemas/annotation-geometry.v1.json', type: 'array', items: geometry}, null, 2) + '\n',
);

const keyframeFrame = object({at_ms: ms, src: string, sha256: string, beat: string, click: integer});
const keyframeCursor = object({at_ms: ms, x: {type: 'number', minimum: 0, maximum: 1}, y: {type: 'number', minimum: 0, maximum: 1}, kind: {enum: ['move', 'click']}});
const keyframeFlow = object({
  version: {const: 1},
  flow: string,
  viewport: bundleViewport,
  cursor_color: string,
  frames: array(keyframeFrame),
  cursor: array(keyframeCursor),
  annotation_geometry: array(geometry),
}, ['version', 'flow', 'viewport', 'frames', 'cursor', 'annotation_geometry']);
await writeFile(
  'schemas/keyframe-flow.v1.json',
  JSON.stringify({$schema: 'http://json-schema.org/draft-07/schema#', $id: 'https://webvideo.dev/schemas/keyframe-flow.v1.json', ...keyframeFlow}, null, 2) + '\n',
);
