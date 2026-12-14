import {writeFile} from 'node:fs/promises';

const ref = name => ({$ref: `#/definitions/${name}`});
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required,
});

const ms = {type: 'number', minimum: 0};
const rate = {type: 'number', minimum: 0.5, maximum: 2};
const coordinate = {type: 'number', minimum: 0, maximum: 1};
const extent = {type: 'number', exclusiveMinimum: 0, maximum: 1};
const halfCoordinate = {type: 'number', minimum: 0, maximum: 0.5};
const signedOffset = {type: 'number', minimum: -1, maximum: 1};
const positiveOpacity = {type: 'number', exclusiveMinimum: 0, maximum: 1};
const cameraScale = {type: 'number', exclusiveMinimum: 0, maximum: 16};
const blend = {enum: ['source-over', 'darken']};
const stampFont = {enum: ['sans', 'mono', 'serif']};
const brandingMode = {enum: ['corner', 'header', 'footer', 'frame', 'split']};
const brandingCorner = {enum: ['top-left', 'top-right', 'bottom-left', 'bottom-right']};
const diagramTheme = {enum: ['light', 'dark']};
const anchorEnum = {enum: ['center', 'top-left', 'top', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right']};
const endpointPadding = {type: 'number', minimum: 0, maximum: 0.25};

const id = ref('StableId');
const hexColor = ref('HexColor');

const webAppLocatorProps = {
  selector: {type: 'string', minLength: 1},
  role: {type: 'string', minLength: 1},
  name: {type: 'string', minLength: 1},
  text: {type: 'string', minLength: 1},
  occurrence: {type: 'integer', minimum: 1},
};
const requireLocator = {
  anyOf: [
    {required: ['selector']},
    {required: ['role']},
    {required: ['text']},
  ],
};

const cameraProps = {
  target: ref('CameraTarget'),
  fit: {enum: ['contain', 'cover']},
  scale: cameraScale,
  max_scale: cameraScale,
  padding: object({x: halfCoordinate, y: halfCoordinate}),
  transition_ms: ms,
  easing: {enum: ['ease-in-out', 'linear']},
};
const playProps = {
  media: id,
  audio: {enum: ['source', 'muted']},
  volume: {type: 'number', minimum: 0, maximum: 4},
  trim_start_ms: ms,
  trim_end_ms: ms,
  rate,
};
const scenePlayProps = {
  ...playProps,
  overflow: {enum: ['continuous', 'freeze', 'fit_video']},
  min_rate: rate,
  max_rate: rate,
};

const definitions = {
  StableId: {type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_-]*$'},
  HexColor: {type: 'string', pattern: '^#[0-9a-fA-F]{6}$'},
  Voice: object({
    provider: {type: 'string', minLength: 1},
    voice: {type: 'string', minLength: 1},
    options: {type: 'object'},
  }, ['provider', 'voice']),
  PhraseCue: object({
    segment: id,
    phrase: {type: 'string', minLength: 1},
    occurrence: {type: 'integer', minimum: 1},
    boundary: {enum: ['start', 'end']},
    offset_ms: {type: 'number'},
  }, ['segment', 'phrase', 'boundary']),
  MediaCue: object({
    media: id,
    time_ms: ms,
    play: id,
    offset_ms: {type: 'number'},
  }, ['media', 'time_ms']),
  PhraseAlign: object({
    phrase: {type: 'string', minLength: 1},
    occurrence: {type: 'integer', minimum: 1},
    boundary: {enum: ['start', 'end']},
    offset_ms: {type: 'number'},
  }, ['phrase', 'boundary']),
  TextContainerTarget: {
    oneOf: [
      object({type: {const: 'element'}, selector: {type: 'string', minLength: 1}}),
      object({type: {const: 'shape'}, id: {type: 'integer', minimum: 1}}),
    ],
  },
  AnnotationTarget: {
    oneOf: [
      object({type: {const: 'region'}, x: coordinate, y: coordinate, width: extent, height: extent}),
      object({type: {const: 'element'}, selector: {type: 'string', minLength: 1}}),
      object({type: {const: 'role'}, role: {type: 'string', minLength: 1}, name: {type: 'string', minLength: 1}, exact: {type: 'boolean'}, occurrence: {type: 'integer', minimum: 1}}, ['type', 'role']),
      object({type: {const: 'shape'}, id: {type: 'integer', minimum: 1}}),
      object({type: {const: 'text'}, container: ref('TextContainerTarget'), text: {type: 'string', minLength: 1}, occurrence: {type: 'integer', minimum: 1}}, ['type', 'text']),
    ],
  },
  CameraTarget: {
    oneOf: [
      ref('AnnotationTarget'),
      object({type: {const: 'slide'}}),
    ],
  },
  StampTarget: {
    oneOf: [
      ref('AnnotationTarget'),
      object({type: {const: 'point'}, x: coordinate, y: coordinate}),
    ],
  },
  LaserPathTarget: object({
    type: {const: 'path'},
    points: {
      type: 'array',
      minItems: 1,
      items: {
        oneOf: [
          object({x: coordinate, y: coordinate, dwell_ms: ms}, ['x', 'y']),
          object({target: ref('AnnotationTarget'), anchor: anchorEnum, dwell_ms: ms}, ['target']),
        ],
      },
    },
  }),
  ConnectorTarget: object({
    type: {const: 'connector'},
    from: {
      oneOf: [
        object({x: coordinate, y: coordinate, padding: endpointPadding}, ['x', 'y']),
        object({target: ref('AnnotationTarget'), anchor: anchorEnum, padding: endpointPadding}, ['target', 'anchor']),
      ],
    },
    to: {
      oneOf: [
        object({x: coordinate, y: coordinate, padding: endpointPadding}, ['x', 'y']),
        object({target: ref('AnnotationTarget'), anchor: anchorEnum, padding: endpointPadding}, ['target', 'anchor']),
      ],
    },
  }),
  CameraAction: object({type: {const: 'camera'}, ...cameraProps}, ['type', 'target']),
  SceneCameraAction: object({id, type: {const: 'camera'}, ...cameraProps}, ['id', 'type', 'target']),
  PlayAction: object({type: {const: 'play'}, ...playProps}, ['type', 'media']),
  ScenePlayAction: object({id, type: {const: 'play'}, ...scenePlayProps}, ['id', 'type', 'media']),
  SpeakAction: object({id, type: {const: 'speak'}, segment: id}),
  HoldAction: object({id, type: {const: 'hold'}, duration_ms: ms}),
  Action: {
    oneOf: [
      object({id, type: {const: 'slide'}, target: id, duration_ms: ms}, ['id', 'type', 'target']),
      object({id, type: {const: 'reveal'}, click: {type: 'integer', minimum: 1}, duration_ms: ms}, ['id', 'type', 'click']),
      ref('ScenePlayAction'),
      ref('SceneCameraAction'),
      ref('SpeakAction'),
      ref('HoldAction'),
    ],
  },
  VisualAction: {
    oneOf: [
      object({type: {const: 'slide'}, target: id, duration_ms: ms}, ['type', 'target']),
      object({type: {const: 'reveal'}, click: {type: 'integer', minimum: 1}, duration_ms: ms}, ['type', 'click']),
      ref('PlayAction'),
      ref('CameraAction'),
    ],
  },
  MediaSceneAction: {
    oneOf: [
      ref('ScenePlayAction'),
      ref('SceneCameraAction'),
      ref('SpeakAction'),
      ref('HoldAction'),
    ],
  },
  CardSceneAction: {
    oneOf: [
      ref('SceneCameraAction'),
      ref('SpeakAction'),
      ref('HoldAction'),
    ],
  },
  Branding: object({
    logo: {type: 'string', minLength: 1},
    title: {type: 'string', minLength: 1},
    subtitle: {type: 'string', minLength: 1},
    mode: brandingMode,
    position: brandingCorner,
    accent: hexColor,
    background: hexColor,
    text: hexColor,
    font: stampFont,
    opacity: positiveOpacity,
    frame_radius: {type: 'number', minimum: 0, maximum: 0.08},
    frame_padding: {type: 'number', minimum: 0.02, maximum: 0.15},
    hide_in_scenes: {type: 'array', items: id, uniqueItems: true, minItems: 1},
  }, []),
  SceneBrandingOverride: {
    oneOf: [
      {const: false},
      object({
        mode: brandingMode,
        position: brandingCorner,
        title: {type: 'string', minLength: 1},
        subtitle: {type: 'string', minLength: 1},
        accent: hexColor,
        background: hexColor,
        text: hexColor,
        font: stampFont,
        opacity: positiveOpacity,
      }, []),
    ],
  },
  CardSpec: object({
    layout: {enum: ['title', 'section', 'outro']},
    title: {type: 'string', minLength: 1},
    subtitle: {type: 'string', minLength: 1},
    badge: {type: 'string', minLength: 1},
    accent: hexColor,
    background: hexColor,
    text: hexColor,
    font: stampFont,
  }, ['layout', 'title']),
  WebAppOp: {
    oneOf: [
      object({op: {const: 'navigate'}, url: {type: 'string', minLength: 1}, wait_until: {enum: ['load', 'domcontentloaded', 'networkidle']}, timeout_ms: ms}, ['op', 'url']),
      {...object({op: {const: 'click'}, ...webAppLocatorProps, optional: {type: 'boolean'}, timeout_ms: ms}, ['op']), ...requireLocator},
      {...object({op: {const: 'fill'}, ...webAppLocatorProps, value: {type: 'string'}, env: {type: 'string', minLength: 1}, clear: {type: 'boolean'}, timeout_ms: ms}, ['op']), ...requireLocator},
      {...object({op: {const: 'type'}, ...webAppLocatorProps, value: {type: 'string'}, env: {type: 'string', minLength: 1}, delay_ms: ms, timeout_ms: ms}, ['op']), ...requireLocator},
      object({op: {const: 'press'}, key: {type: 'string', minLength: 1}, ...webAppLocatorProps, timeout_ms: ms}, ['op', 'key']),
      {...object({op: {const: 'hover'}, ...webAppLocatorProps, optional: {type: 'boolean'}, timeout_ms: ms}, ['op']), ...requireLocator},
      object({op: {const: 'scroll'}, ...webAppLocatorProps, x: {type: 'number'}, y: {type: 'number'}, behavior: {enum: ['auto', 'smooth']}, timeout_ms: ms}, ['op']),
      {...object({op: {const: 'select'}, ...webAppLocatorProps, value: {type: 'string'}, label: {type: 'string'}, timeout_ms: ms}, ['op']), ...requireLocator},
      object({op: {const: 'wait_for'}, ...webAppLocatorProps, url: {type: 'string', minLength: 1}, state: {enum: ['visible', 'hidden', 'attached']}, optional: {type: 'boolean'}, timeout_ms: ms}, ['op']),
      object({op: {const: 'wait'}, duration_ms: ms}, ['op', 'duration_ms']),
    ],
  },
  FlowDeclaration: {
    oneOf: [
      object({id, src: {type: 'string', minLength: 1}}),
      object({
        id,
        url: {type: 'string', minLength: 1},
        locale: {type: 'string', minLength: 1},
        cursor: {oneOf: [{type: 'boolean'}, object({color: hexColor}, [])]},
        storage_state: {type: 'string', minLength: 1},
        server: object({
          command: {type: 'string', minLength: 1},
          cwd: {type: 'string', minLength: 1},
          ready_url: {type: 'string', minLength: 1},
          timeout_ms: {type: 'number', exclusiveMinimum: 0},
          inputs: {type: 'array', minItems: 1, items: {type: 'string', minLength: 1}},
        }, ['command']),
        setup: {type: 'array', items: ref('WebAppOp')},
        beats: {
          type: 'array',
          minItems: 1,
          items: object({
            id,
            notes: {type: 'string'},
            duration_ms: ms,
            ops: {type: 'array', items: ref('WebAppOp')},
            steps: {type: 'array', items: object({id, duration_ms: ms, ops: {type: 'array', minItems: 1, items: ref('WebAppOp')}}, ['ops'])},
          }, ['id']),
        },
      }, ['id', 'url', 'beats']),
    ],
  },
  SceneResources: object({
    links: {
      type: 'array',
      minItems: 1,
      items: object({
        label: {type: 'string', minLength: 1},
        url: {type: 'string', minLength: 1},
      }, ['label', 'url']),
    },
    snippets: {
      type: 'array',
      minItems: 1,
      items: object({
        label: {type: 'string', minLength: 1},
        language: {type: 'string', minLength: 1},
        kind: {enum: ['terminal', 'code']},
        code: {type: 'string', minLength: 1},
      }, ['code']),
    },
  }, []),
  Scene: {
    oneOf: [
      object({id, slide: id, title: {type: 'string', minLength: 1}, branding: ref('SceneBrandingOverride'), resources: ref('SceneResources'), duration_ms: ms, actions: {type: 'array', items: ref('Action')}}, ['id', 'slide']),
      object({id, media: id, title: {type: 'string', minLength: 1}, branding: ref('SceneBrandingOverride'), resources: ref('SceneResources'), duration_ms: ms, actions: {type: 'array', minItems: 1, items: ref('MediaSceneAction')}}, ['id', 'media']),
      object({id, flow: id, beat: id, title: {type: 'string', minLength: 1}, branding: ref('SceneBrandingOverride'), resources: ref('SceneResources'), duration_ms: ms, actions: {type: 'array', items: ref('Action')}}, ['id', 'flow', 'beat']),
      object({id, card: ref('CardSpec'), title: {type: 'string', minLength: 1}, branding: ref('SceneBrandingOverride'), resources: ref('SceneResources'), duration_ms: ms, actions: {type: 'array', items: ref('CardSceneAction')}}, ['id', 'card']),
      object({id, diagram: {type: 'string', minLength: 1}, theme: diagramTheme, title: {type: 'string', minLength: 1}, branding: ref('SceneBrandingOverride'), resources: ref('SceneResources'), duration_ms: ms, actions: {type: 'array', items: ref('CardSceneAction')}}, ['id', 'diagram']),
    ],
  },
  FollowTiming: object({
    segment: id,
    phrase: {type: 'string', minLength: 1},
    occurrence: {type: 'integer', minimum: 1},
    mode: {enum: ['words', 'phrase']},
    offset_ms: {type: 'number'},
    linger_ms: ms,
    tokens: {
      type: 'array',
      minItems: 1,
      items: object({
        text: {type: 'string', minLength: 1},
        occurrence: {type: 'integer', minimum: 1},
        phrase: {type: 'string', minLength: 1},
        phrase_occurrence: {type: 'integer', minimum: 1},
      }, ['text', 'phrase']),
    },
  }, ['segment']),
  AnnotationAt: {anyOf: [ms, ref('PhraseCue'), ref('MediaCue')]},
  HighlightAppearance: object({
    color: hexColor,
    opacity: positiveOpacity,
    blend,
    padding: object({x: coordinate, y: coordinate}),
    bottom_border: object({color: hexColor, opacity: positiveOpacity, height: extent}),
  }, []),
  UnderlineAppearance: object({
    color: hexColor,
    opacity: positiveOpacity,
    blend,
    style: {enum: ['solid', 'dashed']},
    width: extent,
    offset: signedOffset,
    padding_x: coordinate,
  }, []),
  SpotlightAppearance: {
    oneOf: [
      object({color: hexColor, opacity: positiveOpacity, shape: {const: 'rounded-rect'}, radius: halfCoordinate, softness: halfCoordinate, padding: object({x: coordinate, y: coordinate})}, []),
      object({color: hexColor, opacity: positiveOpacity, shape: {const: 'ellipse'}, softness: halfCoordinate, padding: object({x: coordinate, y: coordinate})}, ['shape']),
    ],
  },
  LaserAppearance: object({
    color: hexColor,
    opacity: positiveOpacity,
    radius: {type: 'number', exclusiveMinimum: 0, maximum: 0.1},
    glow: {type: 'number', minimum: 0, maximum: 0.2},
    trail_ms: ms,
    interpolation: {enum: ['linear', 'smooth']},
  }, []),
  StampAppearance: {
    ...object({
      text: {type: 'string', minLength: 1},
      symbol: {enum: ['check', 'cross', 'warning', 'star', 'info', 'arrow-right']},
      font: stampFont,
      size: {type: 'number', exclusiveMinimum: 0, maximum: 0.25},
      color: hexColor,
      opacity: positiveOpacity,
      background: hexColor,
      background_opacity: positiveOpacity,
      border: object({color: hexColor, opacity: positiveOpacity, width: {type: 'number', exclusiveMinimum: 0, maximum: 0.05}}, ['color']),
      radius: {type: 'number', minimum: 0, maximum: 0.25},
      padding: object({x: halfCoordinate, y: halfCoordinate}),
      anchor: anchorEnum,
      offset: object({x: signedOffset, y: signedOffset}),
      rotation_deg: {type: 'number', minimum: -180, maximum: 180},
      max_width: extent,
      align: {enum: ['left', 'center', 'right']},
      overflow: {enum: ['error', 'clip']},
    }, []),
    anyOf: [{required: ['text']}, {required: ['symbol']}],
  },
  ArrowAppearance: object({
    color: hexColor,
    opacity: positiveOpacity,
    width: {type: 'number', exclusiveMinimum: 0, maximum: 0.05},
    style: {enum: ['solid', 'dashed']},
    head: {enum: ['filled', 'open']},
    head_size: {type: 'number', exclusiveMinimum: 0, maximum: 0.15},
  }, []),
  Annotation: {
    oneOf: [
      object({id, scene: id, target: ref('AnnotationTarget'), effect: {const: 'highlight'}, appearance: ref('HighlightAppearance'), at: ref('AnnotationAt'), duration_ms: {type: 'number', exclusiveMinimum: 0}}, ['id', 'scene', 'target', 'effect', 'at', 'duration_ms']),
      object({id, scene: id, target: ref('AnnotationTarget'), effect: {const: 'highlight'}, appearance: ref('HighlightAppearance'), follow: ref('FollowTiming')}, ['id', 'scene', 'target', 'effect', 'follow']),
      object({id, scene: id, target: ref('AnnotationTarget'), effect: {const: 'underline'}, appearance: ref('UnderlineAppearance'), motion: object({type: {const: 'wipe'}, in_ms: ms, out_ms: ms}, ['type']), at: ref('AnnotationAt'), duration_ms: {type: 'number', exclusiveMinimum: 0}}, ['id', 'scene', 'target', 'effect', 'at', 'duration_ms']),
      object({id, scene: id, target: ref('AnnotationTarget'), effect: {const: 'underline'}, appearance: ref('UnderlineAppearance'), motion: object({type: {const: 'wipe'}, in_ms: ms, out_ms: ms}, ['type']), follow: ref('FollowTiming')}, ['id', 'scene', 'target', 'effect', 'follow']),
      object({id, scene: id, target: ref('AnnotationTarget'), effect: {const: 'spotlight'}, appearance: ref('SpotlightAppearance'), motion: object({type: {const: 'fade'}, in_ms: ms, out_ms: ms}, ['type']), at: ref('AnnotationAt'), duration_ms: {type: 'number', exclusiveMinimum: 0}}, ['id', 'scene', 'target', 'effect', 'at', 'duration_ms']),
      object({id, scene: id, target: ref('AnnotationTarget'), effect: {const: 'spotlight'}, appearance: ref('SpotlightAppearance'), motion: object({type: {const: 'fade'}, in_ms: ms, out_ms: ms}, ['type']), follow: ref('FollowTiming')}, ['id', 'scene', 'target', 'effect', 'follow']),
      object({id, scene: id, target: ref('LaserPathTarget'), effect: {const: 'laser'}, appearance: ref('LaserAppearance'), motion: object({type: {const: 'fade'}, in_ms: ms, out_ms: ms}, ['type']), at: ref('AnnotationAt'), duration_ms: {type: 'number', exclusiveMinimum: 0}}, ['id', 'scene', 'target', 'effect', 'at', 'duration_ms']),
      object({id, scene: id, target: ref('LaserPathTarget'), effect: {const: 'laser'}, appearance: ref('LaserAppearance'), motion: object({type: {const: 'fade'}, in_ms: ms, out_ms: ms}, ['type']), follow: ref('FollowTiming')}, ['id', 'scene', 'target', 'effect', 'follow']),
      object({id, scene: id, target: ref('StampTarget'), effect: {const: 'stamp'}, appearance: ref('StampAppearance'), motion: {oneOf: [object({type: {const: 'fade'}, in_ms: ms, out_ms: ms}, ['type']), object({type: {const: 'pop'}, in_ms: ms, out_ms: ms, start_scale: {type: 'number', minimum: 0.2, maximum: 2.5}}, ['type'])]}, at: ref('AnnotationAt'), duration_ms: {type: 'number', exclusiveMinimum: 0}}, ['id', 'scene', 'target', 'effect', 'appearance', 'at', 'duration_ms']),
      object({id, scene: id, target: ref('StampTarget'), effect: {const: 'stamp'}, appearance: ref('StampAppearance'), motion: {oneOf: [object({type: {const: 'fade'}, in_ms: ms, out_ms: ms}, ['type']), object({type: {const: 'pop'}, in_ms: ms, out_ms: ms, start_scale: {type: 'number', minimum: 0.2, maximum: 2.5}}, ['type'])]}, follow: ref('FollowTiming')}, ['id', 'scene', 'target', 'effect', 'appearance', 'follow']),
      object({id, scene: id, target: ref('ConnectorTarget'), effect: {const: 'arrow'}, appearance: ref('ArrowAppearance'), motion: {oneOf: [object({type: {const: 'fade'}, in_ms: ms, out_ms: ms}, ['type']), object({type: {const: 'draw'}, in_ms: ms, out_ms: ms}, ['type'])]}, at: ref('AnnotationAt'), duration_ms: {type: 'number', exclusiveMinimum: 0}}, ['id', 'scene', 'target', 'effect', 'at', 'duration_ms']),
      object({id, scene: id, target: ref('ConnectorTarget'), effect: {const: 'arrow'}, appearance: ref('ArrowAppearance'), motion: {oneOf: [object({type: {const: 'fade'}, in_ms: ms, out_ms: ms}, ['type']), object({type: {const: 'draw'}, in_ms: ms, out_ms: ms}, ['type'])]}, follow: ref('FollowTiming')}, ['id', 'scene', 'target', 'effect', 'follow']),
    ],
  },
  OverlayBoundary: {anyOf: [ms, ref('PhraseCue'), ref('MediaCue')]},
  Overlay: object({
    id,
    src: {type: 'string', minLength: 1},
    box: object({x: coordinate, y: coordinate, width: extent, height: extent}),
    opacity: coordinate,
    scene: id,
    hide_in_scenes: {type: 'array', items: id, uniqueItems: true, minItems: 1},
    visible: {
      type: 'array',
      minItems: 1,
      items: object({
        start: ref('OverlayBoundary'),
        end: ref('OverlayBoundary'),
        fade_in_ms: ms,
        fade_out_ms: ms,
      }, ['start', 'end']),
    },
  }, ['id', 'src', 'box', 'opacity']),
};

const gainDb = {type: 'number', minimum: -96, maximum: 24};
const fadeMs = {type: 'integer', minimum: 0, maximum: 2147483647};
const storyboard = object({
  soundtrack: {
    ...object({
      src: {type: 'string', minLength: 1},
      loop: {type: 'boolean'},
      procedural: object({
        preset: id,
        options: {type: 'object'},
        seed: {type: 'integer', minimum: 0, maximum: 4294967295},
        accents: {type: 'array', uniqueItems: true, items: object({cue: id, sound: id})},
      }, ['preset']),
      volume_db: gainDb,
      fade_in_ms: fadeMs,
      fade_out_ms: fadeMs,
    }, []),
    oneOf: [{required: ['src']}, {required: ['procedural']}],
    dependencies: {loop: ['src']},
  },
  mix: object({
    narration_db: gainDb,
    limiter: {type: 'number', minimum: 0.0625, maximum: 1},
  }, []),
  version: {const: 1},
  viewBox: {
    description: 'Logical stage dimensions in CSS pixels. Their ratio defines the presentation aspect ratio independently of MP4 resolution.',
    type: 'object', additionalProperties: false, required: ['width', 'height'],
    properties: {
      width: {type: 'integer', minimum: 640, maximum: 3840, multipleOf: 2},
      height: {type: 'integer', minimum: 360, maximum: 2160, multipleOf: 2},
    },
  },
  deck: {type: 'string', minLength: 1},
  voice: ref('Voice'),
  branding: ref('Branding'),
  flows: {type: 'array', items: ref('FlowDeclaration')},
  media: {type: 'array', items: object({id, src: {type: 'string', minLength: 1}})},
  alignment: object({
    provider: {enum: ['auto', 'echogarden', 'none']},
    engine: {const: 'whisper'},
    language: {type: 'string', minLength: 1},
  }, ['provider']),
  narration: {
    type: 'array',
    items: {
      ...object({
        id,
        text: {type: 'string', minLength: 1},
        voice: ref('Voice'),
        audio: {type: 'string', pattern: '[.](?:[Ww][Aa][Vv]|[Mm][Pp]3)$'},
      }, ['id', 'text']),
      not: {required: ['audio', 'voice']},
    },
  },
  scenes: {type: 'array', minItems: 1, items: ref('Scene')},
  cues: {
    type: 'array',
    items: {
      oneOf: [
        object({id, at: ref('PhraseCue'), action: ref('VisualAction')}),
        object({id, at: ref('MediaCue'), action: ref('VisualAction')}),
        object({id, at: ref('MediaCue'), align: ref('PhraseAlign'), action: object({type: {const: 'speak'}, segment: id})}, ['id', 'at', 'action']),
      ],
    },
  },
  annotations: {type: 'array', items: ref('Annotation')},
  overlays: {type: 'array', items: ref('Overlay')},
}, ['version', 'scenes']);

await writeFile(
  'schemas/storyboard.v1.json',
  JSON.stringify({
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: 'https://slidevideo.dev/schemas/storyboard.v1.json',
    definitions,
    ...storyboard,
  }, null, 2) + '\n',
);
