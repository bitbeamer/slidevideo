import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const runtimeDir = join(root, 'addons', 'slidevideo', 'runtime');
await mkdir(runtimeDir, { recursive: true });
for (const file of ['annotation-paint.js', 'annotation-paint.d.ts', 'branding-paint.js', 'branding-paint.d.ts', 'browser-stage.js', 'browser-stage.d.ts', 'companion-ui.js', 'companion-ui.d.ts', 'contracts.js', 'contracts.d.ts', 'diagram-element.js', 'diagram-element.d.ts']) {
  const destination = join(runtimeDir, file);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(join(root, 'dist', file), destination);
}
