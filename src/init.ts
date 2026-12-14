import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { parse, stringify } from 'yaml';
import { presentationAdapter, ttsAdapters } from './adapters/registry.js';
import { defaultViewport, type Action, type Narration, type PresentationInspection, type Storyboard, type Voice } from './contracts.js';
import { requireCondition } from './errors.js';
import { providerName, allowedProviders, requireProviderAllowed } from './executables.js';
import { packagePath } from './installation.js';
import { projectFlowStoryboard } from './standalone-media.js';
import { validateStoryboard } from './storyboard.js';

export type InitOptions = {
  deck?: string;
  diagram?: string;
  flow?: string;
  card?: string;
  output?: string;
  provider?: string;
  voice?: string;
  force?: boolean;
};

export type InitResult = {
  version: 1;
  command: 'init';
  status: 'completed';
  starter?: boolean;
  deck?: string;
  output: string;
  slides: number;
  narrated_slides: number;
  voice: Voice;
  warnings: string[];
};

const defaultProvider = 'edge-tts';
const defaultEdgeVoice = 'en-US-AriaNeural';
const silentHoldMs = 3000;
const trailingHoldMs = 500;
const clickHoldMs = 1500;
const defaultRevealMs = 400;
const clickMarkerPattern = /\[click\]/i;

function sanitizeId(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) return fallback;
  return /^[a-zA-Z]/.test(cleaned) ? cleaned : `s-${cleaned}`;
}

function relativeDeckPath(outputFile: string, deckFile: string): string {
  const raw = relative(dirname(outputFile), deckFile);
  if (!raw) return './';
  const normalized = raw.replaceAll('\\', '/');
  if (isAbsolute(raw) || /^[a-zA-Z]:\//.test(normalized) || normalized.startsWith('//')) {
    return normalized;
  }
  return normalized.startsWith('.') ? normalized : `./${normalized}`;
}

function resolveInitVoice(providerInput?: string, voiceInput?: string): Voice {
  const allowed = allowedProviders();
  const implicitProvider = allowed && !allowed.includes(defaultProvider) ? allowed[0] : defaultProvider;
  const provider = providerName(providerInput?.trim() || implicitProvider);
  const tts = ttsAdapters.get(provider);
  requireCondition(tts, 'TTS_ADAPTER', `Unsupported TTS provider ${provider}`, 3);
  requireProviderAllowed(provider);
  const voiceId = voiceInput?.trim() || (provider === defaultProvider ? defaultEdgeVoice : '');
  requireCondition(voiceId.length > 0, 'OPTION', `Pass --voice <id> when using --provider ${provider}`);
  const voice: Voice = { provider, voice: voiceId };
  tts.validate(voice);
  return voice;
}

