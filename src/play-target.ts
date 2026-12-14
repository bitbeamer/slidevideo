import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { defaultViewport, type Viewport } from './contracts.js';
import { presentationTitles } from './playback.js';
import { ProductionError, requireCondition } from './errors.js';
import { packagePath } from './installation.js';
import { webVideoUrls, playerRuntimeFiles, buildEmbedScript, buildFlowWebPlayerHtml, buildFlowWebPlayerScript } from './web-export-assets.js';

export type ResolvedPlayTarget =
  | {
      kind: 'bundle';
      rootDir: string;
      bundlePath: string;
    }
  | {
      kind: 'remote-bundle';
      baseUrl: string;
      bundleUrl: string;
    };

export function localWebVideo(path: string) {
  const resolved = resolve(path);
  const rootDir = basename(resolved) === 'webvideo.json' ? dirname(resolved) : resolved;
  const bundlePath = join(rootDir, 'webvideo.json');
  if (existsSync(bundlePath) && statSync(bundlePath).isFile()) return { rootDir, bundlePath };
}

function findBuild(dir: string) {
  return localWebVideo(join(dir, 'slidevideo-web')) ?? localWebVideo(join(dir, 'web')) ?? localWebVideo(dir);
}

function resolveLocalDirectoryTarget(dir: string): ResolvedPlayTarget {
  const resolvedDir = resolve(dir);
  const built = findBuild(resolvedDir);
  if (built) return { kind: 'bundle', ...built };
  const hasStoryboard = ['slidevideo.yaml', 'slidevideo.yml'].some(name => {
    const candidate = join(resolvedDir, name);
    return existsSync(candidate) && statSync(candidate).isFile();
  });
  if (hasStoryboard) {
    throw new ProductionError(
      'PLAY_TARGET',
      `No built web bundle found in ${resolvedDir}. Run "slidevideo build --web" first, or run "slidevideo dev" for live authoring preview.`,
      2,
    );
  }
  throw new ProductionError(
    'PLAY_TARGET',
    `No built web bundle found in ${resolvedDir}`,
    2,
  );
}

export function resolveStoryboardTarget(rawTarget?: string): string {
  const target = rawTarget ? resolve(rawTarget.trim()) : process.cwd();
  requireCondition(existsSync(target), 'STORYBOARD_REQUIRED', `Storyboard path does not exist: ${rawTarget ?? '.'}`, 2);
  if (statSync(target).isFile()) return target;
  for (const name of ['slidevideo.yaml', 'slidevideo.yml']) {
    const candidate = join(target, name);
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  if (findBuild(target)) {
    throw new ProductionError('STORYBOARD_REQUIRED', `No slidevideo.yaml found in ${target} (use "slidevideo play" to play a built web bundle)`, 2);
  }
  throw new ProductionError('STORYBOARD_REQUIRED', `No slidevideo.yaml found in ${target}`, 2);
}

export function normalizeRemoteBundleUrl(rawUrl: string): { baseUrl: string; bundleUrl: string } {
  try {
    const { manifest } = webVideoUrls(new URL(rawUrl.trim()));
    return { baseUrl: new URL('./', manifest).href, bundleUrl: manifest.href };
  } catch (error) {
    throw new ProductionError('PLAY_TARGET', error instanceof Error ? error.message : 'Invalid WebVideo URL');
  }
}

export function resolvePlayTarget(rawTarget?: string): ResolvedPlayTarget {
  if (!rawTarget) {
    return resolveLocalDirectoryTarget(process.cwd());
  }
  const trimmed = rawTarget.trim();
  if (/^github:/i.test(trimmed)) {
    throw new ProductionError(
      'PLAY_TARGET',
      'slidevideo play requires a built web bundle path or deployed https:// web bundle URL (such as GitHub Pages). Clone the repository locally and run "slidevideo dev" to preview source storyboards.',
      2,
    );
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const { baseUrl, bundleUrl } = normalizeRemoteBundleUrl(trimmed);
    return { kind: 'remote-bundle', baseUrl, bundleUrl };
  }
  const resolvedPath = resolve(trimmed);
  requireCondition(existsSync(resolvedPath), 'PLAY_TARGET', `Target does not exist: ${rawTarget}`, 2);
  if (statSync(resolvedPath).isFile()) {
    const built = localWebVideo(resolvedPath);
    if (built) return { kind: 'bundle', ...built };
    throw new ProductionError(
      'PLAY_TARGET',
      `${rawTarget} is a source file, not a built web bundle. Run "slidevideo dev ${rawTarget}" for live authoring preview, or run "slidevideo build --web" first.`,
      2,
    );
  }
  return resolveLocalDirectoryTarget(resolvedPath);
}

function staticMime(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case '.html': case '.htm': return 'text/html; charset=utf-8';
    case '.js': case '.mjs': return 'text/javascript; charset=utf-8';
    case '.css': return 'text/css; charset=utf-8';
    case '.json': return 'application/json; charset=utf-8';
    case '.svg': return 'image/svg+xml';
    case '.png': return 'image/png';
    case '.jpg': case '.jpeg': return 'image/jpeg';
    case '.webp': return 'image/webp';
    case '.woff2': return 'font/woff2';
    case '.m4a': return 'audio/mp4';
    case '.wav': return 'audio/wav';
    case '.mp3': return 'audio/mpeg';
    case '.mp4': return 'video/mp4';
    case '.vtt': return 'text/vtt; charset=utf-8';
    case '.srt': return 'text/plain; charset=utf-8';
    default: return 'application/octet-stream';
  }
}

