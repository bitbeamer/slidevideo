import { access } from 'node:fs/promises';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { normalizeSpeakerNotes, type PresentationInspection, type Storyboard, type Schedule, type Viewport } from '../contracts.js';
import { extractMarkdownResources } from '../resource-extract.js';
import { isSlideScene, slideSceneCues } from '../standalone-media.js';
import { slidevInputs } from './slidev-inputs.js';
import { resolveSlidevPackage } from './slidev-runtime.js';
import { requireCondition, ProductionError } from '../errors.js';
type LoadedDeck = {
  slides: { frontmatter: Record<string, unknown>; content: string; note?: string }[];
  headmatter: Record<string, unknown>;
  files: string[];
  errors: string[];
};
async function loadDeck(deck: string): Promise<LoadedDeck> {
  const child = fork(fileURLToPath(new URL('./slidev-server.js', import.meta.url)), [deck, 'inspect'], { cwd: dirname(deck), stdio: ['ignore', 'ignore', 'pipe', 'ipc'], execArgv: [] });
  let diagnostics = '';
  child.stderr!.on('data', data => { diagnostics = (diagnostics + data.toString()).slice(-4000); });
  const stop = () => { child.kill('SIGKILL'); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  const timer = setTimeout(stop, 120000);
  try {
    return await new Promise<LoadedDeck>((resolve, reject) => {
      child.once('message', (data: LoadedDeck) => resolve(data));
      child.once('error', error => reject(new ProductionError('DECK_SYNTAX', `Cannot load Slidev deck ${deck}: ${error.message}`)));
      child.once('exit', (code, signal) => {
        const tagged = diagnostics.match(/\[(SLIDEV_MISSING|SLIDEV_INCOMPATIBLE)\]\s*([^\r\n]+)/);
        if (tagged) {
          reject(new ProductionError(tagged[1], tagged[2].trim(), 3));
          return;
        }
        reject(new ProductionError('DECK_SYNTAX', `Cannot load Slidev deck ${deck}: ${diagnostics || `loader exited ${code ?? signal}`}`));
      });
    });
  } finally {
    clearTimeout(timer); process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop);
    if (child.exitCode === null) stop();
  }
}
export async function inspectSlidev(deck: string): Promise<PresentationInspection> {
  try { await access(deck); } catch { throw new ProductionError('MISSING_DECK', `Cannot read deck ${deck}`); }
  resolveSlidevPackage(deck);
  const parsed = await loadDeck(deck);
  requireCondition(parsed.errors.length === 0, 'DECK_SYNTAX', parsed.errors.join('\n'));
  const slides = parsed.slides.map((slide, index) => {
    const notes = normalizeSpeakerNotes(slide.note);
    const resources = extractMarkdownResources(slide.content ?? '');
    const hasResources = Boolean(resources.links?.length || resources.snippets?.length);
    return {
      id: String(slide.frontmatter.name ?? `slide-${index + 1}`), index: index + 1,
      clicks: Number(slide.frontmatter.clicks ?? 0), clicks_known: slide.frontmatter.clicks != null,
      ...(notes ? { notes } : {}),
      ...(hasResources ? { resources } : {}),
    };
  });
  requireCondition(new Set(slides.map(s => s.id)).size === slides.length, 'SLIDE_ID', 'Slide names must be unique');
  const media_ids = parsed.slides.flatMap(slide => [...slide.content.matchAll(/<(?:video|audio)\b[^>]*\bid=["']([^"']+)["']/g)].map(match => match[1]));
  return { slides, media_ids, files: await slidevInputs(deck, parsed.headmatter, parsed.files), capabilities: ['slide', 'reveal', 'play', 'camera:slide', 'camera:region', 'camera:element', 'camera:text', 'highlight:region', 'highlight:element', 'highlight:text', 'underline:region', 'underline:element', 'underline:text', 'spotlight:region', 'spotlight:element', 'spotlight:text', 'laser:path', 'laser:region', 'laser:element', 'laser:text', 'stamp:point', 'stamp:region', 'stamp:element', 'stamp:text', 'arrow:connector', 'arrow:region', 'arrow:element', 'arrow:text'] };
}
export function validateSlidev(story: Storyboard, inspection: PresentationInspection, options?: { viewport?: Viewport; schedule?: Schedule }) {
  const schedule = options?.schedule;
  const slideScenes = story.scenes.filter(isSlideScene);
  const slideSceneIds = new Set(slideScenes.map(scene => scene.id));
  for (const scene of slideScenes) {
    requireCondition(inspection.slides.some(s => s.id === scene.slide), 'SLIDE_REFERENCE', `Scene ${scene.id} has unknown slide ${scene.slide}`);
  }
  for (const annotation of story.annotations) {
    if (!slideSceneIds.has(annotation.scene)) continue;
    const targets = annotation.target.type === 'path'
      ? annotation.target.points.flatMap(point => 'target' in point ? [point.target] : [])
      : annotation.target.type === 'connector'
        ? [annotation.target.from, annotation.target.to].flatMap(ep => 'target' in ep ? [ep.target] : [])
        : [annotation.target];
    for (const target of targets) {
      requireCondition(
        target.type !== 'shape' && !(target.type === 'text' && target.container?.type === 'shape'),
        'ANNOTATION_TARGET',
        `Annotation ${annotation.id} uses a PowerPoint shape target unsupported by Slidev`,
        3,
        { annotation: annotation.id },
      );
      requireCondition(
        target.type !== 'role',
        'ANNOTATION_TARGET',
        `Annotation ${annotation.id} uses an ARIA role target supported only on Playwright web app flows`,
        3,
        { annotation: annotation.id },
      );
    }
  }
  const actions = [...slideScenes.flatMap(s => s.actions), ...slideSceneCues(story).map(c => ({ ...c.action, id: c.id }))];
  for (const action of actions) {
    if (action.type === 'slide') requireCondition(inspection.slides.some(s => s.id === action.target), 'SLIDE_REFERENCE', `Unknown slide ${action.target}`);
    if (action.type === 'play') requireCondition(inspection.media_ids.includes(action.media), 'MEDIA_TARGET', `Deck has no media element ${action.media}`, 3);
    if (action.type === 'camera') {
      const target = action.target;
      requireCondition(
        target.type !== 'shape' && !(target.type === 'text' && target.container?.type === 'shape'),
        'CAMERA_TARGET',
        `Camera ${action.id} uses a PowerPoint shape target unsupported by Slidev`,
        3,
        { camera: action.id },
      );
      requireCondition(
        target.type !== 'role',
        'CAMERA_TARGET',
        `Camera ${action.id} uses an ARIA role target supported only on Playwright web app flows`,
        3,
        { camera: action.id },
      );
    }
  }
  const slides = new Map(inspection.slides.map(slide => [slide.id, slide]));
  const sequence = schedule
    ? schedule.actions.filter(item => slideSceneIds.has(item.scene)).map(item => item.action)
    : slideScenes.flatMap(scene => [{ id: `${scene.id}:slide`, type: 'slide' as const, target: scene.slide, duration_ms: 0 }, ...scene.actions]);
  let active: string | undefined;
  let click = 0;
  const pendingNavigation = !schedule && story.cues.some(cue => cue.action.type === 'slide');
  for (const action of sequence) {
    if (action.type === 'slide') { active = action.target; click = 0; }
    if (action.type === 'reveal' && !pendingNavigation) {
      const slide = active ? slides.get(active) : undefined;
      requireCondition(slide && (slide.clicks_known === false || action.click <= slide.clicks) && action.click > click, 'REVEAL_TARGET', `Reveal ${action.id} has unsupported click ${action.click} on slide ${active}`, 3, { action: action.id });
      click = action.click;
    }
  }

}
