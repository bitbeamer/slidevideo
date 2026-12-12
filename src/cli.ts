#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { servePreview } from './preview/server.js';
import { produce, type InspectInput } from './pipeline.js';
import type { CaptionSelection } from './captions.js';
import { dirname, join, resolve } from 'node:path';
import { json } from './media.js';
import type { FrameRate, RunManifest, Viewport } from './contracts.js';
import { ProductionError, requireCondition } from './errors.js';
import { packagePath, userConfigFile } from './installation.js';
import { withExecutables } from './executables.js';
import { setup, type SetupReadiness } from './setup.js';
import { installSkill } from './skill-install.js';
import { initStoryboard } from './init.js';
import { exportBundle, type ExportFormat } from './export-bundle.js';
import { notifyUpdate } from './update-check.js';
const commands = ['inspect', 'validate', 'play', 'export', 'tts', 'resolve', 'record', 'assemble', 'build'];
const documents = new Map([
  ['impressum', 'IMPRESSUM.md'],
  ['skill', 'skills/slidevideo/SKILL.md'],
  ['skill storyboard', 'skills/slidevideo/references/storyboard.md'],
  ['skill production', 'skills/slidevideo/references/production.md'],
  ['skill decks', 'skills/slidevideo/references/decks.md'],
]);
const setupHelp = `slidevideo setup [options]
Check this installation and configure tools and speech providers.

--manual                            Show status and next steps without prompts or installation.
--install                           Install supported missing tools (required in non-interactive shells).
--presentation <slidev|powerpoint>  Scope checks and --install to one presentation runtime.
--provider <edge-tts|elevenlabs>    Scope checks and setup to one speech provider.
--voice-id <id>                     Include a selected voice ID in --json output with --provider.
--json                              Print detailed status as JSON.
--quiet                             Suppress progress on stderr.

Custom tool paths:
  --browser <path>   --python <path>   --ffmpeg <path>   --ffprobe <path>

Non-interactive ElevenLabs credentials:
  Set ELEVENLABS_API_KEY in the environment or a mode-600 .env file, or set
  "elevenlabs_api_key" in the per-user config file reported by setup --manual --json.
  For EU data residency or custom endpoints, set ELEVENLABS_BASE_URL or
  "elevenlabs_base_url" (e.g. https://api.eu.residency.elevenlabs.io).

Restrict allowed speech providers:
  Set SLIDEVIDEO_ALLOWED_PROVIDERS (e.g. "elevenlabs") in the environment or .env,
  or set "allowed_providers": ["elevenlabs"] in the per-user config file to block
  other providers (such as edge-tts) during setup, init, validate, tts, and build.

Coding-agent skill:
  Run slidevideo skill --install to register the bundled skill in ~/.agents/skills/slidevideo.

Exit codes: 0 ready, 3 missing prerequisites.
`;
const skillHelp = `slidevideo skill [storyboard|production|decks] [options]
Display or register the bundled SlideVideo skill for coding agents.

skill               Print the main SKILL.md authoring and production instructions.
skill storyboard    Print the storyboard YAML field and timing reference.
skill production    Print the CLI operation, caching, and diagnostics reference.
skill decks         Print the Slidev and PowerPoint deck-compatibility reference.

--install           Link the bundled skill into ~/.agents/skills/slidevideo
                    (and ~/.claude/skills/slidevideo when Claude Code is detected).
--project           With --install, link into ./.agents/skills/slidevideo in the
                    current directory (and ./.claude/skills/slidevideo if .claude exists).
--json              Print document metadata or installation results as JSON.
`;
const initHelp = `slidevideo init [--deck <file>] [options]
Scaffold the bundled Slidev starter project (slides.md + slidevideo.yaml) when --deck is omitted,
or create a starter slidevideo.yaml from an existing Slidev, PowerPoint, or Playwright flow deck.

--deck <file>                       Optional .md, .pptx, or Playwright flow (.mjs/.js) to inspect.
--output <path>                     Destination directory (starter mode, default: current directory) or storyboard file (with --deck, default: slidevideo.yaml beside the deck).
--provider <edge-tts|elevenlabs>    Speech provider (default: edge-tts, or first allowed provider when allowed_providers excludes edge-tts).
--voice <id>                        Voice name or ID (default: en-US-AriaNeural for edge-tts; required for elevenlabs).
--force                             Overwrite existing starter or storyboard files.
--json                              Print structured result as JSON.
--quiet                             Suppress progress on stderr.
`;
const exportHelp = `slidevideo export --storyboard <file> [options]
Export a static narrated playback bundle (default: slidev) or a self-contained embeddable web app (--web / --format web) without recording video.

--storyboard <file>                 Required storyboard file.
--web                               Shorthand for --format web (builds a standalone static web bundle with index.html and embed.js).
--format <slidev|web>               Export target format (default: slidev).
--output <directory>                Destination directory (default: public/slidevideo beside slides.md for slidev; slidevideo-web beside storyboard for web).
--cache-dir <dir>                   Speech cache directory (default: .slidevideo/speech beside storyboard).
--no-cache                          Disable speech cache reading and writing.
--width/--height <px>               Even target viewport size (default: 1920x1080).
--json                              Print structured result as JSON.
--quiet                             Suppress progress on stderr.
`;
function setupChecklist(report: SetupReadiness) {
  const labels: Record<string, string> = {
    ffmpeg: 'FFmpeg', ffprobe: 'ffprobe', browser: 'Chromium', python: 'Python environment',
    'elevenlabs-key': 'API key', 'elevenlabs-base-url': 'API base URL',
    powershell: 'Windows PowerShell 5.1', powerpoint: 'desktop PowerPoint', desktop: 'unlocked desktop',
    'ffmpeg-gdigrab': 'FFmpeg gdigrab input', platform: 'supported platform',
  };
  const lines = report.shared_checks.map(check => `  [${check.ready ? '✓' : 'X'}] ${labels[check.name] ?? check.name}`);
  const group = (name: string, readiness: SetupReadiness['presentations']['slidev'], deferred = false) => {
    if (!readiness) return;
    if (readiness.status === 'unavailable') lines.push(`  [-] ${name}: ${readiness.checks[0].detail}`);
    else {
      const missing = readiness.checks.filter(check => !check.ready).map(check => labels[check.name] ?? check.name);
      lines.push(`  [${readiness.status === 'ready' ? '✓' : 'X'}] ${name}${missing.length ? `: needs ${missing.join(', ')}` : ''}${deferred ? ', setup deferred' : ''}`);
    }
  };
  group('Slidev / Chromium', report.presentations.slidev);
  group('Native PowerPoint', report.presentations.powerpoint);
  group('Edge TTS', report.providers['edge-tts'], report.providers['edge-tts']?.deferred);
  group('ElevenLabs', report.providers.elevenlabs, report.providers.elevenlabs?.deferred);
  const skillState = report.skill.status === 'installed'
    ? 'installed'
    : report.skill.targets.some(target => target.status === 'broken' || target.status === 'outdated')
      ? 'needs refresh'
      : 'not installed';
  lines.push(`  [${report.skill.status === 'installed' ? '✓' : 'X'}] Agent skill ${skillState}`);
  return lines.join('\n');
}

