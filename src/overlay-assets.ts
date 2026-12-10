import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { loadImage } from '@napi-rs/canvas';
import { SaxesParser } from 'saxes';
import type { ImageOverlay } from './contracts.js';
import { ProductionError } from './errors.js';
import { digest } from './media.js';

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const svgElements = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const svgAttributes = new Set([
  'xmlns', 'viewBox', 'width', 'height', 'preserveAspectRatio',
  'd', 'points', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'rx', 'ry', 'cx', 'cy', 'r',
  'transform', 'fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width',
  'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-dasharray', 'stroke-dashoffset', 'opacity',
]);
const svgPaint = /^(?:none|#[\da-f]{3,8}|[a-z]+|rgba?\([\d.%,\s]+\))$/i;

function validateSvg(source: string) {
  const parser = new SaxesParser();
  let depth = 0;
  parser.on('doctype', () => { throw new Error('SVG document types are unsupported'); });
  parser.on('processinginstruction', () => { throw new Error('SVG processing instructions are unsupported'); });
  parser.on('cdata', () => { throw new Error('SVG CDATA is unsupported'); });
  parser.on('text', text => { if (text.trim()) throw new Error('SVG text is unsupported. Convert text to paths.'); });
  parser.on('opentag', tag => {
    if (!svgElements.has(tag.name) || (tag.name === 'svg') !== (depth === 0)) {
      throw new Error(`Unsupported SVG element <${tag.name}>`);
    }
    depth++;
    for (const [name, value] of Object.entries(tag.attributes)) {
      if (!svgAttributes.has(name) ||
        (name === 'xmlns' && (depth !== 1 || value !== 'http://www.w3.org/2000/svg')) ||
        ((name === 'fill' || name === 'stroke') && !svgPaint.test(value.trim()))) {
        throw new Error(`Unsupported SVG attribute or value for ${name}`);
      }
    }
  });
  parser.on('closetag', () => { depth--; });
  parser.write(source).close();
}

export async function loadOverlayImage(overlay: Pick<ImageOverlay, 'id' | 'src'>, expectedHash?: string) {
  try {
    const bytes = await readFile(overlay.src);
    if (expectedHash !== undefined && digest(bytes) !== expectedHash) throw new Error('Asset changed during this run. Start a new run.');
    if (extname(overlay.src).toLowerCase() === '.svg') validateSvg(bytes.toString('utf8'));
    else if (!bytes.subarray(0, pngSignature.length).equals(pngSignature)) throw new Error('Expected PNG image data');
    const image = await loadImage(bytes);
    if (!image.width || !image.height) throw new Error('Image must have positive dimensions');
    return image;
  } catch (error) {
    throw new ProductionError('OVERLAY_ASSET', `Overlay ${overlay.id}: cannot read ${overlay.src}: ${(error as Error).message}`);
  }
}