async function sendLocalFileWithRange(req: IncomingMessage, res: ServerResponse, filePath: string): Promise<void> {
  const { size } = await stat(filePath);
  const contentType = staticMime(filePath);
  const range = req.headers.range;
  const isHead = req.method === 'HEAD';
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match || (!match[1] && !match[2]) || size === 0) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    const end = match[1] ? (match[2] ? Math.min(size - 1, Number(match[2])) : size - 1) : size - 1;
    if (start >= size || start > end || (!match[1] && Number(match[2]) === 0)) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
    });
    if (isHead) { res.end(); return; }
    const stream = createReadStream(filePath, { start, end });
    res.once('close', () => stream.destroy());
    try {
      await pipeline(stream, res);
    } catch {
      if (!res.destroyed) res.destroy();
    }
    return;
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
  });
  if (isHead || size === 0) { res.end(); return; }
  const stream = createReadStream(filePath);
  res.once('close', () => stream.destroy());
  try {
    await pipeline(stream, res);
  } catch {
    if (!res.destroyed) res.destroy();
  }
}

export type BundleServeSource =
  | { kind: 'local'; rootDir: string; bundlePath: string }
  | { kind: 'remote'; baseUrl: string; bundleUrl: string };

export async function serveWebBundle(
  source: BundleServeSource,
  port: number,
  bindHost: string,
  ready: (url: string) => void,
): Promise<void> {
  return serveWebVideo(source, port, bindHost, ready, viewport => ({
    player: buildFlowWebPlayerScript(),
    embed: buildEmbedScript(viewport),
    runtime: packagePath('dist'),
  }));
}

