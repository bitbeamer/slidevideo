import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { findOnPath, isExecutable, toolCandidate } from './executables.js';
import { environmentPython, managedBrowserDirectory, packagePath, userDataDirectory } from './installation.js';
import { execute } from './media.js';

const require = createRequire(import.meta.url);
const windows = process.platform === 'win32';
const macos = process.platform === 'darwin';
const macosExtraDirectories = macos ? ['/opt/homebrew/bin', '/usr/local/bin'] : [];
const edgeLock = packagePath('tools', 'edge-tts', 'requirements.lock');

export function runInstaller(command: string, args: string[], env = process.env) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: [process.stdin.isTTY ? 'inherit' : 'ignore', 2, 2],
      env, windowsHide: true, signal: AbortSignal.timeout(600000),
    });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`)));
  });
}

export async function installChromium() {
  const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: managedBrowserDirectory() };
  const playwright = dirname(require.resolve('playwright/package.json'));
  await runInstaller(process.execPath, [join(playwright, 'cli.js'), 'install', 'chromium', '--no-shell'], env);
  // Playwright reads its browser directory when imported. Ask a fresh process for the installed path.
  const path = (await execute(process.execPath, ['-e', 'process.stdout.write(require(process.argv[1]).chromium.executablePath())', require.resolve('playwright')], 10000, env)).toString();
  if (!isExecutable(path)) throw new Error('Playwright did not report an installed Chromium executable');
  return path;
}

export function ffmpegInstaller(): { command: string; args: string[]; env?: NodeJS.ProcessEnv } | undefined {
  if (windows) {
    const winget = findOnPath('winget');
    if (winget) return { command: winget, args: ['install', '--id', 'Gyan.FFmpeg', '--exact', '--accept-package-agreements', '--accept-source-agreements'] };
  }
  if (macos) {
    const brew = findOnPath('brew', macosExtraDirectories);
    if (brew) return { command: brew, args: ['install', 'ffmpeg'], env: { ...process.env, HOMEBREW_NO_ASK: '1' } };
  }
  if (process.platform === 'linux') {
    const apt = findOnPath('apt-get');
    const pacman = findOnPath('pacman');
    const manager = apt ?? pacman;
    if (!manager) return undefined;
    const args = apt ? ['install', '-y', 'ffmpeg'] : ['-S', '--needed', '--noconfirm', 'ffmpeg'];
    if (process.getuid?.() === 0) return { command: manager, args };
    const sudo = findOnPath('sudo');
    if (sudo) return { command: sudo, args: [...(process.stdin.isTTY ? [] : ['-n']), manager, ...args] };
  }
}

export async function installEdgeEnvironment() {
  const directory = join(userDataDirectory(), 'edge-tts');
  const lock = `${directory}.lock`;
  const python = environmentPython(directory);
  const uv = findOnPath('uv', macosExtraDirectories);
  const candidate = toolCandidate('python');
  const base = candidate?.path;
  await mkdir(userDataDirectory(), { recursive: true });
  try { await mkdir(lock); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    throw new Error(`Another setup owns ${lock}. If interrupted, remove the empty directory and retry.`);
  }
  try {
    if (!isExecutable(python)) {
      if (uv) {
        const interpreter = base && isExecutable(base)
          ? (await execute(base, ['-c', 'import sys; print(sys.executable)'], 10000)).toString().trim()
          : '3.12';
        await runInstaller(uv, ['venv', '--allow-existing', '--python', interpreter, directory]);
      }
      else {
        if (!base || !isExecutable(base)) throw new Error('Install Python with venv support or install uv.');
        await runInstaller(base, ['-m', 'venv', directory]);
      }
    }
    if (uv) await runInstaller(uv, ['pip', 'sync', '--python', python, edgeLock]);
    else {
      // A uv-created environment might lack pip if setup later runs without uv.
      try { await execute(python, ['-m', 'pip', '--version'], 10000); }
      catch { await runInstaller(python, ['-m', 'ensurepip', '--upgrade']); }
      await runInstaller(python, ['-m', 'pip', 'install', '--disable-pip-version-check', '-r', edgeLock]);
    }
    return python;
  } finally { await rm(lock, { recursive: true, force: true }); }
}
