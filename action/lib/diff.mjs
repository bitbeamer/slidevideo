import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { getGitTopLevel, toPosix } from './discover.mjs';

export const COMMENT_MARKER = '<!-- slidevideo-pr-preview -->';

export function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'n/a';
  const totalSeconds = Math.max(0, ms) / 1000;
  if (totalSeconds < 60) return `${totalSeconds.toFixed(1)}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = (totalSeconds - minutes * 60).toFixed(1).padStart(4, '0');
  return `${minutes}m ${seconds}s`;
}

export function formatDelta(deltaMs) {
  if (typeof deltaMs !== 'number' || !Number.isFinite(deltaMs)) return '—';
  if (Math.abs(deltaMs) < 50) return '0.0s';
  const sign = deltaMs > 0 ? '+' : '-';
  return `${sign}${(Math.abs(deltaMs) / 1000).toFixed(1)}s`;
}

export function extractScenesFromSchedule(schedule) {
  if (!schedule || !Array.isArray(schedule.scenes)) return [];
  return schedule.scenes.map((scene) => ({
    id: String(scene.id),
    kind: String(scene.kind ?? 'slide'),
    title: typeof scene.title === 'string' ? scene.title : undefined,
    start_ms: Number(scene.start_ms ?? 0),
    end_ms: Number(scene.end_ms ?? 0),
    duration_ms: Math.max(0, Number(scene.end_ms ?? 0) - Number(scene.start_ms ?? 0)),
  }));
}

export function extractSceneIdsFromYaml(yamlText) {
  if (!yamlText) return [];
  const ids = [];
  let inScenes = false;
  let sceneItemIndent = -1;
  let scenePropIndent = -1;

  for (const rawLine of yamlText.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '');
    if (!line.trim()) continue;
    const indent = line.length - line.trimStart().length;

    if (indent === 0 && /^[A-Za-z0-9_-]+\s*:/.test(line)) {
      if (/^scenes\s*:/.test(line)) {
        inScenes = true;
        sceneItemIndent = -1;
        scenePropIndent = -1;
      } else {
        inScenes = false;
      }
      continue;
    }

    if (!inScenes) continue;

    const trimmed = line.trimStart();
    if (trimmed.startsWith('- ') || trimmed === '-') {
      if (sceneItemIndent === -1) {
        sceneItemIndent = indent;
        scenePropIndent = -1;
      }
      if (indent === sceneItemIndent) {
        scenePropIndent = -1;
        const inlineMatch = /^-\s+id\s*:\s*["']?([^"'\s]+)["']?/.exec(trimmed);
        if (inlineMatch) {
          ids.push(inlineMatch[1]);
        }
      }
      continue;
    }

    if (sceneItemIndent >= 0 && indent > sceneItemIndent) {
      if (scenePropIndent === -1) {
        scenePropIndent = indent;
      }
      if (indent === scenePropIndent) {
        const propMatch = /^id\s*:\s*["']?([^"'\s]+)["']?/.exec(trimmed);
        if (propMatch) {
          ids.push(propMatch[1]);
        }
      }
    }
  }
  return ids;
}

export function readBaseStoryboardYaml(rootDir, baseRef, storyboardPath) {
  if (!baseRef || !storyboardPath) return undefined;
  try {
    const cwd = resolve(rootDir);
    const repoRoot = getGitTopLevel(cwd);
    const gitPath = repoRoot
      ? toPosix(relative(repoRoot, resolve(cwd, storyboardPath)))
      : toPosix(storyboardPath);
    return execFileSync('git', ['show', `${baseRef}:${gitPath}`], {
      cwd: repoRoot ?? cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return undefined;
  }
}

export function baselineFilePath(baselineDir, storyboardPath) {
  const hash = createHash('sha256').update(storyboardPath).digest('hex').slice(0, 16);
  return join(resolve(baselineDir), `${hash}.json`);
}

export async function loadBaseline(baselineDir, storyboardPath) {
  if (!baselineDir) return undefined;
  try {
    const raw = await readFile(baselineFilePath(baselineDir, storyboardPath), 'utf8');
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export async function saveBaseline(baselineDir, storyboardPath, snapshot) {
  if (!baselineDir) return;
  const target = baselineFilePath(baselineDir, storyboardPath);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
}

export function computeSceneDiff({ currentScenes, currentDurationMs, baseline, baseYamlText }) {
  const scenes = currentScenes ?? [];
  const totalDurationMs = typeof currentDurationMs === 'number' ? currentDurationMs : undefined;

  if (baseline && Array.isArray(baseline.scenes)) {
    const baseById = new Map(baseline.scenes.map((scene) => [scene.id, scene]));
    const currentById = new Map(scenes.map((scene) => [scene.id, scene]));
    const rows = [];
    let changedCount = 0;

    for (const scene of scenes) {
      const prev = baseById.get(scene.id);
      if (!prev) {
        changedCount += 1;
        rows.push({
          id: scene.id,
          kind: scene.kind,
          duration_ms: scene.duration_ms,
          delta_ms: scene.duration_ms,
          status: 'added',
        });
      } else {
        const deltaMs = scene.duration_ms - prev.duration_ms;
        const kindChanged = prev.kind !== scene.kind;
        const changed = kindChanged || Math.abs(deltaMs) >= 50;
        if (changed) changedCount += 1;
        rows.push({
          id: scene.id,
          kind: scene.kind,
          duration_ms: scene.duration_ms,
          delta_ms: deltaMs,
          status: changed ? 'changed' : 'unchanged',
        });
      }
    }

    for (const prev of baseline.scenes) {
      if (!currentById.has(prev.id)) {
        changedCount += 1;
        rows.push({
          id: prev.id,
          kind: prev.kind,
          duration_ms: 0,
          delta_ms: -prev.duration_ms,
          status: 'removed',
        });
      }
    }

    return {
      has_baseline: true,
      total_duration_ms: totalDurationMs,
      duration_delta_ms:
        typeof totalDurationMs === 'number' && typeof baseline.duration_ms === 'number'
          ? totalDurationMs - baseline.duration_ms
          : undefined,
      changed_scenes: changedCount,
      scenes: rows,
    };
  }

  // Fallback when no cached schedule baseline exists yet: compare scene IDs against git base YAML.
  const baseIds = new Set(extractSceneIdsFromYaml(baseYamlText));
  const currentIds = new Set(scenes.map((scene) => scene.id));
  const hasBaseYaml = typeof baseYamlText === 'string';
  const rows = [];
  let changedCount = 0;

  for (const scene of scenes) {
    const isAdded = hasBaseYaml && !baseIds.has(scene.id);
    if (isAdded) changedCount += 1;
    rows.push({
      id: scene.id,
      kind: scene.kind,
      duration_ms: scene.duration_ms,
      delta_ms: undefined,
      status: !hasBaseYaml ? 'new' : isAdded ? 'added' : 'present',
    });
  }

  if (hasBaseYaml) {
    for (const id of baseIds) {
      if (!currentIds.has(id)) {
        changedCount += 1;
        rows.push({
          id,
          kind: 'unknown',
          duration_ms: 0,
          delta_ms: undefined,
          status: 'removed',
        });
      }
    }
  }

  return {
    has_baseline: false,
    total_duration_ms: totalDurationMs,
    duration_delta_ms: undefined,
    changed_scenes: changedCount,
    scenes: rows,
  };
}

function statusBadge(entry) {
  if (entry.status === 'failed') return 'Failed';
  if (entry.mode === 'validate') return 'Validated';
  if (entry.timing_status === 'accepted') return 'Passed (timing verified)';
  if (entry.timing_status === 'failed') return 'Timing failed';
  return 'Built';
}

export function renderMarkdownReport({
  entries,
  mode,
  runUrl,
  artifactName,
  prDraft,
}) {
  const lines = [COMMENT_MARKER, '## SlideVideo CI Preview', ''];

  if (!entries || entries.length === 0) {
    lines.push('No changed SlideVideo storyboards detected in this run.');
    return lines.join('\n') + '\n';
  }

  lines.push('| Storyboard | Status | Resolution | Duration | Delta | Changed scenes |');
  lines.push('| --- | --- | --- | --- | --- | --- |');

  for (const entry of entries) {
    const resolution = entry.viewport
      ? `${entry.viewport.width}x${entry.viewport.height}${entry.draft ? ' (draft)' : ''}`
      : '—';
    const duration = entry.diff?.total_duration_ms !== undefined
      ? formatDuration(entry.diff.total_duration_ms)
      : '—';
    const delta = entry.diff?.duration_delta_ms !== undefined
      ? formatDelta(entry.diff.duration_delta_ms)
      : '—';
    const changedScenes = entry.diff
      ? entry.diff.has_baseline
        ? `${entry.diff.changed_scenes} / ${entry.diff.scenes.length}`
        : entry.diff.changed_scenes > 0
          ? `${entry.diff.changed_scenes} structural`
          : `${entry.diff.scenes.length} scenes`
      : '—';

    lines.push(
      `| \`${entry.storyboard}\` | ${statusBadge(entry)} | ${resolution} | ${duration} | ${delta} | ${changedScenes} |`,
    );
  }

  lines.push('');

  if (runUrl && artifactName && mode !== 'validate') {
    lines.push(`Preview artifacts (\`${artifactName}\`): [View workflow run](${runUrl})`);
    lines.push('');
  } else if (runUrl) {
    lines.push(`[View workflow run](${runUrl})`);
    lines.push('');
  }

  if (prDraft && mode === 'build') {
    lines.push('_PR preview built in 720p draft mode. Merge to main runs full production resolution._');
    lines.push('');
  }

  for (const entry of entries) {
    if (entry.error) {
      lines.push(`<details><summary>Error in <code>${entry.storyboard}</code></summary>`);
      lines.push('');
      lines.push('```text');
      lines.push(entry.error);
      lines.push('```');
      lines.push('</details>');
      lines.push('');
      continue;
    }

    if (entry.diff && entry.diff.scenes.length > 0) {
      lines.push(`<details><summary>Scene breakdown for <code>${entry.storyboard}</code></summary>`);
      lines.push('');
      lines.push('| Scene | Kind | Duration | Delta | Status |');
      lines.push('| --- | --- | --- | --- | --- |');
      for (const scene of entry.diff.scenes) {
        lines.push(
          `| \`${scene.id}\` | ${scene.kind} | ${formatDuration(scene.duration_ms)} | ${formatDelta(scene.delta_ms)} | ${scene.status} |`,
        );
      }
      lines.push('');
      lines.push('</details>');
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}
