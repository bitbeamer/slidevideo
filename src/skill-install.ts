import { access, lstat, mkdir, readlink, realpath, stat, symlink, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { ProductionError, requireCondition } from './errors.js';
import { findOnPath, isExecutable } from './executables.js';
import { packagePath } from './installation.js';

export type SkillScope = 'user' | 'project';
export type SkillAgent = 'agents' | 'claude';
export type SkillTargetState = 'installed' | 'outdated' | 'broken' | 'missing' | 'conflict';
export type SkillTargetStatus = {
  agent: SkillAgent;
  scope: SkillScope;
  path: string;
  status: SkillTargetState;
  target?: string;
  conflict_path?: string;
};
export type SkillReadiness = {
  status: 'installed' | 'not_installed';
  source: string;
  targets: SkillTargetStatus[];
};
export type SkillInstallAction = 'installed' | 'updated' | 'unchanged';
export type SkillInstallTarget = {
  agent: SkillAgent;
  scope: SkillScope;
  path: string;
  action: SkillInstallAction;
  target: string;
};
export type SkillInstallReport = {
  version: 1;
  command: 'skill';
  action: 'install';
  status: 'completed';
  scope: SkillScope;
  source: string;
  targets: SkillInstallTarget[];
};

const windows = process.platform === 'win32';
const macosExtraDirectories = process.platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : [];

async function inspectDirectoryStep(path: string): Promise<'missing' | 'directory' | 'conflict'> {
  let entry;
  try {
    entry = await lstat(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return 'missing';
    if (code === 'ENOTDIR' || code === 'ELOOP' || code === 'EACCES' || code === 'EPERM') return 'conflict';
    throw error;
  }
  if (entry.isDirectory()) return 'directory';
  if (!entry.isSymbolicLink()) return 'conflict';
  try {
    return (await stat(path)).isDirectory() ? 'directory' : 'conflict';
  } catch {
    return 'conflict';
  }
}

function claudeOnPath() {
  if (!windows) return Boolean(findOnPath('claude', macosExtraDirectories));
  const directories = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute);
  const configured = (process.env.PATHEXT ?? '').split(';').map(ext => ext.trim()).filter(ext => ext.startsWith('.') && ext.length > 1 && !/[\\/]/.test(ext));
  const extensions = [...new Set([...configured, '.COM', '.EXE', '.BAT', '.CMD'].flatMap(ext => [ext, ext.toLowerCase()]))];
  return directories.some(directory => extensions.some(ext => isExecutable(join(directory, `claude${ext}`))));
}

async function inspectTarget(agent: SkillAgent, scope: SkillScope, root: string, agentDirectory: string, source: string): Promise<SkillTargetStatus> {
  const baseDirectory = join(root, agentDirectory);
  const skillsDirectory = join(baseDirectory, 'skills');
  const path = join(skillsDirectory, 'slidevideo');
  for (const parent of [baseDirectory, skillsDirectory]) {
    const step = await inspectDirectoryStep(parent);
    if (step === 'missing') return { agent, scope, path, status: 'missing' };
    if (step === 'conflict') return { agent, scope, path, status: 'conflict', conflict_path: parent };
  }
  let entry;
  try {
    entry = await lstat(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { agent, scope, path, status: 'missing' };
    if (code === 'ENOTDIR' || code === 'ELOOP' || code === 'EACCES' || code === 'EPERM') {
      return { agent, scope, path, status: 'conflict', conflict_path: path };
    }
    throw error;
  }
  if (!entry.isSymbolicLink()) return { agent, scope, path, status: 'conflict', conflict_path: path };
  try {
    const resolved = await realpath(path);
    const matches = windows ? resolved.toLowerCase() === source.toLowerCase() : resolved === source;
    return { agent, scope, path, status: matches ? 'installed' : 'outdated', target: resolved };
  } catch {
    const raw = await readlink(path).catch(() => undefined);
    return { agent, scope, path, status: 'broken', ...(raw ? { target: raw } : {}) };
  }
}

export async function inspectSkillStatus(scope: SkillScope = 'user'): Promise<SkillReadiness> {
  const directory = packagePath('skills', 'slidevideo');
  let source: string;
  try {
    source = await realpath(directory);
    await access(join(source, 'SKILL.md'));
  } catch {
    throw new ProductionError('MISSING_SKILL', `Bundled skill is unavailable at ${directory}`, 3);
  }
  const root = scope === 'user' ? homedir() : resolve('.');
  const specs: { agent: SkillAgent; directory: string }[] = [{ agent: 'agents', directory: '.agents' }];
  const claudeStep = await inspectDirectoryStep(join(root, '.claude'));
  if (claudeStep === 'directory' || (scope === 'user' && claudeOnPath())) {
    specs.push({ agent: 'claude', directory: '.claude' });
  }
  const targets = await Promise.all(specs.map(spec => inspectTarget(spec.agent, scope, root, spec.directory, source)));
  return {
    status: targets.length > 0 && targets.every(target => target.status === 'installed') ? 'installed' : 'not_installed',
    source,
    targets,
  };
}

export async function installSkill(scope: SkillScope = 'user'): Promise<SkillInstallReport> {
  const readiness = await inspectSkillStatus(scope);
  const conflict = readiness.targets.find(target => target.status === 'conflict');
  requireCondition(
    !conflict,
    'SKILL_CONFLICT',
    `Cannot link skill at ${conflict?.path} because ${conflict?.conflict_path ?? conflict?.path} already exists and is not a skill link. Remove or move it and rerun slidevideo skill --install.`,
    3,
  );
  const linkType = windows ? 'junction' : 'dir';
  const targets: SkillInstallTarget[] = [];
  for (const item of readiness.targets) {
    if (item.status === 'installed') {
      targets.push({ agent: item.agent, scope: item.scope, path: item.path, action: 'unchanged', target: readiness.source });
      continue;
    }
    await mkdir(dirname(item.path), { recursive: true });
    if (item.status === 'broken' || item.status === 'outdated') await unlink(item.path);
    await symlink(readiness.source, item.path, linkType);
    targets.push({
      agent: item.agent,
      scope: item.scope,
      path: item.path,
      action: item.status === 'missing' ? 'installed' : 'updated',
      target: readiness.source,
    });
  }
  return {
    version: 1,
    command: 'skill',
    action: 'install',
    status: 'completed',
    scope,
    source: readiness.source,
    targets,
  };
}
