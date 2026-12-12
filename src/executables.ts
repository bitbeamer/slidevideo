import { AsyncLocalStorage } from 'node:async_hooks';
import { parseEnv } from 'node:util';
import { randomUUID } from 'node:crypto';
import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { chromium } from 'playwright';
import { ProductionError, requireCondition } from './errors.js';
import { edgePython, managedBrowserDirectory, userConfigFile } from './installation.js';

export const toolNames = ['browser', 'python', 'ffmpeg', 'ffprobe'] as const;
export const speechProviderNames = ['edge-tts', 'elevenlabs', 'gemini-tts'] as const;
export type SpeechProvider = typeof speechProviderNames[number];
export function providerName<T extends string>(name: T): T | 'gemini-tts' {
  return name === 'gemini' ? 'gemini-tts' : name;
}
type Tool = typeof toolNames[number];
export type ToolPaths = Partial<Record<Tool, string>>;
type Candidate = { path: string; source: 'override' | 'environment' | 'config' | 'discovery' };
type Browser = { path: string; name: 'Chromium' | 'Google Chrome' | 'Microsoft Edge' | 'Custom browser' };
type UserConfig = { version: 1; paths?: ToolPaths; gemini_api_key?: string; elevenlabs_api_key?: string; elevenlabs_base_url?: string; allowed_providers?: SpeechProvider[] };
const windows = process.platform === 'win32';
const macos = process.platform === 'darwin';
const macosExtraDirectories = macos ? ['/opt/homebrew/bin', '/usr/local/bin'] : [];
const environmentPaths = { browser: 'SLIDEVIDEO_CHROMIUM', python: 'SLIDEVIDEO_PYTHON' } as const;
const executableScope = new AsyncLocalStorage<{ overrides: ToolPaths; configuration: UserConfig }>();

export function projectDefaults(): NodeJS.Dict<string> {
  let values: NodeJS.Dict<string>;
  try {
    values = parseEnv(readFileSync('.env', 'utf8'));
    if (!windows && values.GEMINI_API_KEY && (statSync('.env').mode & 0o777) !== 0o600) {
      throw new ProductionError('ENV_READ', 'Set .env permissions to 600 before using a Gemini key.', 3);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    if (error instanceof ProductionError) throw error;
    throw new ProductionError('ENV_READ', 'Cannot read the project .env file. Check its format and permissions.', 3);
  }
  for (const name of Object.keys(values)) if (process.env[name] !== undefined) delete values[name];
  return values;
}

function readConfig(): UserConfig {
  const file = userConfigFile();
  try {
    const configuration: UserConfig = JSON.parse(readFileSync(file, 'utf8'));
    if (configuration?.version !== 1) {
      throw new Error('Expected version 1');
    }
    if (configuration.gemini_api_key !== undefined && typeof configuration.gemini_api_key !== 'string') {
      throw new Error('Expected a string gemini_api_key');
    }
    if (configuration.elevenlabs_api_key !== undefined && typeof configuration.elevenlabs_api_key !== 'string') {
      throw new Error('Expected a string elevenlabs_api_key');
    }
    if (configuration.elevenlabs_base_url !== undefined && typeof configuration.elevenlabs_base_url !== 'string') {
      throw new Error('Expected a string elevenlabs_base_url');
    }
    if (configuration.allowed_providers !== undefined) {
      if (!Array.isArray(configuration.allowed_providers) || configuration.allowed_providers.length === 0 ||
        configuration.allowed_providers.some(provider => !speechProviderNames.some(name => name === providerName(provider)))) {
        throw new Error(`Expected allowed_providers to be a non-empty array of: ${speechProviderNames.join(', ')}`);
      }
    }
    const paths = configuration.paths;
    if (paths !== undefined && (!paths || typeof paths !== 'object' || Array.isArray(paths) ||
      Object.entries(paths).some(([tool, path]) =>
        !toolNames.some(name => name === tool) || typeof path !== 'string' || !isAbsolute(path)))) {
      throw new Error('Expected absolute executable paths');
    }
    return configuration;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1 };
    throw new ProductionError('TOOL_CONFIG', `Cannot read ${file}: ${error instanceof SyntaxError ? 'invalid JSON' : (error as Error).message}`, 3);
  }
}