function buildStoryboardFromInspection(
  inspection: PresentationInspection,
  deckRef: string,
  voice: Voice,
  isFlowDeck: boolean,
): { storyboard: Record<string, unknown>; narratedSlides: number; unusedClickMarkerSlides: string[] } {
  const usedIds = new Set<string>();
  const allocateId = (base: string, fallback = 'item'): string => {
    const stem = sanitizeId(base, fallback);
    if (!usedIds.has(stem)) {
      usedIds.add(stem);
      return stem;
    }
    let suffix = 2;
    while (usedIds.has(`${stem}-${suffix}`)) suffix++;
    const candidate = `${stem}-${suffix}`;
    usedIds.add(candidate);
    return candidate;
  };

  const flowId = isFlowDeck ? allocateId('app', 'flow') : undefined;
  const narration: Narration[] = [];
  const scenes: Storyboard['scenes'] = [];
  const unusedClickMarkerSlides: string[] = [];
  let narratedSlides = 0;

  for (const slide of inspection.slides) {
    const base = sanitizeId(slide.id, `slide-${slide.index}`);
    const sceneId = allocateId(base, `slide-${slide.index}`);
    const actions: Action[] = [];
    const revealDuration = (click: number) => Math.max(0, Math.round(slide.click_durations_ms?.[click - 1] ?? defaultRevealMs));
    const notes = slide.notes;
    let slideHasNarration = false;

    const addSpeech = (stem: string, text: string) => {
      const segmentId = allocateId(`narration-${stem}`, `narration-${slide.index}`);
      narration.push({ id: segmentId, text });
      actions.push({ id: allocateId(`say-${stem}`, `say-${slide.index}`), type: 'speak', segment: segmentId });
      slideHasNarration = true;
    };

    const addHold = (stem: string, durationMs: number) => {
      actions.push({ id: allocateId(`hold-${stem}`, `hold-${slide.index}`), type: 'hold', duration_ms: durationMs });
    };

    const addReveal = (click: number) => {
      const durationMs = revealDuration(click);
      actions.push({
        id: allocateId(`reveal-${base}-${click}`, `reveal-${slide.index}-${click}`),
        type: 'reveal',
        click,
        ...(durationMs > 0 ? { duration_ms: durationMs } : {}),
      });
    };

    if (slide.clicks > 0 && notes && clickMarkerPattern.test(notes)) {
      const rawChunks = notes.split(clickMarkerPattern).map(part => part.trim());
      const chunks = rawChunks.slice(0, slide.clicks + 1);
      if (rawChunks.length > slide.clicks + 1) {
        const overflow = rawChunks.slice(slide.clicks + 1).filter(Boolean);
        if (overflow.length) {
          chunks[slide.clicks] = [chunks[slide.clicks], ...overflow].filter(Boolean).join('\n\n');
        }
      }
      for (let click = 0; click <= slide.clicks; click++) {
        if (click > 0) addReveal(click);
        const chunk = chunks[click];
        if (chunk) addSpeech(click === 0 ? base : `${base}-${click}`, chunk);
        else if (click > 0) addHold(`${base}-${click}`, clickHoldMs);
      }
      if (actions.at(-1)?.type === 'speak') addHold(`${base}-end`, trailingHoldMs);
    } else if (slide.clicks > 0 && notes) {
      addSpeech(base, notes);
      for (let click = 1; click <= slide.clicks; click++) {
        addReveal(click);
        addHold(`${base}-${click}`, clickHoldMs);
      }
    } else if (slide.clicks > 0) {
      addHold(`${base}-intro`, clickHoldMs);
      for (let click = 1; click <= slide.clicks; click++) {
        addReveal(click);
        addHold(`${base}-${click}`, clickHoldMs);
      }
    } else if (notes) {
      const cleaned = clickMarkerPattern.test(notes)
        ? notes.split(clickMarkerPattern).map(part => part.trim()).filter(Boolean).join('\n\n')
        : notes;
      if (clickMarkerPattern.test(notes)) unusedClickMarkerSlides.push(slide.id);
      if (cleaned) {
        addSpeech(base, cleaned);
        addHold(`${base}-end`, trailingHoldMs);
      } else {
        addHold(base, silentHoldMs);
      }
    } else {
      addHold(base, silentHoldMs);
    }

    if (slideHasNarration) narratedSlides++;
    scenes.push(
      flowId
        ? { id: sceneId, flow: flowId, beat: slide.id, actions }
        : { id: sceneId, slide: slide.id, actions },
    );
  }

  return {
    storyboard: {
      version: 1,
      ...(flowId ? { flows: [{ id: flowId, src: deckRef }] } : { deck: deckRef }),
      voice,
      ...(narration.length > 0 ? { narration } : {}),
      scenes,
    },
    narratedSlides,
    unusedClickMarkerSlides,
  };
}

async function initStarterProject(options: InitOptions): Promise<InitResult> {
  if (options.output !== undefined) {
    requireCondition(
      !/^\.ya?ml$/i.test(extname(options.output)),
      'OPTION',
      '--output without --deck must be a directory path (pass --deck <file> to write a storyboard file)',
    );
  }
  const targetDir = resolve(options.output ?? '.');
  const deckDest = join(targetDir, 'slides.md');
  const storyboardDest = join(targetDir, 'slidevideo.yaml');
  for (const existing of [deckDest, storyboardDest]) {
    requireCondition(
      Boolean(options.force) || !existsSync(existing),
      'OUTPUT_EXISTS',
      `Starter file already exists at ${existing}. Pass --force to overwrite, --output <directory> to scaffold elsewhere, or --deck <file> to initialize from an existing deck.`,
    );
  }

  const voice = resolveInitVoice(options.provider, options.voice);
  const starterDeck = await readFile(packagePath('starter', 'slides.md'), 'utf8');
  const rawStarterYaml = await readFile(packagePath('starter', 'slidevideo.yaml'), 'utf8');
  const parsedStarter = parse(rawStarterYaml) as Record<string, unknown>;
  const voiceMatchesStarter =
    voice.provider === defaultProvider && voice.voice === defaultEdgeVoice && !voice.options;
  const yamlText = voiceMatchesStarter
    ? rawStarterYaml
    : stringify({ ...parsedStarter, voice }, { lineWidth: 100 });

  const validated = validateStoryboard(parse(yamlText), storyboardDest);
  await mkdir(targetDir, { recursive: true });
  await writeFile(deckDest, starterDeck, 'utf8');
  await writeFile(storyboardDest, yamlText, 'utf8');

  return {
    version: 1,
    command: 'init',
    status: 'completed',
    starter: true,
    deck: deckDest,
    output: storyboardDest,
    slides: validated.scenes.length,
    narrated_slides: validated.narration.length > 0 ? validated.scenes.length : 0,
    voice,
    warnings: [],
  };
}

