import './browser-runtime.js';
import { chromium, type Browser, type Page } from 'playwright';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultVideoOutput, type PresentationAdapter, type Schedule, type Storyboard, type Viewport, type VisualArtifact, type ProgressReporter, type ProductionOptions, type PresentationInspection } from '../contracts.js';
import { geometryRequests } from '../annotation-paint.js';
import { planStaticSkips, remapCaptureTimestamps, type AppliedSkip, type DynamicWindow } from './capture-compression.js';
import { inspectSlidev, validateSlidev } from './slidev-inspection.js';
import { resolveSlidevPackage } from './slidev-runtime.js';
import { calibrate, estimateOrigin, type Reference } from '../calibration.js';
import { execute, probe, saveJson, hashFile, digest, videoFramePeriod, executionSignal } from '../media.js';
import { requireCondition, ProductionError } from '../errors.js';
import { executable } from '../executables.js';
type ServerMode = { kind: 'preview'; file: string } | { kind: 'capture'; file: string };
function browserFailure(error: unknown, phase: string): never {
  if (error instanceof ProductionError && error.code !== 'SUBPROCESS') throw error;
  if (error instanceof TypeError) throw error;
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('MEDIA_SOURCE_MISMATCH') || message.includes('MEDIA_SOURCE_UNAVAILABLE')) throw new ProductionError('MEDIA_SOURCE_MISMATCH', message, 2);
  throw new ProductionError(phase, message, 5);
}
export class SlidevAdapter implements PresentationAdapter {
  id = 'slidev'; version = '53.1.0-adapter-7';
  browser?: Browser; page?: Page; server?: ChildProcess; log = '';
  private cleanupPromise?: Promise<void>;
  private closed = false;
  private stagingDirectory?: string;
  private rawCaptureFile?: string;
  private captureToken?: string;
  private slidevVersion?: string;
  schedule!: Schedule; directory!: string;
  references: Reference[] = [];
  production: ProductionOptions = { verify_timing: false, output: defaultVideoOutput };
  inspect = inspectSlidev; validate = validateSlidev;
  private async stopServer(server: ChildProcess) {
    const pid = server.pid;
    if (server.exitCode !== null || server.signalCode !== null || !pid) return;
    if (process.platform === 'win32') {
      await new Promise<void>((resolve, reject) => {
        const stop = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        const timer = setTimeout(() => stop.kill(), 5000);
        stop.once('error', error => { clearTimeout(timer); reject(error); });
        stop.once('close', code => {
          clearTimeout(timer);
          if (code === 0 || server.exitCode !== null || server.signalCode !== null) resolve();
          else reject(new ProductionError('CLEANUP', 'Could not stop the owned Slidev server process tree', 5));
        });
      });
    } else {
      const exited = new Promise<void>(resolve => {
        server.once('close', () => resolve());
        server.once('error', () => resolve());
      });
      const wait = async (ms: number) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try { await Promise.race([exited, new Promise<void>(resolve => { timer = setTimeout(resolve, ms); })]); }
        finally { clearTimeout(timer); }
      };
      const signalGroup = (signal: NodeJS.Signals) => {
        try { process.kill(-pid, signal); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') server.kill(signal);
        }
      };
      signalGroup('SIGTERM');
      await wait(3000);
      if (server.exitCode === null && server.signalCode === null) {
        signalGroup('SIGKILL');
        await wait(2000);
      }
      if (server.exitCode === null && server.signalCode === null) {
        throw new ProductionError('CLEANUP', 'Could not stop the owned Slidev server process', 5);
      }
    }
  }
  private async startServer(deck: string, mode?: ServerMode, bindHost = '127.0.0.1') {
    executionSignal()?.throwIfAborted();
    requireCondition(!this.closed, 'INTERRUPTED', 'Slidev startup aborted', 5);
    this.slidevVersion = resolveSlidevPackage(deck).version;
    const rawBindHost = bindHost.startsWith('[') && bindHost.endsWith(']') ? bindHost.slice(1, -1) : bindHost;
    const port = await new Promise<number>((resolve, reject) => {
      const socket = createServer(); socket.on('error', reject); socket.listen(0, rawBindHost, () => { const address = socket.address(); const port = typeof address === 'object' && address ? address.port : 0; socket.close(() => resolve(port)); });
    });
    const server = fileURLToPath(new URL('./slidev-server.js', import.meta.url));
    this.server = spawn(process.execPath, [server, deck, String(port), ...(mode ? [mode.kind, mode.file] : [])], { cwd: dirname(deck), stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true });
    this.server.stdout?.on('data', data => { this.log += data.toString(); }); this.server.stderr?.on('data', data => { this.log += data.toString(); });
    if (this.closed || executionSignal()?.aborted) {
      await this.stopServer(this.server);
      executionSignal()?.throwIfAborted();
      throw new ProductionError('INTERRUPTED', 'Slidev startup aborted', 5);
    }
    const pollHost = rawBindHost === '0.0.0.0' ? '127.0.0.1' : rawBindHost === '::' ? '::1' : rawBindHost;
    const urlHost = pollHost.includes(':') ? `[${pollHost}]` : pollHost;
    const url = `http://${urlHost}:${port}`;
    const deadline = Date.now() + 120000;
    let ready = false;
    while (Date.now() < deadline) {
      executionSignal()?.throwIfAborted();
      if (this.server.exitCode !== null || this.server.signalCode !== null) {
        const tagged = this.log.match(/\[(SLIDEV_MISSING|SLIDEV_INCOMPATIBLE)\]\s*([^\r\n]+)/);
        if (tagged) throw new ProductionError(tagged[1], tagged[2].trim(), 3);
        throw new ProductionError('SLIDEV_SERVER', 'Slidev exited before readiness', 5);
      }
      try { if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    requireCondition(ready, 'SLIDEV_TIMEOUT', 'Slidev did not become ready', 5);
    return url;
  }
  async startPreview(story: Storyboard, schedule: Schedule, directory: string, parentOrigin: string, _viewport?: Viewport): Promise<{ url: string }> {
    this.directory = directory;
    await mkdir(directory, { recursive: true });
    const mediaHashes = Object.fromEntries(await Promise.all(story.media.map(async media => [media.id, await hashFile(media.src)])));
    const config = resolve(directory, 'preview.json');
    await saveJson(config, { schedule, mediaHashes, parentOrigin });
    const bindHost = (() => { try { return new URL(parentOrigin).hostname || '127.0.0.1'; } catch { return '127.0.0.1'; } })();
    const url = await this.startServer(story.deck!, { kind: 'preview', file: config }, bindHost);
    return { url: `${url}/1?slidevideo=1&slidevideo-preview=1` };
  }
  async updatePreview(story: Storyboard, schedule: Schedule, directory: string, parentOrigin: string, _viewport?: Viewport): Promise<void> {
    const mediaHashes = Object.fromEntries(await Promise.all(story.media.map(async media => [media.id, await hashFile(media.src)])));
    await saveJson(resolve(directory, 'preview.json'), { schedule, mediaHashes, parentOrigin });
  }
  async capturePoster(options: {
    deckDir: string;
    slideIndex: number;
    click?: number;
    viewport: Viewport;
  }): Promise<Buffer | undefined> {
    executionSignal()?.throwIfAborted();
    if (this.closed) return undefined;
    let browserPath: string;
    try {
      browserPath = executable('browser');
    } catch {
      return undefined;
    }
    const rootDir = resolve(options.deckDir);
    const mimeByExt: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.woff2': 'font/woff2',
      '.woff': 'font/woff',
      '.ttf': 'font/ttf',
    };
    const httpServer = createHttpServer((req, res) => {
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
      const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const target = resolve(rootDir, relPath);
      const rel = relative(rootDir, target);
      if ((rel !== '' && (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)))
        || !existsSync(target)
        || statSync(target).isDirectory()) {
        res.writeHead(404);
        res.end();
        return;
      }
      const mime = mimeByExt[extname(target).toLowerCase()] ?? 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      createReadStream(target).pipe(res);
    });
    await new Promise<void>((resolveListen, rejectListen) => {
      httpServer.once('error', rejectListen);
      httpServer.listen(0, '127.0.0.1', () => resolveListen());
    });
    let posterBrowser: Browser | undefined;
    const signal = executionSignal();
    const onAbort = () => {
      void posterBrowser?.close().catch(() => {});
      httpServer.close();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      signal?.throwIfAborted();
      if (this.closed) return undefined;
      const { port } = httpServer.address() as AddressInfo;
      const slideNo = Math.max(1, Math.trunc(options.slideIndex) || 1);
      const clickNo = Math.max(0, Math.trunc(options.click ?? 0) || 0);
      posterBrowser = await chromium.launch({
        executablePath: browserPath,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
      });
      if (this.closed || signal?.aborted) {
        signal?.throwIfAborted();
        return undefined;
      }
      const context = await posterBrowser.newContext({
        viewport: { width: options.viewport.width, height: options.viewport.height },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${port}/index.html?slidevideo=1#/${slideNo}?clicks=${clickNo}`, {
        waitUntil: 'networkidle',
        timeout: 15000,
      });
      await page.evaluate(
        async ({ s, c }) => {
          const w = window as Window & { __slidevideo?: { navigate?: (index: number, click?: number) => Promise<void> } };
          if (typeof w.__slidevideo?.navigate === 'function') {
            await w.__slidevideo.navigate(s, c);
          }
          await (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
        },
        { s: slideNo, c: clickNo },
      ).catch(() => {});
      await page.waitForTimeout(300);
      signal?.throwIfAborted();
      return await page.screenshot({ type: 'png' });
    } catch (error) {
      if (this.closed || signal?.aborted) {
        signal?.throwIfAborted();
        throw error;
      }
      return undefined;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      await posterBrowser?.close().catch(() => {});
      await new Promise<void>(resolveClose => httpServer.close(() => resolveClose()));
    }
  }
  private async start(deck: string, viewport: Viewport, mode?: ServerMode, deviceScaleFactor = 1) {
    const executablePath = executable('browser');
    const url = await this.startServer(deck, mode);
    executionSignal()?.throwIfAborted();
    requireCondition(!this.closed, 'INTERRUPTED', 'Browser startup aborted', 5);
    this.browser = await chromium.launch({
      executablePath,
      headless: true,
      ...(this.stagingDirectory ? { downloadsPath: this.stagingDirectory } : {}),
      args: ['--no-sandbox', '--enable-usermedia-screen-capturing', '--auto-select-tab-capture-source-by-title=SlideVideo capture', '--disable-features=WebRTCPipeWireCapturer', '--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage'],
    });
    if (this.closed || executionSignal()?.aborted) {
      await this.browser.close().catch(() => {});
      executionSignal()?.throwIfAborted();
      throw new ProductionError('INTERRUPTED', 'Browser startup aborted', 5);
    }
    this.page = await this.browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor, acceptDownloads: false });
    this.page.setDefaultNavigationTimeout(120000);
    this.page.on('pageerror', error => { this.log += `\nBrowser error: ${error.message}`; });
    const inFlightRequests = new Set<unknown>();
    const serverOrigin = new URL(url).origin;
    const isInternalCaptureRequest = (requestUrl: string) => {
      try {
        const parsed = new URL(requestUrl);
        return parsed.origin === serverOrigin && (parsed.pathname === '/__slidevideo_capture' || parsed.pathname === '/__slidevideo_preview');
      } catch {
        return false;
      }
    };
    this.page.on('request', request => {
      if (!isInternalCaptureRequest(request.url())) inFlightRequests.add(request);
    });
    this.page.on('requestfinished', request => { inFlightRequests.delete(request); });
    this.page.on('requestfailed', request => { inFlightRequests.delete(request); });
    await this.page.exposeFunction('__slidevideoHasInFlightRequests', () => inFlightRequests.size > 0);
    await this.page.addInitScript(() => {
      localStorage.setItem('slidev-camera', 'none'); localStorage.setItem('slidev-mic', 'none');
      const nativeSetTimeout = window.setTimeout.bind(window);
      const nativeClearTimeout = window.clearTimeout.bind(window);
      const nativeSetInterval = window.setInterval.bind(window);
      const nativeClearInterval = window.clearInterval.bind(window);
      const nativeRequestAnimationFrame = window.requestAnimationFrame.bind(window);
      const nativeCancelAnimationFrame = window.cancelAnimationFrame.bind(window);
      const pendingTimeouts = new Set<number>();
      const stringTimeoutCleanups = new Map<number, number>();
      const activeIntervals = new Set<number>();
      const pendingAnimationFrames = new Set<number>();
      const pendingIdleCallbacks = new Set<number>();
      const activeExternalSources = new Set<object>();
      const shadowHosts = new WeakSet<Element>();
      let pendingAsync = 0;
      if (typeof Element !== 'undefined' && typeof Element.prototype.attachShadow === 'function') {
        const nativeAttachShadow = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function (init: ShadowRootInit) {
          shadowHosts.add(this);
          return nativeAttachShadow.call(this, init);
        };
      }
      const isFrameworkCaller = () => {
        const frames = (new Error().stack ?? '').split('\n').slice(1).map(line => line.trim());
        const caller = frames[2] ?? '';
        return /\/@vite\/client|\/node_modules\/(?:@slidev\/|vue\/|@vue\/|\.vite\/deps\/(?:vue|vue-router|@vue_[^/?]+|@slidev_[^/?]+)\.js(?:[?:#]|$))|\/addons\/slidevideo\//.test(caller);
      };
      let internalDepth = 0;
      window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        if (internalDepth > 0 || isFrameworkCaller()) return nativeSetTimeout(handler, timeout, ...args);
        let id = 0;
        if (typeof handler === 'function') {
          const wrapped = (...cbArgs: unknown[]) => { pendingTimeouts.delete(id); return (handler as (this: Window, ...a: unknown[]) => unknown).apply(window, cbArgs); };
          id = nativeSetTimeout(wrapped, timeout, ...args);
          pendingTimeouts.add(id);
        } else {
          id = nativeSetTimeout(handler, timeout, ...args);
          pendingTimeouts.add(id);
          const delay = Math.max(0, Number(timeout) || 0) + 50;
          const cleanupId = nativeSetTimeout(() => { pendingTimeouts.delete(id); stringTimeoutCleanups.delete(id); }, delay);
          stringTimeoutCleanups.set(id, cleanupId);
        }
        return id;
      }) as typeof window.setTimeout;
      const clearTrackedTimer = (id?: unknown) => {
        if (id === undefined || id === null) return;
        const numericId = Number(id);
        if (!Number.isFinite(numericId)) return;
        pendingTimeouts.delete(numericId);
        activeIntervals.delete(numericId);
        const cleanupId = stringTimeoutCleanups.get(numericId);
        if (cleanupId !== undefined) { nativeClearTimeout(cleanupId); stringTimeoutCleanups.delete(numericId); }
      };
      window.clearTimeout = ((id?: number) => {
        clearTrackedTimer(id);
        return nativeClearTimeout(id);
      }) as typeof window.clearTimeout;
      window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        if (internalDepth > 0 || isFrameworkCaller()) return nativeSetInterval(handler, timeout, ...args);
        const id = nativeSetInterval(handler, timeout, ...args);
        activeIntervals.add(id);
        return id;
      }) as typeof window.setInterval;
      window.clearInterval = ((id?: number) => {
        clearTrackedTimer(id);
        return nativeClearInterval(id);
      }) as typeof window.clearInterval;
      window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
        if (internalDepth > 0 || isFrameworkCaller()) return nativeRequestAnimationFrame(callback);
        let id = 0;
        id = nativeRequestAnimationFrame((time: DOMHighResTimeStamp) => {
          pendingAnimationFrames.delete(id);
          return callback(time);
        });
        pendingAnimationFrames.add(id);
        return id;
      }) as typeof window.requestAnimationFrame;
      window.cancelAnimationFrame = ((id: number) => {
        const numericId = Number(id);
        if (Number.isFinite(numericId)) pendingAnimationFrames.delete(numericId);
        return nativeCancelAnimationFrame(id);
      }) as typeof window.cancelAnimationFrame;
      if (typeof window.requestIdleCallback === 'function' && typeof window.cancelIdleCallback === 'function') {
        const nativeRequestIdleCallback = window.requestIdleCallback.bind(window);
        const nativeCancelIdleCallback = window.cancelIdleCallback.bind(window);
        window.requestIdleCallback = ((callback: IdleRequestCallback, options?: IdleRequestOptions) => {
          if (internalDepth > 0 || isFrameworkCaller()) return nativeRequestIdleCallback(callback, options);
          let id = 0;
          id = nativeRequestIdleCallback((deadline: IdleDeadline) => {
            pendingIdleCallbacks.delete(id);
            return callback(deadline);
          }, options);
          pendingIdleCallbacks.add(id);
          return id;
        }) as typeof window.requestIdleCallback;
        window.cancelIdleCallback = ((id: number) => {
          const numericId = Number(id);
          if (Number.isFinite(numericId)) pendingIdleCallbacks.delete(numericId);
          return nativeCancelIdleCallback(id);
        }) as typeof window.cancelIdleCallback;
      }
      if (typeof window.fetch === 'function') {
        const nativeFetch = window.fetch.bind(window);
        const bodyMethods = ['arrayBuffer', 'blob', 'bytes', 'formData', 'json', 'text'] as const;
        const trackStream = (stream: ReadableStream<Uint8Array> | null) => {
          if (!stream) return;
          const record = stream as unknown as Record<string | symbol, unknown>;
          if (typeof record.getReader === 'function') {
            const origGetReader = (record.getReader as (...a: unknown[]) => Record<string, unknown>).bind(stream);
            record.getReader = (...readerArgs: unknown[]) => {
              const reader = origGetReader(...readerArgs);
              if (reader && typeof reader.read === 'function') {
                const origRead = (reader.read as (...a: unknown[]) => Promise<unknown>).bind(reader);
                reader.read = (...readArgs: unknown[]) => {
                  pendingAsync++;
                  return Promise.resolve(origRead(...readArgs)).finally(() => { pendingAsync--; });
                };
              }
              return reader;
            };
          }
          if (typeof record.pipeTo === 'function') {
            const origPipeTo = (record.pipeTo as (...a: unknown[]) => Promise<void>).bind(stream);
            record.pipeTo = (...pipeArgs: unknown[]) => {
              pendingAsync++;
              return Promise.resolve(origPipeTo(...pipeArgs)).finally(() => { pendingAsync--; });
            };
          }
          if (typeof record.pipeThrough === 'function') {
            const origPipeThrough = (record.pipeThrough as (...a: unknown[]) => ReadableStream<Uint8Array>).bind(stream);
            record.pipeThrough = (...pipeArgs: unknown[]) => {
              const derived = origPipeThrough(...pipeArgs);
              trackStream(derived);
              return derived;
            };
          }
          if (typeof record.tee === 'function') {
            const origTee = (record.tee as () => [ReadableStream<Uint8Array>, ReadableStream<Uint8Array>]).bind(stream);
            record.tee = () => {
              const branches = origTee();
              for (const branch of branches) trackStream(branch);
              return branches;
            };
          }
          for (const key of [Symbol.asyncIterator, 'values'] as const) {
            if (typeof record[key] !== 'function') continue;
            const origIter = (record[key] as (...a: unknown[]) => AsyncIterator<unknown>).bind(stream);
            record[key] = (...iterArgs: unknown[]) => {
              const iterator = origIter(...iterArgs);
              if (iterator && typeof iterator.next === 'function') {
                const origNext = iterator.next.bind(iterator);
                iterator.next = () => {
                  pendingAsync++;
                  return Promise.resolve(origNext()).finally(() => { pendingAsync--; });
                };
              }
              return iterator;
            };
          }
        };
        const trackResponse = (response: Response): Response => {
          const record = response as unknown as Record<string, unknown>;
          for (const method of bodyMethods) {
            const orig = record[method];
            if (typeof orig !== 'function') continue;
            record[method] = function (...bodyArgs: unknown[]) {
              pendingAsync++;
              return Promise.resolve((orig as (...a: unknown[]) => unknown).apply(this, bodyArgs)).finally(() => { pendingAsync--; });
            };
          }
          if (typeof record.clone === 'function') {
            const origClone = (record.clone as () => Response).bind(response);
            record.clone = () => trackResponse(origClone());
          }
          trackStream(response.body);
          return response;
        };
        const isInternalEndpoint = (requestUrl: string) => {
          try {
            const parsed = new URL(requestUrl, location.href);
            return parsed.origin === location.origin && (parsed.pathname === '/__slidevideo_capture' || parsed.pathname === '/__slidevideo_preview');
          } catch {
            return false;
          }
        };
        window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          if (internalDepth > 0 || isInternalEndpoint(url) || isFrameworkCaller()) return nativeFetch(input, init);
          pendingAsync++;
          return nativeFetch(input, init).then(trackResponse).finally(() => { pendingAsync--; });
        }) as typeof window.fetch;
      }
      if (typeof XMLHttpRequest !== 'undefined') {
        const nativeSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
          if (internalDepth === 0 && !isFrameworkCaller()) {
            let settled = false;
            const release = () => { if (!settled) { settled = true; pendingAsync--; } };
            pendingAsync++;
            this.addEventListener('loadend', release, { once: true });
            try { return nativeSend.call(this, body); }
            catch (error) { this.removeEventListener('loadend', release); release(); throw error; }
          }
          return nativeSend.call(this, body);
        };
      }
      if (typeof IDBFactory !== 'undefined') {
        for (const method of ['open', 'deleteDatabase'] as const) {
          const orig = IDBFactory.prototype[method];
          if (typeof orig !== 'function') continue;
          IDBFactory.prototype[method] = function (...idbArgs: unknown[]) {
            const request = (orig as (...a: unknown[]) => IDBOpenDBRequest).apply(this, idbArgs);
            if (!isFrameworkCaller() && request && typeof request.addEventListener === 'function') {
              let settled = false;
              const release = () => { if (!settled) { settled = true; pendingAsync--; } };
              pendingAsync++;
              request.addEventListener('success', release, { once: true });
              request.addEventListener('error', release, { once: true });
            }
            return request;
          };
        }
      }
      if (typeof IDBDatabase !== 'undefined' && typeof IDBDatabase.prototype.transaction === 'function') {
        const origTx = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function (...txArgs: unknown[]) {
          const tx = (origTx as (...a: unknown[]) => IDBTransaction).apply(this, txArgs);
          if (!isFrameworkCaller() && tx && typeof tx.addEventListener === 'function') {
            let settled = false;
            const release = () => { if (!settled) { settled = true; pendingAsync--; } };
            pendingAsync++;
            tx.addEventListener('complete', release, { once: true });
            tx.addEventListener('abort', release, { once: true });
            tx.addEventListener('error', release, { once: true });
          }
          return tx;
        };
      }
      for (const name of ['Worker', 'WebSocket', 'EventSource'] as const) {
        const NativeCtor = (window as unknown as Record<string, unknown>)[name];
        if (typeof NativeCtor !== 'function') continue;
        (window as unknown as Record<string, unknown>)[name] = new Proxy(NativeCtor as new (...args: unknown[]) => object, {
          construct(target, args, newTarget) {
            const track = !isFrameworkCaller();
            const instance = Reflect.construct(target, args, newTarget) as Record<string, unknown>;
            if (track) {
              activeExternalSources.add(instance);
              const release = () => { activeExternalSources.delete(instance); };
              if (name === 'Worker' && typeof instance.terminate === 'function') {
                const orig = (instance.terminate as () => void).bind(instance);
                instance.terminate = () => { release(); return orig(); };
              }
              if (name === 'EventSource' && typeof instance.close === 'function') {
                const orig = (instance.close as (...closeArgs: unknown[]) => void).bind(instance);
                instance.close = (...closeArgs: unknown[]) => { release(); return orig(...closeArgs); };
              }
              if (name === 'WebSocket' && typeof instance.addEventListener === 'function') {
                (instance.addEventListener as (type: string, listener: () => void, options?: { once?: boolean }) => void)('close', release, { once: true });
              }
            }
            return instance;
          },
        });
      }
      window.__slidevideoTimers = {
        hasPending: () => pendingTimeouts.size > 0 || activeIntervals.size > 0 || pendingAnimationFrames.size > 0 || pendingIdleCallbacks.size > 0 || pendingAsync > 0 || activeExternalSources.size > 0,
        hasShadowHost: (root: Element) => {
          if (root.shadowRoot || shadowHosts.has(root)) return true;
          for (const element of root.querySelectorAll('*')) {
            if (element.shadowRoot || shadowHosts.has(element)) return true;
          }
          return false;
        },
        setInternalTimeout: (callback, ms) => { internalDepth++; try { return nativeSetTimeout(callback, ms); } finally { internalDepth--; } },
        clearInternalTimeout: id => nativeClearTimeout(id),
        setInternalInterval: (callback, ms) => { internalDepth++; try { return nativeSetInterval(callback, ms); } finally { internalDepth--; } },
        clearInternalInterval: id => nativeClearInterval(id),
      };
    });
    await this.page.goto(`${url}/1?slidevideo=1`);
    await this.page.waitForFunction(() => Boolean(window.__slidevideo), { timeout: 120000 });
    return this.page;
  }
  async inspectTargets(deck: string, viewport: Viewport): Promise<PresentationInspection['annotation_targets']> {
    try {
      const page = await this.start(deck, viewport);
      return await page.evaluate(() => window.__slidevideo.inspectTargets());
    } catch (error) { browserFailure(error, 'ANNOTATION_INSPECTION'); }
    finally { await this.cleanup(); }
  }
  private async stopCapture(page: Page, durationMs: number) {
    const signal = executionSignal();
    signal?.throwIfAborted();
    const limit = Math.max(60_000, Math.ceil(durationMs * 0.25) + 60_000);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    try {
      return await Promise.race([
        page.evaluate(() => {
          if (!window.__slidevideoCapture) throw new Error('Capture session was not initialized');
          return window.__slidevideoCapture.stop();
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new ProductionError('CAPTURE_TIMEOUT', `Capture finalization exceeded ${Math.round(limit / 1000)}s`, 5)), limit);
          if (signal) {
            onAbort = () => reject(signal.reason ?? new ProductionError('INTERRUPTED', 'Capture finalization aborted', 5));
            signal.addEventListener('abort', onAbort, { once: true });
          }
        }),
      ]);
    } finally {
      clearTimeout(timer);
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    }
  }
  async prepare(story: Storyboard, schedule: Schedule, directory: string, production: ProductionOptions = { verify_timing: false, output: defaultVideoOutput }) {
    this.schedule = schedule; this.directory = directory; this.production = production; this.references = [];
    this.stagingDirectory = join(directory, '.downloads');
    this.rawCaptureFile = join(this.stagingDirectory, 'capture.webm');
    this.captureToken = randomUUID();
    await mkdir(directory, { recursive: true });
    await mkdir(this.stagingDirectory, { recursive: true, mode: 0o700 });
    const captureConfig = join(this.stagingDirectory, 'capture.json');
    await writeFile(captureConfig, JSON.stringify({ file: this.rawCaptureFile, token: this.captureToken }), { mode: 0o600 });
    try {
      const stage = production.viewBox ?? production.output;
      const page = await this.start(story.deck!, stage, { kind: 'capture', file: captureConfig }, production.output.width / stage.width);
      const mediaHashes = Object.fromEntries(await Promise.all(story.media.map(async media => [media.id, await hashFile(media.src)])));
      await page.evaluate(({ schedule, mediaHashes }) => window.__slidevideo.prepare(schedule, mediaHashes), { schedule, mediaHashes });
      if (production.verify_timing) {
        const saved = new Set<string>();
        const reference = async () => {
          const image = await page.screenshot();
          const file = join(directory, `reference-${digest(image)}.png`);
          if (!saved.has(file)) { await writeFile(file, image); saved.add(file); }
          return file;
        };
        for (const item of schedule.actions) {
          if (!['slide', 'reveal', 'play'].includes(item.action.type)) continue;
          const safe = item.id.replaceAll(':', '-');
          const before = await reference();
          const exclude = await page.evaluate(() => Array.from(document.querySelectorAll('video')).filter(element => element.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map(element => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left / innerWidth, top: rect.top / innerHeight, right: rect.right / innerWidth, bottom: rect.bottom / innerHeight };
          }));
          await page.evaluate(item => window.__slidevideo.apply(item), item);
          if (item.action.type === 'play') {
            const action = item.action;
            const framePeriod = await videoFramePeriod(schedule.media.find(media => media.id === action.media)!.src) / (action.rate ?? 1);
            requireCondition(Number.isFinite(framePeriod) && framePeriod > 0 && framePeriod <= 100, 'SOURCE_FRAME_TIMING', `Cannot bound video frame timing for ${action.media}`, 3);
            const duration = item.end_ms - item.start_ms;
            const samples = [500, 1500].filter(t => t < duration);
            if (!samples.length) samples.push(duration / 2);
            for (const sample_ms of [...samples, duration]) {
              await page.evaluate(async ({ id, seconds }) => {
                const element = window.__slidevideo.media(id); element.pause();
                await new Promise<void>(resolve => { element.addEventListener('seeked', () => resolve(), { once: true }); element.currentTime = seconds; });
                await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
              }, { id: action.media, seconds: ((action.trim_start_ms ?? 0) + sample_ms * (action.rate ?? 1)) / 1000 });
              if (sample_ms === duration) continue;
              const after = await reference();
              this.references.push({ id: `${safe}-${sample_ms}`, expected_ms: item.start_ms + sample_ms, before, after, mode: 'sample', frame_period_ms: framePeriod });
            }
          } else if (item.start_ms > 0) {
            await page.waitForTimeout(item.action.type === 'slide' || item.action.type === 'reveal' ? (item.action.duration_ms ?? 0) : 0);
            const after = await reference();
            this.references.push({ id: safe, expected_ms: item.start_ms, before, after, mode: 'transition', frame_period_ms: 0, settle_ms: item.action.type === 'slide' || item.action.type === 'reveal' ? item.action.duration_ms : 0, exclude });
          }
        }
        await saveJson(join(directory, 'references.json'), { version: 1, references: this.references });
        await page.evaluate(({ schedule, mediaHashes }) => window.__slidevideo.prepare(schedule, mediaHashes), { schedule, mediaHashes });
      }
      await page.evaluate(async ({ output, token }) => {
        document.title = 'SlideVideo capture';
        const post = async (op: string, body?: Blob) => {
          const response = await fetch(`/__slidevideo_capture?op=${op}`, {
            method: 'POST',
            headers: { 'x-slidevideo-token': token },
            body,
          });
          if (!response.ok) {
            const detail = await response.text().catch(() => '');
            throw new Error(`Capture stream ${op} failed (${response.status})${detail ? `: ${detail}` : ''}`);
          }
          return response;
        };
        await post('start');
        const videoConstraints: MediaTrackConstraints & { cursor?: string; resizeMode?: string } = {
          frameRate: output.fps,
          width: output.width,
          height: output.height,
          cursor: 'motion',
          resizeMode: 'crop-and-scale',
        };
        const displayOptions: DisplayMediaStreamOptions & { selfBrowserSurface?: string } = {
          video: videoConstraints,
          selfBrowserSurface: 'include',
        };
        const display = await navigator.mediaDevices.getDisplayMedia(displayOptions);
        const videoTracks = display.getVideoTracks();
        if (!videoTracks.length) {
          for (const track of display.getTracks()) track.stop();
          throw new Error('Display capture produced no video track');
        }
        const primaryTrack = videoTracks[0];
        primaryTrack.contentHint = 'motion';
        await primaryTrack.applyConstraints({ frameRate: { min: output.fps, max: output.fps, ideal: output.fps } });
        const slidesStream = new MediaStream(videoTracks);
        const mimeType = typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : undefined;
        const recorder = new MediaRecorder(slidesStream, {
          ...(mimeType ? { mimeType } : {}),
          bitsPerSecond: 8192 * 1024,
        });
        let chain = Promise.resolve();
        let failure = '';
        const recordFailure = (error: unknown) => {
          if (!failure) failure = error instanceof Error ? error.message : String(error);
          if (!window.__slidevideo.state.failure) window.__slidevideo.state.failure = failure;
        };
        recorder.ondataavailable = event => {
          if (!event.data || event.data.size === 0 || failure) return;
          const chunk = event.data;
          chain = chain.then(async () => {
            if (failure) return;
            await post('chunk', chunk);
          }).catch(recordFailure);
        };
        const stopped = new Promise<void>(resolve => {
          recorder.onerror = event => {
            const detail = 'error' in event && event.error instanceof Error ? event.error.message : 'MediaRecorder error';
            recordFailure(detail);
            resolve();
          };
          recorder.onstop = () => resolve();
        });
        display.addEventListener('inactive', () => {
          if (recorder.state !== 'inactive') recordFailure('Capture stream ended unexpectedly');
        }, { once: true });
        recorder.start(1000);
        window.__slidevideoCapture = {
          stop: async () => {
            try {
              if (recorder.state !== 'inactive') recorder.stop();
              await stopped;
            } finally {
              for (const track of display.getTracks()) track.stop();
            }
            await chain;
            let bytes = 0;
            try {
              const finishResponse = await post('finish');
              const report: unknown = await finishResponse.json();
              if (report && typeof report === 'object' && 'bytes' in report && typeof report.bytes === 'number') bytes = report.bytes;
            } catch (finishError) {
              recordFailure(finishError);
            }
            if (failure) throw new Error(failure);
            if (!bytes) throw new Error('Capture stream produced an empty recording');
            return bytes;
          },
        };
      }, { output: production.output, token: this.captureToken });
      await page.waitForTimeout(500);
    } catch (error) { this.log += `\nPreparation failed: ${String(error)}`; browserFailure(error, 'BROWSER_PREPARATION'); }
  }
  async execute(progress?: ProgressReporter): Promise<VisualArtifact> {
    try {
      progress?.('Recording presentation');
      const page = this.page!;
      const plannedSkips = this.production.verify_timing
        ? []
        : planStaticSkips(
          this.schedule.actions.reduce<DynamicWindow[]>((windows, item) => {
            if (item.action.type === 'slide' || item.action.type === 'reveal') {
              windows.push({ start_ms: item.start_ms, end_ms: item.start_ms + Math.max(0, item.action.duration_ms ?? 0) });
            } else if (item.action.type === 'play' || item.action.type === 'camera') {
              windows.push({ start_ms: item.start_ms, end_ms: item.end_ms });
            }
            return windows;
          }, []),
          geometryRequests(this.schedule).flatMap(request => [request.start_ms, request.end_ms]),
          this.schedule.duration_ms,
        );
      let playbackError: unknown;
      try { await page.evaluate(({ verify, skips }) => window.__slidevideo.play(verify, skips), { verify: this.production.verify_timing, skips: plannedSkips }); } catch (error) { playbackError = error; }
      if (this.closed || executionSignal()?.aborted) {
        executionSignal()?.throwIfAborted();
        throw new ProductionError('INTERRUPTED', 'Capture aborted', 5);
      }
      let observed: { events: VisualArtifact['events']; markers: Parameters<typeof calibrate>[1]; failure: string; annotation_geometry?: VisualArtifact['annotation_geometry']; applied_skips?: AppliedSkip[] } | undefined;
      try {
        observed = await page.evaluate(() => ({ events: window.__slidevideo.state.events, markers: window.__slidevideo.state.markers, failure: window.__slidevideo.state.failure, annotation_geometry: window.__slidevideo.state.annotation_geometry, applied_skips: window.__slidevideo.state.applied_skips }));
      } catch (error) {
        if (!playbackError) throw error;
      }
      const expectedGeometry = geometryRequests(this.schedule).length;
      if (observed) {
        await saveJson(join(this.directory, 'events.json'), observed);
        if (expectedGeometry) await saveJson(join(this.directory, 'annotation-geometry.json'), { version: 1, geometry: observed.annotation_geometry ?? [], failure: observed.failure });
      }
      let stopError: unknown;
      let stoppedCleanly = false;
      if (!this.closed && !executionSignal()?.aborted) {
        try {
          await this.stopCapture(page, this.schedule.duration_ms);
          stoppedCleanly = true;
        } catch (error) {
          stopError = error;
        }
      }
      const rawFile = this.rawCaptureFile!;
      const file = join(this.directory, 'native.webm');
      let remuxedOk = false;
      if (stoppedCleanly && !this.closed && !executionSignal()?.aborted) {
        const rawStats = await stat(rawFile).catch(() => undefined);
        if (rawStats && rawStats.size > 0) {
          const remuxed = join(this.stagingDirectory!, 'remuxed.webm');
          try {
            await execute('ffmpeg', ['-v', 'error', '-xerror', '-y', '-i', rawFile, '-c', 'copy', remuxed]);
            if (!this.closed && !executionSignal()?.aborted) {
              await rename(remuxed, file);
              await rm(rawFile, { force: true });
              remuxedOk = true;
            }
          } catch (remuxError) {
            if (!this.closed && !executionSignal()?.aborted) {
              await this.preserveRawCapture();
              if (!playbackError && !observed?.failure) throw remuxError;
            }
          }
        }
      }
      if (this.closed || executionSignal()?.aborted) {
        executionSignal()?.throwIfAborted();
        throw new ProductionError('INTERRUPTED', 'Capture aborted', 5);
      }
      if (playbackError || observed?.failure) throw new ProductionError('PLAYBACK', observed?.failure || String(playbackError), 5);
      if (stopError) throw stopError;
      requireCondition(remuxedOk && Boolean(observed), 'CAPTURE_STREAM', 'Capture stream did not complete', 5);
      progress?.(this.production.verify_timing ? 'Verifying captured timing' : 'Locating capture origin; per-cue timing verification skipped');
      const properties = await probe(file);
      requireCondition(properties.width === this.production.output.width && properties.height === this.production.output.height, 'CAPTURE_DIMENSIONS', 'Capture dimensions differ from requested full audience frame', 5);
      requireCondition((observed!.annotation_geometry?.length ?? 0) === expectedGeometry, 'ANNOTATION_GEOMETRY', 'Annotation geometry collection did not complete. See annotation-geometry.json.', 5);
      const timing = this.production.verify_timing
        ? await calibrate(file, observed!.markers, this.references, this.schedule.duration_ms, this.directory)
        : await estimateOrigin(file, observed!.markers, this.schedule.duration_ms, this.directory);
      let finalProperties = properties;
      if (!this.production.verify_timing && observed!.applied_skips?.length) {
        await remapCaptureTimestamps(file, timing.mapping.offset_ms, observed!.applied_skips);
        finalProperties = await probe(file);
      }
      const visual: VisualArtifact = { version: 1, file, ...(expectedGeometry ? { annotation_geometry: observed!.annotation_geometry ?? [] } : {}), ...(this.schedule.camera?.length ? { camera_mode: 'browser' as const } : {}), properties: finalProperties, events: observed!.events, origin: { method: this.production.verify_timing ? 'decoded_markers' : 'opening_markers', uncertainty_ms: timing.uncertainty_ms, mapping: timing.mapping }, timing, provenance: { adapter: this.id, version: this.version, dependencies: { chromium: this.browser!.version(), slidev: this.slidevVersion ?? 'unknown', playwright: '1.65.1' } } };
      await saveJson(join(this.directory, 'visual.json'), visual);
      requireCondition(!this.production.verify_timing || timing.status === 'accepted', 'TIMING_ACCEPTANCE', 'Capture completed but decoded timing evidence failed. See calibration.json.', 6);
      return visual;
    } catch (error) { this.log += `\nCapture failed: ${String(error)}`; browserFailure(error, 'CAPTURE'); }
  }
  async cleanup() {
    this.closed = true;
    try {
      await (this.cleanupPromise ??= this.cleanupOnce());
    } finally {
      if (this.directory) {
        try { await writeFile(join(this.directory, 'slidev.log'), this.log); } catch {}
      }
    }
  }
  private async preserveRawCapture(): Promise<boolean> {
    if (!this.rawCaptureFile || !this.directory) return true;
    const target = join(this.directory, 'native.webm');
    const existing = await stat(target).catch(() => undefined);
    if (existing && existing.size > 0) return true;
    const raw = await stat(this.rawCaptureFile).catch(() => undefined);
    if (!raw || raw.size === 0) return true;
    try {
      await rename(this.rawCaptureFile, target);
      return true;
    } catch {
      return false;
    }
  }
  private async cleanupOnce() {
    let browserError: unknown;
    let serverError: unknown;
    try { await this.browser?.close(); }
    catch (error) { browserError = error; }
    if (this.server) {
      try { await this.stopServer(this.server); }
      catch (error) { serverError = error; }
    }
    const safeToRemoveStaging = await this.preserveRawCapture();
    if (this.stagingDirectory && safeToRemoveStaging) {
      await rm(this.stagingDirectory, { recursive: true, force: true }).catch(() => {});
    }
    if (serverError) throw serverError;
    if (browserError) throw browserError;
  }
}