export async function serveWebVideo(
  source: BundleServeSource,
  port: number,
  bindHost: string,
  ready: (url: string) => void,
  scripts: (viewport: Viewport) => { player: string; embed: string; runtime?: string },
): Promise<void> {
  let canonicalRoot: string | undefined;
  let effectiveBaseUrl: URL | undefined;
  let cachedRemoteBundleJson: string | undefined;
  let text: string;
  if (source.kind === 'local') {
    canonicalRoot = await realpath(source.rootDir);
    text = await readFile(source.bundlePath, 'utf8');
  } else {
    let res: Response;
    try {
      res = await fetch(source.bundleUrl);
    } catch (error) {
      throw new ProductionError('PLAY_TARGET', `Could not reach ${source.bundleUrl}: ${error}`);
    }
    requireCondition(res.ok, 'PLAY_TARGET', `Could not load ${source.bundleUrl} (HTTP ${res.status})`);
    text = await res.text();
    cachedRemoteBundleJson = text;
    effectiveBaseUrl = new URL('./', res.url || source.bundleUrl);
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ProductionError('PLAY_TARGET', 'Invalid JSON in webvideo.json');
  }
  requireCondition(parsed?.version === 1 && parsed.format === 'web' && Array.isArray(parsed.scenes),
    'PLAY_TARGET', 'Expected a WebVideo v1 manifest');
  const viewport = parsed.viewport?.width > 0 && parsed.viewport?.height > 0
    ? { width: Number(parsed.viewport.width), height: Number(parsed.viewport.height) }
    : defaultViewport;
  const title = presentationTitles(parsed).page;
  const playerHtml = buildFlowWebPlayerHtml(title, viewport, { offline: true });
  const { player: playerJs, embed: embedJs, runtime } = scripts(viewport);

  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end('Method not allowed');
        return;
      }
      const isHead = req.method === 'HEAD';
      const wirePathname = (req.url ?? '/').split(/[?#]/)[0] || '/';
      const rawRelPath = wirePathname === '/' ? 'index.html' : wirePathname.replace(/^\/+/, '');
      const decodedSegments: string[] = [];
      const encodedSegments: string[] = [];
      for (const seg of rawRelPath.split('/')) {
        if (seg === '') {
          decodedSegments.push('');
          encodedSegments.push('');
          continue;
        }
        let decSeg: string;
        try {
          decSeg = decodeURIComponent(seg);
        } catch {
          res.writeHead(400);
          res.end('Bad request');
          return;
        }
        if (
          decSeg === '..'
          || decSeg === '.'
          || decSeg.includes('/')
          || decSeg.includes('\\')
          || decSeg.includes('\0')
        ) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        decodedSegments.push(decSeg);
        encodedSegments.push(encodeURIComponent(decSeg));
      }
      const relPath = decodedSegments.join('/') || 'index.html';

      // Always serve the installed player shell and runtime modules.
      if (relPath === 'index.html' || relPath === '404.html') {
        const buf = Buffer.from(playerHtml, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
        res.end(isHead ? undefined : buf);
        return;
      }
      if (relPath === 'player.js') {
        const buf = Buffer.from(playerJs, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
        res.end(isHead ? undefined : buf);
        return;
      }
      if (relPath === 'embed.js') {
        const buf = Buffer.from(embedJs, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
        res.end(isHead ? undefined : buf);
        return;
      }
      if (runtime && relPath.startsWith('runtime/') && !relPath.slice('runtime/'.length).includes('/')) {
        const runtimeName = relPath.slice('runtime/'.length);
        if (playerRuntimeFiles.includes(runtimeName) || runtimeName === 'diagram-element.js') {
          const distFile = join(runtime, runtimeName);
          if (existsSync(distFile)) {
            await sendLocalFileWithRange(req, res, distFile);
            return;
          }
        }
      }

      if (source.kind === 'local' && canonicalRoot) {
        const candidate = resolve(canonicalRoot, relPath);
        const rel = relative(canonicalRoot, candidate);
        if (rel.startsWith('..') || isAbsolute(rel) || !existsSync(candidate)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        let target = candidate;
        if (statSync(target).isDirectory()) target = join(target, 'index.html');
        if (!existsSync(target) || !statSync(target).isFile()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const canonicalTarget = await realpath(target);
        const canonicalRel = relative(canonicalRoot, canonicalTarget);
        if (canonicalRel.startsWith('..') || isAbsolute(canonicalRel)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        await sendLocalFileWithRange(req, res, canonicalTarget);
        return;
      }

      if (source.kind === 'remote' && effectiveBaseUrl) {
        if (relPath === 'webvideo.json' && cachedRemoteBundleJson !== undefined) {
          const buf = Buffer.from(cachedRemoteBundleJson, 'utf8');
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
          res.end(isHead ? undefined : buf);
          return;
        }
        let upstreamTarget = encodedSegments.join('/');
        if (upstreamTarget.endsWith('/')) upstreamTarget += 'index.html';
        else if (upstreamTarget === 'deck') upstreamTarget = 'deck/index.html';
        const upstreamUrl = new URL(upstreamTarget, effectiveBaseUrl);
        if (
          upstreamUrl.origin !== effectiveBaseUrl.origin
          || !upstreamUrl.pathname.startsWith(effectiveBaseUrl.pathname)
        ) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const headers: Record<string, string> = {};
        if (typeof req.headers.range === 'string') headers.Range = req.headers.range;
        const upRes = await fetch(upstreamUrl, {
          method: isHead ? 'HEAD' : 'GET',
          headers,
          redirect: 'follow',
        });
        const upType = upRes.headers.get('content-type');
        const inferredMime = staticMime(decodeURIComponent(upstreamUrl.pathname));
        const contentType = (!upType || upType.startsWith('application/octet-stream')) && inferredMime !== 'application/octet-stream'
          ? inferredMime
          : (upType ?? inferredMime);
        const outHeaders: Record<string, string> = {
          'Content-Type': contentType,
          'Cache-Control': 'no-cache',
        };
        const acceptRanges = upRes.headers.get('accept-ranges');
        if (acceptRanges) outHeaders['Accept-Ranges'] = acceptRanges;
        const contentRange = upRes.headers.get('content-range');
        if (contentRange) outHeaders['Content-Range'] = contentRange;
        if (upRes.status === 206) {
          const contentLen = upRes.headers.get('content-length');
          if (contentLen) outHeaders['Content-Length'] = contentLen;
        }
        res.writeHead(upRes.status, outHeaders);
        if (isHead || !upRes.body) {
          res.end();
          return;
        }
        const nodeStream = Readable.fromWeb(upRes.body as unknown as WebReadableStream);
        res.once('close', () => nodeStream.destroy());
        try {
          await pipeline(nodeStream, res);
        } catch {
          if (!res.destroyed) res.destroy();
        }
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500);
        res.end(error instanceof Error ? error.message : String(error));
      } else {
        res.destroy();
      }
    }
  });

  const rawBindHost = bindHost.startsWith('[') && bindHost.endsWith(']') ? bindHost.slice(1, -1) : bindHost;
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, rawBindHost, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const hostDisplay = rawBindHost.includes(':') ? `[${rawBindHost}]` : rawBindHost;
  ready(`http://${hostDisplay}:${actualPort}/`);

  await new Promise<void>(resolveDone => {
    controller.signal.addEventListener('abort', () => {
      server.close(() => resolveDone());
    }, { once: true });
  });
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
}
