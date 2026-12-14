import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { geminiApiKey } from './adapters/gemini.js';
import { Writable } from 'node:stream';
import { defaultElevenLabsBaseUrl, elevenLabsApiKey, elevenLabsBaseUrl, normalizeElevenLabsBaseUrl } from './adapters/elevenlabs.js';
import { chromium } from 'playwright';
import { projectDefaults, providerName, saveGeminiKey, allowedProviders, browserCandidates, browserName, configuredElevenLabsBaseUrl, discoverExecutable, findOnPath, isExecutable, requireProviderAllowed, saveElevenLabsBaseUrl, saveElevenLabsKey, saveExecutablePaths, speechProviderNames, toolCandidate, withExecutables, type SpeechProvider, type ToolPaths } from './executables.js';
import { ProductionError, requireCondition } from './errors.js';
import { packagePath, userConfigFile } from './installation.js';
import { execute } from './media.js';
import { ffmpegInstaller, installChromium, installEdgeEnvironment, runInstaller } from './setup-install.js';
import { inspectSkillStatus, installSkill, type SkillReadiness } from './skill-install.js';

type SetupOptions = ToolPaths & {
  mp4?: boolean;
  media?: boolean;
  presentation?: string;
  provider?: string;
  'voice-id'?: string;
  install?: boolean;
  manual?: boolean;
  json?: boolean;
  quiet?: boolean;
};
type Presentation = 'slidev' | 'powerpoint';
type Provider = SpeechProvider;
type Tool = keyof ToolPaths;
type Check = { name: string; ready: boolean; detail: string };
type Readiness = { status: 'ready' | 'missing_dependencies' | 'unavailable'; checks: Check[] };
type ProviderReadiness = Readiness & { deferred?: boolean };
export type SetupReadiness = {
  shared_checks: Check[];
  presentations: Partial<Record<Presentation, Readiness>>;
  providers: Partial<Record<Provider, ProviderReadiness>>;
  skill: SkillReadiness;
};
const presentations: Presentation[] = ['slidev', 'powerpoint'];
const providers: readonly Provider[] = speechProviderNames;

const windows = process.platform === 'win32';
const macos = process.platform === 'darwin';
const ffmpegInstructions = windows
  ? 'Install FFmpeg with winget install --id Gyan.FFmpeg --exact, or pass --ffmpeg and --ffprobe with the installed paths.'
  : macos
    ? 'Install FFmpeg with brew install ffmpeg, or pass --ffmpeg and --ffprobe with the installed paths.'
    : 'Install ffmpeg with libx264 and ffprobe through your distribution, or pass --ffmpeg and --ffprobe with the installed paths.';
const browserInstructions = macos
  ? 'Run slidevideo setup --presentation slidev --install to install Chromium, install Chromium manually, or pass --browser with its executable path.'
  : 'Install Chromium and rerun setup, or pass --browser with its executable path.';
const edgeInstructions = macos
  ? `Install Python 3 with venv support or uv (brew install uv), then run setup with --install. For manual setup, install the packages from ${packagePath('tools', 'edge-tts', 'requirements.lock')} in a virtual environment, then pass its interpreter with --python.`
  : `Install Python with venv support or uv, then run setup with --install. For manual setup, install the packages from ${packagePath('tools', 'edge-tts', 'requirements.lock')} in a virtual environment, then pass its interpreter with --python.`;

async function checkTool(tool: Tool, verify: (path: string) => Promise<string>, instructions: string): Promise<Check> {
  const candidate = toolCandidate(tool);
  if (!candidate || !isExecutable(candidate.path)) {
    return { name: tool, ready: false, detail: `${candidate ? `Unavailable at ${candidate.path}. ` : ''}${instructions}` };
  }
  try {
    const detail = await verify(candidate.path);
    return { name: tool, ready: true, detail: `${detail} at ${candidate.path}` };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { name: tool, ready: false, detail: `${candidate.path}: ${reason.split('\n')[0]}. ${instructions}` };
  }
}

