import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeSceneDiff,
  extractScenesFromSchedule,
  loadBaseline,
  readBaseStoryboardYaml,
  renderMarkdownReport,
  saveBaseline,
} from './diff.mjs';
import { resolveTargetStoryboards } from './discover.mjs';
import { upsertPrComment } from './pr-comment.mjs';
import {
  formatCliError,
  readScheduleJson,
  runSlidevideo,
  slugifyStoryboard,
  stageArtifacts,
  toWorkspaceRelative,
  writeGitHubOutputs,
  writeJsonReport,
  writeStepSummary,
} from './runner.mjs';

function parseBool(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') return defaultValue;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return defaultValue;
}

async function resolvePrNumber(env) {
  if (env.ACTION_PR_NUMBER && /^\d+$/.test(env.ACTION_PR_NUMBER)) {
    return Number(env.ACTION_PR_NUMBER);
  }
  if (env.GITHUB_EVENT_PATH && existsSync(env.GITHUB_EVENT_PATH)) {
    try {
      const payload = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8'));
      const num = payload?.pull_request?.number ?? payload?.number;
      if (typeof num === 'number' && Number.isInteger(num)) return num;
    } catch {
      // ignore unreadable event payload
    }
  }
  return undefined;
}

export async function runAction(env = process.env) {
  const workspaceRoot = env.GITHUB_WORKSPACE ? resolve(env.GITHUB_WORKSPACE) : undefined;
  const rootDir = workspaceRoot
    ? resolve(workspaceRoot, env.ACTION_WORKING_DIRECTORY || '.')
    : resolve(env.ACTION_WORKING_DIRECTORY || '.');
  const outputRoot = workspaceRoot ?? rootDir;
  const mode = (env.ACTION_MODE || 'build').trim().toLowerCase();
  if (!['build', 'validate'].includes(mode)) {
    throw new Error(`Unsupported mode "${mode}". Expected build or validate.`);
  }
  const rawFormat = (env.ACTION_FORMAT || 'web').trim().toLowerCase();
  const formatParts = rawFormat.split(',').map((part) => part.trim()).filter(Boolean);
  if (formatParts.length === 0 || !formatParts.every((part) => part === 'mp4' || part === 'web')) {
    throw new Error(`Unsupported format "${rawFormat}". Expected mp4, web, or mp4,web.`);
  }
  const formatSet = new Set(formatParts);
  const isWebOnly = !formatSet.has('mp4');

  const eventName = env.GITHUB_EVENT_NAME || '';
  const isPullRequest = eventName === 'pull_request' || eventName === 'pull_request_target';
  const prDraft = parseBool(env.ACTION_PR_DRAFT, true);
  const verifyTiming = parseBool(env.ACTION_VERIFY_TIMING, false);
  const commentOnPr = parseBool(env.ACTION_COMMENT_ON_PR, true);
  const captions = (env.ACTION_CAPTIONS || 'both').trim().toLowerCase();
  const fps = (env.ACTION_FPS || '').trim();
  const cacheDir = (env.ACTION_CACHE_DIR || '').trim();
  const baseRef = (env.ACTION_BASE_REF || '').trim();
  const runDirBase = resolve(rootDir, env.ACTION_RUN_DIR || 'runs/ci');
  const explicitOutput = (env.ACTION_OUTPUT || '').trim();
  const artifactDir = (env.ACTION_ARTIFACT_DIR || '').trim();
  const artifactName = (env.ACTION_ARTIFACT_NAME || 'slidevideo-output').trim();
  const baselineDir = (env.ACTION_BASELINE_DIR || '').trim();
  const bin = (env.ACTION_SLIDEVIDEO_BIN || 'slidevideo').trim();

  const rawWidth = (env.ACTION_WIDTH || '').trim();
  const rawHeight = (env.ACTION_HEIGHT || '').trim();
  const storyboards = await resolveTargetStoryboards({
    rootDir,
    storyboardInput: env.ACTION_STORYBOARD || '',
    eventName,
    baseRef,
  });

  const reportPath = join(runDirBase, 'report.json');
  const runUrl =
    env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
      : undefined;

  if (storyboards.length === 0) {
    const emptyReport = {
      version: 1,
      mode,
      status: 'skipped',
      storyboards: [],
    };
    await writeJsonReport(reportPath, emptyReport);
    await writeStepSummary(
      env.GITHUB_STEP_SUMMARY,
      renderMarkdownReport({ entries: [], mode, runUrl, artifactName, prDraft: false }),
    );
    await writeGitHubOutputs(env.GITHUB_OUTPUT, {
      mp4_path: '',
      vtt_path: '',
      srt_path: '',
      web_dir: '',
      webvideo_json: '',
      run_dir: toWorkspaceRelative(outputRoot, runDirBase),
      report_json: toWorkspaceRelative(outputRoot, reportPath),
      changed_storyboards: '[]',
      status: 'skipped',
    });
    return { status: 'skipped', report: emptyReport };
  }

  const cliEnv = {
    ...env,
    SLIDEVIDEO_NO_UPDATE_CHECK: '1',
  };

  if (mode === 'build' && env.ACTION_PROVIDER) {
    const args = ['setup', '--install', '--presentation', 'slidev', '--provider', env.ACTION_PROVIDER, '--quiet', '--json'];
    if (!isWebOnly) {
      args.push('--mp4');
    } else {
      for (const storyboard of storyboards) {
        const file = resolve(rootDir, storyboard);
        if (!existsSync(file)) continue;
        const source = await readFile(file, 'utf8');
        if (/(?:^|[{,])\s*["']?(?:media|soundtrack)["']?\s*:(?!\s*\[\s*\])/m.test(source)) {
          args.push('--media');
          break;
        }
      }
    }
    const setup = await runSlidevideo({ bin, args, cwd: rootDir, env: cliEnv });
    if (!setup.ok) throw new Error(formatCliError(setup));
  }

  const entries = [];
  let hasFailure = false;

  for (const storyboard of storyboards) {
    const slug = slugifyStoryboard(storyboard);
    const sbRunDir = storyboards.length === 1 ? runDirBase : join(runDirBase, slug);
    let viewport;
    let draftApplied = false;

    const validateArgs = ['validate', '--storyboard', storyboard, '--json', '--quiet'];
    const validation = await runSlidevideo({ bin, args: validateArgs, cwd: rootDir, env: cliEnv });
    if (!validation.ok) {
      hasFailure = true;
      const errorText = formatCliError(validation);
      process.stderr.write(`::error::[${storyboard}] ${errorText}\n`);
      entries.push({
        storyboard,
        mode,
        status: 'failed',
        timing_status: 'not_evaluated',
        viewport,
        draft: draftApplied,
        error: errorText,
      });
      continue;
    }

    const stage = validation.json?.viewBox ?? { width: 1920, height: 1080 };
    draftApplied = !isWebOnly && !rawWidth && !rawHeight && isPullRequest && prDraft
      && mode === 'build' && stage.width * 9 === stage.height * 16;
    const width = draftApplied ? '1280' : rawWidth;
    const height = draftApplied ? '720' : rawHeight;
    viewport = !isWebOnly && width && height ? { width: Number(width), height: Number(height) } : stage;
    if (mode === 'validate') {
      entries.push({
        storyboard,
        mode,
        status: 'completed',
        timing_status: 'not_evaluated',
        viewport,
        draft: false,
        warnings: validation.json?.warnings ?? [],
      });
      continue;
    }

    if (isWebOnly) {
      const webArgs = ['build', '--storyboard', storyboard, '--web', '--run', sbRunDir, '--json', '--quiet'];

      if (cacheDir) webArgs.push('--cache-dir', cacheDir);
      if (explicitOutput && storyboards.length === 1) webArgs.push('--output', explicitOutput);
      const webBuilt = await runSlidevideo({ bin, args: webArgs, cwd: rootDir, env: cliEnv });
      if (!webBuilt.ok) {
        hasFailure = true;
        const errorText = formatCliError(webBuilt);
        process.stderr.write(`::error::[${storyboard}] ${errorText}\n`);
        entries.push({
          storyboard,
          mode,
          status: 'failed',
          timing_status: 'not_evaluated',
          viewport,
          draft: draftApplied,
          error: errorText,
        });
      } else {
        entries.push({
          storyboard,
          mode,
          status: 'completed',
          timing_status: 'not_evaluated',
          viewport,
          draft: draftApplied,
          web_dir: toWorkspaceRelative(outputRoot, webBuilt.json?.output_dir),
          webvideo_json: toWorkspaceRelative(outputRoot, webBuilt.json?.bundle),
          warnings: webBuilt.json?.warnings ?? [],
        });
      }
      continue;
    }

    // mode === 'build' with mp4 (or mp4,web)
    const buildArgs = ['build', '--storyboard', storyboard, '--run', sbRunDir, '--captions', captions, '--json', '--quiet'];
    buildArgs.push('--format', formatSet.has('web') ? 'mp4,web' : 'mp4');
    if (width && height) buildArgs.push('--width', width, '--height', height);
    if (fps) buildArgs.push('--fps', fps);
    if (cacheDir) buildArgs.push('--cache-dir', cacheDir);
    if (verifyTiming) buildArgs.push('--verify-timing');
    if (explicitOutput && storyboards.length === 1 && !formatSet.has('web')) buildArgs.push('--output', explicitOutput);

    const built = await runSlidevideo({ bin, args: buildArgs, cwd: rootDir, env: cliEnv });
    if (!built.ok) {
      hasFailure = true;
      const errorText = formatCliError(built);
      process.stderr.write(`::error::[${storyboard}] ${errorText}\n`);
      entries.push({
        storyboard,
        mode,
        status: 'failed',
        timing_status: built.json?.timing_status ?? 'not_accepted',
        viewport,
        draft: draftApplied,
        run_dir: toWorkspaceRelative(outputRoot, sbRunDir),
        error: errorText,
      });
      continue;
    }

    const artifacts = built.json?.artifacts ?? {};
    const schedule = await readScheduleJson(artifacts.schedule);
    const currentScenes = extractScenesFromSchedule(schedule);
    const currentDurationMs = typeof schedule?.duration_ms === 'number' ? schedule.duration_ms : undefined;
    const baseline = await loadBaseline(baselineDir, storyboard);
    const baseYamlText = isPullRequest ? readBaseStoryboardYaml(rootDir, baseRef, storyboard) : undefined;
    const diff = computeSceneDiff({
      currentScenes,
      currentDurationMs,
      baseline,
      baseYamlText,
    });

    if (!isPullRequest && baselineDir && currentDurationMs !== undefined) {
      await saveBaseline(baselineDir, storyboard, {
        version: 1,
        storyboard,
        duration_ms: currentDurationMs,
        scenes: currentScenes,
      });
    }

    entries.push({
      storyboard,
      mode,
      status: 'completed',
      timing_status: built.json?.timing_status ?? 'not_evaluated',
      viewport,
      draft: draftApplied,
      run_dir: toWorkspaceRelative(outputRoot, built.json?.run_dir ?? sbRunDir),
      mp4_path: toWorkspaceRelative(outputRoot, artifacts.video),
      vtt_path: toWorkspaceRelative(outputRoot, artifacts.captions_vtt),
      srt_path: toWorkspaceRelative(outputRoot, artifacts.captions_srt),
      ...(artifacts.web_bundle ? { webvideo_json: toWorkspaceRelative(outputRoot, artifacts.web_bundle) } : {}),
      ...(artifacts.web_dir ? { web_dir: toWorkspaceRelative(outputRoot, artifacts.web_dir) } : {}),
      warnings: built.json?.warnings ?? [],
      diff,
    });
  }

  const overallStatus = hasFailure ? 'failed' : 'completed';
  const report = {
    version: 1,
    mode,
    status: overallStatus,
    storyboards: entries,
  };
  await writeJsonReport(reportPath, report);

  if (artifactDir) {
    const resolvedEntries = entries.map((entry) => ({
      ...entry,
      mp4_path: entry.mp4_path ? resolve(outputRoot, entry.mp4_path) : undefined,
      vtt_path: entry.vtt_path ? resolve(outputRoot, entry.vtt_path) : undefined,
      srt_path: entry.srt_path ? resolve(outputRoot, entry.srt_path) : undefined,
      web_dir: entry.web_dir ? resolve(outputRoot, entry.web_dir) : undefined,
    }));
    await stageArtifacts({ entries: resolvedEntries, artifactDir, reportPath });
  }

  const markdown = renderMarkdownReport({
    entries,
    mode,
    runUrl,
    artifactName,
    prDraft: entries.some(entry => entry.draft),
  });
  await writeStepSummary(env.GITHUB_STEP_SUMMARY, markdown);

  if (isPullRequest && commentOnPr && env.GITHUB_TOKEN && env.GITHUB_REPOSITORY) {
    const prNumber = await resolvePrNumber(env);
    if (prNumber) {
      try {
        await upsertPrComment({
          repo: env.GITHUB_REPOSITORY,
          prNumber,
          token: env.GITHUB_TOKEN,
          body: markdown,
          apiUrl: env.GITHUB_API_URL || 'https://api.github.com',
        });
      } catch (error) {
        process.stderr.write(
          `[slidevideo-action] Warning: could not post PR comment (${error instanceof Error ? error.message : String(error)})\n`,
        );
      }
    }
  }

  const firstBuilt = entries.find((entry) => entry.mp4_path || entry.web_dir) ?? entries[0];
  await writeGitHubOutputs(env.GITHUB_OUTPUT, {
    mp4_path: firstBuilt?.mp4_path ?? '',
    vtt_path: firstBuilt?.vtt_path ?? '',
    srt_path: firstBuilt?.srt_path ?? '',
    web_dir: firstBuilt?.web_dir ?? '',
    webvideo_json: firstBuilt?.webvideo_json ?? '',
    run_dir: firstBuilt?.run_dir ?? toWorkspaceRelative(outputRoot, runDirBase),
    report_json: toWorkspaceRelative(outputRoot, reportPath),
    changed_storyboards: JSON.stringify(storyboards),
    status: overallStatus,
  });

  if (hasFailure) {
    process.exitCode = 1;
  }
  return { status: overallStatus, report };
}

const isDirectExecution = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirectExecution) {
  runAction().catch((error) => {
    process.stderr.write(`[slidevideo-action] ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
