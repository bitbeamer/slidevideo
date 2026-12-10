import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inspectWebApp, inspectWebAppFlow, validateWebApp } from '../../dist/adapters/webapp.js';
import { presentationAdapter } from '../../dist/adapters/registry.js';
import { initStoryboard } from '../../dist/init.js';
import { declaredFlowEnvVars, fingerprint, validateStoryboard } from '../../dist/storyboard.js';
import { resolveTiming } from '../../dist/timing.js';
import { flowIdsInStoryboard, needsSplicedAssembly, projectDeckSchedule, projectFlowSchedule } from '../../dist/standalone-media.js';

test('inspectWebApp loads flow beats, steps, notes, and storage_state and registers for .mjs/.js', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-webapp-'));
  try {
    const authFile = join(dir, 'auth.json');
    await writeFile(authFile, JSON.stringify({ cookies: [], origins: [] }), { encoding: 'utf8', mode: 0o600 });
    await chmod(authFile, 0o600);
    const helperFile = join(dir, 'helper.mjs');
    await writeFile(helperFile, 'export const loginPath = "/login";\n', 'utf8');
    const flowFile = join(dir, 'demo.flow.mjs');
    await writeFile(flowFile, `import { loginPath } from './helper.mjs';
export default {
  url: 'http://127.0.0.1:3000/',
  storage_state: './auth.json',
  beats: [
    {
      id: 'login',
      notes: 'Sign in with demo credentials.',
      duration_ms: 400,
      async run({ page, baseUrl }) { await page.goto(baseUrl + loginPath); },
      steps: [
        { id: 'fill', duration_ms: 500, async run({ page }) { await page.fill('#user', 'demo'); } },
        { id: 'submit', duration_ms: 600, async run({ page }) { await page.click('#submit'); } },
      ],
    },
    {
      id: 'dashboard',
      notes: 'Review the live dashboard.',
      async run({ page, baseUrl }) { await page.goto(baseUrl + '/dashboard'); },
    },
  ],
};\n`, 'utf8');

    const adapter = presentationAdapter(flowFile);
    assert.equal(adapter.id, 'webapp');

    const inspection = await inspectWebApp(flowFile);
    assert.equal(inspection.slides.length, 2);
    assert.ok(inspection.files.includes(flowFile));
    assert.ok(inspection.files.includes(helperFile));
    assert.ok(inspection.files.includes(authFile));
    assert.deepEqual(inspection.slides[0], {
      id: 'login',
      index: 1,
      clicks: 2,
      clicks_known: true,
      transition_duration_ms: 400,
      click_durations_ms: [500, 600],
      notes: 'Sign in with demo credentials.',
    });
    assert.equal(inspection.slides[1].id, 'dashboard');
    assert.equal(inspection.slides[1].clicks, 0);
    assert.ok(inspection.capabilities.includes('highlight:element'));
    assert.ok(inspection.capabilities.includes('highlight:text'));

    if (process.platform !== 'win32') {
      await chmod(authFile, 0o644);
      await assert.rejects(() => inspectWebApp(flowFile), /must not be group- or world-accessible/);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validateWebApp rejects unknown beats, out-of-range steps, shape targets, and deck play actions', async () => {
  const inspection = {
    slides: [{ id: 'login', index: 1, clicks: 1, clicks_known: true }],
    media_ids: [],
    files: ['/tmp/demo.flow.mjs'],
    capabilities: ['slide', 'reveal', 'highlight:element'],
  };
  const baseStory = {
    version: 1,
    deck: '/tmp/demo.flow.mjs',
    media: [],
    narration: [],
    scenes: [{ id: 's1', slide: 'login', actions: [{ id: 'r1', type: 'reveal', click: 1, duration_ms: 300 }] }],
    cues: [],
    annotations: [],
  };

  assert.doesNotThrow(() => validateWebApp(baseStory, inspection));

  assert.throws(
    () => validateWebApp({ ...baseStory, scenes: [{ id: 's1', slide: 'missing', actions: [] }] }, inspection),
    /unknown beat missing/i,
  );
  assert.throws(
    () => validateWebApp({ ...baseStory, scenes: [{ id: 's1', slide: 'login', actions: [{ id: 'r1', type: 'reveal', click: 2, duration_ms: 300 }] }] }, inspection),
    /unsupported step 2/i,
  );
  assert.throws(
    () => validateWebApp({
      ...baseStory,
      annotations: [{
        id: 'a1', scene: 's1', effect: 'highlight',
        target: { type: 'shape', id: 2 },
        appearance: { color: '#ff0', opacity: 0.5 },
        at: 0, duration_ms: 500,
      }],
    }, inspection),
    /PowerPoint shape target unsupported/i,
  );
  assert.throws(
    () => validateWebApp({
      ...baseStory,
      media: [{ id: 'clip', src: './clip.mp4' }],
      scenes: [{ id: 's1', slide: 'login', actions: [{ id: 'p1', type: 'play', media: 'clip', audio: 'muted', volume: 0 }] }],
    }, inspection),
    /do not support deck-embedded play actions/i,
  );

  const timedInspection = {
    ...inspection,
    slides: [
      { id: 'login', index: 1, clicks: 2, clicks_known: true, transition_duration_ms: 400, click_durations_ms: [500, 700] },
      { id: 'details', index: 2, clicks: 0, clicks_known: true, transition_duration_ms: 1000 },
    ],
  };
  assert.throws(
    () => validateWebApp({
      ...baseStory,
      scenes: [{ id: 's1', slide: 'login', actions: [{ id: 'r1', type: 'reveal', click: 1, duration_ms: 300 }] }],
    }, timedInspection),
    /shorter than step duration_ms \(500 ms\)/i,
  );
  assert.throws(
    () => validateWebApp({
      ...baseStory,
      scenes: [
        { id: 's1', slide: 'login', actions: [] },
        { id: 's2', slide: 'details', actions: [] },
      ],
    }, timedInspection, {
      schedule: {
        version: 1,
        duration_ms: 1000,
        actions: [
          { id: 's1:slide', scene: 's1', start_ms: 0, end_ms: 0, action: { id: 's1:slide', type: 'slide', target: 'login', duration_ms: 0 } },
          { id: 's2:slide', scene: 's2', start_ms: 500, end_ms: 800, action: { id: 's2:slide', type: 'slide', target: 'details', duration_ms: 300 } },
        ],
        annotations: [],
      },
    }),
    /shorter than beat details duration_ms \(1000 ms\)/i,
  );
});

test('initStoryboard scaffolds runnable YAML from a Playwright web app flow', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-webapp-init-'));
  try {
    const flowFile = join(dir, 'app.flow.mjs');
    await writeFile(flowFile, `export default {
  url: 'http://127.0.0.1:4000',
  beats: [
    {
      id: 'home',
      notes: 'Welcome to the app.',
      steps: [{ async run() {} }],
    },
  ],
};\n`, 'utf8');

    const result = await initStoryboard({ deck: flowFile });
    assert.equal(result.slides, 1);
    assert.equal(result.narrated_slides, 1);
    assert.equal(result.output, join(dir, 'slidevideo.yaml'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('mixed Slidev deck + multiple Playwright flows validates, resolves, and projects per source', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-mixed-flows-'));
  try {
    const storyFile = join(dir, 'slidevideo.yaml');
    const story = validateStoryboard({
      version: 1,
      deck: './slides.md',
      flows: [
        { id: 'flow-a', src: './a.flow.mjs' },
        { id: 'flow-b', src: './b.flow.mjs' },
      ],
      media: [],
      narration: [],
      scenes: [
        { id: 's-intro', slide: 'title', actions: [{ id: 'h-intro', type: 'hold', duration_ms: 1000 }] },
        { id: 's-demo-a', flow: 'flow-a', beat: 'login', actions: [{ id: 'r-a1', type: 'reveal', click: 1, duration_ms: 500 }, { id: 'h-a', type: 'hold', duration_ms: 1000 }] },
        { id: 's-mid', slide: 'recap', actions: [{ id: 'h-mid', type: 'hold', duration_ms: 800 }] },
        { id: 's-demo-b', flow: 'flow-b', beat: 'settings', actions: [{ id: 'h-b', type: 'hold', duration_ms: 1200 }] },
      ],
      cues: [],
      annotations: [
        {
          id: 'ann-flow-a',
          scene: 's-demo-a',
          effect: 'highlight',
          target: { type: 'element', selector: '#sign-in' },
          appearance: { color: '#ffff00', opacity: 0.4, padding: { x: 0, y: 0 } },
          at: 600,
          duration_ms: 500,
        },
      ],
    }, storyFile);

    assert.deepEqual(flowIdsInStoryboard(story), ['flow-a', 'flow-b']);

    const schedule = await resolveTiming(story, { version: 1, assets: [] });
    assert.equal(schedule.duration_ms, 4500);
    assert.equal(needsSplicedAssembly(schedule), true);
    assert.deepEqual(schedule.scenes?.map(s => s.kind), ['slide', 'flow', 'slide', 'flow']);

    const deckProj = projectDeckSchedule(story, schedule);
    assert.ok(deckProj);
    assert.equal(deckProj.schedule.duration_ms, 1800);
    assert.deepEqual(deckProj.windows.map(w => [w.id, w.full_start_ms, w.deck_start_ms]), [
      ['s-intro', 0, 0],
      ['s-mid', 2500, 1000],
    ]);

    const flowAProj = projectFlowSchedule(story, schedule, 'flow-a');
    assert.ok(flowAProj);
    assert.equal(flowAProj.storyboard.deck, join(dir, 'a.flow.mjs'));
    assert.equal(flowAProj.schedule.duration_ms, 1500);
    assert.equal(flowAProj.schedule.annotations.length, 1);
    assert.equal(flowAProj.schedule.annotations[0].start_ms, 600);

    const flowBProj = projectFlowSchedule(story, schedule, 'flow-b');
    assert.ok(flowBProj);
    assert.equal(flowBProj.storyboard.deck, join(dir, 'b.flow.mjs'));
    assert.equal(flowBProj.schedule.duration_ms, 1200);
    assert.equal(flowBProj.windows[0].full_start_ms, 3300);
    assert.equal(flowBProj.windows[0].deck_start_ms, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('resolveTiming reserves transition duration for non-initial flow and webapp beats', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-webapp-transitions-'));
  try {
    const storyFile = join(dir, 'slidevideo.yaml');
    const story = validateStoryboard({
      version: 1,
      flows: [{ id: 'app', src: './app.flow.mjs' }],
      media: [],
      narration: [],
      scenes: [
        { id: 's-1', flow: 'app', beat: 'login', actions: [{ id: 'h-1', type: 'hold', duration_ms: 1000 }] },
        { id: 's-2', flow: 'app', beat: 'details', actions: [{ id: 'h-2', type: 'hold', duration_ms: 1000 }] },
      ],
      cues: [],
      annotations: [],
    }, storyFile);

    const schedule = await resolveTiming(story, { version: 1, assets: [] }, undefined, {
      flowTransitions: new Map([['app', new Map([['login', 800], ['details', 1200]])]]),
    });

    const s1Slide = schedule.actions.find(a => a.id === 's-1:slide');
    const s2Slide = schedule.actions.find(a => a.id === 's-2:slide');
    const h2 = schedule.actions.find(a => a.id === 'h-2');
    assert.ok(s1Slide && s2Slide && h2);
    assert.equal(s1Slide.start_ms, 0);
    assert.equal(s1Slide.end_ms, 0);
    assert.equal(s2Slide.start_ms, 1000);
    assert.equal(s2Slide.end_ms, 2200);
    assert.equal(h2.start_ms, 2200);
    assert.equal(h2.end_ms, 3200);
    assert.equal(schedule.duration_ms, 3200);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('declarative YAML flows validate, compile, inspect, and resolve without a .flow.mjs file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slidevideo-webapp-yaml-flow-'));
  try {
    const storyFile = join(dir, 'slidevideo.yaml');
    const story = validateStoryboard({
      version: 1,
      flows: [
        {
          id: 'maps',
          url: 'https://www.google.com/maps?hl=de',
          locale: 'de-DE',
          cursor: { color: '#785cbe' },
          setup: [
            { op: 'click', selector: 'button[aria-label="Alle ablehnen"]', optional: true, timeout_ms: 5000 },
            { op: 'wait_for', selector: 'input[name="q"]' },
          ],
          beats: [
            {
              id: 'search',
              notes: 'Search destination',
              steps: [
                {
                  id: 'search-ssg',
                  duration_ms: 2000,
                  ops: [
                    { op: 'click', selector: 'input[name="q"]' },
                    { op: 'fill', selector: 'input[name="q"]', value: 'SSG Schenefeld' },
                    { op: 'press', key: 'Enter' },
                    { op: 'wait_for', selector: 'button[aria-label*="Route"]' },
                  ],
                },
              ],
            },
            {
              id: 'route',
              duration_ms: 1200,
              ops: [
                { op: 'click', selector: 'button[aria-label*="Route"]' },
                { op: 'wait_for', selector: '#directions-searchbox-0 input' },
              ],
              steps: [
                {
                  id: 'enter-origin',
                  duration_ms: 1500,
                  ops: [
                    { op: 'fill', selector: '#directions-searchbox-0 input', env: 'START_ADDR' },
                    { op: 'press', key: 'Enter' },
                  ],
                },
              ],
            },
          ],
        },
      ],
      media: [],
      narration: [],
      scenes: [
        { id: 's-search', flow: 'maps', beat: 'search', actions: [{ id: 'r-1', type: 'reveal', click: 1, duration_ms: 2000 }, { id: 'h-1', type: 'hold', duration_ms: 500 }] },
        { id: 's-route', flow: 'maps', beat: 'route', actions: [{ id: 'r-2', type: 'reveal', click: 1, duration_ms: 1500 }, { id: 'h-2', type: 'hold', duration_ms: 500 }] },
      ],
      cues: [],
      annotations: [
        {
          id: 'hl-route-btn',
          scene: 's-search',
          effect: 'highlight',
          target: { type: 'role', role: 'button', name: 'Route' },
          appearance: { color: '#ffff00', opacity: 0.4, padding: { x: 0, y: 0 } },
          at: 2100,
          duration_ms: 300,
        },
      ],
    }, storyFile);

    const decl = story.flows[0];
    const inspection = await inspectWebAppFlow(decl);
    assert.equal(inspection.slides.length, 2);
    assert.deepEqual(inspection.slides[0], {
      id: 'search',
      index: 1,
      clicks: 1,
      clicks_known: true,
      click_durations_ms: [2000],
      notes: 'Search destination',
    });
    assert.equal(inspection.slides[1].transition_duration_ms, 1200);
    assert.deepEqual(inspection.slides[1].click_durations_ms, [1500]);

    const schedule = await resolveTiming(story, { version: 1, assets: [] }, undefined, {
      flowTransitions: new Map([['maps', new Map([['route', 1200]])]]),
    });
    const proj = projectFlowSchedule(story, schedule, 'maps');
    assert.ok(proj);
    assert.equal(proj.storyboard.deck, undefined);
    assert.doesNotThrow(() => validateWebApp(proj.storyboard, inspection, { schedule: proj.schedule }));
    assert.equal(schedule.duration_ms, 5700);

    await assert.rejects(
      () => inspectWebAppFlow({
        id: 'bad',
        url: 'https://example.com',
        beats: [{ id: 'b1', ops: [{ op: 'fill', selector: '#x' }] }],
      }),
      /requires exactly one of value or env/i,
    );
    await assert.rejects(
      () => inspectWebAppFlow({
        id: 'bad-url',
        url: 'file:///etc/passwd',
        beats: [{ id: 'b1' }],
      }),
      /http:\/\/ or https:\/\//i,
    );
    const appDir = join(dir, 'app');
    const appSrc = join(appDir, 'src');
    await mkdir(appSrc, { recursive: true });
    await writeFile(join(appDir, 'index.html'), '<h1>Hello</h1>\n');
    await writeFile(join(appSrc, 'main.js'), 'console.log("hi");\n');
    if (process.platform !== 'win32') await symlink(appDir, join(appSrc, 'loop'));
    const withServer = await inspectWebAppFlow({
      id: 'local-app',
      url: 'http://127.0.0.1:3000',
      server: {
        command: 'npm run dev',
        cwd: appDir,
        ready_url: 'http://127.0.0.1:3000/health',
        timeout_ms: 15000,
        inputs: ['index.html', 'src'],
      },
      beats: [{ id: 'home' }],
    });
    assert.equal(withServer.slides.length, 1);
    assert.deepEqual(withServer.files, [join(appDir, 'index.html'), join(appSrc, 'main.js')]);
    await assert.rejects(
      () => inspectWebAppFlow({
        id: 'missing-server-input',
        url: 'http://127.0.0.1:3000',
        server: { command: 'npm run dev', cwd: appDir, inputs: ['does-not-exist.html'] },
        beats: [{ id: 'home' }],
      }),
      /Cannot read managed server input/i,
    );
    await assert.rejects(
      () => inspectWebAppFlow({
        id: 'bad-server',
        url: 'http://127.0.0.1:3000',
        server: { command: 'npm run dev', ready_url: 'file:///tmp/bad' },
        beats: [{ id: 'home' }],
      }),
      /http:\/\/ or https:\/\//i,
    );

    const { createServer } = await import('node:http');
    const { WebAppAdapter } = await import('../../dist/adapters/webapp.js');
    const blocker = createServer((_req, res) => { res.writeHead(200); res.end('occupied'); });
    await new Promise(resolveListen => blocker.listen(0, '127.0.0.1', resolveListen));
    try {
      const port = blocker.address().port;
      const adapter = new WebAppAdapter({
        id: 'occupied-app',
        url: `http://127.0.0.1:${port}`,
        server: { command: 'node -e "setTimeout(()=>{}, 5000)"', ready_url: `http://127.0.0.1:${port}` },
        beats: [{ id: 'home' }],
      });
      await assert.rejects(
        () => adapter.inspectTargets('', { width: 1280, height: 720 }),
        /already responding before starting/i,
      );
      await adapter.cleanup();
    } finally {
      await new Promise(resolveClose => blocker.close(resolveClose));
    }

    const envStoryFile = join(dir, 'env-flow.yaml');
    await writeFile(envStoryFile, 'version: 1\n');
    const envStory = validateStoryboard({
      version: 1,
      flows: [{
        id: 'login',
        url: 'https://example.com',
        setup: [{ op: 'fill', selector: '#email', env: 'DEMO_EMAIL' }],
        beats: [{ id: 'home', steps: [{ ops: [{ op: 'type', selector: '#addr', env: 'START_ADDR' }] }] }],
      }],
      media: [],
      narration: [],
      scenes: [{ id: 's-1', flow: 'login', beat: 'home', actions: [{ id: 'h-1', type: 'hold', duration_ms: 1000 }] }],
      cues: [],
      annotations: [],
    }, envStoryFile);
    const envVars = declaredFlowEnvVars(envStory);
    assert.deepEqual(envVars, ['DEMO_EMAIL', 'START_ADDR']);
    const fp1 = await fingerprint(envStoryFile, [], envVars, { DEMO_EMAIL: 'a@example.com', START_ADDR: 'Berlin' });
    const fp2 = await fingerprint(envStoryFile, [], envVars, { DEMO_EMAIL: 'a@example.com', START_ADDR: 'Munich' });
    assert.notEqual(fp1.input_hash, fp2.input_hash);
    assert.deepEqual(Object.keys(fp1.inputs), [envStoryFile]);
    assert.ok(!JSON.stringify(fp1).includes('Berlin'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
