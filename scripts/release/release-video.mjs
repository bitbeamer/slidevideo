import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { stringify } from 'yaml';

export const DEFAULT_ELEVENLABS_VOICE = 'TkBXFhNSp04NiWhhR7jP';
export const DEFAULT_OPENAI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_OPENAI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DEFAULT_THEME_DIR = resolve(REPO_ROOT, 'examples/slidev-theme-slidevideo');

export function extractChangelogEntry(changelogText, version) {
  const headings = [
    ...changelogText.matchAll(/^## (Unreleased|\d+\.\d+\.\d+(?:-alpha\.\d+)?)(?:, (\d{4}-\d{2}-\d{2}))?$/gm),
  ];
  const index = headings.findIndex((match) => match[1] === version);
  if (index < 0) {
    throw new Error(`CHANGELOG.md has no release entry for ${version}.`);
  }
  const heading = headings[index];
  const start = heading.index + heading[0].length;
  const end = headings[index + 1]?.index ?? changelogText.length;
  const body = changelogText.slice(start, end).trim();
  if (!body) {
    throw new Error(`CHANGELOG.md entry for ${version} is empty.`);
  }
  return {
    version,
    date: heading[2],
    body,
  };
}

function cleanText(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  return value.replace(/\s+/g, ' ').trim() || fallback;
}

function cleanCode(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.replace(/^```[a-zA-Z0-9_-]*\r?\n/, '').replace(/\r?\n```\s*$/, '').trim();
  return trimmed || fallback;
}

function escapeAttr(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function escapeYamlScalar(value) {
  return JSON.stringify(String(value));
}

export function normalizeReleaseScript(raw, version) {
  const highlightsInput = Array.isArray(raw?.highlights) ? raw.highlights : [];
  const highlights = highlightsInput
    .map((item, idx) => {
      const bullets = Array.isArray(item?.bullets)
        ? item.bullets.map((b) => cleanText(b)).filter(Boolean).slice(0, 3)
        : [];
      const summary = cleanText(item?.summary ?? item?.subtitle, '');
      const exampleLang = cleanText(item?.example_lang, 'sh').replace(/[^a-zA-Z0-9_-]/g, '') || 'sh';
      return {
        badge: cleanText(item?.badge ?? item?.kicker, `Highlight ${idx + 1}`),
        title: cleanText(item?.title, `Update ${idx + 1}`),
        summary,
        bullets: bullets.length > 0 ? bullets : summary ? [summary] : [`Included in SlideVideo ${version}`],
        example_title: cleanText(item?.example_title, exampleLang === 'yaml' ? 'slidevideo.yaml' : 'terminal'),
        example_badge: cleanText(item?.example_badge, exampleLang.toUpperCase()),
        example_lang: exampleLang,
        example_code: cleanCode(
          item?.example_code,
          `$ npm install --global @slidevideo/cli@${version}\n$ slidevideo build --storyboard slidevideo.yaml`,
        ),
        narration: cleanText(item?.narration, ''),
      };
    })
    .filter((item) => item.narration.length > 0)
    .slice(0, 4);

  if (highlights.length === 0) {
    throw new Error('LLM release script must include at least one highlight with narration.');
  }

  return {
    title: cleanText(raw?.title, `SlideVideo ${version}`),
    subtitle: cleanText(raw?.subtitle, 'What is new in this release'),
    intro_narration: cleanText(
      raw?.intro_narration,
      `SlideVideo ${version} is out now. Here is a quick one-minute look at what is new.`,
    ),
    highlights,
    outro_title: cleanText(raw?.outro_title, `Upgrade to SlideVideo ${version}`),
    outro_subtitle: cleanText(raw?.outro_subtitle, `Install the latest CLI and explore the full changelog at slidevideo.dev.`),
    outro_narration: cleanText(
      raw?.outro_narration,
      `Update today with npm install global at slidevideo slash cli, and check the full changelog at slidevideo dot io.`,
    ),
  };
}

export async function generateReleaseScript({
  version,
  notes,
  apiKey,
  model = DEFAULT_OPENAI_MODEL,
  baseUrl = DEFAULT_OPENAI_BASE_URL,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey) {
    throw new Error('GEMINI_KEY (or OPENAI_API_KEY) is required to generate the release narration script.');
  }

  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const systemPrompt = [
    'You write crisp, natural ~1-minute product release video scripts and slide examples for SlideVideo, a CLI that turns slide decks, diagrams, and web app flows into narrated MP4 videos.',
    'Target total spoken narration: 130 to 155 words (roughly 55 to 65 seconds at 150 words per minute).',
    'Rewrite technical changelog bullets into clear, engaging spoken English that sounds great read aloud by TTS (avoid raw flags, backticks, or symbol soup in narration; pronounce paths and package names naturally).',
    'For EVERY highlight, include a concrete, realistic 3 to 7 line YAML or CLI example snippet derived directly from the changelog notes so viewers immediately see how to use the new feature.',
    'Return strictly valid JSON with shape:',
    '{',
    '  "title": "SlideVideo <version>",',
    '  "subtitle": "Short punchy tagline (max 12 words)",',
    '  "intro_narration": "1-2 welcoming sentences (~20-25 words)",',
    '  "highlights": [',
    '    {',
    '      "badge": "Short label (1-3 words)",',
    '      "title": "Short slide headline (3-7 words)",',
    '      "summary": "Concise 1-line subtitle (max 16 words)",',
    '      "bullets": ["Short takeaway 1 (max 10 words)", "Short takeaway 2 (max 10 words)"],',
    '      "example_title": "slidevideo.yaml or terminal",',
    '      "example_badge": "YAML or CLI",',
    '      "example_lang": "yaml or sh",',
    '      "example_code": "3 to 7 lines of realistic example code (no surrounding triple backticks)",',
    '      "narration": "Clear spoken explanation (~25-35 words)"',
    '    }',
    '  ],',
    '  "outro_title": "Upgrade to SlideVideo <version>",',
    '  "outro_subtitle": "Short closing tagline (max 14 words)",',
    '  "outro_narration": "1 concise closing sentence (~15-20 words)"',
    '}',
    'Use 2 to 4 highlights depending on the release notes.',
  ].join('\n');

  const userPrompt = `Write the 1-minute release video script and concrete code examples for SlideVideo ${version} from these CHANGELOG.md notes:\n\n${notes}`;

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!response.ok) {
    let detail = '';
    try {
      const rawText = (await response.text()).trim();
      if (rawText) {
        try {
          const errObj = JSON.parse(rawText)?.error;
          const parts = [errObj?.type, errObj?.code, errObj?.message].filter(
            (part) => typeof part === 'string' && part.trim().length > 0,
          );
          detail = `: ${parts.length > 0 ? parts.join(' — ') : rawText.slice(0, 300)}`;
        } catch {
          detail = `: ${rawText.slice(0, 300)}`;
        }
      }
    } catch {
      // ignore unreadable error body
    }
    throw new Error(`LLM API request failed (${response.status})${detail}`);
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('LLM API returned an empty script response.');
  }

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('LLM API returned invalid JSON for the release script.');
  }

  return normalizeReleaseScript(parsed, version);
}

