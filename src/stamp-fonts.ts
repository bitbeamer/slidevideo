import { existsSync, readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { GlobalFonts, createCanvas } from '@napi-rs/canvas';
import type { Annotation, Branding, Scene, StampFont } from './contracts.js';
import { ProductionError } from './errors.js';
import { packagePath } from './installation.js';

export type BundledFontSpec = {
  key: StampFont;
  family: string;
  files: { file: string; style: 'normal' | 'italic'; unicodeRange: string }[];
};

export const BUNDLED_STAMP_FONTS: readonly BundledFontSpec[] = [
  {
    key: 'sans',
    family: 'SlideVideoSans',
    files: [
      { file: 'plus-jakarta-sans-latin-ext-5.woff2', style: 'normal', unicodeRange: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF' },
      { file: 'plus-jakarta-sans-latin-6.woff2', style: 'normal', unicodeRange: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
    ],
  },
  {
    key: 'mono',
    family: 'SlideVideoMono',
    files: [
      { file: 'jetbrains-mono-latin-ext-3.woff2', style: 'normal', unicodeRange: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF' },
      { file: 'jetbrains-mono-latin-4.woff2', style: 'normal', unicodeRange: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
    ],
  },
  {
    key: 'serif',
    family: 'SlideVideoSerif',
    files: [
      { file: 'instrument-serif-latin-ext-1.woff2', style: 'italic', unicodeRange: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF' },
      { file: 'instrument-serif-latin-2.woff2', style: 'italic', unicodeRange: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
    ],
  },
];

const allowedFontFiles = new Set(BUNDLED_STAMP_FONTS.flatMap(spec => spec.files.map(entry => entry.file)));

export function bundledFontPath(file: string): string | undefined {
  if (!allowedFontFiles.has(file)) return undefined;
  return packagePath('assets', 'fonts', file);
}

export function stampFontInputFiles(annotations: readonly Annotation[], branding?: Branding, scenes?: readonly Scene[]): string[] {
  const fonts = new Set<StampFont>();
  for (const annotation of annotations) {
    if (annotation.effect === 'stamp' && annotation.appearance.text !== undefined) {
      fonts.add(annotation.appearance.font ?? 'sans');
    }
  }
  if (branding) {
    fonts.add(branding.font ?? 'sans');
  }
  for (const scene of scenes ?? []) {
    if ('card' in scene && scene.card !== undefined) {
      fonts.add(scene.card.font ?? branding?.font ?? 'sans');
    }
    if (scene.branding && typeof scene.branding === 'object') {
      fonts.add(branding?.font ?? 'sans');
    }
  }
  const files: string[] = [];
  for (const spec of BUNDLED_STAMP_FONTS) {
    if (!fonts.has(spec.key)) continue;
    for (const entry of spec.files) files.push(packagePath('assets', 'fonts', entry.file));
  }
  return files;
}

export function stampFontFaceCss(baseUrl = ''): string {
  const prefix = baseUrl.replace(/\/$/, '');
  const rules: string[] = [];
  for (const spec of BUNDLED_STAMP_FONTS) {
    for (const entry of spec.files) {
      rules.push(
        `@font-face{font-family:'${spec.family}';src:url('${prefix}/fonts/${entry.file}') format('woff2');font-weight:400 800;font-style:${entry.style};font-display:block;unicode-range:${entry.unicodeRange};}`,
      );
    }
  }
  return rules.join('\n');
}

let registered = false;
let measureContext: ReturnType<ReturnType<typeof createCanvas>['getContext']> | undefined;

export function ensureStampFonts(): void {
  if (registered) return;
  for (const spec of BUNDLED_STAMP_FONTS) {
    for (const entry of spec.files) {
      const filePath = packagePath('assets', 'fonts', entry.file);
      if (!existsSync(filePath)) {
        throw new ProductionError('STAMP_FONT', `Bundled stamp font is missing: ${filePath}`, 3);
      }
      const key = GlobalFonts.registerFromPath(filePath, spec.family);
      if (!key) {
        throw new ProductionError('STAMP_FONT', `Failed to register bundled stamp font ${spec.family} from ${filePath}`, 3);
      }
    }
    if (!GlobalFonts.has(spec.family)) {
      throw new ProductionError('STAMP_FONT', `Bundled stamp font family ${spec.family} is unavailable after registration`, 3);
    }
  }
  registered = true;
}

const WOFF2_KNOWN_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG',
  'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC',
  'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc',
  'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat',
  'Gloc', 'Feat', 'Sill',
];

function readUIntBase128(buf: Buffer, state: { o: number }): number {
  let accum = 0;
  for (let i = 0; i < 5; i++) {
    const b = buf[state.o++];
    if (i === 0 && b === 0x80) throw new Error('Invalid WOFF2 base128 leading zero');
    accum = (accum << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) return accum >>> 0;
  }
  throw new Error('Invalid WOFF2 base128 overflow');
}

function woff2Codepoints(filePath: string): Set<number> {
  const buf = readFileSync(filePath);
  if (buf.toString('ascii', 0, 4) !== 'wOF2') {
    throw new ProductionError('STAMP_FONT', `Bundled stamp font is not a valid WOFF2 file: ${filePath}`, 3);
  }
  const numTables = buf.readUInt16BE(12);
  const totalCompressedSize = buf.readUInt32BE(20);
  const state = { o: 48 };
  const tables: { tag: string; transformLength: number }[] = [];
  for (let i = 0; i < numTables; i++) {
    const flags = buf[state.o++];
    const tagIdx = flags & 0x3f;
    const tag = tagIdx === 63 ? buf.toString('ascii', state.o, (state.o += 4)) : WOFF2_KNOWN_TAGS[tagIdx];
    const transformVersion = (flags >> 6) & 3;
    const origLength = readUIntBase128(buf, state);
    const hasTransform = (tag === 'glyf' || tag === 'loca') ? transformVersion !== 3 : transformVersion !== 0;
    const transformLength = hasTransform ? readUIntBase128(buf, state) : origLength;
    tables.push({ tag, transformLength });
  }
  const stream = brotliDecompressSync(buf.subarray(state.o, state.o + totalCompressedSize));
  let offset = 0;
  let cmap: Buffer | undefined;
  for (const table of tables) {
    if (table.tag === 'cmap') {
      cmap = stream.subarray(offset, offset + table.transformLength);
      break;
    }
    offset += table.transformLength;
  }
  const codepoints = new Set<number>();
  if (!cmap) return codepoints;
  const numSubtables = cmap.readUInt16BE(2);
  for (let i = 0; i < numSubtables; i++) {
    const subOff = cmap.readUInt32BE(4 + i * 8 + 4);
    const fmt = cmap.readUInt16BE(subOff);
    if (fmt === 4) {
      const segCount = cmap.readUInt16BE(subOff + 6) / 2;
      const endOff = subOff + 14;
      const startOff = endOff + segCount * 2 + 2;
      for (let s = 0; s < segCount; s++) {
        const end = cmap.readUInt16BE(endOff + s * 2);
        const start = cmap.readUInt16BE(startOff + s * 2);
        if (start === 0xffff && end === 0xffff) break;
        for (let cp = start; cp <= end; cp++) codepoints.add(cp);
      }
    } else if (fmt === 12) {
      const nGroups = cmap.readUInt32BE(subOff + 12);
      for (let g = 0; g < nGroups; g++) {
        const start = cmap.readUInt32BE(subOff + 16 + g * 12);
        const end = cmap.readUInt32BE(subOff + 16 + g * 12 + 4);
        for (let cp = start; cp <= end; cp++) codepoints.add(cp);
      }
    }
  }
  return codepoints;
}

const fontCodepointsCache = new Map<StampFont, Set<number>>();

function stampFontCodepoints(font: StampFont): Set<number> {
  const cached = fontCodepointsCache.get(font);
  if (cached) return cached;
  const spec = BUNDLED_STAMP_FONTS.find(entry => entry.key === font);
  if (!spec) throw new ProductionError('STAMP_FONT', `Unknown bundled stamp font: ${font}`, 3);
  const codepoints = new Set<number>();
  for (const entry of spec.files) {
    const filePath = packagePath('assets', 'fonts', entry.file);
    if (!existsSync(filePath)) {
      throw new ProductionError('STAMP_FONT', `Bundled stamp font is missing: ${filePath}`, 3);
    }
    for (const cp of woff2Codepoints(filePath)) codepoints.add(cp);
  }
  fontCodepointsCache.set(font, codepoints);
  return codepoints;
}

export function unsupportedStampGlyph(text: string, font: StampFont = 'sans'): string | undefined {
  const supported = stampFontCodepoints(font);
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x09 || cp === 0x0a || cp === 0x0d || cp === 0x20) continue;
    if (!supported.has(cp)) return ch;
  }
  return undefined;
}

export function measureStampText(font: string, text: string): number {
  ensureStampFonts();
  measureContext ??= createCanvas(16, 16).getContext('2d');
  measureContext.font = font;
  return measureContext.measureText(text).width;
}
