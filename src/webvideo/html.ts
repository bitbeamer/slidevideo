import type { Viewport } from './contracts.js';

export interface PlayerHtmlOptions {
  playerScriptUrl?: string;
  bundleUrl?: string;
  description?: string;
  canonicalUrl?: string;
  posterUrl?: string;
  lang?: string;
  offline?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildWebVideoPlayerHtml(
  title: string,
  viewport: Viewport,
  options?: PlayerHtmlOptions,
): string {
  const safeTitle = escapeHtml(title || 'WebVideo');
  const lang = escapeHtml(options?.lang || 'en');
  const ratio = `${viewport.width} / ${viewport.height}`;
  const bundleAttr = options?.bundleUrl?.trim() ? ` data-bundle="${escapeHtml(options.bundleUrl.trim())}"` : '';
  const scriptSrc = escapeHtml(options?.playerScriptUrl?.trim() || './player.js');
  const meta: string[] = [];
  if (options?.description) {
    const desc = escapeHtml(options.description);
    meta.push(`<meta name="description" content="${desc}">`);
    meta.push(`<meta property="og:description" content="${desc}">`);
  }
  if (options?.canonicalUrl) {
    const canon = escapeHtml(options.canonicalUrl);
    meta.push(`<link rel="canonical" href="${canon}">`);
    meta.push(`<meta property="og:url" content="${canon}">`);
  }
  if (options?.posterUrl) {
    const poster = escapeHtml(options.posterUrl);
    meta.push(`<meta property="og:image" content="${poster}">`);
  }

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle}</title>
${meta.join('\n')}
<script>if(new URLSearchParams(location.search).get('background')==='transparent')document.documentElement.classList.add('wv-transparent');</script>
<style>
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#0b0f19;color:#f8fafc;color-scheme:dark}
html.wv-transparent,.wv-transparent body{background:transparent;color-scheme:normal}
#webvideo-root{width:100%;height:100%;display:grid;grid-template-rows:minmax(0,1fr) auto}
</style>
</head>
<body>
<div id="webvideo-root" data-aspect="${ratio}"${bundleAttr}></div>
<script type="module" src="${scriptSrc}"></script>
</body>
</html>
`;
}
