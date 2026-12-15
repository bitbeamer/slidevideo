const MANIFEST_FILENAME_RE = /^webvideo(?:\.[A-Za-z0-9-]+)?\.json$/i;

export function isWebVideoManifestFilename(name: string): boolean {
  return MANIFEST_FILENAME_RE.test(name);
}

/**
 * Normalizes any WebVideo target URL (directory, index.html, webvideo.json,
 * or localized webvideo.<lang>.json) into its canonical sibling page URL and
 * manifest URL.
 */
export function webVideoUrls(target: URL): { page: URL; manifest: URL } {
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    throw new Error('WebVideo URL must use http:// or https://');
  }
  const clean = new URL(target.href);
  clean.search = '';
  clean.hash = '';
  const segments = clean.pathname.split('/');
  const last = segments[segments.length - 1] ?? '';

  if (isWebVideoManifestFilename(last)) {
    const manifest = new URL(clean.href);
    const page = new URL('./index.html', manifest);
    return { page, manifest };
  }

  if (last.toLowerCase() === 'index.html') {
    const page = new URL(clean.href);
    const manifest = new URL('./webvideo.json', page);
    return { page, manifest };
  }

  if (last.includes('.')) {
    throw new Error(`Unsupported WebVideo URL target: ${last}`);
  }

  const dirHref = clean.pathname.endsWith('/') ? clean.href : `${clean.href}/`;
  const base = new URL(dirHref);
  return {
    page: new URL('index.html', base),
    manifest: new URL('webvideo.json', base),
  };
}

export interface PlaybackQueryOptions {
  chapter?: string;
  startSec?: number;
  lang?: string;
  cut?: string;
  panel?: 'open' | 'closed';
  tab?: 'all' | 'chapters' | 'code' | 'links';
  captions?: boolean;
  autoplay?: boolean;
  muted?: boolean;
  loop?: boolean;
  rate?: number;
  volume?: number;
  theme?: 'dark' | 'light';
  accent?: string;
  background?: string;
  controls?: 'visible' | 'hidden';
  embed?: boolean;
  url?: string;
}

export function parsePlaybackQuery(search: string): PlaybackQueryOptions {
  const params = new URLSearchParams(search);
  const out: PlaybackQueryOptions = {};

  const chapter = params.get('chapter')?.trim();
  if (chapter) out.chapter = chapter;

  const tRaw = params.get('t')?.trim();
  if (tRaw !== null && tRaw !== undefined && tRaw !== '') {
    const tNum = Number(tRaw);
    if (Number.isFinite(tNum) && tNum >= 0) out.startSec = tNum;
  }

  const lang = params.get('lang')?.trim();
  if (lang) out.lang = lang;

  const cut = params.get('cut')?.trim();
  if (cut) out.cut = cut;

  const panel = params.get('panel')?.trim().toLowerCase();
  if (panel === '1' || panel === 'open' || panel === 'true') out.panel = 'open';
  else if (panel === '0' || panel === 'closed' || panel === 'false') out.panel = 'closed';

  const tab = params.get('tab')?.trim().toLowerCase();
  if (tab === 'all' || tab === 'chapters' || tab === 'code' || tab === 'links') out.tab = tab;

  const captions = params.get('captions')?.trim().toLowerCase();
  if (captions === '1' || captions === 'on' || captions === 'true') out.captions = true;
  else if (captions === '0' || captions === 'off' || captions === 'false') out.captions = false;

  if (params.get('autoplay') === '1' || params.get('autoplay') === 'true') out.autoplay = true;
  if (params.get('muted') === '1' || params.get('muted') === 'true') out.muted = true;
  if (params.get('loop') === '1' || params.get('loop') === 'true') out.loop = true;

  const rateRaw = params.get('rate');
  if (rateRaw) {
    const r = Number(rateRaw);
    if (Number.isFinite(r) && r >= 0.25 && r <= 4) out.rate = r;
  }

  const volRaw = params.get('volume');
  if (volRaw) {
    const v = Number(volRaw);
    if (Number.isFinite(v) && v >= 0 && v <= 1) out.volume = v;
  }

  const theme = params.get('theme')?.trim().toLowerCase();
  if (theme === 'dark' || theme === 'light') out.theme = theme;

  const accent = params.get('accent')?.trim();
  if (accent && /^#?[0-9a-fA-F]{6}$/.test(accent)) {
    out.accent = accent.startsWith('#') ? accent : `#${accent}`;
  }

  const bg = params.get('background')?.trim();
  if (bg) out.background = bg;

  const controls = params.get('controls')?.trim().toLowerCase();
  if (controls === 'hidden' || controls === '0') out.controls = 'hidden';

  if (params.get('embed') === '1' || params.get('embed') === 'true') out.embed = true;

  const url = params.get('url')?.trim();
  if (url) out.url = url;

  return out;
}

export function normalizeHexColor(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed}`;
  return undefined;
}
