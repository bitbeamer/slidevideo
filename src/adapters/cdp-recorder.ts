import { spawn } from 'node:child_process';
import type { Writable } from 'node:stream';
import type { CDPSession, Page } from 'playwright';
import type { VideoOutput } from '../contracts.js';
import { ProductionError } from '../errors.js';
import { executable } from '../executables.js';
import { executionSignal } from '../media.js';

type Capture = { data: string; metadata?: { timestamp?: number }; sessionId: number };

// Chromium limits outstanding frames until acknowledged. Keep each acknowledgement
// behind its write, including any repeated frames needed to bridge a static interval.
export function captureFrames(cdp: CDPSession, stdin: Writable, fps: number,
  elapsed: (receivedMs: number, captureMs?: number) => number | undefined) {
  let count = 0;
  let last: Buffer | undefined;
  let chain = Promise.resolve();
  let failure: unknown;
  const onError = (error: Error) => { failure ??= error; };
  stdin.on('error', onError);

  async function write(buffer: Buffer) {
    if (failure) throw failure;
    await new Promise<void>((resolve, reject) => {
      stdin.write(buffer, error => error ? reject(error) : resolve());
    });
    count++;
  }

  async function fill(target: number) {
    while (last && count < target) await write(last);
  }

  function receive(event: Capture) {
    const timestamp = event.metadata?.timestamp;
    const time = elapsed(performance.now(), timestamp !== undefined && Number.isFinite(timestamp) ? timestamp * 1000 : undefined);
    chain = chain.then(async () => {
      try {
        if (time === undefined || failure) return;
        const frame = Buffer.from(event.data, 'base64');
        const index = Math.round(time * fps / 1000);
        await fill(index);
        if (count <= index) await write(frame);
        last = frame;
      } catch (error) {
        failure = error;
      } finally {
        await cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {});
      }
    });
  }
  cdp.on('Page.screencastFrame', receive);
  return {
    async prime(opening: Buffer) {
      last = opening;
      await write(opening);
    },
    async finish(durationMs: number, minimumTail = 0) {
      cdp.off('Page.screencastFrame', receive);
      await cdp.send('Page.stopScreencast').catch(() => {});
      await chain;
      if (failure) throw failure;
      await fill(Math.max(count + minimumTail, Math.round(durationMs * fps / 1000)));
      return count;
    },
  };
}

export async function startCdpScreencast(page: Page, outputFile: string, video: VideoOutput) {
  const signal = executionSignal();
  signal?.throwIfAborted();
  const ffmpeg = executable('ffmpeg');
  const cdp = await page.context().newCDPSession(page);
  let startMs: number | undefined;
  let epochMs = 0;
  let disposeEncoder: ((duration?: number) => Promise<void>) | undefined;

  async function dispose(duration?: number) {
    try {
      if (disposeEncoder) await disposeEncoder(duration);
      else await cdp.send('Page.stopScreencast').catch(() => {});
    } finally {
      await cdp.detach().catch(() => {});
    }
  }

  try {
    const child = spawn(ffmpeg, [
      '-v', 'error', '-xerror', '-y',
      '-f', 'image2pipe', '-vcodec', 'png', '-framerate', String(video.fps), '-i', 'pipe:0',
      '-vf', `scale=${video.width}:${video.height}:flags=lanczos,setsar=1,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-an', outputFile,
    ], { stdio: ['pipe', 'ignore', 'pipe'], signal, killSignal: 'SIGKILL', windowsHide: true });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-4000); });
    const closed = new Promise<number | null>(resolve => {
      child.once('error', error => { stderr = error.message; });
      child.once('close', resolve);
    });
    const frames = captureFrames(cdp, child.stdin, video.fps, (now, captured) => {
      if (startMs === undefined) return undefined;
      const elapsed = now - startMs;
      const offset = captured === undefined ? elapsed : captured - epochMs;
      return offset < 0 ? undefined : Math.min(offset, elapsed);
    });
    disposeEncoder = async duration => {
      try {
        await frames.finish(duration ?? 0);
      } finally {
        child.stdin.end();
        if (duration === undefined) child.kill('SIGKILL');
        const timeout = setTimeout(() => child.kill('SIGKILL'), 30_000);
        const code = await closed;
        clearTimeout(timeout);
        if (duration !== undefined && code !== 0) throw new ProductionError('RECORDING', `FFmpeg screencast exited ${code}: ${stderr}`, 5);
      }
    };
    await cdp.send('Page.startScreencast', {
      format: 'png', maxWidth: video.width, maxHeight: video.height, everyNthFrame: 1,
    });
    await frames.prime(await page.screenshot({ type: 'png' }));
    signal?.throwIfAborted();
    epochMs = Date.now();
    startMs = performance.now();
    let stopping: Promise<void> | undefined;
    return {
      startMs, epochMs,
      stop: () => stopping ??= dispose(performance.now() - startMs!),
    };
  } catch (error) {
    await dispose().catch(() => {});
    throw error;
  }
}
