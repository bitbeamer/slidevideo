import { GeminiAdapter } from './gemini.js';
import { ElevenLabsAdapter } from './elevenlabs.js';
import { EdgeAdapter } from './edge.js';
import { SlidevAdapter } from './slidev.js';
import { PowerPointAdapter } from './powerpoint.js';
import { WebAppAdapter } from './webapp.js';
import { RevealAdapter } from './reveal.js';
import { MarpAdapter, isMarpDeck } from './marp.js';
import { requireCondition } from '../errors.js';
import { extname } from 'node:path';
import type { PresentationAdapter, TtsAdapter } from '../contracts.js';
export const ttsAdapters = new Map<string, TtsAdapter>([new EdgeAdapter(), new ElevenLabsAdapter(), new GeminiAdapter()].map(adapter => [adapter.id, adapter]));
export const presentationAdapters = new Map<string, () => PresentationAdapter>([
  ['.md', () => new SlidevAdapter()],
  ['.html', () => new RevealAdapter()],
  ['.htm', () => new RevealAdapter()],
  ['.pptx', () => new PowerPointAdapter()],
  ['.mjs', () => new WebAppAdapter()],
  ['.js', () => new WebAppAdapter()],
]);
export function presentationAdapter(deck: string): PresentationAdapter {
  const ext = extname(deck).toLowerCase();
  if (ext === '.md' && isMarpDeck(deck)) return new MarpAdapter();
  const factory = presentationAdapters.get(ext);
  requireCondition(factory, 'PRESENTATION_ADAPTER', `Unsupported presentation ${extname(deck)}`, 3);
  return factory();
}
