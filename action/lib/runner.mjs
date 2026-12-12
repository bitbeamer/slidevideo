import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { toPosix } from './discover.mjs';

const execFileAsync = promisify(execFile);

export function slugifyStoryboard(storyboardPath) {
  return toPosix(storyboardPath)
    .replace(/\.ya?ml$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'storyboard';
}

export function parseCliJson(stdout) {
  const trimmed = (stdout ?? '').trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    const lines = trimmed.split(/\r?\n/).reverse();
    for (const line of lines) {
      const candidate = line.trim();
      if (!candidate.startsWith('{')) continue;
      try {
        return JSON.parse(candidate);
      } catch {
        // continue scanning
      }
    }
    return undefined;
  }
}

export async function runSlidevideo({ bin, args, cwd, env }) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd,
      env,
      maxBuffer: 20 * 1024 * 1024,
    });
    return {
      ok: true,
      exitCode: 0,
      stdout,
      stderr,
      json: parseCliJson(stdout),
    };
  } catch (error) {
    const stdout = typeof error?.stdout === 'string' ? error.stdout : '';
    const stderr = typeof error?.stderr === 'string' ? error.stderr : '';
    return {
      ok: false,
      exitCode: typeof error?.code === 'number' ? error.code : 1,
      stdout,
      stderr,
      json: parseCliJson(stdout),
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export function formatCliError(result) {
  const errors = result?.json?.errors;
  if (Array.isArray(errors) && errors.length > 0) {
    return errors
      .map((err) => `${err.code ?? 'ERROR'}: ${err.message ?? 'Unknown error'}`)
      .join('\n');
  }
  if (result?.stderr && result.stderr.trim()) return result.stderr.trim();
  return result?.message ?? 'slidevideo command failed';
}

export async function readScheduleJson(schedulePath) {
  if (!schedulePath || !existsSync(schedulePath)) return undefined;
  try {
    return JSON.parse(await readFile(schedulePath, 'utf8'));
  } catch {
    return undefined;
  }
}

export async function stageArtifacts({ entries, artifactDir, reportPath }) {
  if (!artifactDir) return;
  await mkdir(artifactDir, { recursive: true });
  const multi = entries.length > 1;

  for (const entry of entries) {
    const targetDir = multi ? join(artifactDir, slugifyStoryboard(entry.storyboard)) : artifactDir;
    const files = [entry.mp4_path, entry.vtt_path, entry.srt_path].filter(
      (file) => typeof file === 'string' && file.length > 0 && existsSync(file),
    );
    const hasWebDir = typeof entry.web_dir === 'string' && entry.web_dir.length > 0 && existsSync(entry.web_dir);
    if (files.length === 0 && !hasWebDir) continue;
    await mkdir(targetDir, { recursive: true });
    for (const file of files) {
      await copyFile(file, join(targetDir, basename(file)));
    }
    if (hasWebDir) {
      await cp(entry.web_dir, join(targetDir, 'web'), { recursive: true });
    }
  }

  if (reportPath && existsSync(reportPath)) {
    await copyFile(reportPath, join(artifactDir, 'report.json'));
  }
}

export async function writeGitHubOutputs(outputFile, outputs) {
  if (!outputFile) return;
  const lines = [];
  for (const [key, rawValue] of Object.entries(outputs)) {
    const value = rawValue === undefined || rawValue === null ? '' : String(rawValue);
    if (value.includes('\n') || value.includes('\r')) {
      const delimiter = `SLIDEVIDEO_EOF_${randomBytes(8).toString('hex')}`;
      lines.push(`${key}<<${delimiter}\n${value}\n${delimiter}\n`);
    } else {
      lines.push(`${key}=${value}\n`);
    }
  }
  await appendFile(outputFile, lines.join(''), 'utf8');
}

export async function writeStepSummary(summaryFile, markdown) {
  if (!summaryFile || !markdown) return;
  await appendFile(summaryFile, `${markdown}\n`, 'utf8');
}

export function toWorkspaceRelative(rootDir, filePath) {
  if (!filePath) return '';
  const rel = relative(resolve(rootDir), resolve(filePath));
  if (!rel || rel.startsWith('..')) return filePath;
  return toPosix(rel);
}

export async function writeJsonReport(reportPath, report) {
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
}