export function withExecutables<T>(overrides: ToolPaths, run: () => T): T {
  return executableScope.run({ overrides, configuration: readConfig() }, run);
}

export function configuredGeminiKey() {
  return (executableScope.getStore()?.configuration ?? readConfig()).gemini_api_key;
}

export function saveGeminiKey(key: string) {
  return updateConfig(configuration => { configuration.gemini_api_key = key; });
}

export function configuredElevenLabsKey() {
  return (executableScope.getStore()?.configuration ?? readConfig()).elevenlabs_api_key;
}

export function configuredElevenLabsBaseUrl() {
  return (executableScope.getStore()?.configuration ?? readConfig()).elevenlabs_base_url;
}

export function configuredAllowedProviders(): SpeechProvider[] | undefined {
  const configured = (executableScope.getStore()?.configuration ?? readConfig()).allowed_providers;
  return configured ? [...new Set(configured.map(providerName))] : undefined;
}

export function parseAllowedProviders(raw: string): SpeechProvider[] {
  const values = raw.split(',').map(item => providerName(item.trim())).filter(Boolean);
  requireCondition(values.length > 0, 'PROVIDER_POLICY', `SLIDEVIDEO_ALLOWED_PROVIDERS must list at least one provider (${speechProviderNames.join(', ')})`, 3);
  const unique: SpeechProvider[] = [];
  for (const value of values) {
    requireCondition(speechProviderNames.some(name => name === value), 'PROVIDER_POLICY', `Unsupported provider ${value} in SLIDEVIDEO_ALLOWED_PROVIDERS (expected ${speechProviderNames.join(', ')})`, 3);
    if (!unique.includes(value as SpeechProvider)) unique.push(value as SpeechProvider);
  }
  return unique;
}

export function allowedProviders(environment = process.env): SpeechProvider[] | undefined {
  if (environment.SLIDEVIDEO_ALLOWED_PROVIDERS !== undefined) {
    return parseAllowedProviders(environment.SLIDEVIDEO_ALLOWED_PROVIDERS);
  }
  return configuredAllowedProviders();
}

export function requireProviderAllowed(provider: string, environment = process.env) {
  const allowed = allowedProviders(environment);
  if (!allowed) return;
  requireCondition(
    allowed.some(name => name === providerName(provider)),
    'PROVIDER_DISALLOWED',
    `Speech provider ${provider} is disabled by allowed_providers (${allowed.join(', ')}).`,
    3,
  );
}

export function saveElevenLabsKey(key: string) {
  return updateConfig(configuration => { configuration.elevenlabs_api_key = key; });
}

export function saveElevenLabsBaseUrl(url: string | null) {
  return updateConfig(configuration => {
    if (url === null) delete configuration.elevenlabs_base_url;
    else configuration.elevenlabs_base_url = url;
  });
}

export function saveAllowedProviders(providers: SpeechProvider[] | null) {
  return updateConfig(configuration => {
    if (providers === null) delete configuration.allowed_providers;
    else configuration.allowed_providers = [...new Set(providers)];
  });
}

export function saveExecutablePaths(paths: ToolPaths) {
  return updateConfig(configuration => { configuration.paths = { ...configuration.paths, ...paths }; });
}