let command = process.argv[2] ?? 'help';
const jsonMode = process.argv.includes('--json');
let previewReady = false;
let runDirectory: string | undefined;
try {
  const { values, positionals } = parseArgs({ options: {
    storyboard: { type: 'string' }, deck: { type: 'string' }, format: { type: 'string' }, width: { type: 'string' }, height: { type: 'string' }, fps: { type: 'string' }, host: { type: 'string' }, port: { type: 'string' }, run: { type: 'string' }, 'cache-dir': { type: 'string' }, output: { type: 'string' }, captions: { type: 'string' }, export: { type: 'string' }, 'timeout-minutes': { type: 'string' },
    browser: { type: 'string' }, python: { type: 'string' }, ffmpeg: { type: 'string' }, ffprobe: { type: 'string' },
    presentation: { type: 'string' }, provider: { type: 'string' }, 'voice-id': { type: 'string' }, voice: { type: 'string' }, force: { type: 'boolean' }, install: { type: 'boolean' }, project: { type: 'boolean' }, manual: { type: 'boolean' },
    web: { type: 'boolean' },
    json: { type: 'boolean' }, quiet: { type: 'boolean' }, resume: { type: 'boolean' }, 'no-cache': { type: 'boolean' }, 'verify-timing': { type: 'boolean' }, watermark: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean' },
  }, allowPositionals: true });
  command = positionals[0] ?? 'help';
  const skipUpdateCheck = Boolean(values.version || values.help)
    || ['help', 'impressum'].includes(command)
    || (command === 'setup' && Boolean(values.manual))
    || (command === 'skill' && !values.install);
  if (!skipUpdateCheck) {
    notifyUpdate(Boolean(values.json), Boolean(values.quiet));
  }
  if (values.version) {
    const { version } = JSON.parse(await readFile(packagePath('package.json'), 'utf8'));
    console.log(values.json ? JSON.stringify({ version: 1, package_version: version }) : version);
  }
  else if (values.help || command === 'help') {
    const help = command === 'setup' ? setupHelp : command === 'skill' ? skillHelp : command === 'init' ? initHelp : command === 'export' ? exportHelp : `slidevideo <setup|init|inspect|validate|play|export|tts|resolve|record|assemble|build|skill|impressum>

--storyboard <file>   Required for presentation commands except assemble; inspect and init accept --deck.
--deck <file>         Deck file (.md, .pptx, or Playwright flow .mjs/.js) for inspect or init before a storyboard exists.
--format <slidev|web> Export target format for export (default: slidev).
--web                 Shorthand for --format web on export (standalone static web app + embed.js).
--width/--height <px> Even viewport or output size (default: 1920x1080; PPTX inspect --deck uses slide size).
--fps <15|24|30|60>   Output frame rate for record, assemble, or build (default: 30).
--run <directory>     Run directory (default: runs/YYYYMMDD-HHmmss for build and tts; required for resolve, record, assemble, and build --resume).
--cache-dir <dir>     Speech cache directory for play, export, tts, or build (default: .slidevideo/speech beside storyboard).
--no-cache            Disable speech cache reading and writing for play, export, tts, or build.
--host <addr>         Bind address for play server (default: 127.0.0.1; use 0.0.0.0 for LAN access).
--port <number>       Local play server port (default: auto).
--output <file>       Output path: new final MP4 for assemble/build, storyboard path for init, or bundle directory for export.
--captions <vtt|srt|both|none>  Caption export (default: both for build/assemble with narration; optional for resolve).
--resume              Reuse intact build stages with matching inputs and mode.
--verify-timing       Opt in to decoded timing proof for build or record; assemble checks the recorded mode.
--watermark           Add a subtle slidevideo.dev corner watermark on assemble or build (disabled by default).
--export <file>       Optional resolved schedule export.
--timeout-minutes <min>  Stage timeout override in minutes; defaults scale with project duration.
--browser/--python/--ffmpeg/--ffprobe <path>  Override a tool for this command.
--json                One JSON result on stdout (play reports its URL at readiness).
--quiet               Suppress progress on stderr.
--version             Package version.

setup prepares shared tools and speech providers, and detects Slidev and native PowerPoint support (see setup --help).
init scaffolds the bundled Slidev starter project, or creates slidevideo.yaml from --deck <file> (see init --help).
Normal production leaves timing unevaluated and the video for user review.
inspect lists slide targets, click counts, speaker notes, media IDs and annotation targets from --deck or --storyboard without recording.
validate checks inputs without recording.
play --storyboard <file> serves slides and annotations (with cached audio when available) with Play, Pause and Replay. Ctrl+C stops the server.
export --storyboard <file> exports a static narrated playback bundle (public/slidevideo/) or standalone embeddable web app (--web) without recording video (see export --help).
skill displays or registers (--install) the bundled coding-agent skill; see skill --help for references and options.
impressum displays the provider's contact details.
`;
    console.log(values.json ? JSON.stringify({ version: 1, command, help }) : help);
  } else if (command === 'skill' && values.install) {
    requireCondition(positionals.length === 1 && Object.keys(values).every(key => ['install', 'project', 'json', 'quiet'].includes(key)), 'OPTION', 'Use slidevideo skill --install [--project] [--json].');
    const report = await installSkill(values.project ? 'project' : 'user');
    if (values.json) console.log(JSON.stringify(report));
    else {
      console.log(`Skill source: ${report.source}`);
      for (const item of report.targets) console.log(`  [✓] ${item.path} (${item.action})`);
    }
  } else if (command === 'skill' || command === 'impressum') {
    requireCondition(!values.project, 'OPTION', '--project requires slidevideo skill --install.');
    const file = documents.get(positionals.join(' '));
    const usage = command === 'skill' ? 'skill [storyboard|production|decks] or slidevideo skill --install' : command;
    requireCondition(file && Object.keys(values).every(key => key === 'json'), 'OPTION', `Use slidevideo ${usage} [--json].`);
    const path = packagePath(file);
    const document = await readFile(path, 'utf8');
    const result = { version: 1, command, document, path: command === 'skill' ? path : undefined };
    process.stdout.write(values.json ? JSON.stringify(result) + '\n' : document);
  } else if (command === 'init') {
    requireCondition(
      positionals.length === 1 && Object.keys(values).every(key => ['deck', 'output', 'provider', 'voice', 'force', 'json', 'quiet', 'browser', 'python', 'ffmpeg', 'ffprobe'].includes(key)),
      'OPTION',
      'Run slidevideo init --help for init options',
    );
    requireCondition(values.deck === undefined || values.deck.trim().length > 0, 'OPTION', '--deck requires a file path');
    requireCondition(values.output === undefined || values.output.trim().length > 0, 'OPTION', '--output requires a path');
    if (existsSync('.env')) process.loadEnvFile('.env');
    const result = await withExecutables(values, () => initStoryboard({
      deck: values.deck,
      output: values.output,
      provider: values.provider,
      voice: values.voice,
      force: values.force,
    }));
    if (values.json) console.log(JSON.stringify(result));
    else if (result.starter) {
      const targetDir = dirname(result.output);
      const needsCd = resolve(targetDir) !== resolve('.');
      const steps = [
        ...(needsCd ? [`cd ${JSON.stringify(targetDir)}`] : []),
        'npm install -D @slidev/cli @slidev/theme-default',
        'slidevideo validate --storyboard slidevideo.yaml',
        'slidevideo play --storyboard slidevideo.yaml',
        'slidevideo build --storyboard slidevideo.yaml',
      ];
      console.log(`Created starter project:\n  ${result.deck}\n  ${result.output}`);
      for (const warning of result.warnings) console.log(`Warning: ${warning}`);
      console.log(`Next steps:\n${steps.map(step => `  ${step}`).join('\n')}`);
    } else {
      console.log(`Created ${result.output} (${result.slides} slide${result.slides === 1 ? '' : 's'}, ${result.narrated_slides} narrated).`);
      for (const warning of result.warnings) console.log(`Warning: ${warning}`);
      console.log(`Next steps:\n  slidevideo play --storyboard ${result.output}\n  slidevideo build --storyboard ${result.output}`);
    }
  } else if (command === 'setup') {
    requireCondition(positionals.length === 1 && !['storyboard', 'deck', 'format', 'web', 'width', 'height', 'fps', 'port', 'run', 'cache-dir', 'no-cache', 'output', 'captions', 'export', 'timeout-minutes', 'resume', 'verify-timing', 'project', 'voice', 'force'].some(key => key in values), 'OPTION', 'Run slidevideo setup --help for setup options');
    let initialChecklist: string | undefined;
    const report = await withExecutables(values, () => setup(values, current => {
      initialChecklist = setupChecklist(current);
      console.error(`Current setup\n${initialChecklist}`);
      console.error(`Config: ${userConfigFile()}\n`);
    }));
    if (values.json) console.log(JSON.stringify(report));
    else {
      const checklist = setupChecklist(report);
      if (initialChecklist !== checklist) {
        console.log(`Setup status\n${checklist}`);
        if (initialChecklist === undefined) {
          console.log(`Config: ${report.config_file}`);
        }
      }
      const missing = (name: string) => report.checks.some(check => check.name === name && !check.ready);
      const next: string[] = [];
      if (missing('ffmpeg') || missing('ffprobe')) next.push(
        process.platform === 'darwin'
          ? 'FFmpeg: install with brew install ffmpeg (or run setup --install), or pass --ffmpeg and --ffprobe with their paths.'
          : 'Install FFmpeg with libx264 and ffprobe, or pass --ffmpeg and --ffprobe with their paths.',
      );
      if (missing('browser')) next.push('Chromium: run setup --presentation slidev --install, or pass --browser <path>.');
      if (report.providers['edge-tts']?.status === 'missing_dependencies' && !report.providers['edge-tts']?.deferred) next.push('Edge TTS: run setup --provider edge-tts --install, or pass --python <venv-python>.');
      if (report.providers.elevenlabs?.status === 'missing_dependencies' && !report.providers.elevenlabs?.deferred) {
        if (missing('elevenlabs-key')) next.push('ElevenLabs: run setup --provider elevenlabs to save your API key for all projects.');
        if (missing('elevenlabs-base-url')) next.push('ElevenLabs: run setup --provider elevenlabs (or fix ELEVENLABS_BASE_URL) to set a valid API base URL.');
      }
      for (const check of report.presentations.powerpoint?.checks ?? []) {
        if (!check.ready && check.name !== 'platform') next.push(check.detail);
      }
      if (report.skill.status !== 'installed') {
        const conflict = report.skill.targets.find(target => target.status === 'conflict');
        next.push(conflict
          ? `Agent skill: remove or move ${conflict.conflict_path ?? conflict.path}, then run slidevideo skill --install.`
          : 'Agent skill: run slidevideo skill --install to register the bundled skill for coding agents.');
      }
      if (next.length) console.log(`\nNext steps\n${next.map(step => `  ${step}`).join('\n')}`);
      for (const error of report.installation_errors) console.log(error);
      if (Object.keys(report.saved_paths).length) console.log(`Saved executable paths to ${report.config_file}`);
      console.log(report.status === 'ready' ? '\nSetup ready.' : '\nSetup incomplete.');
    }
    if (report.status !== 'ready') process.exitCode = 3;
  } else {
    requireCondition(commands.includes(command) && positionals.length === 1, 'COMMAND', 'Run slidevideo --help for available commands');
    requireCondition(!values.project, 'OPTION', '--project requires slidevideo skill --install');
    requireCondition(!['presentation', 'provider', 'voice-id', 'voice', 'force', 'install', 'manual'].some(key => key in values), 'OPTION', 'Presentation, provider, voice, force and install options require setup or init');
    let timeout: number | undefined;
    if (values['timeout-minutes'] !== undefined) {
      const raw = values['timeout-minutes'].trim();
      const minutes = Number(raw);
      requireCondition(/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw) && Number.isFinite(minutes) && minutes > 0 && minutes <= 180, 'TIMEOUT', '--timeout-minutes must be a positive number up to 180');
      timeout = Math.ceil(minutes * 60_000);
    }
    requireCondition(values.run === undefined || values.run.trim().length > 0, 'OPTION', '--run requires a directory path');
    requireCondition(values.format === undefined || command === 'export', 'OPTION', '--format requires export');
    requireCondition(!values.web || command === 'export', 'OPTION', '--web requires export');
    let exportFormat: ExportFormat = values.web ? 'web' : 'slidev';
    if (values.format !== undefined) {
      const normalizedFormat = values.format.trim().toLowerCase();
      requireCondition(normalizedFormat === 'slidev' || normalizedFormat === 'web', 'OPTION', '--format must be slidev or web');
      requireCondition(!(values.web && normalizedFormat !== 'web'), 'OPTION', 'Cannot combine --web with --format slidev');
      exportFormat = normalizedFormat;
    }
    requireCondition(!values.output || ['assemble', 'build', 'export'].includes(command), 'OPTION', '--output requires assemble, build or export');
    requireCondition(values.output === undefined || values.output.trim().length > 0, 'OPTION', '--output requires a path');
    requireCondition(values.captions === undefined || ['resolve', 'assemble', 'build'].includes(command), 'OPTION', '--captions requires resolve, assemble or build');
    let captions: CaptionSelection | undefined;
    if (values.captions !== undefined) {
      const normalized = values.captions.trim().toLowerCase();
      requireCondition(normalized === 'vtt' || normalized === 'srt' || normalized === 'both' || normalized === 'none', 'OPTION', '--captions must be vtt, srt, both or none');
      captions = normalized;
    }
    requireCondition(!values.resume || command === 'build', 'OPTION', '--resume requires build');
    requireCondition(values['cache-dir'] === undefined || ['tts', 'build', 'play', 'export'].includes(command), 'OPTION', '--cache-dir requires play, export, tts or build');
    requireCondition(values['cache-dir'] === undefined || values['cache-dir'].trim().length > 0, 'OPTION', '--cache-dir requires a directory path');
    requireCondition(!values['no-cache'] || ['tts', 'build', 'play', 'export'].includes(command), 'OPTION', '--no-cache requires play, export, tts or build');
    requireCondition(!(values['cache-dir'] !== undefined && values['no-cache']), 'OPTION', 'Cannot combine --cache-dir and --no-cache');
    requireCondition(!values.export || ['resolve', 'build'].includes(command), 'OPTION', '--export requires resolve or build');
    requireCondition(!values['verify-timing'] || ['record', 'assemble', 'build'].includes(command), 'OPTION', '--verify-timing requires record, assemble or build');
    requireCondition(!values.watermark || ['assemble', 'build'].includes(command), 'OPTION', '--watermark requires assemble or build');
    requireCondition(values.port === undefined || command === 'play', 'OPTION', '--port requires play');
    requireCondition((values.width === undefined) === (values.height === undefined), 'OPTION', 'Pass --width and --height together');
    requireCondition((values.width === undefined && values.height === undefined) || ['inspect', 'validate', 'play', 'export', 'record', 'assemble', 'build'].includes(command), 'OPTION', '--width and --height require inspect, validate, play, export, record, assemble or build');
    requireCondition(values.fps === undefined || ['record', 'assemble', 'build'].includes(command), 'OPTION', '--fps requires record, assemble or build');
    let viewport: Viewport | undefined;
    if (values.width !== undefined && values.height !== undefined) {
      const parseEvenDimension = (raw: string, name: string, min: number, max: number) => {
        const trimmed = raw.trim();
        const parsed = Number(trimmed);
        requireCondition(/^\d+$/.test(trimmed) && Number.isInteger(parsed) && parsed >= min && parsed <= max && parsed % 2 === 0, 'OPTION', `--${name} must be an even integer from ${min} to ${max}`);
        return parsed;
      };
      viewport = { width: parseEvenDimension(values.width, 'width', 640, 3840), height: parseEvenDimension(values.height, 'height', 360, 2160) };
    }
    let fps: FrameRate | undefined;
    if (values.fps !== undefined) {
      const trimmed = values.fps.trim();
      const parsed = Number(trimmed);
      requireCondition(/^\d+$/.test(trimmed) && (parsed === 15 || parsed === 24 || parsed === 30 || parsed === 60), 'OPTION', '--fps must be 15, 24, 30 or 60');
      fps = parsed;
    }
    let inspectInput: InspectInput | undefined;
    if (command === 'inspect') {
      requireCondition(!(values.storyboard && values.deck), 'OPTION', 'Pass either --storyboard or --deck to inspect, not both');
      requireCondition(values.storyboard !== undefined || values.deck !== undefined, 'STORYBOARD_REQUIRED', 'inspect requires --storyboard or --deck');
      inspectInput = values.deck !== undefined
        ? { kind: 'deck', deck: values.deck, ...(viewport ? { viewport } : {}) }
        : { kind: 'storyboard', storyboard: values.storyboard!, ...(viewport ? { viewport } : {}) };
    } else {
      requireCondition(values.deck === undefined, 'OPTION', '--deck requires inspect');
    }
    const cache: string | false | undefined = values['no-cache'] ? false : values['cache-dir'];
    await withExecutables(values, async () => {
      if (existsSync('.env')) process.loadEnvFile('.env');
      if (command === 'play') {
        requireCondition(values.storyboard, 'STORYBOARD_REQUIRED', 'play requires --storyboard');
        requireCondition(values.run === undefined && values['timeout-minutes'] === undefined, 'OPTION', 'play takes --storyboard, --cache-dir, --no-cache, --host, --port, --width and --height; Ctrl+C stops the server');
        const host = values.host ?? '127.0.0.1';
        const port = Number(values.port ?? 0);
        requireCondition(values.port === undefined || /^\d+$/.test(values.port) && Number.isInteger(port) && port <= 65535, 'PREVIEW_PORT', '--port must be between 0 and 65535');
        await servePreview(values.storyboard, cache, port, viewport, (url, approximate, approximateCues) => {
          previewReady = true;
          if (values.json) {
            console.log(JSON.stringify({ version: 1, command, status: 'ready', url, approximate, approximate_cues: approximateCues, timing_status: 'not_evaluated' }));
          } else {
            console.log(`Open ${url} to preview the storyboard. Press Ctrl+C to stop.`);
            if (approximate.length) {
              const cueNote = approximateCues.length
                ? `; approximate phrase cues (not synthesized alignment): ${approximateCues.join(', ')}. Run tts or build for synthesized alignment.`
                : '.';
              console.log(`Estimated timing (150 words/min, uncached speech): ${approximate.join(', ')}${cueNote}`);
            }
          }
        }, host);
      } else if (command === 'export') {
        requireCondition(values.storyboard, 'STORYBOARD_REQUIRED', 'export requires --storyboard');
        requireCondition(values.run === undefined && values['timeout-minutes'] === undefined, 'OPTION', 'export takes --storyboard, --web, --format, --output, --cache-dir, --no-cache, --width and --height');
        const progress = values.quiet ? undefined : (message: string) => { process.stderr.write(`[slidevideo] ${message}\n`); };
        const result = await exportBundle({
          storyboard: values.storyboard,
          format: exportFormat,
          output: values.output,
          cache,
          viewport,
          progress,
        });
        if (values.json) {
          console.log(JSON.stringify(result));
        } else {
          const flowNote = result.flows ? `, ${result.flows} web flow${result.flows === 1 ? '' : 's'}` : '';
          const label = result.format === 'web' ? 'standalone web bundle' : 'Slidev playback bundle';
          console.log(`Exported ${label} to ${result.output_dir} (${result.scenes} scene${result.scenes === 1 ? '' : 's'}${flowNote}, ${result.audio_cues} audio cue${result.audio_cues === 1 ? '' : 's'}).`);
          if (result.format === 'web' && result.index && result.embed_script) {
            console.log(`  Entry: ${result.index}`);
            console.log(`  Embed component: ${result.embed_script}`);
          }
          for (const warning of result.warnings) console.log(`Warning: ${warning}`);
        }
      } else {
        let operation = `${command} started`;
        let started = Date.now();
        const progress = values.quiet ? undefined : (message: string) => {
          operation = message; started = Date.now();
          process.stderr.write(`[slidevideo] ${message}\n`);
        };
        progress?.(operation);
        const heartbeat = progress ? setInterval(() => process.stderr.write(`[slidevideo] ${operation} (${Math.floor((Date.now() - started) / 1000)}s elapsed)\n`), 5000) : undefined;
        try {
          const result = await produce({ command, storyboard: values.storyboard, inspect: inspectInput, viewport, fps, run: values.run, cache, output: values.output, captions, export: values.export, resume: values.resume, verify_timing: values['verify-timing'], watermark: values.watermark, timeout_ms: timeout, progress, onRunResolved: directory => { runDirectory = directory; } });
          progress?.(`${command} completed`);
          const captionFiles = [result.artifacts.captions_vtt, result.artifacts.captions_srt].filter(Boolean);
          const details = [
            ...(result.run_dir ? [`run: ${result.run_dir}`] : []),
            ...(captionFiles.length ? [`captions: ${captionFiles.join(', ')}`] : []),
          ];
          const suffix = details.length ? ` (${details.join('; ')})` : '';
          const summary = result.artifacts.video
            ? `${command} completed: ${result.artifacts.video}${suffix}`
            : `${command} completed${suffix}`;
          console.log(values.json || command === 'inspect' ? JSON.stringify(result) : summary);
        } catch (error) {
          progress?.(`${command} failed`);
          throw error;
        } finally { clearInterval(heartbeat); }
      }
    });
  }
} catch (error) {
  const failure = error instanceof ProductionError ? error : new ProductionError('INTERNAL', error instanceof Error ? error.message : String(error), error instanceof TypeError ? 2 : 1);
  let run: RunManifest | undefined;
  const resolvedRun = runDirectory;
  if (resolvedRun) {
    try { run = await json<RunManifest>(join(resolvedRun, 'manifest.json')); } catch {}
  }
  const result = { version: 1, command, status: 'failed', run_id: run?.run_id, ...(resolvedRun ? { run_dir: resolvedRun } : {}), completed_stages: Object.entries(run?.stages ?? {}).filter(([, stage]) => stage?.status === 'completed').map(([name]) => name), artifacts: run && resolvedRun ? { manifest: join(resolvedRun, 'manifest.json') } : {}, timing_status: 'not_accepted', warnings: [], errors: [{ stage: command, code: failure.code, message: failure.message, ...failure.context }] };
  const diagnostic = jsonMode ? JSON.stringify(result) : `${failure.code}: ${failure.message}${resolvedRun ? ` (run: ${resolvedRun})` : ''}`;
  if (previewReady) console.error(diagnostic);
  else console.log(diagnostic);
  process.exitCode = failure.exitCode;
}
