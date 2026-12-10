import { readFile, readdir, stat, realpath } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProductionError, requireCondition } from '../errors.js';
import { packagePath } from '../installation.js';

const code = new Set(['.vue', '.js', '.ts', '.mjs', '.mts', '.cjs', '.cts', '.jsx', '.tsx', '.html', '.css', '.scss', '.sass', '.less', '.styl']);
const moduleExtensions = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json', '.vue', '.css'];
const metadata = new Set(['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'tsconfig.json', 'jsconfig.json']);
const runtimeDirectories = new Set(['components', 'layouts', 'setup', 'styles', 'public', 'assets']);

export async function slidevInputs(deck: string, headmatter: Record<string, unknown>, markdownFiles: string[] = []): Promise<string[]> {
  const root = dirname(deck);
  const files = new Set<string>([deck, ...markdownFiles]);
  const visiting = new Set<string>();
  async function collect(directory: string, recursive = false) {
    const canonical = await realpath(directory);
    requireCondition(!visiting.has(canonical), 'PRESENTATION_INPUT_CYCLE', `Cyclic rendering directory: ${directory}`);
    visiting.add(canonical);
    try {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || ['node_modules', 'runs', 'dist'].includes(entry.name)) continue;
        const path = join(directory, entry.name);
        if (entry.isSymbolicLink() && !recursive && !runtimeDirectories.has(entry.name) && !code.has(extname(path)) && !metadata.has(entry.name)) continue;
        const type = entry.isSymbolicLink() ? await stat(path).catch(() => {
          throw new ProductionError('PRESENTATION_INPUT', `Cannot resolve rendering input: ${path}`);
        }) : entry;
        if (type.isDirectory() && (recursive || runtimeDirectories.has(entry.name))) await collect(path, true);
        else if (type.isFile() && (recursive ? !['.mdx', '.rst', '.log'].includes(extname(path)) : code.has(extname(path)) || metadata.has(entry.name))) files.add(path);
      }
    } finally { visiting.delete(canonical); }
  }
  await collect(root);
  await collect(packagePath('addons', 'slidevideo'));
  files.add(fileURLToPath(new URL('./slidev-server.js', import.meta.url)));
  for (const location of [headmatter.theme, ...Array.isArray(headmatter.addons) ? headmatter.addons : []]) {
    if (typeof location !== 'string' || !/^(?:\.{1,2}\/|@\/)/.test(location)) continue;
    await collect(resolve(root, location.startsWith('@/') ? location.slice(2) : location));
  }
  for (const file of files) {
    if (['package.json', 'package-lock.json', 'npm-shrinkwrap.json'].includes(basename(file))) continue;
    if (!code.has(extname(file)) && !['.md', '.mdx', '.json', '.yaml', '.yml'].includes(extname(file))) continue;
    const source = await readFile(file, 'utf8');
    const references = [
      ...Array.from(source.matchAll(/["'`]([^"'`\r\n]+)["'`]/g), match => match[1]),
      ...Array.from(source.matchAll(/(?:^|\n)\s*(?:src|background|image):\s*([^\s"'#][^\s#]*)/g), match => match[1]),
      ...Array.from(source.matchAll(/!?\[[^\]]*\]\(([^\s)]+)/g), match => match[1]),
      ...Array.from(source.matchAll(/(?:url\(|<<<\s*)([^\s)'"#]+)/g), match => match[1]),
    ];
    for (const reference of references) {
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(reference) || reference.includes('${')) continue;
      const path = reference.split(/[?#]/)[0];
      if (!path || !/^(?:\.{1,2}\/|@\/|\/)/.test(path) && !/\.[a-z][a-z\d]*$/i.test(path)) continue;
      const bases = path.startsWith('@/') ? [resolve(root, path.slice(2))] : path.startsWith('/') ? [resolve(root, 'public', path.slice(1)), resolve(root, path.slice(1))] : [resolve(dirname(file), path)];
      let found = false;
      for (const base of bases) {
        for (const candidate of [base, ...moduleExtensions.map(extension => `${base}${extension}`), ...moduleExtensions.map(extension => join(base, `index${extension}`))]) {
          try {
            if ((await stat(candidate)).isFile()) { files.add(candidate); found = true; break; }
          } catch (error) { if (!['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error; }
        }
        if (found) break;
      }
    }
  }
  return [...files].sort();
}
