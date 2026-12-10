import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gt, parse, valid } from 'semver';
import { lockSync } from 'proper-lockfile';
import { packagePath, userDataDirectory } from './installation.js';

export type UpdateChannel = 'latest' | 'alpha';
const intervalMs = 24 * 60 * 60 * 1000;

export function updateChannel(version: string): UpdateChannel | undefined {
  const parsed = parse(version);
  if (!parsed) return undefined;
  if (parsed.prerelease.length === 0) return 'latest';
  return parsed.prerelease[0] === 'alpha' ? 'alpha' : undefined;
}

export function updateVersion(value: unknown, channel: UpdateChannel): string | undefined {
  if (typeof value !== 'string') return undefined;
  const version = valid(value);
  return version && updateChannel(version) === channel ? version : undefined;
}

export function notifyUpdate(json: boolean, quiet: boolean) {
  if (process.env.SLIDEVIDEO_NO_UPDATE_CHECK === '1'
    || process.env.DO_NOT_TRACK === '1'
    || (process.env.CI && process.env.CI !== 'false')
    || process.env.GITHUB_ACTIONS || process.env.TF_BUILD || process.env.BUILD_NUMBER
    || process.env.NODE_TEST_CONTEXT) return;
  const interactive = !json && !quiet && Boolean(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY);
  try {
    const { version: installed } = JSON.parse(readFileSync(packagePath('package.json'), 'utf8'));
    if (typeof installed !== 'string') return;
    const channel = updateChannel(installed);
    if (!channel) return;
    const directory = join(userDataDirectory(), 'updates');
    if (interactive) {
      let available: string | undefined;
      try {
        available = updateVersion(JSON.parse(readFileSync(join(directory, `${channel}.json`), 'utf8')), channel);
      } catch {}
      if (available && gt(available, installed)) {
        process.stderr.write(`[slidevideo] Update available: ${installed} → ${available}\nRun npm install -g @slidevideo/cli@${available}\nFor a custom install prefix, add the original --prefix option to this command.\n`);
      }
    }

    mkdirSync(directory, { recursive: true });
    const attempt = join(directory, 'attempt.json');
    const release = lockSync(attempt, { realpath: false, stale: 10000, onCompromised: () => {} });
    const pending = join(directory, `attempt.${process.pid}.tmp`);
    try {
      try {
        const lastAttempt: unknown = JSON.parse(readFileSync(attempt, 'utf8'));
        if (typeof lastAttempt !== 'number' || !Number.isFinite(lastAttempt)) return;
        if (Date.now() - lastAttempt < intervalMs) return;
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) return;
      }
      writeFileSync(pending, JSON.stringify(Date.now()), { mode: 0o600, flush: true });
      renameSync(pending, attempt);
    } finally {
      try { rmSync(pending, { force: true }); } finally { release(); }
    }
    const child = spawn(process.execPath, [fileURLToPath(new URL('./update-check-worker.js', import.meta.url)), channel, installed], {
      detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.on('error', () => {});
    child.unref();
  } catch {}
}
