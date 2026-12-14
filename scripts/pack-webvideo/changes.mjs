import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

function payloadChanged(base) {
  // File additions, deletions and mode changes count even for package manifests.
  if (git('diff', '--cached', '--summary', '--no-renames', base)) return true;
  const paths = git('diff', '--cached', '--name-only', '-z', base).split('\0').filter(Boolean);
  return paths.some(path => {
    if (!/^packages\/(play|player)\/package\.json$/.test(path)) return true;
    const manifest = ref => {
      const pkg = JSON.parse(git('show', ref + ':' + path));
      delete pkg.version;
      return JSON.stringify(pkg);
    };
    return manifest(base) !== manifest('');
  });
}

console.log(payloadChanged(process.argv[2] ?? 'HEAD') ? 'changed' : 'unchanged');
