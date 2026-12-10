import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import type { DiagramTheme } from './contracts.js';
import { ProductionError } from './errors.js';
import { packagePath } from './installation.js';

export type DiagramKind = 'excalidraw' | 'mermaid' | 'svg';

export function diagramKind(filePath: string): DiagramKind {
  switch (extname(filePath).toLowerCase()) {
    case '.excalidraw': return 'excalidraw';
    case '.mmd': return 'mermaid';
    case '.svg': return 'svg';
    default:
      throw new ProductionError('DIAGRAM_ASSET', `Unsupported diagram format ${extname(filePath)}. Expected .excalidraw, .mmd, or .svg`);
  }
}

function resolvePackageEntry(candidates: readonly string[], fromDir: string): string | undefined {
  const roots = [fromDir, packagePath()];
  for (const root of roots) {
    let req: NodeJS.Require;
    try {
      req = createRequire(join(root, 'package.json'));
    } catch {
      continue;
    }
    for (const specifier of candidates) {
      try {
        const resolved = req.resolve(specifier);
        if (existsSync(resolved)) return resolved;
      } catch {
        // try next candidate
      }
    }
  }
  return undefined;
}

export function resolveMermaidBundle(fromDir: string): string {
  const found = resolvePackageEntry(
    ['mermaid/dist/mermaid.min.js', 'mermaid/dist/mermaid.esm.min.mjs', 'mermaid/dist/mermaid.js'],
    fromDir,
  );
  if (!found) {
    throw new ProductionError(
      'MERMAID_MISSING',
      'Mermaid (.mmd) diagrams require the mermaid package. Install it in your project with: npm install mermaid',
      3,
    );
  }
  return found;
}

export function resolveExcalidrawBundle(fromDir: string): { path: string; isModule: boolean } {
  const umd = resolvePackageEntry(['@excalidraw/utils/dist/excalidraw-utils.min.js'], fromDir);
  if (umd) return { path: umd, isModule: false };
  const esm = resolvePackageEntry(
    ['@excalidraw/utils/dist/prod/index.js', '@excalidraw/utils', '@excalidraw/excalidraw/dist/prod/index.js'],
    fromDir,
  );
  if (esm) return { path: esm, isModule: true };
  throw new ProductionError(
    'EXCALIDRAW_MISSING',
    'Excalidraw (.excalidraw) diagrams require @excalidraw/utils for 100% Excalidraw parity. Install it in your project with: npm install @excalidraw/utils',
    3,
  );
}

export function buildDiagramHostHtml(options: {
  kind: DiagramKind;
  theme: DiagramTheme;
  sourceUrl: string;
  mermaidScriptUrl?: string;
  mermaidIsModule?: boolean;
  excalidrawScriptUrl?: string;
  excalidrawIsModule?: boolean;
  diagramElementScriptUrl: string;
}): string {
  const bg = options.theme === 'dark' ? '#0f172a' : '#faf9f5';
  const vendorTags: string[] = [];
  if (options.mermaidScriptUrl) {
    if (options.mermaidIsModule) {
      vendorTags.push(`<script type="module">import mermaid from ${JSON.stringify(options.mermaidScriptUrl)}; globalThis.mermaid = mermaid; globalThis.dispatchEvent(new Event('sv-vendor-ready'));</script>`);
    } else {
      vendorTags.push(`<script src=${JSON.stringify(options.mermaidScriptUrl)}></script>`);
    }
  }
  if (options.excalidrawScriptUrl) {
    if (options.excalidrawIsModule) {
      vendorTags.push(`<script type="module">import * as ExcalidrawUtils from ${JSON.stringify(options.excalidrawScriptUrl)}; globalThis.ExcalidrawUtils = ExcalidrawUtils; globalThis.dispatchEvent(new Event('sv-vendor-ready'));</script>`);
    } else {
      vendorTags.push(`<script src=${JSON.stringify(options.excalidrawScriptUrl)}></script>`);
    }
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SlideVideo Diagram</title>
<style>
* { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: ${bg}; }
#diagram-viewport { position: relative; width: 100vw; height: 100vh; overflow: hidden; display: flex; align-items: center; justify-content: center; background: ${bg}; }
#diagram-stage { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; transform-origin: 0 0; }
slidevideo-diagram { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; }
slidevideo-diagram > svg { display: block; width: 100%; height: 100%; max-width: 100%; max-height: 100%; }
</style>
${vendorTags.join('\n')}
<script type="module" src=${JSON.stringify(options.diagramElementScriptUrl)}></script>
</head>
<body>
<div id="diagram-viewport">
  <div id="diagram-stage">
    <slidevideo-diagram id="diagram-root" src=${JSON.stringify(options.sourceUrl)} kind=${JSON.stringify(options.kind)} theme=${JSON.stringify(options.theme)}></slidevideo-diagram>
  </div>
</div>
<script type="module">
const el = document.getElementById('diagram-root');
window.__diagramReady = false;
window.__diagramError = '';
window.__diagramSvg = () => {
  const svg = el?.querySelector('svg');
  return svg ? new XMLSerializer().serializeToString(svg) : '';
};
el.addEventListener('slidevideo-diagram:ready', () => { window.__diagramReady = true; });
el.addEventListener('slidevideo-diagram:error', event => { window.__diagramError = String(event.detail?.message || 'Diagram render failed'); });
if (el.dataset.rendered === '1') window.__diagramReady = true;
</script>
</body>
</html>
`;
}

export function diagramSourceDir(filePath: string): string {
  return dirname(filePath);
}
