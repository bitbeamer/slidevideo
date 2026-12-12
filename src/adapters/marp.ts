import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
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
import { packagePath } from '../installation.js';
import { extractMarkdownResources } from '../resource-extract.js';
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

export function isMarpDeck(filePath: string): boolean {
  try {
    const raw = readFileSync(filePath, 'utf8').slice(0, 1024);
    const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fm) return false;
    return /^\s*marp\s*:\s*true\b/m.test(fm[1]);
  } catch {
    return false;
  }
}

async function loadMarpCore(fromDir: string): Promise<{ new(opts?: Record<string, unknown>): { render(md: string): { html: string; css: string; comments?: string[][] } } }> {
  const roots = [fromDir, packagePath()];
  for (const root of roots) {
    try {
      const req = createRequire(join(root, 'package.json'));
      const resolved = req.resolve('@marp-team/marp-core');
      const mod = await import(resolved) as { Marp?: unknown; default?: unknown };
      const Ctor = mod.Marp ?? mod.default;
      if (typeof Ctor === 'function') {
        return Ctor as { new(opts?: Record<string, unknown>): { render(md: string): { html: string; css: string; comments?: string[][] } } };
      }
    } catch {
      // try next root
    }
  }
  throw new ProductionError(
    'MARP_MISSING',
    'Marp decks (marp: true) require @marp-team/marp-core. Install it in your project with: npm install @marp-team/marp-core',
    3,
  );
}

export function parseMarpSlides(markdown: string): PresentationInspection['slides'] {
  const withoutFm = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const lines = withoutFm.split(/\r?\n/);
  const parts: string[] = [];
  let current: string[] = [];
  let fenceChar = '';
  let fenceLen = 0;
  for (const line of lines) {
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fenceChar) {
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && /^\s*$/.test(line.slice(fenceMatch[0].length))) {
        fenceChar = '';
        fenceLen = 0;
      }
      current.push(line);
      continue;
    }
    if (!fenceChar && /^\s{0,3}(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      parts.push(current.join('\n'));
      current = [];
      continue;
    }
    current.push(line);
  }
  parts.push(current.join('\n'));
  return parts.map((chunk, i) => {
    const nameMatch = chunk.match(/<!--\s*_?(?:name|id)\s*:\s*([a-zA-Z0-9_-]+)\s*-->/);
    const id = nameMatch?.[1] ?? `slide-${i + 1}`;
    const resources = extractMarkdownResources(chunk);
    const hasResources = Boolean(resources.links?.length || resources.snippets?.length);
    return { id, index: i + 1, clicks: 0, clicks_known: true, ...(hasResources ? { resources } : {}) };
  });
}

function slidesFromMarpRender(rendered: { html: string; comments?: string[][] }): PresentationInspection['slides'] {
  const count = rendered.comments?.length
    ?? (rendered.html.match(/<section\b/gi) ?? []).length;
  const slides: PresentationInspection['slides'] = [];
  for (let i = 0; i < count; i++) {
    const slideComments = rendered.comments?.[i] ?? [];
    let id = `slide-${i + 1}`;
    for (const comment of slideComments) {
      const match = comment.match(/^\s*_?(?:name|id)\s*:\s*([a-zA-Z0-9_-]+)\s*$/);
      if (match) {
        id = match[1];
        break;
      }
    }
    slides.push({ id, index: i + 1, clicks: 0, clicks_known: true });
  }
  return slides;
}

