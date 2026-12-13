import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ProductionError } from '../errors.js';
import { packagePath } from '../installation.js';

export type SlidevRuntimeOptions = {
  fallbackToPackage?: boolean;
};

export type ResolvedSlidevPackage = {
  manifestPath: string;
  entryPath: string;
  version: string;
};

export type SlidevCliModule = {
  version: string;
  manifestPath: string;
  createServer: (...args: any[]) => Promise<{ listen: () => Promise<unknown>; close: () => Promise<unknown> }>;
  resolveOptions: (...args: any[]) => Promise<{
    data: {
      slides: { frontmatter: Record<string, unknown>; content: string; note?: string }[];
      headmatter: Record<string, unknown>;
      config?: Record<string, unknown>;
      markdownFiles: Record<string, { filepath: string; errors?: { row: number; message: string }[] }>;
    };
    addonRoots: string[];
    themeRoots: string[];
    userRoot: string;
    roots: string[];
    utils: { indexHtml?: string } & Record<string, unknown>;
  }>;
  createDataUtils: (...args: any[]) => Promise<{ indexHtml?: string } & Record<string, unknown>>;
  ViteSlidevPlugin?: (...args: any[]) => Promise<unknown[]>;
  parser: {
    parse: (markdown: string, filepath?: string) => Promise<{ slides: { frontmatter: Record<string, unknown> }[] }>;
  };
};

function searchPaths(deck: string, options?: SlidevRuntimeOptions): string[] {
  const paths = [dirname(resolve(deck))];
  if (options?.fallbackToPackage !== false) paths.push(packagePath());
  return paths;
}

function resolveEsmEntry(manifestPath: string, pkg: Record<string, unknown>): string {
  const exportsField = pkg.exports;
  let rel: string | undefined;
  if (typeof exportsField === 'string') {
    rel = exportsField;
  } else if (exportsField && typeof exportsField === 'object') {
    const rootExport = (exportsField as Record<string, unknown>)['.'] ?? exportsField;
    if (typeof rootExport === 'string') {
      rel = rootExport;
    } else if (rootExport && typeof rootExport === 'object') {
      const target = rootExport as Record<string, unknown>;
      const imp = target.import;
      if (typeof imp === 'string') rel = imp;
      else if (imp && typeof imp === 'object' && typeof (imp as Record<string, unknown>).default === 'string') {
        rel = (imp as Record<string, unknown>).default as string;
      } else if (typeof target.default === 'string') {
        rel = target.default;
      }
    }
  }
  if (!rel && typeof pkg.module === 'string') rel = pkg.module;
  if (!rel && typeof pkg.main === 'string') rel = pkg.main;
  return resolve(dirname(manifestPath), rel ?? 'index.js');
}

export function resolveSlidevPackage(deck: string, options?: SlidevRuntimeOptions): ResolvedSlidevPackage {
  const req = createRequire(import.meta.url);
  let manifestPath: string;
  try {
    manifestPath = req.resolve('@slidev/cli/package.json', { paths: searchPaths(deck, options) });
  } catch {
    throw new ProductionError(
      'SLIDEV_MISSING',
      `Slidev (@slidev/cli) was not found in the deck project for ${deck}. Install it in your deck project with: npm install -D @slidev/cli @slidev/theme-default`,
      3,
    );
  }
  const pkg = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
  const version = typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : 'unknown';
  const entryPath = resolveEsmEntry(manifestPath, pkg);
  return { manifestPath, entryPath, version };
}

export async function loadSlidevCli(deck: string, options?: SlidevRuntimeOptions): Promise<SlidevCliModule> {
  const resolved = resolveSlidevPackage(deck, options);
  let mod: Record<string, unknown>;
  try {
    mod = await import(pathToFileURL(resolved.entryPath).href) as Record<string, unknown>;
  } catch (error) {
    throw new ProductionError(
      'SLIDEV_INCOMPATIBLE',
      `Failed to load @slidev/cli@${resolved.version} from ${resolved.entryPath}: ${error instanceof Error ? error.message : String(error)}`,
      3,
    );
  }
  const parser = mod.parser as Record<string, unknown> | undefined;
  if (
    typeof mod.createServer !== 'function'
    || typeof mod.resolveOptions !== 'function'
    || typeof mod.createDataUtils !== 'function'
    || !parser
    || typeof parser.parse !== 'function'
  ) {
    throw new ProductionError(
      'SLIDEV_INCOMPATIBLE',
      `Installed @slidev/cli@${resolved.version} does not expose the programmatic API required by SlideVideo (createServer, resolveOptions, createDataUtils, parser.parse). Upgrade to @slidev/cli@^53.`,
      3,
    );
  }
  return {
    version: resolved.version,
    manifestPath: resolved.manifestPath,
    createServer: mod.createServer as SlidevCliModule['createServer'],
    resolveOptions: mod.resolveOptions as SlidevCliModule['resolveOptions'],
    createDataUtils: mod.createDataUtils as SlidevCliModule['createDataUtils'],
    ...(typeof mod.ViteSlidevPlugin === 'function' ? { ViteSlidevPlugin: mod.ViteSlidevPlugin as SlidevCliModule['ViteSlidevPlugin'] } : {}),
    parser: parser as SlidevCliModule['parser'],
  };
}

export const viewerRecordingGuard = {
  name: 'slidevideo-viewer-recording-guard',
  enforce: 'pre' as const,
  // Only the parent recorder needs devices. Slidev also probes a missing global on WebKit.
  transform(code: string, id: string) {
    if (!id.split('?')[0].replaceAll('\\', '/').endsWith('/@slidev/client/logic/recording.ts')) return null;
    return code.replace('if (MediaRecorder &&', 'if (globalThis.MediaRecorder &&')
      .replace('useDevicesList({', 'useDevicesList({ navigator: null,');
  },
};

export function createAddonResolvePlugin(addonDir: string, entry: string, slidevManifestPath: string) {
  const normalizedAddon = addonDir.replaceAll('\\', '/').replace(/\/+$/, '');
  return {
    name: 'slidevideo-addon-resolve',
    enforce: 'pre' as const,
    async resolveId(
      this: { resolve: (id: string, importer?: string, options?: { skipSelf?: boolean }) => Promise<unknown> },
      source: string,
      importer?: string,
    ) {
      if (!importer) return null;
      const cleanImporter = importer.split('?')[0].replaceAll('\\', '/');
      if (cleanImporter !== normalizedAddon && !cleanImporter.startsWith(`${normalizedAddon}/`)) return null;
      if (source !== 'vue' && source !== '@slidev/client' && !source.startsWith('@slidev/client/')) return null;
      return (await this.resolve(source, entry, { skipSelf: true }))
        ?? (await this.resolve(source, slidevManifestPath, { skipSelf: true }));
    },
  };
}

export function resolveSlidevThemeDefault(deck: string, options?: SlidevRuntimeOptions): string {
  const req = createRequire(import.meta.url);
  try {
    const manifest = req.resolve('@slidev/theme-default/package.json', { paths: searchPaths(deck, options) });
    return dirname(manifest).replaceAll('\\', '/');
  } catch {
    throw new ProductionError(
      'SLIDEV_MISSING',
      `Slidev default theme (@slidev/theme-default) was not found in the deck project for ${deck}. Install it in your deck project with: npm install -D @slidev/theme-default`,
      3,
    );
  }
}
