import { siteHeader, siteFooter } from '../../website/layout.mjs';
import {
  SCENARIOS,
  USE_CASES,
  renderScenarioCanvasHtml,
  renderScenarioSpokenHtml,
  renderScenarioVariantsHtml,
  renderUseCaseCardsHtml,
} from '../../website/content-data.js';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import path from 'node:path';

const { values } = parseArgs({ options: {
  release: { type: 'boolean' }, version: { type: 'string' },
  'cli-source': { type: 'string' },
} });
const root = fileURLToPath(new URL('../../', import.meta.url));
const source = path.join(root, 'website');
const output = path.join(root, 'dist/website');
const config = JSON.parse(await readFile(path.join(source, 'site.json'), 'utf8'));
const canonical = new URL(config.canonicalUrl);
if (canonical.protocol !== 'https:' || canonical.pathname !== '/' || canonical.search || canonical.hash || canonical.username || canonical.password) {
  throw new Error('canonicalUrl must be an HTTPS origin.');
}

const notes = await readFile(path.join(root, 'CHANGELOG.md'), 'utf8');
const headings = [...notes.matchAll(/^## (Unreleased|\d+\.\d+\.\d+(?:-alpha\.\d+)?)(?:, (\d{4}-\d{2}-\d{2}))?$/gm)];
const version = values.version ?? headings.find(heading => heading[1] !== 'Unreleased')?.[1];
const current = headings.findIndex(heading => heading[1] === version);
if (current < 0 || version === 'Unreleased') throw new Error(`CHANGELOG.md has no release entry for ${version ?? 'the release'}.`);
const changelogStart = values.version === undefined ? 0 : current;
const cliSource = values['cli-source'] ? path.resolve(values['cli-source']) : undefined;
const cliRef = `v${version}`;
const readCliFile = file => cliSource
  ? readFile(path.join(cliSource, file))
  : execFileSync('git', ['show', `${cliRef}:${file}`], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
const cliManifest = JSON.parse(await readCliFile('package.json'));
if (cliManifest.version !== version) throw new Error(`CLI source version ${cliManifest.version} does not match ${version}.`);
const alpha = version.includes('-alpha.');
const tag = values.version !== undefined ? version : (alpha ? 'alpha' : 'latest');
const includeDemo = !values.release || config.demoApprovedForPublication === true;
const buildDate = execFileSync('git', ['log', '-1', '--format=%cs'], { cwd: root, encoding: 'utf8' }).trim();
const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const inline = value => value.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\((?:mailto:|tel:|https:\/\/|\/(?!\/)|#)[^\s)]+\))/g).map((part, index) => {
  if (index % 2 === 0) return escape(part);
  if (part.startsWith('`')) return `<code>${escape(part.slice(1, -1))}</code>`;
  if (part.startsWith('**')) return `<strong>${escape(part.slice(2, -2))}</strong>`;
  const [, label, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
  return `<a href="${escape(href)}">${escape(label)}</a>`;
}).join('');
const renderBlocks = (body, linkHeadings = false) => body
  .split(/(^```\w*\r?\n[\s\S]*?^```[ \t]*\r?$)/gm)
  .flatMap((part, index) => index % 2 ? [part] : part.trim().split(/\r?\n\s*\r?\n/))
  .filter(Boolean)
  .map(block => {
    const fence = /^```(\w*)\r?\n([\s\S]*?)\r?\n```\s*$/.exec(block);
    if (fence) {
      const [, language, code] = fence;
      const label = language === 'yaml' ? 'Copy storyboard' : code.includes('\n') ? 'Copy commands' : 'Copy command';
      return `<pre class="command" data-copy-label="${label}"><code>${escape(code)}</code></pre>`;
    }
    const heading = /^(#{1,3}) (.+)$/.exec(block);
    if (heading) {
      const level = heading[1].length;
      const title = heading[2];
      const id = linkHeadings && level > 1 ? ` id="${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}"` : '';
      return `<h${level}${id}>${inline(title)}</h${level}>`;
    }
    const lines = block.split(/\r?\n/);
    if (lines.every(line => line.startsWith('- '))) return `<ul>${lines.map(line => `<li>${inline(line.slice(2))}</li>`).join('')}</ul>`;
    return `<p>${inline(lines.join(' '))}</p>`;
  }).join('\n');
const releaseVideosPath = path.join(source, 'release-videos.json');
const releaseVideos = existsSync(releaseVideosPath)
  ? JSON.parse(await readFile(releaseVideosPath, 'utf8')).videos ?? {}
  : {};
const renderReleaseVideoHtml = (entryVersion, entry) => {
  if (!entry || typeof entry.mp4 !== 'string') return '';
  const mp4 = escape(entry.mp4);
  const posterAttr = typeof entry.poster === 'string' ? ` poster="${escape(entry.poster)}"` : '';
  const track = typeof entry.vtt === 'string'
    ? `\n    <track kind="captions" src="${escape(entry.vtt)}" srclang="en" label="English" default>`
    : '';
  const vttLink = typeof entry.vtt === 'string'
    ? ` · <a href="${escape(entry.vtt)}">VTT captions</a>`
    : '';
  return `<figure class="changelog-video">
  <video controls playsinline preload="metadata" width="1920" height="1080"${posterAttr} aria-label="Play the SlideVideo ${escape(entryVersion)} release overview video">
    <source src="${mp4}" type="video/mp4">${track}
  </video>
  <figcaption>1-minute release overview for SlideVideo ${escape(entryVersion)} (<a href="${mp4}">MP4</a>${vttLink})</figcaption>
</figure>\n`;
};
const changelog = headings.slice(changelogStart).map((heading, index) => {
  const [, entryVersion, date] = heading;
  const body = notes.slice(heading.index + heading[0].length, headings[changelogStart + index + 1]?.index).trim();
  if (!body) {
    if (entryVersion === 'Unreleased') return '';
    throw new Error(`CHANGELOG.md entry ${entryVersion} is empty.`);
  }
  const videoHtml = renderReleaseVideoHtml(entryVersion, releaseVideos[entryVersion]);
  return `<section id="version-${entryVersion}"><h2>${entryVersion}${date ? ` <time datetime="${date}">${date}</time>` : ''}</h2>\n${videoHtml}${renderBlocks(body)}</section>`;
}).join('\n');
const hasCliFile = async file => {
  try { await readCliFile(file); return true; } catch { return false; }
};
const starter = await hasCliFile('website/starter/slidevideo.yaml') ? 'website/starter' : 'examples/test1';
const storyboard = (await readCliFile(`${starter}/slidevideo.yaml`)).toString('utf8').trimEnd();
const starterSlides = (await readCliFile(`${starter}/slides.md`)).toString('utf8').trimEnd();
const storyboardRef = (await readCliFile('skills/slidevideo/references/storyboard.md')).toString('utf8').trimEnd();
const decksRef = await hasCliFile('skills/slidevideo/references/decks.md')
  ? (await readCliFile('skills/slidevideo/references/decks.md')).toString('utf8').trimEnd()
  : undefined;
const productionRef = (await readCliFile('skills/slidevideo/references/production.md')).toString('utf8').trimEnd();
const includeDecks = decksRef !== undefined;
const replacements = {
  canonicalUrl: canonical.origin,
  version,
  buildDate,
  installCommand: `npm install --global @slidevideo/cli@${tag}`,
  recordCommand: 'slidevideo build --storyboard slidevideo.yaml --run runs/hello-001',
  storyboard,
};
const layout = {
  header: siteHeader(''),
  footer: siteFooter(''),
};

const fillTemplate = (template, fields) => template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
  if (!Object.hasOwn(fields, key)) throw new Error(`Unknown template value: ${key}`);
  return fields[key];
});
const stripOptional = text => text
  .replace(/<!-- demo:start -->([\s\S]*?)<!-- demo:end -->/g, (_, content) => includeDemo ? content : '')
  .replace(/<!-- decks:start -->([\s\S]*?)<!-- decks:end -->/g, (_, content) => includeDecks ? content : '');
const renderPage = (template, fields, html) => fillTemplate(
  stripOptional(template),
  { ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, escape(value)])), ...html },
);
const legalDocuments = {
  'impressum.html': {
    file: 'IMPRESSUM.md',
    description: 'Provider contact details and statutory German DDG, MStV, and VSBG disclosures for SlideVideo.',
  },
  'privacy.html': {
    file: 'website/privacy.md',
    description: 'GDPR privacy notice covering AWS CloudFront hosting, CLI update checks, and email enquiries.',
  },
};

