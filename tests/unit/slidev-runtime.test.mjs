import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createAddonResolvePlugin, loadSlidevCli, resolveSlidevPackage, resolveSlidevThemeDefault } from '../../dist/adapters/slidev-runtime.js';

test('resolveSlidevPackage and resolveSlidevThemeDefault fail with SLIDEV_MISSING when absent from deck project', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-slidev-missing-'));
  try {
    const deck = join(dir, 'slides.md');
    await writeFile(deck, '# Hello\n');
    assert.throws(
      () => resolveSlidevPackage(deck, { fallbackToPackage: false }),
      error => error?.code === 'SLIDEV_MISSING' && /npm install -D @slidev\/cli @slidev\/theme-default/.test(error.message),
    );
    assert.throws(
      () => resolveSlidevThemeDefault(deck, { fallbackToPackage: false }),
      error => error?.code === 'SLIDEV_MISSING' && /npm install -D @slidev\/theme-default/.test(error.message),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('resolveSlidevPackage prefers deck-local @slidev/cli and loadSlidevCli rejects incompatible exports', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-slidev-local-'));
  try {
    const deck = join(dir, 'slides.md');
    await writeFile(deck, '# Hello\n');
    const cliDir = join(dir, 'node_modules', '@slidev', 'cli');
    await mkdir(join(cliDir, 'dist'), { recursive: true });
    await writeFile(join(cliDir, 'package.json'), JSON.stringify({
      name: '@slidev/cli',
      version: '99.0.0-test',
      type: 'module',
      exports: { '.': { import: './dist/index.mjs' }, './*': './*' },
    }));
    await writeFile(join(cliDir, 'dist', 'index.mjs'), 'export const parser = {};\n');

    const resolved = resolveSlidevPackage(deck, { fallbackToPackage: false });
    assert.equal(resolved.version, '99.0.0-test');
    assert.equal(resolved.entryPath, resolve(cliDir, 'dist', 'index.mjs'));

    await assert.rejects(
      () => loadSlidevCli(deck, { fallbackToPackage: false }),
      error => error?.code === 'SLIDEV_INCOMPATIBLE' && /99\.0\.0-test/.test(error.message),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('createAddonResolvePlugin redirects addon vue and @slidev/client imports to the deck Slidev install', async () => {
  const plugin = createAddonResolvePlugin('/opt/cli/addons/slidevideo', '/deck/slides.md', '/deck/node_modules/@slidev/cli/package.json');
  const calls = [];
  const ctx = {
    async resolve(id, importer, options) {
      calls.push({ id, importer, skipSelf: options?.skipSelf });
      if (id === 'vue' && importer === '/deck/slides.md') return { id: '/deck/node_modules/vue/index.mjs' };
      if (id === '@slidev/client' && importer === '/deck/node_modules/@slidev/cli/package.json') {
        return { id: '/deck/node_modules/@slidev/client/index.mjs' };
      }
      return null;
    },
  };

  const vueResolved = await plugin.resolveId.call(ctx, 'vue', '/opt/cli/addons/slidevideo/global-top.vue?vue&type=script');
  assert.deepEqual(vueResolved, { id: '/deck/node_modules/vue/index.mjs' });

  const clientResolved = await plugin.resolveId.call(ctx, '@slidev/client', '/opt/cli/addons/slidevideo/global-top.vue');
  assert.deepEqual(clientResolved, { id: '/deck/node_modules/@slidev/client/index.mjs' });

  assert.equal(await plugin.resolveId.call(ctx, './geometry', '/opt/cli/addons/slidevideo/global-top.vue'), null);
  assert.equal(await plugin.resolveId.call(ctx, 'vue', '/deck/components/Foo.vue'), null);
  assert.equal(calls.every(call => call.skipSelf === true), true);
});
