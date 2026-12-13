import { copyFile, readFile, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ProductionError } from '../errors.js';
import { packagePath } from '../installation.js';
import { createAddonResolvePlugin, viewerRecordingGuard, loadSlidevCli, resolveSlidevThemeDefault } from './slidev-runtime.js';

const [entry, outDir, rawBase] = process.argv.slice(2);
if (!entry || !outDir) {
  process.stderr.write('[EXPORT_CAPABILITY] Slidev static build requires entry and outDir arguments.\n');
  process.exit(2);
}

const base = rawBase && rawBase.trim() ? rawBase.trim() : './';

try {
  const slidev = await loadSlidevCli(entry);
  if (!slidev.ViteSlidevPlugin) {
    throw new ProductionError(
      'SLIDEV_INCOMPATIBLE',
      `Installed @slidev/cli@${slidev.version} does not expose ViteSlidevPlugin required for static web export. Upgrade to @slidev/cli@^53.`,
      3,
    );
  }
  const parsed = await slidev.parser.parse(await readFile(entry, 'utf8'), entry);
  const declaredTheme = parsed.slides[0]?.frontmatter.theme;
  let theme: string | undefined;
  if (declaredTheme !== null && (!declaredTheme || declaredTheme === 'default' || declaredTheme === '@slidev/theme-default')) {
    theme = resolveSlidevThemeDefault(entry);
  }

  const options = await slidev.resolveOptions({ entry, theme, remote: '', base }, 'build');
  if (options.data.config) {
    options.data.config.routerMode = 'hash';
  }

  const addon = await realpath(packagePath('addons', 'slidevideo'));
  const addonRoots = await Promise.all(options.addonRoots.map(root => realpath(root)));
  if (!addonRoots.includes(addon)) {
    options.addonRoots.push(addon);
    options.roots = [...new Set([...options.themeRoots, ...options.addonRoots, options.userRoot])];
  }
  options.utils = await slidev.createDataUtils(options);

  const req = createRequire(import.meta.url);
  const viteEntry = req.resolve('vite', { paths: [dirname(slidev.manifestPath)] });
  const vite = await import(pathToFileURL(viteEntry).href) as {
    build: (config: Record<string, unknown>) => Promise<unknown>;
  };

  const indexHtmlId = resolve(options.userRoot, 'index.html');
  const slidevPlugins = await slidev.ViteSlidevPlugin(options);
  await vite.build({
    configFile: false,
    root: options.userRoot,
    base,
    logLevel: 'warn',
    define: { __VUE_PROD_DEVTOOLS__: false },
    build: {
      outDir: resolve(outDir),
      emptyOutDir: true,
      chunkSizeWarningLimit: 2000,
      rollupOptions: { input: { index: indexHtmlId } },
    },
    plugins: [
      createAddonResolvePlugin(addon, entry, slidev.manifestPath),
      viewerRecordingGuard,
      {
        name: 'slidev:build',
        resolveId: {
          order: 'pre',
          handler(id: string) {
            if (id === indexHtmlId) return id;
            return null;
          },
        },
        load: {
          order: 'pre',
          handler(id: string) {
            if (id === indexHtmlId) return options.utils.indexHtml;
            return null;
          },
        },
      },
      ...slidevPlugins,
    ],
  });

  await copyFile(resolve(outDir, 'index.html'), resolve(outDir, '404.html'));
} catch (error) {
  if (error instanceof ProductionError) {
    process.stderr.write(`[${error.code}] ${error.message}\n`);
    process.exit(error.exitCode);
  }
  process.stderr.write(`${error instanceof Error ? error.stack || error.message : String(error)}\n`);
  process.exit(1);
}
