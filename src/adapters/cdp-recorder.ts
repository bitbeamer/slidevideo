import { spawn, type ChildProcess } from 'node:child_process';
import type { Page } from 'playwright';
import type { VideoOutput } from '../contracts.js';
import { ProductionError } from '../errors.js';
import { executable } from '../executables.js';
import { executionSignal } from '../media.js';

export type CdpScreencastSession = {
  startMs: number;
  stop(): Promise<void>;
};

export async function startCdpScreencast(page: Page, outputFile: string, video: VideoOutput): Promise<CdpScreencastSession> {
  const signal = executionSignal();
  signal?.throwIfAborted();
  const cdp = await page.context().newCDPSession(page);
  const ffmpeg = executable('ffmpeg');
  const args = [
    '-v', 'error', '-xerror', '-y',
    '-f', 'image2pipe',
    '-vcodec', 'png',
    '-use_wallclock_as_timestamps', '1',
    '-i', 'pipe:0',
    '-vf', `fps=${video.fps},scale=${video.width}:${video.height}:flags=lanczos,setsar=1,format=yuv420p`,
    '-c:v', 'libx264',
    '-preset', 'fast',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    '-an',
    outputFile,
  ];
  const child: ChildProcess = spawn(ffmpeg, args, {
    stdio: ['pipe', 'ignore', 'pipe'],
    signal,
    killSignal: 'SIGKILL',
    windowsHide: true,
  });
  let stderr = '';
  child.stderr?.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-4000); });
  child.stdin?.on('error', () => {});

  const exitPromise = new Promise<void>((resolve, reject) => {
    child.once('error', error => reject(new ProductionError('RECORDING', `FFmpeg screencast failed: ${error.message}`, 5)));
    child.once('close', code => code === 0 ? resolve() : reject(new ProductionError('RECORDING', `FFmpeg screencast exited ${code}: ${stderr}`, 5)));
  });
  void exitPromise.catch(() => {});

  let stopped = false;
  let lastFrame: Buffer | undefined;
  let wroteFrame = false;

  const writePng = (buf: Buffer) => {
    if (stopped || !child.stdin || child.stdin.destroyed || !child.stdin.writable) return;
    child.stdin.write(buf);
    wroteFrame = true;
  };

  cdp.on('Page.screencastFrame', async (params: { data: string; sessionId: number }) => {
    try {
      await cdp.send('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {});
      if (stopped) return;
      const buf = Buffer.from(params.data, 'base64');
      lastFrame = buf;
      writePng(buf);
    } catch {
      // ignore after stop
    }
  });

  await cdp.send('Page.startScreencast', {
    format: 'png',
    maxWidth: video.width,
    maxHeight: video.height,
    everyNthFrame: 1,
  });

  // Prime with an immediate screenshot so static pages have an opening frame at t=0
  const opening = await page.screenshot({ type: 'png' });
  const startMs = performance.now();
  lastFrame = opening;
  writePng(opening);

  // Keep a lightweight heartbeat during static intervals so FFmpeg wallclock timestamps advance smoothly
  const heartbeat = setInterval(() => {
    if (!stopped && lastFrame) writePng(lastFrame);
  }, Math.max(40, Math.round(1000 / Math.min(video.fps, 15))));

  return {
    startMs,
    async stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(heartbeat);
      try {
        const closing = await page.screenshot({ type: 'png' }).catch(() => lastFrame);
        if (closing && child.stdin && !child.stdin.destroyed && child.stdin.writable) {
          child.stdin.write(closing);
          wroteFrame = true;
        }
      } finally {
        await cdp.send('Page.stopScreencast').catch(() => {});
        await cdp.detach().catch(() => {});
        if (!wroteFrame && lastFrame && child.stdin && !child.stdin.destroyed && child.stdin.writable) {
          child.stdin.write(lastFrame);
        }
        if (child.stdin && !child.stdin.destroyed) {
          child.stdin.end();
        }
        await exitPromise;
      }
    },
  };
}
