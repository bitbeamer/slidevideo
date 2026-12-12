import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gt, valid } from 'semver';
import { userDataDirectory } from './installation.js';
import { updateVersion, type UpdateChannel } from './update-check.js';

const channel = process.argv[2];
const rawInstalled = process.argv[3];
const installed = typeof rawInstalled === 'string' && valid(rawInstalled) ? rawInstalled : '0.0.0';
const userAgent = `slidevideo-cli/${installed} (${process.platform}; ${process.arch})`;

async function fetchReleaseVersion(targetChannel: UpdateChannel): Promise<string | undefined> {
  let siteVersion: string | undefined;
  try {
    const url = targetChannel === 'alpha'
      ? 'https://slidevideo.dev/release.json?channel=alpha'
      : 'https://slidevideo.dev/release.json';
    const response = await fetch(url, {
      headers: { 'user-agent': userAgent, accept: 'application/json' },
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) {
      const result = await response.json();
      siteVersion = updateVersion(result?.version, targetChannel);
      if (siteVersion && gt(siteVersion, installed)) return siteVersion;
    }
  } catch {}
  try {
    const fallback = await fetch(`https://registry.npmjs.org/@slidevideo%2fcli/${targetChannel}`, {
      headers: { 'user-agent': userAgent, accept: 'application/json' },
      signal: AbortSignal.timeout(3000),
    });
    if (fallback.ok) {
      const result = await fallback.json();
      const npmVersion = updateVersion(result?.version, targetChannel);
      if (npmVersion) return siteVersion && gt(siteVersion, npmVersion) ? siteVersion : npmVersion;
    }
  } catch {}
  return siteVersion;
}

if (channel === 'latest' || channel === 'alpha') {
  const deadline = setTimeout(() => process.exit(0), 6500);
  try {
    const version = await fetchReleaseVersion(channel);
    if (version) {
      const directory = join(userDataDirectory(), 'updates');
      mkdirSync(directory, { recursive: true });
      const pending = join(directory, `${channel}.${process.pid}.tmp`);
      writeFileSync(pending, JSON.stringify(version), { mode: 0o600 });
      renameSync(pending, join(directory, `${channel}.json`));
    }
  } catch {} finally {
    clearTimeout(deadline);
  }
  process.exit(0);
}
