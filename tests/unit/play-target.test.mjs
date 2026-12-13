import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, get as httpGet } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeRemoteBundleUrl, resolvePlayTarget, resolveStoryboardTarget, serveWebBundle } from '../../dist/play-target.js';

test('resolvePlayTarget locates built local web bundles (even beside slidevideo.yaml) and remote URLs, and guides unbuilt storyboards to build/dev', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-play-target-'));
  try {
    // Unbuilt project directory with only slidevideo.yaml fails with a self-teaching hint
    const unbuiltDir = join(dir, 'unbuilt-proj');
    await mkdir(unbuiltDir, { recursive: true });
    const unbuiltStory = join(unbuiltDir, 'slidevideo.yaml');
    await writeFile(unbuiltStory, 'version: 1\nscenes: []\n', 'utf8');
    assert.throws(
      () => resolvePlayTarget(unbuiltDir),
      err => err?.code === 'PLAY_TARGET' && /slidevideo build --web/.test(err.message) && /slidevideo dev/.test(err.message),
    );
    assert.throws(
      () => resolvePlayTarget(unbuiltStory),
      err => err?.code === 'PLAY_TARGET' && /slidevideo dev/.test(err.message),
    );

    // Project directory after `slidevideo build --web` (both slidevideo.yaml and slidevideo-web/ exist) resolves slidevideo-web/
    const builtProjDir = join(dir, 'built-proj');
    await mkdir(join(builtProjDir, 'slidevideo-web', 'slidevideo'), { recursive: true });
    await writeFile(join(builtProjDir, 'slidevideo.yaml'), 'version: 1\nscenes: []\n', 'utf8');
    const bundleFile = join(builtProjDir, 'slidevideo-web', 'slidevideo', 'bundle.json');
    await writeFile(bundleFile, '{"version":1}\n', 'utf8');
    await writeFile(join(builtProjDir, 'slidevideo-web', 'index.html'), '<!doctype html>\n', 'utf8');
    const resolvedBundle = resolvePlayTarget(builtProjDir);
    assert.equal(resolvedBundle.kind, 'bundle');
    assert.equal(resolvedBundle.bundlePath, bundleFile);
    assert.equal(resolvedBundle.rootDir, join(builtProjDir, 'slidevideo-web'));

    const combinedRunDir = join(dir, 'run-combined');
    await mkdir(join(combinedRunDir, 'web', 'slidevideo'), { recursive: true });
    const runBundleFile = join(combinedRunDir, 'web', 'slidevideo', 'bundle.json');
    await writeFile(runBundleFile, '{"version":1}\n', 'utf8');
    await writeFile(join(combinedRunDir, 'web', 'index.html'), '<!doctype html>\n', 'utf8');
    const resolvedRunBundle = resolvePlayTarget(combinedRunDir);
    assert.equal(resolvedRunBundle.kind, 'bundle');
    assert.equal(resolvedRunBundle.bundlePath, runBundleFile);
    assert.equal(resolvedRunBundle.rootDir, join(combinedRunDir, 'web'));

    const missingIndexDir = join(dir, 'no-index-bundle');
    await mkdir(join(missingIndexDir, 'slidevideo'), { recursive: true });
    await writeFile(join(missingIndexDir, 'slidevideo', 'bundle.json'), '{"version":1}\n', 'utf8');
    assert.throws(() => resolvePlayTarget(missingIndexDir), err => err?.code === 'PLAY_TARGET');

    // Root-level bundle.json (not under slidevideo/bundle.json) must be rejected
    const rootLevelBundleDir = join(dir, 'root-level-bundle');
    await mkdir(rootLevelBundleDir, { recursive: true });
    await writeFile(join(rootLevelBundleDir, 'bundle.json'), '{"version":1}\n', 'utf8');
    await writeFile(join(rootLevelBundleDir, 'index.html'), '<!doctype html>\n', 'utf8');
    assert.throws(() => resolvePlayTarget(rootLevelBundleDir), err => err?.code === 'PLAY_TARGET');
    assert.throws(() => resolvePlayTarget(join(rootLevelBundleDir, 'bundle.json')), err => err?.code === 'PLAY_TARGET');
    assert.throws(() => normalizeRemoteBundleUrl('https://alice.github.io/my-talk/bundle.json'), err => err?.code === 'PLAY_TARGET');

    const remoteRoot = resolvePlayTarget('https://alice.github.io/my-talk');
    assert.equal(remoteRoot.kind, 'remote-bundle');
    assert.equal(remoteRoot.baseUrl, 'https://alice.github.io/my-talk/');
    assert.equal(remoteRoot.bundleUrl, 'https://alice.github.io/my-talk/slidevideo/bundle.json');

    const remoteIndex = normalizeRemoteBundleUrl('https://alice.github.io/my-talk/index.html?t=12');
    assert.equal(remoteIndex.baseUrl, 'https://alice.github.io/my-talk/');
    assert.equal(remoteIndex.bundleUrl, 'https://alice.github.io/my-talk/slidevideo/bundle.json');

    const remoteManifest = normalizeRemoteBundleUrl('https://alice.github.io/my-talk/slidevideo/bundle.json');
    assert.equal(remoteManifest.baseUrl, 'https://alice.github.io/my-talk/');
    assert.equal(remoteManifest.bundleUrl, 'https://alice.github.io/my-talk/slidevideo/bundle.json');

    assert.throws(() => resolvePlayTarget('github:org/repo'), err => err?.code === 'PLAY_TARGET');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('serveWebBundle serves the CLI player shell over a remote deployed web bundle and rejects non-bundle URLs', async () => {
  const remoteBundle = {
    version: 1,
    format: 'web',
    viewport: { width: 1280, height: 720 },
    duration_ms: 1500,
    scenes: [{ id: 's1', kind: 'html-deck', adapter: 'reveal', src: 'deck/index.html', slide: 'intro', start_ms: 0, end_ms: 1500 }],
    chapters: [{ id: 's1', index: 1, title: 'Remote Demo', kind: 'slide', start_ms: 0, end_ms: 1500, transcript: [], links: [], snippets: [] }],
    schedule: { version: 1, duration_ms: 1500, actions: [], media: [], annotations: [] },
    audio: [],
    captions: { cues: [] },
    overlays: [],
  };
  const upstream = createServer((req, res) => {
    if (req.url === '/demo/slidevideo/bundle.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(remoteBundle));
      return;
    }
    if (req.url === '/demo/deck/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body>Remote Reveal Deck</body></html>');
      return;
    }
    if (req.url === '/demo/deck/assets/plot%231.png') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end('PNG_PLOT_HASH_1');
      return;
    }
    if (req.url === '/demo/deck/assets/chart%3Fv2.svg') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end('<svg></svg>');
      return;
    }
    if (req.url === '/demo/slidevideo/media/truncated.mp4') {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': '1048576' });
      res.write(Buffer.alloc(1024));
      setTimeout(() => req.socket.destroy(), 10);
      return;
    }
    if (req.url === '/demo/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body>OLD STALE BUNDLED PLAYER</body></html>');
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const upPort = upstream.address().port;
  const target = resolvePlayTarget(`http://127.0.0.1:${upPort}/demo`);
  assert.equal(target.kind, 'remote-bundle');

  let localUrl = '';
  const servePromise = serveWebBundle(
    { kind: 'remote', baseUrl: target.baseUrl, bundleUrl: target.bundleUrl },
    0,
    '127.0.0.1',
    url => { localUrl = url; },
  );
  while (!localUrl) await new Promise(r => setTimeout(r, 10));

  try {
    const htmlRes = await fetch(localUrl);
    assert.equal(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.ok(htmlText.includes('<title>Remote Demo · SlideVideo</title>'));
    assert.doesNotMatch(htmlText, /OLD STALE BUNDLED PLAYER/);
    assert.match(htmlText, /id="slidevideo-root"/);
    assert.match(htmlText, /data-aspect="1280 \/ 720"/);

    const jsRes = await fetch(`${localUrl}player.js`);
    assert.equal(jsRes.status, 200);
    assert.match(await jsRes.text(), /mountPlayerShell/);

    const runtimeRes = await fetch(`${localUrl}runtime/annotation-paint.js`);
    assert.equal(runtimeRes.status, 200);

    const bundleRes = await fetch(`${localUrl}slidevideo/bundle.json`);
    assert.equal(bundleRes.status, 200);
    assert.equal((await bundleRes.json()).chapters[0].title, 'Remote Demo');

    const deckRes = await fetch(`${localUrl}deck/index.html`);
    assert.equal(deckRes.status, 200);
    assert.match(await deckRes.text(), /Remote Reveal Deck/);

    // Escaped delimiters (# / ?) in asset filenames must remain percent-encoded upstream
    const hashFileRes = await fetch(`${localUrl}deck/assets/plot%231.png`);
    assert.equal(hashFileRes.status, 200);
    assert.equal(hashFileRes.headers.get('content-type'), 'image/png');
    assert.equal(await hashFileRes.text(), 'PNG_PLOT_HASH_1');

    const queryFileRes = await fetch(`${localUrl}deck/assets/chart%3Fv2.svg`);
    assert.equal(queryFileRes.status, 200);
    assert.equal(await queryFileRes.text(), '<svg></svg>');

    // Encoded path traversal or encoded path separators on the wire must be rejected with 403
    const rawStatus = wirePath => new Promise((resolveStatus, rejectStatus) => {
      const localOrigin = new URL(localUrl);
      const req = httpGet(
        { hostname: localOrigin.hostname, port: Number(localOrigin.port), path: wirePath },
        res => {
          res.resume();
          resolveStatus(res.statusCode);
        },
      );
      req.on('error', rejectStatus);
    });
    assert.equal(await rawStatus('/deck/%2e%2e/secret'), 403);
    assert.equal(await rawStatus('/deck/assets%2fplot.png'), 403);

    // Mid-stream upstream socket drop must not crash the local play server; subsequent requests still succeed
    await fetch(`${localUrl}slidevideo/media/truncated.mp4`)
      .then(res => res.arrayBuffer())
      .catch(() => {});
    const afterDropRes = await fetch(`${localUrl}deck/index.html`);
    assert.equal(afterDropRes.status, 200);

    await assert.rejects(
      () => serveWebBundle(
        { kind: 'remote', baseUrl: `http://127.0.0.1:${upPort}/missing/`, bundleUrl: `http://127.0.0.1:${upPort}/missing/slidevideo/bundle.json` },
        0,
        '127.0.0.1',
        () => {},
      ),
      err => err?.code === 'PLAY_TARGET',
    );
  } finally {
    process.emit('SIGTERM', 'SIGTERM');
    await servePromise;
    await new Promise(r => upstream.close(r));
  }
});

test('resolveStoryboardTarget resolves directory or file paths for dev [path] and build [path]', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sv-story-target-'));
  try {
    const storyFile = join(dir, 'slidevideo.yaml');
    await writeFile(storyFile, 'version: 1\nscenes: []\n', 'utf8');
    assert.equal(resolveStoryboardTarget(dir), storyFile);
    assert.equal(resolveStoryboardTarget(storyFile), storyFile);

    const bundleOnlyDir = join(dir, 'bundle-only');
    await mkdir(join(bundleOnlyDir, 'slidevideo'), { recursive: true });
    await writeFile(join(bundleOnlyDir, 'slidevideo', 'bundle.json'), '{"version":1}\n', 'utf8');
    assert.throws(
      () => resolveStoryboardTarget(bundleOnlyDir),
      err => err?.code === 'STORYBOARD_REQUIRED' && /slidevideo play/.test(err.message),
    );

    const emptyDir = join(dir, 'empty');
    await mkdir(emptyDir, { recursive: true });
    assert.throws(() => resolveStoryboardTarget(emptyDir), err => err?.code === 'STORYBOARD_REQUIRED');
    assert.throws(() => resolveStoryboardTarget(join(dir, 'missing')), err => err?.code === 'STORYBOARD_REQUIRED');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