export function buildReleaseDeck(script, {
  version,
  themePath = '../../examples/slidev-theme-slidevideo',
} = {}) {
  const normalized = normalizeReleaseScript(script, version);
  const coverBullets = normalized.highlights
    .map((h, i) => `0${i + 1}. ${h.title}`)
    .join('\n');

  const slides = [
    `---
theme: ${escapeYamlScalar(themePath)}
title: ${escapeYamlScalar(`SlideVideo ${version}`)}
name: intro
layout: cover
kicker: ${escapeYamlScalar(`Release ${version} · What's new`)}
section: ${escapeYamlScalar(`01 · v${version}`)}
---

# ${normalized.title}

${normalized.subtitle}

::visual::

<MonitorWindow id="cover-window" title="Release ${escapeAttr(version)}" badge="1-min overview">

\`\`\`sh
$ npm install --global @slidevideo/cli@${version}
\`\`\`

\`\`\`text
${coverBullets}
\`\`\`

</MonitorWindow>`,
  ];

  const tones = ['work', 'life', 'coral', 'work'];
  normalized.highlights.forEach((highlight, idx) => {
    const num = idx + 1;
    const sectionNum = String(num + 1).padStart(2, '0');
    const bulletsMd = highlight.bullets.map((b) => `- ${b}`).join('\n');
    const safeCode = highlight.example_code.replace(/```/g, '~~~');
    slides.push(`---
name: highlight-${num}
layout: two-cols
surface: deep
kicker: ${escapeYamlScalar(`${sectionNum} · ${highlight.badge}`)}
heading: ${escapeYamlScalar(highlight.title)}
subtitle: ${escapeYamlScalar(highlight.summary)}
section: ${escapeYamlScalar(`${sectionNum} · ${highlight.badge}`)}
---

<SvCard id="card-${num}" pill="${escapeAttr(highlight.badge)}" tone="${tones[idx % tones.length]}" title="What changed">

${bulletsMd}

</SvCard>

::right::

<MonitorWindow id="example-${num}" title="${escapeAttr(highlight.example_title)}" badge="${escapeAttr(highlight.example_badge)}">

\`\`\`${highlight.example_lang}
${safeCode}
\`\`\`

</MonitorWindow>`);
  });

  const outroNum = String(normalized.highlights.length + 2).padStart(2, '0');
  slides.push(`---
name: outro
layout: closing
kicker: ${escapeYamlScalar(`Release ${version}`)}
section: ${escapeYamlScalar(`${outroNum} · Upgrade`)}
ctaText: "Read full changelog"
ctaHref: ${escapeYamlScalar(`https://slidevideo.dev/changelog.html#version-${version}`)}
command: ${escapeYamlScalar(`npm install --global @slidevideo/cli@${version}`)}
---

# ${normalized.outro_title}

${normalized.outro_subtitle}
`);

  return slides.join('\n\n') + '\n';
}

export function buildReleaseStoryboard(script, {
  version,
  provider = 'elevenlabs',
  voice = DEFAULT_ELEVENLABS_VOICE,
} = {}) {
  const normalized = normalizeReleaseScript(script, version);
  const narration = [
    { id: 'narration-intro', text: normalized.intro_narration },
  ];
  const scenes = [
    {
      id: 'intro',
      slide: 'intro',
      title: `SlideVideo ${version}`,
      actions: [
        { id: 'speak-intro', type: 'speak', segment: 'narration-intro' },
        { id: 'hold-intro', type: 'hold', duration_ms: 500 },
      ],
    },
  ];
  const annotations = [];

  normalized.highlights.forEach((highlight, idx) => {
    const num = idx + 1;
    const sceneId = `highlight-${num}`;
    const segId = `narration-${sceneId}`;
    narration.push({ id: segId, text: highlight.narration });
    scenes.push({
      id: sceneId,
      slide: sceneId,
      title: highlight.title,
      actions: [
        { id: `speak-${sceneId}`, type: 'speak', segment: segId },
        { id: `hold-${sceneId}`, type: 'hold', duration_ms: 500 },
      ],
    });
    annotations.push({
      id: `spotlight-example-${num}`,
      scene: sceneId,
      effect: 'spotlight',
      target: { type: 'element', selector: `#example-${num}` },
      at: 1600,
      duration_ms: 4200,
      appearance: {
        color: '#060B12',
        opacity: 0.45,
        shape: 'rounded-rect',
        radius: 0.014,
        softness: 0.015,
        padding: { x: 0.012, y: 0.014 },
      },
      motion: { type: 'fade', in_ms: 280, out_ms: 280 },
    });
  });

  narration.push({ id: 'narration-outro', text: normalized.outro_narration });
  scenes.push({
    id: 'outro',
    slide: 'outro',
    title: 'Upgrade',
    actions: [
      { id: 'speak-outro', type: 'speak', segment: 'narration-outro' },
      { id: 'hold-outro', type: 'hold', duration_ms: 900 },
    ],
  });

  return {
    version: 1,
    deck: './slides.md',
    voice: { provider, voice },
    narration,
    scenes,
    annotations,
  };
}