export async function compileMarpHtml(deckPath: string): Promise<string> {
  const markdown = await readFile(deckPath, 'utf8');
  const Marp = await loadMarpCore(dirname(deckPath));
  const marp = new Marp({ html: true });
  const { html, css } = marp.render(markdown);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Marp Presentation</title>
<style>
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #000; }
.marpit { position: relative; width: 100vw; height: 100vh; overflow: hidden; }
.marpit > svg[data-marpit-svg],
.marpit > section { position: absolute; inset: 0; width: 100%; height: 100%; display: none; }
.marpit > svg[data-marpit-svg].sv-active,
.marpit > section.sv-active { display: block; }
${css}
</style>
</head>
<body>${html}</body>
</html>`;
}

const MARP_STAGE_EXPR = `(index) => {
  const viewport = document.querySelector('.marpit') || document.body;
  const slides = Array.from(document.querySelectorAll('.marpit > svg[data-marpit-svg], .marpit > section'));
  const active = slides[Math.max(0, index - 1)] || slides[0];
  if (!active) throw new Error('Active Marp slide is unavailable');
  return { viewport, stage: active, cameraTarget: active };
}`;

const marpDriver: HtmlDeckDriver = {
  adapterId: 'marp',
  version: '1.0.0',
  stageSelectorExpr: MARP_STAGE_EXPR,
  async navigate(page: Page, slideIndex: number) {
    await page.evaluate((idx: number) => {
      const slides = Array.from(document.querySelectorAll<HTMLElement>('.marpit > svg[data-marpit-svg], .marpit > section'));
      slides.forEach((el, i) => el.classList.toggle('sv-active', i === idx - 1));
    }, slideIndex);
  },
};

export class MarpAdapter implements PresentationAdapter {
  id = 'marp';
  version = '1.0.0';

  private server?: HtmlDeckServer;
  private inspection?: PresentationInspection;
  private schedule?: Schedule;
  private directory?: string;
  private options?: ProductionOptions;

  async inspect(deck: string): Promise<PresentationInspection> {
    const filePath = resolve(deck);
    const markdown = await readFile(filePath, 'utf8');
    const Marp = await loadMarpCore(dirname(filePath));
    const rendered = new Marp({ html: true }).render(markdown);
    const parsedSlides = parseMarpSlides(markdown);
    const slides = slidesFromMarpRender(rendered).map((slide, index) => {
      const resources = parsedSlides[index]?.resources;
      return resources ? { ...slide, resources } : slide;
    });
    if (!slides.length) {
      throw new ProductionError('DECK_SYNTAX', `Marp deck ${deck} contains no slides`, 2);
    }
    return {
      slides,
      media_ids: [],
      files: discoverDeckAssetFiles(filePath, markdown),
      capabilities: [...HTML_DECK_CAPABILITIES, 'deck:marp'],
    };
  }

  async inspectTargets(deck: string, viewport: Viewport): Promise<PresentationInspection['annotation_targets']> {
    const filePath = resolve(deck);
    const inspection = await this.inspect(filePath);
    const server = await startHtmlDeckServer(filePath, () => compileMarpHtml(filePath));
    try {
      return await inspectHtmlDeckTargets(marpDriver, server.origin, inspection, viewport);
    } finally {
      await server.close();
    }
  }

  validate(storyboard: Storyboard, inspection: PresentationInspection, options?: { viewport?: Viewport; schedule?: Schedule }): void {
    validateHtmlDeck('MarpAdapter', storyboard, inspection, options);
  }

  async prepare(storyboard: Storyboard, schedule: Schedule, directory: string, options?: ProductionOptions): Promise<void> {
    const filePath = resolve(storyboard.deck!);
    this.inspection = await this.inspect(filePath);
    this.schedule = schedule;
    this.directory = directory;
    this.options = options ?? { verify_timing: false, output: { width: 1920, height: 1080, fps: 30 } };
    this.server = await startHtmlDeckServer(filePath, () => compileMarpHtml(filePath));
  }

  async execute(progress?: ProgressReporter): Promise<VisualArtifact> {
    if (!this.server || !this.inspection || !this.schedule || !this.directory || !this.options) {
      throw new ProductionError('ADAPTER_STATE', 'MarpAdapter must be prepared before execute', 5);
    }
    return executeHtmlDeckCapture(marpDriver, this.server.origin, this.inspection, this.schedule, this.directory, this.options, progress);
  }

  async startPreview(storyboard: Storyboard, schedule: Schedule, _directory: string, origin: string): Promise<{ url: string }> {
    const filePath = resolve(storyboard.deck!);
    const inspection = await this.inspect(filePath);
    await this.cleanup();
    const started = await startHtmlDeckPreview(filePath, marpDriver, inspection, schedule, origin, () => compileMarpHtml(filePath));
    this.server = started.server;
    return { url: started.url };
  }

  async cleanup(): Promise<void> {
    await this.server?.close();
    this.server = undefined;
  }
}