async function powerpointChecks(): Promise<Check[]> {
  const path = process.env.SystemRoot && join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const powershell = path && isExecutable(path) ? path : findOnPath('powershell');
  let result: { powershell: boolean; powerpoint: boolean; desktop: boolean } | undefined;
  if (powershell) {
    try {
      result = JSON.parse((await execute(powershell, [
        '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-File', packagePath('tools', 'powerpoint', 'powerpoint.ps1'), '-CheckSetup',
      ], 30000)).toString());
    } catch {}
  }
  return [
    { name: 'powershell', ready: result?.powershell === true, detail: result?.powershell ? 'Windows PowerShell 5.1' : 'Enable Windows PowerShell 5.1 and its built-in .NET assemblies.' },
    { name: 'powerpoint', ready: result?.powerpoint === true, detail: result?.powerpoint ? 'Desktop PowerPoint is registered' : 'Install desktop PowerPoint and open it once.' },
    { name: 'desktop', ready: result?.desktop === true, detail: result?.desktop ? 'The interactive desktop is unlocked' : 'Run setup from a signed-in, unlocked Windows desktop.' },
  ];
}

async function checkBrowser(path: string) {
  const name = browserName(path);
  if (name === 'Google Chrome' || name === 'Microsoft Edge') throw new Error(`${name} recording is unverified`);
  const browser = await chromium.launch({ executablePath: path, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], timeout: 15000 });
  try { return `${name} ${browser.version()} launched`; }
  finally { await browser.close(); }
}

async function checkPython(path: string) {
  const lock = await readFile(packagePath('tools', 'edge-tts', 'requirements.lock'), 'utf8');
  const requirements = [...lock.matchAll(/^([\w.-]+)==([^\s]+)$/gm)].map(([, name, version]) => [name, version]);
  const probe = [
    'import importlib.metadata as metadata, json, sys, edge_tts',
    'for name, version in json.loads(sys.argv[1]):',
    '    if metadata.version(name) != version: sys.exit(f"{name} must have version {version}")',
    'print(f"Python {sys.version.split()[0]} with Edge TTS {edge_tts.__version__}")',
  ].join('\n');
  return (await execute(path, ['-c', probe, JSON.stringify(requirements)], 10000)).toString().trim();
}

const apiProviders = {
  'gemini-tts': { label: 'Gemini', key: geminiApiKey, save: saveGeminiKey },
  elevenlabs: { label: 'ElevenLabs', key: elevenLabsApiKey, save: saveElevenLabsKey },
};

function checkApiProvider(provider: keyof typeof apiProviders, environment: NodeJS.ProcessEnv): Check[] {
  const { label, key } = apiProviders[provider];
  const hasKey = !!key(environment)?.trim();
  const keyCheck: Check = {
    name: `${provider}-key`,
    ready: hasKey,
    detail: hasKey
      ? `${label} API key is configured`
      : `Run slidevideo setup --provider ${provider} to save your API key for all projects.`,
  };
  if (provider === 'gemini-tts') return [keyCheck];
  try {
    const baseUrl = elevenLabsBaseUrl(environment);
    return [
      keyCheck,
      {
        name: 'elevenlabs-base-url',
        ready: true,
        detail: baseUrl === defaultElevenLabsBaseUrl
          ? 'Using default ElevenLabs API endpoint'
          : 'Using custom ElevenLabs API endpoint',
      },
    ];
  } catch (error) {
    return [
      keyCheck,
      {
        name: 'elevenlabs-base-url',
        ready: false,
        detail: (error as Error).message,
      },
    ];
  }
}

function choices(options: SetupOptions) {
  const { presentation, provider, install, manual } = options;
  requireCondition(!(install && manual), 'OPTION', 'Choose either --install or --manual');
  requireCondition(presentation === undefined || presentations.some(name => name === presentation), 'OPTION', 'Set --presentation to slidev or powerpoint');
  requireCondition(provider === undefined || providers.some(name => name === provider), 'OPTION', `Set --provider to one of ${providers.join(', ')}`);
  const selectedPresentations = presentations.filter(name => presentation === undefined || name === presentation);
  const selectedProviders = providers.filter(name => provider === undefined || name === provider);
  const interactive = process.stdin.isTTY && !options.json && !options.quiet && !manual;
  return { selectedPresentations, selectedProviders, install, manual, interactive };
}