export async function registerReleaseVideo(manifestPath, { version, mp4, vtt, poster }) {
  let manifest = { version: 1, videos: {} };
  try {
    const existing = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (existing && typeof existing === 'object' && existing.videos && typeof existing.videos === 'object') {
      manifest = { version: 1, videos: { ...existing.videos } };
    }
  } catch {
    // create fresh manifest
  }

  manifest.videos[version] = {
    mp4,
    vtt,
    poster,
  };

  await mkdir(dirname(manifestPath), { recursive: true });
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}

const isDirectExecution =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const { values } = parseArgs({
    options: {
      version: { type: 'string' },
      changelog: { type: 'string' },
      'out-dir': { type: 'string' },
      voice: { type: 'string' },
      provider: { type: 'string' },
      model: { type: 'string' },
      register: { type: 'boolean' },
      manifest: { type: 'string' },
      mp4: { type: 'string' },
      vtt: { type: 'string' },
      poster: { type: 'string' },
    },
  });

  const version = values.version?.trim();
  if (!version) {
    console.error('Usage: node scripts/release/release-video.mjs --version <X.Y.Z> [--out-dir <dir>] [--register ...]');
    process.exit(2);
  }

  if (values.register) {
    const manifestPath = resolve(values.manifest || 'website/release-videos.json');
    const mp4 = values.mp4 || `/media/releases/slidevideo-${version}.mp4`;
    const vtt = values.vtt || `/media/releases/slidevideo-${version}.vtt`;
    const poster = values.poster || `/media/releases/slidevideo-${version}-poster.jpg`;
    await registerReleaseVideo(manifestPath, { version, mp4, vtt, poster });
    console.log(`Registered release video for ${version} in ${manifestPath}`);
  } else {
    const changelogPath = resolve(values.changelog || 'CHANGELOG.md');
    const outDir = resolve(values['out-dir'] || `runs/release-video-${version}`);
    const voice = values.voice?.trim() || DEFAULT_ELEVENLABS_VOICE;
    const provider = values.provider?.trim() || 'elevenlabs';
    const model = values.model?.trim() || process.env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL;

    const changelogText = await readFile(changelogPath, 'utf8');
    const entry = extractChangelogEntry(changelogText, version);
    const script = await generateReleaseScript({
      version,
      notes: entry.body,
      apiKey: process.env.GEMINI_KEY || process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY,
      model,
      baseUrl: process.env.OPENAI_BASE_URL || DEFAULT_OPENAI_BASE_URL,
    });
    const relThemePath = relative(outDir, DEFAULT_THEME_DIR).replaceAll('\\', '/');
    const themePath = relThemePath.startsWith('.') ? relThemePath : `./${relThemePath}`;
    const deckText = buildReleaseDeck(script, { version, themePath });
    const storyboard = buildReleaseStoryboard(script, { version, provider, voice });

    await mkdir(outDir, { recursive: true });
    const deckPath = join(outDir, 'slides.md');
    const storyboardPath = join(outDir, 'slidevideo.yaml');
    await writeFile(deckPath, deckText, 'utf8');
    await writeFile(storyboardPath, stringify(storyboard, { lineWidth: 100 }), 'utf8');
    console.log(JSON.stringify({ version, deck: deckPath, storyboard: storyboardPath, scenes: storyboard.scenes.length }));
  }
}