const initialScenario = SCENARIOS.recipe;
const initialVariant = initialScenario.variants[0];
const preRenderedIndexHtml = {
  initialStudioVariants: renderScenarioVariantsHtml(initialScenario, 0),
  initialStudioYaml: initialVariant.yaml,
  initialStudioCanvas: renderScenarioCanvasHtml(initialScenario, initialVariant),
  initialStudioSpoken: renderScenarioSpokenHtml(initialVariant),
  useCaseCards: renderUseCaseCardsHtml('all'),
};

await rm(output, { recursive: true, force: true });
await mkdir(path.join(output, 'assets/fonts'), { recursive: true });
await mkdir(path.join(output, 'references'), { recursive: true });
const guide = fillTemplate(await readFile(path.join(source, 'guide.md'), 'utf8'), replacements);
const installMd = fillTemplate(await readFile(path.join(source, 'install.md'), 'utf8'), replacements);
const changelogMd = '# SlideVideo changelog\n\n' + notes.slice(headings[changelogStart].index).trimEnd().replace(/^## Unreleased\s*(?=## )/, '') + '\n';
const indexMd = `# SlideVideo: Turn your content into narrated videos.

Bring PowerPoint (\`.pptx\`), Slidev Markdown (\`slides.md\`), Mermaid and Excalidraw diagrams, live Playwright web apps (\`flows[]\` / \`.flow.mjs\`), or screen clips—and write what to say in plain YAML (or let your coding agent write it). SlideVideo generates the voiceover, syncs highlights, clicks, and camera pans to exact spoken words, and renders up to 4K MP4 or interactive web bundles locally on Windows, macOS, and Linux.

Pipeline: \`.pptx\` / Slidev / diagrams / web apps + \`slidevideo.yaml\` -> AI voiceover + word-locked cues -> \`final.mp4\` + captions.

## Key features

- **Edit a line, not a timeline:** Change a sentence, slide, diagram, or UI step and rebuild in seconds with cached speech in \`.slidevideo/speech\`—no re-recording.
- **Narration synced to content:** Step reveals, marker highlights, spotlights, and vector-sharp camera pans lock automatically to exact spoken words.
- **Agent ready:** Ships with \`SKILL.md\`, \`llms.txt\`, JSON Schema, and \`slidevideo validate\` so Claude Code, Codex, and Cursor produce frame-accurate MP4s (up to 4K) or web bundles on the first pass.
- **Runs local only:** Zero cloud uploads and no account wall. Internal \`.pptx\` decks and \`localhost\` or VPN web apps never leave your machine, and \`DO_NOT_TRACK=1\` is honored.

## Quickstart

\`\`\`sh
${replacements.installCommand}
slidevideo setup
slidevideo validate --storyboard slidevideo.yaml
slidevideo play --storyboard slidevideo.yaml
${replacements.recordCommand}
\`\`\`

### Agent-guided installation

If you are a coding agent helping a user install SlideVideo, follow [${canonical.origin}/install.md](${canonical.origin}/install.md): before each mutating step, ask directly in your own voice (*"Next step in the installation/setup is ..., do you approve?"*) without mentioning a checklist, and wait for confirmation before running the command.

## Platform and speech support

- **Slidev Markdown (\`slides.md\`):** Renders Markdown decks and oversized SVG/Mermaid/Excalidraw diagrams locally via Chromium on Windows, macOS, and Linux, plus \`slidevideo export\` for interactive Slidev narration.
- **PowerPoint (\`.pptx\`):** Plays native presentations through installed desktop PowerPoint on Windows.
- **Live web app flows (\`flows[]\` / \`.flow.mjs\`):** Drives real \`localhost\` or staging web apps in Chromium via Playwright with cursor glides, click ripples, and live DOM annotations.
- **Notes + AI coding agent:** Ask Claude Code, Codex, or Cursor to ${includeDecks ? 'run `slidevideo skill decks` to ' : ''}write a widescreen Slidev \`slides.md\` deck from notes, screenshots, or photos, then run \`slidevideo skill\` and \`slidevideo validate\` to produce \`slidevideo.yaml\`.
- **Generated speech:** Free Edge TTS with zero API key or account wall, or bring your own ElevenLabs API key and voice ID. Unchanged narration segments are automatically cached in \`.slidevideo/speech\` beside the storyboard and reused across runs (override with \`--cache-dir\` or disable with \`--no-cache\`).
- **Visual timing:** Bind step reveals, silent video clips, image overlays, vector-sharp \`type: camera\` moves, and \`annotations\` (\`highlight\`, \`underline\`, \`spotlight\`, \`laser\`, \`stamp\`, \`arrow\`) to exact spoken words.

## 15 everyday workflows

${USE_CASES.map(item => `- **${item.title}** (${item.badge}): ${item.body} Input: ${item.have}. Output: ${item.get}.`).join('\n')}

## Open source (Apache-2.0)

SlideVideo is free and open source under the Apache License 2.0 (\`Apache-2.0\`)—no watermarks, no license keys, no seat limits, and no account wall. Every feature, including up to 4K MP4 and interactive web exports, PowerPoint, Slidev, Marp, Reveal.js, diagrams, Playwright flows, GitHub Action, Edge TTS, and bring-your-own ElevenLabs, is available for personal, team, commercial, and CI/CD use.

See the [user manual](${canonical.origin}/guide.md) for setup instructions.
`;
const examplesMd = `# SlideVideo examples

## Featured rendered videos

- **SlideVideo product overview (2:48, 1920x1080 H.264 MP4):** Walks through why live microphones block subject experts, how cached speech speeds up single-line YAML edits, a live Excalidraw architecture walkthrough, phrase-locked reveals and visual effects, AI agent authoring with \`slidevideo skill\`, and Edge TTS versus ElevenLabs voices.
  - Video URL: ${canonical.origin}/media/slidevideo-overview.mp4
  - Poster URL: ${canonical.origin}/media/slidevideo-overview-poster.jpg
  - English WebVTT captions: ${canonical.origin}/media/slidevideo-overview.vtt
- **SlideVideo hands-on walkthrough (3:19, 1920x1080 H.264 MP4):** Follows a real coding-agent session installing SlideVideo via \`llms.txt\`, generating an illustrated video, iterating with cached speech, localizing to British English in a single prompt, and committing the plain-text deck to Git.
  - Video URL: ${canonical.origin}/media/slidevideo-hands-on.mp4
  - Poster URL: ${canonical.origin}/media/slidevideo-hands-on-poster.jpg
  - English WebVTT captions: ${canonical.origin}/media/slidevideo-hands-on.vtt
- **Mau-Mau card game rules — English (2:39, 1920x1080 H.264 MP4):** Illustrated Mau-Mau rules guide for ages 4+, localized from the German deck in one prompt with a British English ElevenLabs narrator.
  - Video URL: ${canonical.origin}/media/mau-mau-rules-en.mp4
  - Poster URL: ${canonical.origin}/media/mau-mau-rules-en-poster.jpg
  - English WebVTT captions: ${canonical.origin}/media/mau-mau-rules-en.vtt
- **Mau-Mau Spielregeln — German (3:17, 1920x1080 H.264 MP4):** Original German Mau-Mau rules deck authored and iterated in the hands-on session with custom playing cards, generated illustrations, and German ElevenLabs narration.
  - Video URL: ${canonical.origin}/media/mau-mau-rules-de.mp4
  - Poster URL: ${canonical.origin}/media/mau-mau-rules-de-poster.jpg
  - German WebVTT captions: ${canonical.origin}/media/mau-mau-rules-de.vtt
- **The Inclined Plane: Forces, Angles & Friction (6:10, 1920x1080 H.264 MP4):** Physics coaching explainer for young adults and adult learners breaking down 30-degree force decomposition, similar-triangle geometry, static versus kinetic friction, and ramp kinematics using a custom Observatory Blueprint Slidev theme and British English ElevenLabs narration.
  - Video URL: ${canonical.origin}/media/inclined-plane-physics.mp4
  - Poster URL: ${canonical.origin}/media/inclined-plane-physics-poster.jpg
  - English WebVTT captions: ${canonical.origin}/media/inclined-plane-physics.vtt
- **Uno rules and table setup guide (3:55, 1920x1080 H.264 MP4):** Walks through the 108-card Uno deck, initial deal, turn order, action cards, Draw-card stacking, Wild Draw Four challenges, calling Uno, and scoring using a custom 16:9 Slidev theme and ElevenLabs voiceover.
  - Video URL: ${canonical.origin}/media/uno-rules.mp4
  - Poster URL: ${canonical.origin}/media/uno-rules-poster.jpg
  - English WebVTT captions: ${canonical.origin}/media/uno-rules.vtt

## Production blueprints

Test live phrase cues and one-word edits in the [interactive storyboard](${canonical.origin}/#live-studio), or browse [all 15 everyday workflows on the landing page](${canonical.origin}/#use-cases).

- **Three-minute meeting pre-read (PowerPoint \`.pptx\`):** Drives an existing Windows desktop \`.pptx\` deck through native click reveals, shape-targeted marker highlights, and steady narration before a review call. Interactive preview: ${canonical.origin}/?scenario=decision#live-studio
- **Software tutorial from a silent clip (Slidev + local MP4):** Pairs a silent browser capture with written steps and rectangular highlights timed to exact spoken button and token names. Interactive preview: ${canonical.origin}/?scenario=translate#live-studio
- **Multilingual QR assembly walkthrough (Slidev + AI translation):** Converts part photos and safety callouts into 60-second step cards where an AI coding agent translates slide copy and spoken voiceover together. All workflows: ${canonical.origin}/#use-cases
`;

const pageContent = { ...layout, changelog, guideContent: renderBlocks(guide, true), ...preRenderedIndexHtml };
await writeFile(path.join(output, 'index.md'), indexMd);
await writeFile(path.join(output, 'install.md'), installMd);
await writeFile(path.join(output, 'examples.md'), examplesMd);
await writeFile(path.join(output, 'guide.md'), guide);
await writeFile(path.join(output, 'changelog.md'), changelogMd);
await writeFile(path.join(output, 'references/storyboard.md'), storyboardRef + '\n');
if (decksRef) await writeFile(path.join(output, 'references/decks.md'), decksRef + '\n');
await writeFile(path.join(output, 'references/production.md'), productionRef + '\n');
for (const name of ['index.html', 'examples.html', 'guide.html', 'changelog.html', '404.html']) {
  const template = await readFile(path.join(source, name), 'utf8');
  await writeFile(path.join(output, name), renderPage(template, replacements, pageContent));
}
const legalTemplate = await readFile(path.join(source, 'legal.html'), 'utf8');
const renderedLegalMarkdown = {};
for (const [legalPath, { file, description }] of Object.entries(legalDocuments)) {
  const document = await readFile(path.join(root, file), 'utf8');
  const match = /^# ([^\r\n]+)\r?\n\s*([\s\S]+)$/.exec(document.trim());
  if (!match) throw new Error(`${file} needs a title and body.`);
  const [, legalTitle, body] = match;
  const markdownPath = legalPath.replace(/\.html$/, '.md');
  renderedLegalMarkdown[markdownPath] = document.trimEnd();
  await writeFile(path.join(output, markdownPath), document);
  await writeFile(path.join(output, legalPath), renderPage(legalTemplate,
    { canonicalUrl: canonical.origin, legalTitle, legalDescription: description, legalPath, markdownPath }, { ...layout, legalContent: renderBlocks(body) }));
}
await mkdir(path.join(output, 'examples'));
await writeFile(path.join(output, 'examples/slidevideo.yaml'), storyboard + '\n');
await writeFile(path.join(output, 'examples/slides.md'), starterSlides + '\n');
await mkdir(path.join(output, 'schemas'));
const schemaFiles = cliSource
  ? await readdir(path.join(cliSource, 'schemas'))
  : execFileSync('git', ['ls-tree', '--name-only', `${cliRef}:schemas`], { cwd: root, encoding: 'utf8' }).trim().split('\n');
for (const name of schemaFiles.filter(name => /^storyboard\.[^/]+\.json$/.test(name))) {
  await writeFile(path.join(output, 'schemas', name), await readCliFile(`schemas/${name}`));
}
const llmsTemplate = await readFile(path.join(source, 'llms.txt'), 'utf8');
await writeFile(path.join(output, 'llms.txt'), fillTemplate(stripOptional(llmsTemplate), replacements));
const llmsFull = [
  indexMd.trimEnd(),
  installMd.trimEnd(),
  guide.trimEnd(),
  `# Starter storyboard (\`examples/slidevideo.yaml\`)\n\n\`\`\`yaml\n${storyboard}\n\`\`\``,
  `# Starter Slidev deck (\`examples/slides.md\`)\n\n\`\`\`md\n${starterSlides}\n\`\`\``,
  storyboardRef,
  ...(decksRef ? [decksRef] : []),
  productionRef,
  examplesMd.trimEnd(),
  changelogMd.trimEnd(),
].join('\n\n---\n\n') + '\n';
await writeFile(path.join(output, 'llms-full.txt'), llmsFull);

for (const name of [
  'styles.css', 'fonts.css', 'site.js', 'content-data.js', 'assets/favicon.svg', 'assets/social.png',
]) {
  await cp(path.join(source, name), path.join(output, name));
}
for (const font of await readdir(path.join(source, 'assets/fonts'))) {
  await cp(path.join(source, 'assets/fonts', font), path.join(output, 'assets/fonts', font));
}
if (existsSync(path.join(source, 'assets/audio'))) {
  await mkdir(path.join(output, 'assets/audio'), { recursive: true });
  for (const clip of await readdir(path.join(source, 'assets/audio'))) {
    await cp(path.join(source, 'assets/audio', clip), path.join(output, 'assets/audio', clip));
  }
}
if (!values.release && existsSync(path.join(source, 'media'))) {
  await cp(path.join(source, 'media'), path.join(output, 'media'), { recursive: true });
}
await writeFile(path.join(output, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${canonical.origin}/sitemap.xml\n`);
const pages = ['', 'examples.html', 'guide.html', 'changelog.html', ...Object.keys(legalDocuments)]
  .map(page => `<url><loc>${canonical.origin}/${page}</loc><lastmod>${buildDate}</lastmod></url>`);
await writeFile(path.join(output, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.join('')}</urlset>\n`);

const referencedMedia = new Set();
for (const entry of await readdir(output)) {
  if (!entry.endsWith('.html')) continue;
  const htmlText = await readFile(path.join(output, entry), 'utf8');
  for (const match of htmlText.matchAll(/(?:src|poster|href)="(\/media\/[^"?#]+)"/g)) {
    referencedMedia.add(match[1]);
  }
}
const media = [...referencedMedia].sort();
await writeFile(path.join(output, 'release.json'), JSON.stringify({ version, tag, demo: includeDemo, media }) + '\n');
console.log(`Built static website for ${version} at ${output}`);