export async function setup(options: SetupOptions, beforePrompts?: (report: SetupReadiness) => void) {
  if (options.provider) options = { ...options, provider: providerName(options.provider) };
  const { selectedPresentations, selectedProviders, install, manual, interactive } = choices(options);
  const environment = { ...projectDefaults(), ...process.env };
  const allowed = allowedProviders(environment);
  if (options.provider) requireProviderAllowed(options.provider, environment);
  const deferred = new Set<Provider>();
  const supported = process.platform === 'linux' || macos || windows;
  const installed: ToolPaths = {};
  const installationErrors: string[] = [];
  const checks = async () => {
    const mp4 = options.mp4 || options.presentation === 'powerpoint';
    const shared: Check[] = !supported ? [{ name: 'platform', ready: false, detail: 'Use Linux, macOS, or Windows.' }]
      : !mp4 && !options.media ? [] : await Promise.all([
      checkTool('ffmpeg', async path => {
        if (!mp4) return (await execute(path, ['-version'], 10000)).toString().split(/\r?\n/, 1)[0];
        const encoders = (await execute(path, ['-hide_banner', '-encoders'], 10000)).toString();
        if (!/^\s*V\S*\s+libx264\s/m.test(encoders)) throw new Error('FFmpeg needs the libx264 encoder');
        return (await execute(path, ['-version'], 10000)).toString().split(/\r?\n/, 1)[0];
      }, ffmpegInstructions),
      checkTool('ffprobe', async path => {
        const version = (await execute(path, ['-version'], 10000)).toString().split(/\r?\n/, 1)[0];
        if (!version.startsWith('ffprobe version ')) throw new Error('Expected the ffprobe executable');
        return version;
      }, ffmpegInstructions),
    ]);
    const presentationReports: Partial<Record<Presentation, Readiness>> = {};
    const providerReports: Partial<Record<Provider, ProviderReadiness>> = {};
    const readiness = (checks: Check[]): Readiness => ({
      status: checks.every(check => check.ready) ? 'ready' : 'missing_dependencies', checks,
    });
    await Promise.all(selectedPresentations.map(async name => {
      if (!supported || name === 'powerpoint' && !windows) {
        presentationReports[name] = { status: 'unavailable', checks: [{ name: 'platform', ready: false,
          detail: name === 'powerpoint' ? 'Use Windows with installed desktop PowerPoint.' : 'Use Linux, macOS, or Windows.' }] };
      } else if (name === 'slidev') {
        presentationReports[name] = readiness([await checkTool('browser', checkBrowser, browserInstructions)]);
      } else {
        const [native, capture] = await Promise.all([
          powerpointChecks(),
          checkTool('ffmpeg', async path => {
            const devices = (await execute(path, ['-hide_banner', '-devices'], 10000)).toString();
            if (!/\bgdigrab\b/.test(devices)) throw new Error('FFmpeg needs the gdigrab input');
            return 'FFmpeg has the gdigrab input';
          }, ffmpegInstructions),
        ]);
        presentationReports[name] = readiness([{ ...capture, name: 'ffmpeg-gdigrab' }, ...native]);
      }
    }));
    await Promise.all(selectedProviders.map(async provider => {
      if (allowed && !allowed.includes(provider)) {
        providerReports[provider] = {
          status: 'unavailable',
          checks: [{ name: provider === 'edge-tts' ? 'python' : `${provider}-key`, ready: false, detail: `Disabled by allowed_providers (${allowed.join(', ')}).` }],
        };
        return;
      }
      let prerequisites: Check[];
      if (provider === 'edge-tts') {
        prerequisites = [await checkTool('python', checkPython, edgeInstructions)];
      } else {
        prerequisites = checkApiProvider(provider, environment);
      }
      providerReports[provider] = { ...readiness(prerequisites), ...(deferred.has(provider) ? { deferred: true } : {}) };
    }));
    const skill = await inspectSkillStatus('user');
    return { shared_checks: shared, presentations: presentationReports, providers: providerReports, skill };
  };
  let reports = await checks();
  if (interactive) {
    beforePrompts?.(reports);
    let hidden = false;
    const output = new Writable({ write(chunk, _encoding, done) {
      if (!hidden) process.stderr.write(chunk);
      done();
    } });
    const reader = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
    const controller = new AbortController();
    reader.once('close', () => controller.abort());
    const ask = (prompt: string) => reader.question(prompt, { signal: controller.signal });
    try {
      for (const provider of selectedProviders) {
        const report = reports.providers[provider];
        if (!report || report.status === 'unavailable' || report.status === 'ready' && (provider === 'edge-tts' || !options.provider)) continue;
        if (options.provider === undefined) {
          const optIn = provider === 'edge-tts';
          const answer = (await ask(`Set up ${provider} now? [${optIn ? 'y/N' : 'Y/n'}, leave for later]: `)).trim();
          const declined = optIn ? !/^y(?:es)?$/i.test(answer) : /^n(?:o)?$/i.test(answer);
          if (declined) {
            deferred.add(provider);
            report.deferred = true;
            continue;
          }
        }
        if (provider !== 'edge-tts') {
          const { label, save } = apiProviders[provider];
          process.stderr.write(`${label} API key (hidden; Enter leaves it unchanged): `);
          hidden = true;
          let key: string;
          try { key = (await ask('')).trim(); }
          finally { hidden = false; process.stderr.write('\n'); }
          let updated = false;
          if (key) {
            await save(key);
            updated = true;
            console.error(`Saved ${label} key to ${userConfigFile()}.`);
          }
          if (provider === 'elevenlabs') {
            let currentLabel = defaultElevenLabsBaseUrl;
            const rawBaseUrl = configuredElevenLabsBaseUrl()?.trim();
            if (rawBaseUrl) {
              try {
                currentLabel = normalizeElevenLabsBaseUrl(rawBaseUrl) === defaultElevenLabsBaseUrl
                  ? defaultElevenLabsBaseUrl
                  : 'custom endpoint configured';
              } catch {
                currentLabel = 'invalid endpoint configured';
              }
            }
            const baseUrlInput = (await ask(`ElevenLabs API base URL [${currentLabel}; Enter keeps current, or https://api.eu.residency.elevenlabs.io for EU]: `)).trim();
            if (baseUrlInput) {
              try {
                const normalized = normalizeElevenLabsBaseUrl(baseUrlInput);
                await saveElevenLabsBaseUrl(normalized === defaultElevenLabsBaseUrl ? null : normalized);
                updated = true;
                console.error(normalized === defaultElevenLabsBaseUrl
                  ? `Reset ElevenLabs base URL to default in ${userConfigFile()}.`
                  : `Saved custom ElevenLabs base URL to ${userConfigFile()}.`);
              } catch (error) {
                console.error((error as Error).message);
              }
            }
          }
          if (updated) {
            const checks = withExecutables(options, () => checkApiProvider(provider, environment));
            reports.providers[provider] = { status: checks.every(check => check.ready) ? 'ready' : 'missing_dependencies', checks };
          } else if (report.status !== 'ready') {
            deferred.add(provider);
            report.deferred = true;
          }
        }
      }
    } catch (error) {
      if (controller.signal.aborted) throw new ProductionError('INTERRUPTED', 'Provider setup interrupted.', 130);
      throw error;
    } finally { reader.close(); }
  }
  const dependencies = () => [...reports.shared_checks,
    ...Object.values(reports.presentations).flatMap(report => report.checks),
    ...Object.values(reports.providers).flatMap(report => report.checks)];
  const missing = (...names: string[]) => dependencies().some(check => !check.ready && names.includes(check.name));
  const ffmpeg = supported && missing('ffmpeg', 'ffprobe', 'ffmpeg-gdigrab') ? ffmpegInstaller() : undefined;
  const installEdge = reports.providers['edge-tts']?.status === 'missing_dependencies' && !reports.providers['edge-tts']?.deferred;
  const canInstall = supported && (ffmpeg || missing('browser') || installEdge);
  let runInstall = install;
  if (interactive && !install && !manual && canInstall) {
    const reader = createInterface({ input: process.stdin, output: process.stderr });
    try { runInstall = /^y(?:es)?$/i.test((await reader.question('Install the supported missing dependencies now? [y/N]: ')).trim()); }
    finally { reader.close(); }
  }
  if (runInstall && canInstall) {
    const attempt = async (name: string, operation: () => Promise<void>) => {
      try { await operation(); }
      catch (error) { installationErrors.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
    };
    if (ffmpeg) await attempt('FFmpeg', async () => {
      await runInstaller(ffmpeg.command, ffmpeg.args, ffmpeg.env);
      for (const tool of ['ffmpeg', 'ffprobe'] as const) {
        const needsTool = missing(tool) || tool === 'ffmpeg' && missing('ffmpeg-gdigrab');
        if (!needsTool) continue;
        const path = discoverExecutable(tool);
        if (path) installed[tool] = path;
      }
    });
    if (missing('browser')) await attempt('Chromium', async () => { installed.browser = await installChromium(); });
    if (installEdge) await attempt('Edge TTS', async () => { installed.python = await installEdgeEnvironment(); });
    reports = await withExecutables({ ...options, ...installed }, checks);
  }
  if (interactive && !install && options.presentation === undefined && options.provider === undefined && reports.skill.status !== 'installed' && !reports.skill.targets.some(target => target.status === 'conflict')) {
    const reader = createInterface({ input: process.stdin, output: process.stderr });
    try {
      if (/^y(?:es)?$/i.test((await reader.question('Register the SlideVideo skill for coding agents now? [y/N]: ')).trim())) {
        await installSkill('user');
        reports.skill = await inspectSkillStatus('user');
      }
    } finally { reader.close(); }
  }
  const paths: ToolPaths = {};
  for (const tool of ['browser', 'python', 'ffmpeg', 'ffprobe'] as const) {
    if (!dependencies().some(check => check.name === tool && check.ready)) continue;
    const path = installed[tool] ?? (options[tool] !== undefined ? toolCandidate(tool)?.path : undefined);
    if (path) paths[tool] = path;
  }
  if (Object.keys(paths).length) await saveExecutablePaths(paths);
  const browsers = selectedPresentations.includes('slidev') ? browserCandidates() : [];
  const selected = installed.browser ?? toolCandidate('browser')?.path;
  if (selectedPresentations.includes('slidev') && selected && isExecutable(selected) && !browsers.some(item => item.path === selected)) {
    browsers.push({ path: selected, name: browserName(selected) });
  }
  const browserRequirement = selectedPresentations.includes('slidev')
    ? 'Setup checks the host Chromium browser prerequisite for Slidev and web app recording; each Slidev deck project also needs @slidev/cli installed locally (npm install -D @slidev/cli @slidev/theme-default). The packaged release check uses Chromium on Linux. Google Chrome and Microsoft Edge are detected but their capture workflows are unverified.'
    : undefined;
  return {
    version: 1,
    command: 'setup',
    status: reports.shared_checks.every(check => check.ready)
      && Object.values(reports.presentations).some(report => report.status === 'ready')
      && Object.values(reports.providers).some(report => report.status === 'ready') ? 'ready' as const : 'missing_dependencies' as const,
    presentation: options.presentation,
    voice: options.provider ? { provider: options.provider, voice: options['voice-id']?.trim() || (options.provider === 'edge-tts' ? 'en-US-AriaNeural' : options.provider === 'gemini-tts' ? 'Kore' : 'your-voice-id') } : undefined,
    shared_checks: reports.shared_checks,
    presentations: reports.presentations,
    providers: reports.providers,
    skill: reports.skill,
    config_file: userConfigFile(),
    saved_paths: paths,
    checks: dependencies(),
    browsers,
    browser_requirement: browserRequirement,
    installation_errors: installationErrors,
  };
}