export async function initStoryboard(options: InitOptions): Promise<InitResult> {
  const inputs = [options.deck, options.diagram, options.flow, options.card].filter(value => value !== undefined);
  if (!inputs.length) return initStarterProject(options);
  requireCondition(inputs.length === 1 && inputs[0].trim(), 'OPTION', 'Specify one nonempty --deck, --diagram, --flow or --card.');
  const url = options.flow && /^https?:\/\//i.test(options.flow) ? options.flow : undefined;
  if (options.flow) requireCondition(url ? URL.canParse(url) : /\.flow\.mjs$/i.test(options.flow), 'OPTION', 'Use an HTTP(S) URL or .flow.mjs file for --flow.');
  const file = url || options.card ? undefined : resolve(inputs[0]);
  const output = resolve(options.output ?? join(file ? dirname(file) : '.', 'slidevideo.yaml'));
  requireCondition(/^\.ya?ml$/i.test(extname(output)), 'OPTION', '--output for init must end with .yaml or .yml');
  requireCondition(
    Boolean(options.force) || !existsSync(output),
    'OUTPUT_EXISTS',
    `Storyboard already exists at ${output}. Pass --force to overwrite or --output <file> to write elsewhere.`,
  );

  const voice = resolveInitVoice(options.provider, options.voice);
  if (options.diagram || options.card || url) {
    if (options.diagram) {
      requireCondition(/\.(svg|excalidraw|mmd)$/i.test(options.diagram) && (await stat(options.diagram).catch(() => undefined))?.isFile(),
        'OPTION', 'Use an existing .svg, .excalidraw or .mmd file for --diagram.');
    }
    const scene = options.diagram ? { diagram: relativeDeckPath(output, resolve(options.diagram)) }
      : url ? { flow: 'demo', beat: 'home' } : { card: { layout: 'title', title: options.card } };
    const source = {
      version: 1, voice,
      ...(url && { flows: [{ id: 'demo', url, beats: [{ id: 'home' }] }] }),
      scenes: [{ id: 'opening', ...scene, duration_ms: silentHoldMs }],
    };
    const yaml = stringify(source);
    validateStoryboard(parse(yaml), output);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, yaml, 'utf8');
    return { version: 1, command: 'init', status: 'completed', output, slides: 1, narrated_slides: 0, voice, warnings: [] };
  }
  const deck = file!;
  const adapter = presentationAdapter(deck);
  let inspection: PresentationInspection;
  try {
    inspection = await adapter.inspect(deck);
    if (inspection.slides.some(slide => slide.clicks_known === false) && adapter.inspectTargets) {
      const targets = await adapter.inspectTargets(deck, inspection.dimensions ?? defaultViewport);
      const clicksBySlide = new Map((targets ?? []).map(entry => [entry.slide, entry.clicks]));
      inspection = {
        ...inspection,
        slides: inspection.slides.map(slide => {
          if (slide.clicks_known !== false) return slide;
          const mountedClicks = clicksBySlide.get(slide.id);
          return typeof mountedClicks === 'number' && Number.isInteger(mountedClicks) && mountedClicks >= 0
            ? { ...slide, clicks: mountedClicks, clicks_known: true }
            : slide;
        }),
      };
    }
  } finally {
    await adapter.cleanup();
  }

  const isFlowDeck = /^\.(mjs|js)$/i.test(extname(deck));
  const deckRef = relativeDeckPath(output, deck);
  const { storyboard, narratedSlides, unusedClickMarkerSlides } = buildStoryboardFromInspection(inspection, deckRef, voice, isFlowDeck);
  const yamlText = stringify(storyboard, { lineWidth: 100 });
  const validated = validateStoryboard(parse(yamlText), output);
  const validationStory = isFlowDeck ? projectFlowStoryboard(validated, validated.flows![0].id)! : validated;
  await adapter.validate(validationStory, inspection);

  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, yamlText, 'utf8');

  const warnings: string[] = [];
  if (narratedSlides === 0) {
    warnings.push('No speaker notes were found in this deck. Generated slides use silent holds until you add speaker notes or edit narration in slidevideo.yaml.');
  }
  if (unusedClickMarkerSlides.length > 0) {
    warnings.push(`Removed [click] markers from speaker notes on slides without reveal clicks (${unusedClickMarkerSlides.join(', ')}).`);
  }
  if (inspection.slides.some(slide => slide.clicks_known === false)) {
    warnings.push('Slides without explicit click bounds require runtime reveal checks before recording.');
  }
  if ((inspection.unsupported?.length ?? 0) > 0) {
    warnings.push('Deck contains unsupported native features. Adjust the deck before production.');
  }
  if (inspection.media_ids.length > 0) {
    warnings.push(`Deck contains media elements (${inspection.media_ids.join(', ')}). Add media entries and play actions in slidevideo.yaml if you want to play them.`);
  }

  return {
    version: 1,
    command: 'init',
    status: 'completed',
    deck,
    output,
    slides: inspection.slides.length,
    narrated_slides: narratedSlides,
    voice,
    warnings,
  };
}
