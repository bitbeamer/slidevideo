import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';

const IGNORED_DIRS = new Set([
  '.git',
  '.jj',
  '.slidevideo',
  '.venv',
  '.worktrees',
  'dist',
  'node_modules',
  'runs',
]);

const ROOT_DECK_EXTENSIONS = new Set([
  '.excalidraw',
  '.html',
  '.htm',
  '.js',
  '.md',
  '.mjs',
  '.mmd',
  '.pptx',
  '.svg',
]);

export function toPosix(filePath) {
  return filePath.split(sep).join(posix.sep).replace(/^\.\//, '');
}

export function isStoryboardFile(fileName) {
  return fileName === 'slidevideo.yaml' || fileName.endsWith('.slidevideo.yaml');
}

export async function findStoryboards(rootDir) {
  const results = [];
  async function walk(currentDir) {
    let entries;
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) {
          await walk(join(currentDir, entry.name));
        }
      } else if (entry.isFile() && isStoryboardFile(entry.name)) {
        results.push(toPosix(relative(rootDir, join(currentDir, entry.name))));
      }
    }
  }
  await walk(resolve(rootDir));
  return results.sort();
}

export function extractStoryboardReferences(yamlText) {
  const refs = new Set();
  const keyPattern = /^\s*(?:-\s+)?(?:deck|src|diagram|file|logo|storage_state)\s*:\s*(.+?)\s*$/;
  for (const rawLine of yamlText.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '');
    const match = keyPattern.exec(line);
    if (!match) continue;
    let value = match[1].trim();
    if (!value || value === '|' || value === '>') continue;
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1).trim();
    }
    if (!value || /^https?:\/\//i.test(value) || value.startsWith('data:')) continue;
    refs.add(value);
  }
  return [...refs];
}

export function extractDeckAssetReferences(deckText) {
  const refs = new Set();
  const patterns = [
    /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g,
    /\b(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi,
    /^\s*(?:src|background|image)\s*:\s*["']?([^"'\s#]+)["']?\s*$/gm,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(deckText)) !== null) {
      const value = match[1].trim().split(/[?#]/)[0];
      if (!value || /^https?:\/\//i.test(value) || value.startsWith('data:') || value.startsWith('/') || value.startsWith('#')) {
        continue;
      }
      refs.add(value);
    }
  }
  return [...refs];
}

export function getGitTopLevel(rootDir) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: resolve(rootDir),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return undefined;
  }
}

export function getChangedFiles(rootDir, baseRef) {
  if (!baseRef) return [];
  const cwd = resolve(rootDir);
  const runGit = (args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  try {
    stdout = runGit(['diff', '--name-only', `${baseRef}...HEAD`]);
  } catch {
    try {
      stdout = runGit(['diff', '--name-only', baseRef, 'HEAD']);
    } catch {
      return [];
    }
  }
  const repoRoot = getGitTopLevel(cwd);
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((file) => (repoRoot ? toPosix(relative(cwd, resolve(repoRoot, file))) : toPosix(file)));
}

function isIgnoredArtifactPath(relPath) {
  const parts = relPath.split('/');
  return parts.some((part) => IGNORED_DIRS.has(part));
}

export async function detectChangedStoryboards({ rootDir, baseRef, changedFiles }) {
  const resolvedRoot = resolve(rootDir);
  const files = (changedFiles ?? getChangedFiles(resolvedRoot, baseRef))
    .map((file) => toPosix(file))
    .filter((file) => file && !isIgnoredArtifactPath(file));
  if (files.length === 0) return [];

  const changedSet = new Set(files);
  const storyboards = await findStoryboards(resolvedRoot);
  const affected = [];

  for (const storyboard of storyboards) {
    if (changedSet.has(storyboard)) {
      affected.push(storyboard);
      continue;
    }

    const sbDir = posix.dirname(storyboard);
    let yamlText = '';
    try {
      yamlText = await readFile(join(resolvedRoot, storyboard), 'utf8');
    } catch {
      continue;
    }

    const refs = extractStoryboardReferences(yamlText);
    const resolvedRefs = new Set(
      refs.map((ref) => toPosix(relative(resolvedRoot, resolve(resolvedRoot, sbDir, ref)))),
    );

    for (const refPath of [...resolvedRefs]) {
      if (!/\.(?:md|html|htm)$/i.test(refPath)) continue;
      const absDeckPath = resolve(resolvedRoot, refPath);
      try {
        const deckText = await readFile(absDeckPath, 'utf8');
        const deckDir = dirname(absDeckPath);
        for (const assetRef of extractDeckAssetReferences(deckText)) {
          resolvedRefs.add(toPosix(relative(resolvedRoot, resolve(deckDir, assetRef))));
        }
      } catch {
        // ignore unreadable deck files
      }
    }

    let matched = false;
    for (const file of files) {
      if (resolvedRefs.has(file)) {
        matched = true;
        break;
      }
      if (sbDir !== '.') {
        if (file.startsWith(`${sbDir}/`)) {
          matched = true;
          break;
        }
      } else if (!file.includes('/')) {
        const dot = file.lastIndexOf('.');
        const ext = dot >= 0 ? file.slice(dot).toLowerCase() : '';
        if (ROOT_DECK_EXTENSIONS.has(ext)) {
          matched = true;
          break;
        }
      }
    }

    if (matched) affected.push(storyboard);
  }

  return affected.sort();
}

export async function resolveTargetStoryboards({
  rootDir,
  storyboardInput,
  eventName,
  baseRef,
  changedFiles,
}) {
  const resolvedRoot = resolve(rootDir);
  const explicit = (storyboardInput ?? '')
    .split(/[\r\n,]+/)
    .map((entry) => toPosix(entry.trim()))
    .filter(Boolean);
  if (explicit.length > 0) return explicit;

  if (eventName === 'pull_request' || eventName === 'pull_request_target') {
    return detectChangedStoryboards({ rootDir: resolvedRoot, baseRef, changedFiles });
  }

  if (existsSync(join(resolvedRoot, 'slidevideo.yaml'))) {
    return ['slidevideo.yaml'];
  }
  return findStoryboards(resolvedRoot);
}
