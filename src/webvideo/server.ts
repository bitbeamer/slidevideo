import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { defaultViewport, isWebVideoManifest, type Viewport } from './contracts.js';
import { buildWebVideoPlayerHtml } from './html.js';
import { isWebVideoManifestFilename, webVideoUrls } from './urls.js';

export type WebVideoServeSource =
  | { kind: 'local'; rootDir: string; bundlePath: string }
  | { kind: 'remote'; baseUrl: string; bundleUrl: string };

export function localWebVideo(path: string): { rootDir: string; bundlePath: string } | undefined {
  const resolved = resolve(path);
  const name = basename(resolved);
  const isManifest = isWebVideoManifestFilename(name);
  const rootDir = isManifest ? dirname(resolved) : resolved;
  const bundlePath = isManifest ? resolved : join(rootDir, 'webvideo.json');
  if (existsSync(bundlePath) && statSync(bundlePath).isFile()) {
    return { rootDir, bundlePath };
  }
  return undefined;
}

export function normalizeRemoteWebVideoUrl(rawUrl: string): { baseUrl: string; bundleUrl: string } {
  const { manifest } = webVideoUrls(new URL(rawUrl.trim()));
  return { baseUrl: new URL('./', manifest).href, bundleUrl: manifest.href };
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
    case '.avif': return 'image/avif';
    case '.gif': return 'image/gif';
    case '.woff2': return 'font/woff2';
    case '.m4a': return 'audio/mp4';
    case '.wav': return 'audio/wav';
    case '.mp3': return 'audio/mpeg';
    case '.ogg': return 'audio/ogg';
    case '.mp4': return 'video/mp4';
    case '.webm': return 'video/webm';
    case '.vtt': return 'text/vtt; charset=utf-8';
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

export async function serveWebVideo(
  source: WebVideoServeSource,
  port: number,
  bindHost: string,
  ready: (url: string) => void,
  scripts: (viewport: Viewport) => { player: string; embed: string },
): Promise<void> {
  let canonicalRoot: string | undefined;
  let effectiveBaseUrl: URL | undefined;
  let cachedRemoteManifest: string | undefined;
  let manifestName = 'webvideo.json';
  let text: string;

  if (source.kind === 'local') {
    canonicalRoot = await realpath(source.rootDir);
    manifestName = basename(source.bundlePath);
    text = await readFile(source.bundlePath, 'utf8');
  } else {
    const res = await fetch(source.bundleUrl);
    if (!res.ok) throw new Error(`Could not load ${source.bundleUrl} (HTTP ${res.status})`);
    text = await res.text();
    cachedRemoteManifest = text;
    const finalUrl = new URL(res.url || source.bundleUrl);
    manifestName = basename(finalUrl.pathname) || 'webvideo.json';
    effectiveBaseUrl = new URL('./', finalUrl);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON in ${manifestName}`);
  }
  if (!isWebVideoManifest(parsed)) {
    throw new Error('Expected a WebVideo 1.0 manifest (version: 1, viewport, duration_ms, visuals[])');
  }

  const viewport: Viewport = {
    width: Number(parsed.viewport.width) || defaultViewport.width,
    height: Number(parsed.viewport.height) || defaultViewport.height,
  };
  const title = parsed.title?.trim() || 'WebVideo';
  const playerHtml = buildWebVideoPlayerHtml(title, viewport, {
    bundleUrl: `./${manifestName}`,
    lang: parsed.lang,
    offline: true,
  });
  const { player: playerJs, embed: embedJs } = scripts(viewport);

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
        if (decSeg === '..' || decSeg === '.' || decSeg.includes('/') || decSeg.includes('\\') || decSeg.includes('\0')) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        decodedSegments.push(decSeg);
        encodedSegments.push(encodeURIComponent(decSeg));
      }
      const relPath = decodedSegments.join('/') || 'index.html';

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
        if (relPath === manifestName && cachedRemoteManifest !== undefined) {
          const buf = Buffer.from(cachedRemoteManifest, 'utf8');
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
          res.end(isHead ? undefined : buf);
          return;
        }
        let upstreamTarget = encodedSegments.join('/');
        if (upstreamTarget.endsWith('/')) upstreamTarget += 'index.html';
        const upstreamUrl = new URL(upstreamTarget, effectiveBaseUrl);
        if (upstreamUrl.origin !== effectiveBaseUrl.origin || !upstreamUrl.pathname.startsWith(effectiveBaseUrl.pathname)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const headers: Record<string, string> = {};
        if (typeof req.headers.range === 'string') headers.Range = req.headers.range;
        const upRes = await fetch(upstreamUrl, { method: isHead ? 'HEAD' : 'GET', headers, redirect: 'follow' });
        const upType = upRes.headers.get('content-type');
        const inferredMime = staticMime(decodeURIComponent(upstreamUrl.pathname));
        const contentType = (!upType || upType.startsWith('application/octet-stream')) && inferredMime !== 'application/octet-stream'
          ? inferredMime
          : (upType ?? inferredMime);
        const outHeaders: Record<string, string> = { 'Content-Type': contentType, 'Cache-Control': 'no-cache' };
        for (const h of ['accept-ranges', 'content-range']) {
          const v = upRes.headers.get(h);
          if (v) outHeaders[h] = v;
        }
        if (upRes.status === 206) {
          const len = upRes.headers.get('content-length');
          if (len) outHeaders['content-length'] = len;
        }
        res.writeHead(upRes.status, outHeaders);
        if (isHead || !upRes.body) { res.end(); return; }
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
    controller.signal.addEventListener('abort', () => server.close(() => resolveDone()), { once: true });
  });
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
}