async function updateConfig(update: (configuration: UserConfig) => void) {
  const file = userConfigFile();
  const lock = `${file}.lock`;
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  try { await mkdir(lock, { mode: 0o700 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    throw new ProductionError('TOOL_CONFIG', `Another setup owns ${lock}. If it was interrupted, remove the empty lock directory and retry.`, 3);
  }
  const temporary = join(lock, randomUUID());
  try {
    const configuration = readConfig();
    update(configuration);
    await writeFile(temporary, JSON.stringify(configuration, null, 2) + '\n', { mode: 0o600 });
    await rename(temporary, file);
  } finally { await rm(lock, { recursive: true, force: true }); }
}

export function isExecutable(path: string) {
  try {
    accessSync(path, windows ? constants.F_OK : constants.X_OK);
    return statSync(path).isFile();
  } catch { return false; }
}

export function findOnPath(command: string, extraDirectories: string[] = []) {
  const directories = [...(process.env.PATH ?? '').split(delimiter), ...extraDirectories].filter(isAbsolute);
  const filename = windows && !command.toLowerCase().endsWith('.exe') ? `${command}.exe` : command;
  return directories.map(directory => join(directory, filename)).find(isExecutable);
}

export function browserCandidates(): Browser[] {
  const found = new Map<string, Browser>();
  const record = (name: Browser['name'], paths: (string | undefined)[]) => {
    for (const path of paths) if (path && isExecutable(path)) found.set(windows ? path.toLowerCase() : path, { name, path });
  };
  const windowsRoots = [process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter((path): path is string => !!path);
  const locations = (...parts: string[]) => windowsRoots.map(root => join(root, ...parts));
  record('Chromium', [
    ...(windows ? locations('Chromium', 'Application', 'chrome.exe')
      : macos ? ['/Applications/Chromium.app/Contents/MacOS/Chromium']
        : ['/usr/lib/chromium/chromium']),
    findOnPath('chromium'), findOnPath('chromium-browser'),
    ...(windows || macos ? [] : ['/snap/bin/chromium']),
    chromium.executablePath(),
  ]);
  record('Google Chrome', [
    findOnPath('google-chrome'), findOnPath('google-chrome-stable'),
    ...(windows ? [findOnPath('chrome'), ...locations('Google', 'Chrome', 'Application', 'chrome.exe')]
      : macos ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
        : ['/opt/google/chrome/chrome']),
  ]);
  record('Microsoft Edge', [
    findOnPath('microsoft-edge'), findOnPath('microsoft-edge-stable'),
    ...(windows ? [findOnPath('msedge'), ...locations('Microsoft', 'Edge', 'Application', 'msedge.exe')]
      : macos ? ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
        : ['/opt/microsoft/msedge/msedge']),
  ]);
  return [...found.values()];
}

export function browserName(path: string): Browser['name'] {
  const managed = relative(managedBrowserDirectory(), path);
  if (/^chromium-\d+[\\/]/.test(managed)) return 'Chromium';
  const name = basename(path).toLowerCase();
  return browserCandidates().find(browser => browser.path === path)?.name
    ?? (name.includes('edge') ? 'Microsoft Edge' : name.includes('chromium') ? 'Chromium'
      : /(?:^|[-\s])chrome(?:-stable)?(?:\.exe)?$/.test(name) ? 'Google Chrome' : 'Custom browser');
}

export function toolCandidate(tool: Tool): Candidate | undefined {
  const context = executableScope.getStore();
  const override = context?.overrides[tool];
  if (override !== undefined) {
    requireCondition(override.trim(), 'OPTION', `--${tool} requires an executable path`);
    return { path: resolve(override), source: 'override' };
  }
  const variable = tool === 'browser' || tool === 'python' ? environmentPaths[tool] : undefined;
  if (variable && process.env[variable]) {
    const path = process.env[variable];
    return { path: !/[\\/]/.test(path) && findOnPath(path) || resolve(path), source: 'environment' };
  }
  const saved = (context?.configuration ?? readConfig()).paths?.[tool];
  if (saved) return { path: saved, source: 'config' };
  const path = discoverExecutable(tool);
  return path ? { path, source: 'discovery' } : undefined;
}

export function discoverExecutable(tool: Tool) {
  let path: string | undefined;
  if (tool === 'browser') path = browserCandidates().find(browser => browser.name === 'Chromium')?.path;
  else if (tool === 'python') {
    const managed = edgePython();
    path = isExecutable(managed) ? managed : windows ? findOnPath('py') ?? findOnPath('python') : findOnPath('python3', macosExtraDirectories) ?? findOnPath('python', macosExtraDirectories);
  } else {
    const extraDirectories = windows && process.env.LOCALAPPDATA
      ? [join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links')]
      : macosExtraDirectories;
    path = findOnPath(tool, extraDirectories);
  }
  return path;
}

export function executable(tool: Tool) {
  const candidate = toolCandidate(tool);
  if (candidate && isExecutable(candidate.path)) return candidate.path;
  const code = tool === 'browser' ? 'BROWSER_DEPENDENCY' : 'DEPENDENCY';
  throw new ProductionError(code, `${tool} executable is unavailable${candidate ? ` at ${candidate.path}` : ''}. Run slidevideo setup or pass --${tool} <path>.`, 3);
}
