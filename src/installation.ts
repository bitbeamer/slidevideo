import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = fileURLToPath(new URL('../', import.meta.url));

export function packagePath(...parts: string[]) {
  return join(packageRoot, ...parts);
}

export function userDataDirectory() {
  if (process.platform === 'win32') {
    return join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'SlideVideo');
  }
  const dataHome = process.env.XDG_DATA_HOME;
  return join(dataHome && isAbsolute(dataHome) ? dataHome : join(homedir(), '.local', 'share'), 'slidevideo');
}

export function userConfigFile() {
  if (process.platform === 'win32') return join(userDataDirectory(), 'config.json');
  const configHome = process.env.XDG_CONFIG_HOME;
  return join(configHome && isAbsolute(configHome) ? configHome : join(homedir(), '.config'), 'slidevideo', 'config.json');
}

export function managedBrowserDirectory() {
  return join(userDataDirectory(), 'browsers');
}

export function environmentPython(directory: string) {
  return process.platform === 'win32' ? join(directory, 'Scripts', 'python.exe') : join(directory, 'bin', 'python');
}

export function edgePython() {
  const managed = environmentPython(join(userDataDirectory(), 'edge-tts'));
  const checkout = environmentPython(packagePath('.venv'));
  return existsSync(managed) || !existsSync(checkout) ? managed : checkout;
}
