import { createWriteStream, type WriteStream } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { dirname } from 'node:path';
import { resolveExcalidrawBundle, resolveMermaidBundle } from '../diagram-renderer.js';
import { ProductionError } from '../errors.js';
import { packagePath } from '../installation.js';
import { createAddonResolvePlugin, viewerRecordingGuard, loadSlidevCli, resolveSlidevThemeDefault } from './slidev-runtime.js';

const [entry, port, mode, modeFile] = process.argv.slice(2);
let slidev: Awaited<ReturnType<typeof loadSlidevCli>>;
let theme: string | undefined;
try {
  slidev = await loadSlidevCli(entry);
  const parsed = await slidev.parser.parse(await readFile(entry, 'utf8'), entry);
  const declaredTheme = parsed.slides[0]?.frontmatter.theme;
  if (declaredTheme !== null && (!declaredTheme || declaredTheme === 'default' || declaredTheme === '@slidev/theme-default')) {
    theme = resolveSlidevThemeDefault(entry);
  }
} catch (error) {
  if (error instanceof ProductionError) {
    process.stderr.write(`[${error.code}] ${error.message}\n`);
    process.exit(error.exitCode);
  }
  throw error;
}
const { createServer, resolveOptions, createDataUtils } = slidev;
const options = await resolveOptions({ entry, theme, remote: '', base: '/' }, 'dev');
if (port === 'inspect') {
  if (!process.send || !process.disconnect) throw new Error('Inspection requires an IPC channel');
  process.send({
    slides: options.data.slides.map(slide => ({ frontmatter: slide.frontmatter, content: slide.content, note: slide.note })),
    headmatter: options.data.headmatter,
    files: Object.keys(options.data.markdownFiles),
    errors: Object.values(options.data.markdownFiles).flatMap(file => (file.errors ?? []).map(error => `${file.filepath}:${error.row + 1}: ${error.message}`)),
  });
  process.disconnect();
} else {
  const addon = await realpath(packagePath('addons', 'slidevideo'));
  const addonRoots = await Promise.all(options.addonRoots.map(root => realpath(root)));
  if (!addonRoots.includes(addon)) {
    options.addonRoots.push(addon);
    options.roots = [...new Set([...options.themeRoots, ...options.addonRoots, options.userRoot])];
    options.utils = await createDataUtils(options);
  }
  const previewFile = mode === 'preview' && modeFile ? modeFile : undefined;
  let serverHost = '127.0.0.1';
  if (previewFile) {
    const rawPreview = await readFile(previewFile, 'utf8');
    try {
      const parsedPreview = JSON.parse(rawPreview) as { parentOrigin?: unknown };
      if (typeof parsedPreview.parentOrigin === 'string') {
        const parsedHost = new URL(parsedPreview.parentOrigin).hostname;
        if (parsedHost) serverHost = parsedHost.startsWith('[') && parsedHost.endsWith(']') ? parsedHost.slice(1, -1) : parsedHost;
      }
    } catch {}
  }
  let capture: { file: string; token: string } | undefined;
  if (mode === 'capture' && modeFile) {
    const parsed: unknown = JSON.parse(await readFile(modeFile, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !('file' in parsed) || typeof parsed.file !== 'string' || !('token' in parsed) || typeof parsed.token !== 'string') {
      throw new Error('Invalid Slidev capture configuration');
    }
    capture = { file: parsed.file, token: parsed.token };
  }
  let captureStream: WriteStream | undefined;
  let bytesWritten = 0;
  let streamError: Error | undefined;
  const closeCaptureStream = () => new Promise<void>((resolve, reject) => {
    const active = captureStream;
    captureStream = undefined;
    if (!active) { resolve(); return; }
    if (streamError) { active.destroy(); reject(streamError); return; }
    const onClose = () => { active.off('error', onError); resolve(); };
    const onError = (error: Error) => { active.off('close', onClose); reject(error); };
    active.once('close', onClose);
    active.once('error', onError);
    active.end();
  });
  const server = await createServer(options, {
    server: {
      host: serverHost, port: Number(port), strictPort: true,
      fs: { allow: [packagePath('dist', 'annotation-paint.js'), addon] },
    },
    logLevel: 'warn',
    base: '/',
    plugins: [
      createAddonResolvePlugin(addon, entry, slidev.manifestPath),
      {
        name: 'slidevideo-diagram-vendor',
        configureServer(viteServer: { middlewares: { use: (route: string, handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void) => void } }) {
          const entryDir = dirname(entry);
          let mermaidBundle: { path: string; isModule: boolean } | null | undefined;
          let excalidrawBundle: { path: string; isModule: boolean } | null | undefined;
          const resolveVendor = (kind: 'mermaid' | 'excalidraw') => {
            if (kind === 'mermaid') {
              if (mermaidBundle === undefined) {
                try {
                  const p = resolveMermaidBundle(entryDir);
                  mermaidBundle = { path: p, isModule: p.endsWith('.mjs') };
                } catch {
                  mermaidBundle = null;
                }
              }
              return mermaidBundle;
            }
            if (excalidrawBundle === undefined) {
              try {
                excalidrawBundle = resolveExcalidrawBundle(entryDir);
              } catch {
                excalidrawBundle = null;
              }
            }
            return excalidrawBundle;
          };
          viteServer.middlewares.use('/__slidevideo/vendor/', (request, response) => {
            const name = (request.url ?? '').split('?')[0].replace(/^\/+/, '');
            const bundle = name === 'mermaid.js' ? resolveVendor('mermaid') : name === 'excalidraw.js' ? resolveVendor('excalidraw') : null;
            if (!bundle) {
              response.writeHead(404, { 'Content-Type': 'text/plain' });
              response.end('Not found');
              return;
            }
            response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
            if (bundle.isModule) response.setHeader('X-SlideVideo-Module', '1');
            if (request.method === 'HEAD') {
              response.writeHead(200);
              response.end();
              return;
            }
            void readFile(bundle.path).then(bytes => {
              response.writeHead(200);
              response.end(bytes);
            }).catch(error => {
              response.writeHead(500, { 'Content-Type': 'text/plain' });
              response.end(error instanceof Error ? error.message : String(error));
            });
          });
        },
      },
      ...(previewFile ? [viewerRecordingGuard, {
        name: 'slidevideo-preview',
        configureServer(viteServer: { middlewares: { use: (route: string, handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void) => void } }) {
          viteServer.middlewares.use('/__slidevideo_preview', (_request, response) => {
            void readFile(previewFile, 'utf8').then(content => {
              response.setHeader('Content-Type', 'application/json');
              response.setHeader('Cache-Control', 'no-store');
              response.end(content);
            }).catch(error => {
              response.writeHead(500, { 'Content-Type': 'text/plain' });
              response.end(error instanceof Error ? error.message : String(error));
            });
          });
        },
      }] : []),
      ...(capture ? [{
        name: 'slidevideo-capture',
        configureServer(viteServer: { middlewares: { use: (route: string, handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void) => void } }) {
          viteServer.middlewares.use('/__slidevideo_capture', (request, response) => {
            void (async () => {
              if (request.method !== 'POST' || request.headers['x-slidevideo-token'] !== capture.token) {
                response.writeHead(403, { 'Content-Type': 'text/plain' });
                response.end('Forbidden');
                return;
              }
              const op = new URL(request.url ?? '', 'http://127.0.0.1').searchParams.get('op');
              if (op === 'start') {
                captureStream?.destroy();
                bytesWritten = 0;
                streamError = undefined;
                const next = createWriteStream(capture.file, { flags: 'w', mode: 0o600 });
                next.on('error', error => { streamError = error; });
                await new Promise<void>((resolve, reject) => {
                  next.once('open', () => resolve());
                  next.once('error', reject);
                });
                captureStream = next;
                response.writeHead(204);
                response.end();
                return;
              }
              if (op === 'chunk') {
                if (!captureStream) throw new Error('Capture stream is not open');
                if (streamError) throw streamError;
                for await (const chunk of request) {
                  if (streamError) throw streamError;
                  const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                  bytesWritten += buffer.length;
                  if (!captureStream.write(buffer)) {
                    await new Promise<void>((resolve, reject) => {
                      const active = captureStream;
                      if (!active) { reject(new Error('Capture stream closed')); return; }
                      const onDrain = () => { active.off('error', onError); resolve(); };
                      const onError = (error: Error) => { active.off('drain', onDrain); reject(error); };
                      active.once('drain', onDrain);
                      active.once('error', onError);
                    });
                  }
                }
                if (streamError) throw streamError;
                response.writeHead(204);
                response.end();
                return;
              }
              if (op === 'finish') {
                await closeCaptureStream();
                response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                response.end(JSON.stringify({ bytes: bytesWritten }));
                return;
              }
              response.writeHead(400, { 'Content-Type': 'text/plain' });
              response.end('Unsupported capture operation');
            })().catch(error => {
              const message = error instanceof Error ? error.message : String(error);
              if (!response.headersSent) {
                response.writeHead(500, { 'Content-Type': 'text/plain' });
                response.end(message);
              } else response.destroy();
            });
          });
        },
      }] : []),
    ],
  });
  const close = () => {
    captureStream?.destroy();
    captureStream = undefined;
    void server.close().finally(() => process.exit());
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  await server.listen();
}
