import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from 'playwright';
import type {
  PresentationAdapter,
  PresentationInspection,
  ProductionOptions,
  ProgressReporter,
  Schedule,
  Storyboard,
  Viewport,
  VisualArtifact,
} from '../contracts.js';
import { ProductionError } from '../errors.js';
import { extractHtmlResources } from '../resource-extract.js';
import {
  HTML_DECK_CAPABILITIES,
  discoverDeckAssetFiles,
  executeHtmlDeckCapture,
  inspectHtmlDeckTargets,
  startHtmlDeckPreview,
  startHtmlDeckServer,
  validateHtmlDeck,
  type HtmlDeckDriver,
  type HtmlDeckServer,
} from './html-deck.js';

export function parseRevealSlides(html: string): PresentationInspection['slides'] {
  // Scan <section> tags with a stack so nested vertical stacks yield every leaf <section>
  const slides: PresentationInspection['slides'] = [];
  const tokenPattern = /<section\b([^>]*)>|<\/section>/gi;
  const stack: { attrs: string; contentStart: number; hasChild: boolean }[] = [];
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = tokenPattern.exec(html)) !== null) {
    if (match[0].startsWith('</')) {
      const open = stack.pop();
      if (!open || open.hasChild) continue;
      const inner = html.slice(open.contentStart, match.index);
      index++;
      const nameMatch = open.attrs.match(/\b(?:data-name|id)\s*=\s*["']([^"']+)["']/i);
      const id = nameMatch?.[1]?.trim() || `slide-${index}`;
      const fragments = (inner.match(/\bclass\s*=\s*["'][^"']*\bfragment\b[^"']*["']/gi) ?? []).length;
      const resources = extractHtmlResources(inner);
      const hasResources = Boolean(resources.links?.length || resources.snippets?.length);
      slides.push({ id, index, clicks: fragments, clicks_known: true, ...(hasResources ? { resources } : {}) });
    } else {
      if (stack.length > 0) stack[stack.length - 1].hasChild = true;
      stack.push({ attrs: match[1] ?? '', contentStart: tokenPattern.lastIndex, hasChild: false });
    }
  }
  return slides;
}

const REVEAL_STAGE_EXPR = `(index) => {
  const viewport = document.querySelector('.reveal') || document.body;
  const sections = Array.from(document.querySelectorAll('.reveal .slides section, section')).filter(s => !s.querySelector('section'));
  const active = document.querySelector('.reveal .slides section.present:not(.stack)') || sections[Math.max(0, index - 1)] || sections[0];
  if (!active) throw new Error('Active Reveal.js slide is unavailable');
  return { viewport, stage: active, cameraTarget: active };
}`;

const revealDriver: HtmlDeckDriver = {
  adapterId: 'reveal',
  version: '1.0.0',
  stageSelectorExpr: REVEAL_STAGE_EXPR,
  async navigate(page: Page, slideIndex: number, click: number) {
    await page.evaluate(async ({ idx, frag }: { idx: number; frag: number }) => {
      const w = window as unknown as { Reveal?: { slide(h: number, v?: number, f?: number): void; isReady?: () => boolean } };
      const topSections = Array.from(document.querySelectorAll<HTMLElement>('.reveal .slides > section'));
      const coords: { el: HTMLElement; h: number; v: number }[] = [];
      if (topSections.length) {
        topSections.forEach((sec, h) => {
          const children = Array.from(sec.querySelectorAll<HTMLElement>(':scope > section'));
          if (children.length) {
            children.forEach((child, v) => coords.push({ el: child, h, v }));
          } else {
            coords.push({ el: sec, h, v: 0 });
          }
        });
      } else {
        Array.from(document.querySelectorAll<HTMLElement>('section'))
          .filter(s => !s.querySelector('section'))
          .forEach((el, h) => coords.push({ el, h, v: 0 }));
      }
      const targetIndex = Math.max(0, Math.min(coords.length - 1, idx - 1));
      const target = coords[targetIndex];
      if (w.Reveal && typeof w.Reveal.slide === 'function' && target) {
        w.Reveal.slide(target.h, target.v, frag > 0 ? frag - 1 : -1);
      } else {
        coords.forEach(({ el: sec }, i) => {
          const active = i === targetIndex;
          sec.classList.toggle('present', active);
          sec.style.display = active ? '' : 'none';
          if (active) {
            const frags = Array.from(sec.querySelectorAll<HTMLElement>('.fragment'));
            frags.forEach((el, fi) => {
              el.classList.toggle('visible', fi < frag);
              el.style.visibility = fi < frag ? 'visible' : 'hidden';
            });
          }
        });
      }
      // Wait for any Reveal CSS slide/fragment transitions on the target section to settle
      if (target) {
        const settleTargets = [target.el, target.el.parentElement].filter((el): el is HTMLElement => Boolean(el));
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        const animations = settleTargets.flatMap(el => (typeof el.getAnimations === 'function' ? el.getAnimations() : []));
        if (animations.length) {
          await Promise.race([
            Promise.all(animations.map(anim => anim.finished.catch(() => {}))),
            new Promise<void>(resolve => setTimeout(resolve, 2000)),
          ]);
        }
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      }
    }, { idx: slideIndex, frag: click });
  },
};

export class RevealAdapter implements PresentationAdapter {
  id = 'reveal';
  version = '1.0.0';

  private server?: HtmlDeckServer;
  private inspection?: PresentationInspection;
  private schedule?: Schedule;
  private directory?: string;
  private options?: ProductionOptions;

  async inspect(deck: string): Promise<PresentationInspection> {
    const filePath = resolve(deck);
    const html = await readFile(filePath, 'utf8');
    const slides = parseRevealSlides(html);
    if (!slides.length) {
      throw new ProductionError('DECK_SYNTAX', `Reveal.js deck ${deck} contains no <section> slides`, 2);
    }
    return {
      slides,
      media_ids: [],
      files: discoverDeckAssetFiles(filePath, html),
      capabilities: [...HTML_DECK_CAPABILITIES, 'deck:reveal'],
    };
  }

  async inspectTargets(deck: string, viewport: Viewport): Promise<PresentationInspection['annotation_targets']> {
    const filePath = resolve(deck);
    const inspection = await this.inspect(filePath);
    const server = await startHtmlDeckServer(filePath, () => readFile(filePath, 'utf8'));
    try {
      return await inspectHtmlDeckTargets(revealDriver, server.origin, inspection, viewport);
    } finally {
      await server.close();
    }
  }

  validate(storyboard: Storyboard, inspection: PresentationInspection, options?: { viewport?: Viewport; schedule?: Schedule }): void {
    validateHtmlDeck('RevealAdapter', storyboard, inspection, options);
  }

  async prepare(storyboard: Storyboard, schedule: Schedule, directory: string, options?: ProductionOptions): Promise<void> {
    const filePath = resolve(storyboard.deck!);
    this.inspection = await this.inspect(filePath);
    this.schedule = schedule;
    this.directory = directory;
    this.options = options ?? { verify_timing: false, output: { width: 1920, height: 1080, fps: 30 } };
    this.server = await startHtmlDeckServer(filePath, () => readFile(filePath, 'utf8'));
  }

  async execute(progress?: ProgressReporter): Promise<VisualArtifact> {
    if (!this.server || !this.inspection || !this.schedule || !this.directory || !this.options) {
      throw new ProductionError('ADAPTER_STATE', 'RevealAdapter must be prepared before execute', 5);
    }
    return executeHtmlDeckCapture(revealDriver, this.server.origin, this.inspection, this.schedule, this.directory, this.options, progress);
  }

  async startPreview(storyboard: Storyboard, schedule: Schedule, _directory: string, origin: string): Promise<{ url: string }> {
    const filePath = resolve(storyboard.deck!);
    const inspection = await this.inspect(filePath);
    await this.cleanup();
    const started = await startHtmlDeckPreview(filePath, revealDriver, inspection, schedule, origin, () => readFile(filePath, 'utf8'));
    this.server = started.server;
    return { url: started.url };
  }

  async cleanup(): Promise<void> {
    await this.server?.close();
    this.server = undefined;
  }
}
