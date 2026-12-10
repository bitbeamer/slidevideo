export const SCENARIOS = {
  recipe: {
    label: 'Sugar amount:',
    theme: 'theme-culinary',
    variants: [
      {
        button: '80 g sugar (original)',
        run: 'runs/recipe-001',
        audio: '/assets/audio/recipe-80g.mp3',
        voiceBadge: 'ElevenLabs · Alice (British EN)',
        durationSec: 4.6,
        cueStartSec: 1.939,
        cueEndSec: 3.839,
        kicker: 'Editorial recipe theme · Step 2',
        chip: 'Prep · 6 min',
        title: 'Whisk the lemon curd base',
        subnote: 'Warm gently over simmering water until glossy ribbons hold.',
        cards: [
          { title: '3 egg yolks', detail: 'Beat in a cold pan' },
          { title: '80 g sugar', detail: 'Whisk until pale', target: true },
          { title: '60 ml lemon juice', detail: 'Stir over low heat' },
        ],
        wordTimings: [
          { w: 'Beat', s: 0 }, { w: 'three', s: 0.313 }, { w: 'yolks,', s: 0.639 }, { w: 'whisk', s: 1.138 },
          { w: 'in', s: 1.463 }, { w: 'eighty', s: 1.602 }, { w: 'grams', s: 1.939 }, { w: 'of', s: 2.276 },
          { w: 'sugar,', s: 2.415 }, { w: 'then', s: 2.984 }, { w: 'add', s: 3.262 }, { w: 'lemon', s: 3.576 },
          { w: 'juice.', s: 3.924 },
        ],
        cueWordIndices: [6, 7, 8],
        yaml: `voice: { provider: elevenlabs, voice: Xb7hH8MSUJpSbSDYk0k2 }
narration:
  - id: curd-base
    text: "Beat three yolks, whisk in <span class="hl-edit">eighty</span> <span class="hl-cue">grams of sugar</span>, then add lemon juice."
annotations:
  - id: sugar-callout
    scene: step-2
    target: { type: element, selector: "#sugar-card" }
    effect: highlight
    appearance: { color: "#FFD447", opacity: 0.55, padding: { x: 0.008, y: 0.006 } }
    at: { segment: curd-base, phrase: "<span class="hl-cue">grams of sugar</span>", boundary: start }
    duration_ms: 1900`,
      },
      {
        button: 'Reduce to 50 g (1 word changed)',
        run: 'runs/recipe-002',
        audio: '/assets/audio/recipe-50g.mp3',
        voiceBadge: 'ElevenLabs · Alice (British EN)',
        durationSec: 4.64,
        cueStartSec: 1.962,
        cueEndSec: 3.862,
        kicker: 'Editorial recipe theme · Step 2',
        chip: 'Prep · 6 min',
        title: 'Whisk the lemon curd base',
        subnote: 'Warm gently over simmering water until glossy ribbons hold.',
        cards: [
          { title: '3 egg yolks', detail: 'Beat in a cold pan' },
          { title: '50 g sugar', detail: 'Whisk until pale', target: true },
          { title: '60 ml lemon juice', detail: 'Stir over low heat' },
        ],
        wordTimings: [
          { w: 'Beat', s: 0 }, { w: 'three', s: 0.325 }, { w: 'yolks,', s: 0.604 }, { w: 'whisk', s: 1.091 },
          { w: 'in', s: 1.44 }, { w: 'fifty', s: 1.591 }, { w: 'grams', s: 1.962 }, { w: 'of', s: 2.31 },
          { w: 'sugar,', s: 2.438 }, { w: 'then', s: 3.007 }, { w: 'add', s: 3.309 }, { w: 'lemon', s: 3.611 },
          { w: 'juice.', s: 3.947 },
        ],
        cueWordIndices: [6, 7, 8],
        yaml: `voice: { provider: elevenlabs, voice: Xb7hH8MSUJpSbSDYk0k2 }
narration:
  - id: curd-base
    text: "Beat three yolks, whisk in <span class="hl-edit">fifty</span> <span class="hl-cue">grams of sugar</span>, then add lemon juice."
annotations:
  - id: sugar-callout
    scene: step-2
    target: { type: element, selector: "#sugar-card" }
    effect: highlight
    appearance: { color: "#FFD447", opacity: 0.55, padding: { x: 0.008, y: 0.006 } }
    at: { segment: curd-base, phrase: "<span class="hl-cue">grams of sugar</span>", boundary: start }
    duration_ms: 1900`,
      },
    ],
  },
  decision: {
    label: 'Meeting stage:',
    theme: 'theme-corporate',
    variants: [
      {
        button: 'Before meeting · 3 open options',
        run: 'runs/q3-preread',
        audio: '/assets/audio/board-preread.mp3',
        voiceBadge: 'ElevenLabs · Eric (US EN)',
        durationSec: 5.02,
        cueStartSec: 1.625,
        cueEndSec: 3.525,
        kicker: 'Enterprise PowerPoint (.pptx)',
        chip: 'SLIDE 6 / 9',
        title: 'Core platform: three migration options',
        subnote: '3-year total cost of ownership and engineering cutover risk',
        cards: [
          { title: 'Option 1 · Renew', detail: '$1.4M · keep current vendor', target: true },
          { title: 'Option 2 · Hybrid', detail: '$1.9M · 6-month phased move', target: true },
          { title: 'Option 3 · Rebuild', detail: '$3.1M · 14-month cutover', target: true },
        ],
        wordTimings: [
          { w: 'Before', s: 0 }, { w: "Friday's", s: 0.441 }, { w: 'vote,', s: 0.882 }, { w: 'review', s: 1.265 },
          { w: 'three', s: 1.625 }, { w: 'platform', s: 1.904 }, { w: 'options', s: 2.496 }, { w: 'across', s: 3.007 },
          { w: 'cost', s: 3.39 }, { w: 'and', s: 3.762 }, { w: 'delivery', s: 3.866 }, { w: 'risk.', s: 4.342 },
        ],
        cueWordIndices: [4, 5, 6],
        yaml: `deck: ./q3-decision.pptx
voice: { provider: elevenlabs, voice: cjVigY5qzO86Huf0OWal }
narration:
  - id: slide-6
    text: "Before Friday's vote, review <span class="hl-cue">three platform options</span> across cost and delivery risk."
annotations:
  - id: options-focus
    scene: slide-6-options
    target: { type: region, x: 0.06, y: 0.62, width: 0.88, height: 0.26 }
    effect: highlight
    appearance: { color: "#D8FF69", opacity: 0.55, padding: { x: 0.008, y: 0.006 } }
    at: { segment: slide-6, phrase: "<span class="hl-cue">three platform options</span>", boundary: start }
    duration_ms: 1900`,
      },
      {
        button: 'After meeting · Option 2 chosen',
        run: 'runs/q3-decision',
        audio: '/assets/audio/board-decision.mp3',
        voiceBadge: 'ElevenLabs · Eric (US EN)',
        durationSec: 4.09,
        cueStartSec: 1.95,
        cueEndSec: 3.85,
        kicker: 'Enterprise PowerPoint (.pptx)',
        chip: 'SLIDE 6 / 9',
        title: 'Core platform: three migration options',
        subnote: '3-year total cost of ownership and engineering cutover risk',
        cards: [
          { title: 'Option 1 · Renew', detail: '$1.4M · keep current vendor' },
          { title: 'Option 2 · Hybrid', detail: '$1.9M · 6-month phased move', target: true },
          { title: 'Option 3 · Rebuild', detail: '$3.1M · 14-month cutover' },
        ],
        wordTimings: [
          { w: 'After', s: 0 }, { w: "Friday's", s: 0.348 }, { w: 'vote,', s: 0.789 }, { w: 'the', s: 1.091 },
          { w: 'board', s: 1.231 }, { w: 'chose', s: 1.521 }, { w: 'Option', s: 1.95 }, { w: 'two', s: 2.357 },
          { w: 'for', s: 2.635 }, { w: 'the', s: 2.786 }, { w: 'Q3', s: 2.902 }, { w: 'rollout.', s: 3.355 },
        ],
        cueWordIndices: [6, 7],
        yaml: `deck: ./q3-decision.pptx
voice: { provider: elevenlabs, voice: cjVigY5qzO86Huf0OWal }
narration:
  - id: slide-6
    text: "<span class="hl-edit">After Friday's vote, the board chose</span> <span class="hl-cue">Option two</span> <span class="hl-edit">for the Q3 rollout.</span>"
annotations:
  - id: options-focus
    scene: slide-6-options
    target: { type: <span class="hl-edit">shape</span>, id: <span class="hl-edit">14</span> }
    effect: highlight
    appearance: { color: "#D8FF69", opacity: 0.55, padding: { x: 0.008, y: 0.006 } }
    at: { segment: slide-6, phrase: "<span class="hl-cue">Option two</span>", boundary: start }
    duration_ms: 1900`,
      },
    ],
  },
  translate: {
    label: 'Slide + voice:',
    theme: 'theme-devtools',
    variants: [
      {
        button: 'English · Sarah (4.2s)',
        run: 'runs/onboarding-en',
        audio: '/assets/audio/guide-en.mp3',
        voiceBadge: 'ElevenLabs · Sarah (US EN)',
        durationSec: 4.18,
        cueStartSec: 1.428,
        cueEndSec: 3.328,
        kicker: 'STEP 02 // API AUTH (EN)',
        chip: 'SCOPE: READ_ONLY',
        title: 'Create a read-only token',
        subnote: '$ export SLIDEVIDEO_TOKEN="sv_live_readonly_9f2a"',
        cards: [
          { title: '01 · Team settings', detail: 'Open developer tab' },
          { title: '02 · API key', detail: 'Select read-only scope', target: true },
          { title: '03 · Copy secret', detail: 'Save in local .env' },
        ],
        wordTimings: [
          { w: 'Open', s: 0 }, { w: 'team', s: 0.348 }, { w: 'settings,', s: 0.627 }, { w: 'choose', s: 1.103 },
          { w: 'your', s: 1.428 }, { w: 'API', s: 1.602 }, { w: 'key,', s: 2.02 }, { w: 'and', s: 2.496 },
          { w: 'keep', s: 2.705 }, { w: 'the', s: 2.937 }, { w: 'scope', s: 3.042 }, { w: 'read-only.', s: 3.379 },
        ],
        cueWordIndices: [4, 5, 6],
        yaml: `deck: ./slides.en.md
voice: { provider: elevenlabs, voice: EXAVITQu4vr4xnSDxMaL }
narration:
  - id: step2
    text: "Open team settings, choose <span class="hl-cue">your API key</span>, and keep the scope read-only."
annotations:
  - id: key-box
    scene: auth
    target: { type: element, selector: "#token-step" }
    effect: highlight
    appearance: { color: "#38BDF8", opacity: 0.25, padding: { x: 0.008, y: 0.006 } }
    at: { segment: step2, phrase: "<span class="hl-cue">your API key</span>", boundary: start }
    duration_ms: 1900`,
      },
      {
        button: 'Español · Lucas (5.9s)',
        run: 'runs/onboarding-es',
        audio: '/assets/audio/guide-es.mp3',
        voiceBadge: 'ElevenLabs · Lucas (Español)',
        durationSec: 5.9,
        cueStartSec: 2.194,
        cueEndSec: 4.094,
        kicker: 'PASO 02 // API AUTH (ES)',
        chip: 'PERMISO: LECTURA',
        title: 'Crear un token de solo lectura',
        subnote: '$ export SLIDEVIDEO_TOKEN="sv_live_readonly_9f2a"',
        cards: [
          { title: '01 · Ajustes', detail: 'Abrir pestaña del equipo' },
          { title: '02 · Clave de API', detail: 'Elegir solo lectura', target: true },
          { title: '03 · Copiar secreto', detail: 'Guardar en archivo .env' },
        ],
        wordTimings: [
          { w: 'Abre', s: 0 }, { w: 'los', s: 0.313 }, { w: 'ajustes', s: 0.511 }, { w: 'del', s: 0.929 },
          { w: 'equipo,', s: 1.08 }, { w: 'elige', s: 1.8 }, { w: 'tu', s: 2.194 }, { w: 'clave', s: 2.334 },
          { w: 'de', s: 2.659 }, { w: 'API', s: 2.798 }, { w: 'y', s: 3.471 }, { w: 'mantén', s: 3.646 },
          { w: 'el', s: 4.063 }, { w: 'permiso', s: 4.191 }, { w: 'de', s: 4.702 }, { w: 'solo', s: 4.818 },
          { w: 'lectura.', s: 5.108 },
        ],
        cueWordIndices: [6, 7, 8, 9],
        yaml: `deck: <span class="hl-edit">./slides.es.md</span>
voice: { provider: elevenlabs, voice: <span class="hl-edit">iQyHWD0266EByXgHUl7n</span> }
narration:
  - id: step2
    text: "<span class="hl-edit">Abre los ajustes del equipo, elige</span> <span class="hl-cue">tu clave de API</span> <span class="hl-edit">y mantén el permiso de solo lectura.</span>"
annotations:
  - id: key-box
    scene: auth
    target: { type: element, selector: "#token-step" }
    effect: highlight
    appearance: { color: "#38BDF8", opacity: 0.25, padding: { x: 0.008, y: 0.006 } }
    at: { segment: step2, phrase: "<span class="hl-cue">tu clave de API</span>", boundary: start }
    duration_ms: 1900`,
      },
      {
        button: 'Deutsch · Helmut (6.0s)',
        run: 'runs/onboarding-de',
        audio: '/assets/audio/guide-de.mp3',
        voiceBadge: 'ElevenLabs · Helmut (Deutsch)',
        durationSec: 6.04,
        cueStartSec: 2.31,
        cueEndSec: 4.21,
        kicker: 'SCHRITT 02 // API AUTH (DE)',
        chip: 'NUR LESEZUGRIFF',
        title: 'Leseberechtigten Token erstellen',
        subnote: '$ export SLIDEVIDEO_TOKEN="sv_live_readonly_9f2a"',
        cards: [
          { title: '01 · Einstellungen', detail: 'Entwickler-Tab öffnen' },
          { title: '02 · API-Schlüssel', detail: 'Nur Lesezugriff wählen', target: true },
          { title: '03 · Secret kopieren', detail: 'Lokal in .env sichern' },
        ],
        wordTimings: [
          { w: 'Öffnen', s: 0 }, { w: 'Sie', s: 0.441 }, { w: 'die', s: 0.58 }, { w: 'Einstellungen,', s: 0.731 },
          { w: 'wählen', s: 1.741 }, { w: 'Sie', s: 2.171 }, { w: 'Ihren', s: 2.31 }, { w: 'API-Schlüssel,', s: 2.554 },
          { w: 'und', s: 3.599 }, { w: 'setzen', s: 3.82 }, { w: 'Sie', s: 4.296 }, { w: 'reinen', s: 4.481 },
          { w: 'Lesezugriff.', s: 4.853 },
        ],
        cueWordIndices: [6, 7],
        yaml: `deck: <span class="hl-edit">./slides.de.md</span>
voice: { provider: elevenlabs, voice: <span class="hl-edit">TUKJhQmz3RPYBNAgC5A1</span> }
narration:
  - id: step2
    text: "<span class="hl-edit">Öffnen Sie die Einstellungen, wählen Sie</span> <span class="hl-cue">Ihren API-Schlüssel</span><span class="hl-edit">, und setzen Sie reinen Lesezugriff.</span>"
annotations:
  - id: key-box
    scene: auth
    target: { type: element, selector: "#token-step" }
    effect: highlight
    appearance: { color: "#38BDF8", opacity: 0.25, padding: { x: 0.008, y: 0.006 } }
    at: { segment: step2, phrase: "<span class="hl-cue">Ihren API-Schlüssel</span>", boundary: start }
    duration_ms: 1900`,
      },
    ],
  },
};

export const USE_CASES = [
  {
    category: 'work',
    badge: 'Work & software',
    pillClass: 'pill-work',
    title: 'CI/CD release videos & PR video previews',
    body: 'Generate 1-minute narrated release videos from CHANGELOG.md on every publish, and run the official GitHub Action to post 720p draft previews and scene diffs on pull requests.',
    have: 'CHANGELOG.md + GitHub Action',
    get: 'Release MP4 + embedded changelog video',
  },
  {
    category: 'work',
    badge: 'Work & software',
    pillClass: 'pill-work',
    title: 'Live web app walkthroughs via Playwright',
    body: 'Drive your real app automatically with declarative clicks, typing, smooth cursor glides, and DOM spotlights—when the UI changes, re-run the flow instead of re-recording your screen.',
    have: 'Live app URL + YAML flows[]',
    get: 'Always-current UI walkthrough up to 4K',
  },
  {
    category: 'work',
    badge: 'Work & software',
    pillClass: 'pill-work',
    title: 'Architecture & diagram deep-dives',
    body: 'Pan and zoom vector-sharp across Excalidraw canvases, Mermaid flows, and SVGs while spotlighting each service or frame right as the narrator names it.',
    have: '.excalidraw, .mmd, or .svg + storyboard',
    get: 'Vector-sharp camera-guided explainer',
  },
  {
    category: 'work',
    badge: 'Work & software',
    pillClass: 'pill-work',
    title: 'Interactive narrated docs without video hosting',
    body: 'Export a self-contained static web bundle with <slidevideo-player>, synced captions, and a searchable transcript—embed it straight into docs sites or Slidev decks.',
    have: 'Slidev, Marp, or Reveal.js deck + storyboard',
    get: 'Embeddable static web player + captions',
  },
  {
    category: 'work',
    badge: 'Work & education',
    pillClass: 'pill-work',
    title: '3-minute PowerPoint pre-reads and recaps',
    body: 'Raw slides lack context, and 60-minute meeting recordings bury decisions in crosstalk. Send a 3-minute narrated deck before the call, then edit two lines afterward.',
    have: 'Existing .pptx + talking points',
    get: '3-minute executive briefing',
  },
  {
    category: 'work',
    badge: 'Work & education',
    pillClass: 'pill-work',
    title: 'Silent screen clips & multilingual training courses',
    body: 'Pair silent product clips or multi-author decks with one steady voice, beat-synced narration, and phrase highlights—patch one sentence or translate into new languages in seconds.',
    have: 'Screen clips or slides + storyboard',
    get: 'Evergreen multilingual training library',
  },
  {
    category: 'product',
    badge: 'Products & QR',
    pillClass: 'pill-product',
    title: 'Electronics kits and 3D-printed hardware',
    body: 'Pin headers, ribbon cables, and firmware jumpers are easy to wire backwards from static diagrams. A QR card in the box opens a 60-second wiring and first-boot walkthrough.',
    have: 'Board photos + pinout notes',
    get: '60-second QR wiring & first-boot video',
  },
  {
    category: 'product',
    badge: 'Products & QR',
    pillClass: 'pill-product',
    title: 'Multilingual product assembly instructions',
    body: 'Small printed manuals cram tiny text and unclear line drawings across six languages onto one folded sheet. Clear step cards and spoken guidance walk buyers through assembly in their own language.',
    have: 'Part photos + step sequence',
    get: 'Multilingual assembly walkthrough',
  },
  {
    category: 'product',
    badge: 'Products & QR',
    pillClass: 'pill-product',
    title: 'Safety checks & compliance updates without reshoots',
    body: 'Close-up photos and spoken checks confirm belt routing, latches, or safety steps—and when a warning rule changes, edit one sentence and re-export across your catalog.',
    have: 'Close-up photos + safety/regulatory copy',
    get: 'Compliant step-by-step safety video',
  },
  {
    category: 'personal',
    badge: 'Home & hands-free',
    pillClass: 'pill-life',
    title: '3-minute board-game rulebook walkthroughs',
    body: 'Nobody at the table wants to read 12 pages of rules aloud before playing. Walk through setup, turn order, and scoring so play starts right away.',
    have: 'Rulebook notes + component photos',
    get: '3-minute table setup walkthrough',
  },
  {
    category: 'personal',
    badge: 'Home & hands-free',
    pillClass: 'pill-life',
    title: 'Hands-free cooking recipes & home maintenance',
    body: 'Follow cooking steps at the stove or appliance care and bike repairs at the workbench with both hands free—no fighting fan noise or scrolling long pages.',
    have: 'Step photos + notes',
    get: 'Hands-free counter or workbench guide',
  },
  {
    category: 'personal',
    badge: 'Home & hands-free',
    pillClass: 'pill-life',
    title: 'Vacation rentals, clubs, and study briefings',
    body: 'Turn appliance binders, makerspace safety checklists, or textbook diagrams into short, multilingual welcome and exam-prep videos guests or students actually watch.',
    have: 'Photos, checklists, or study diagrams',
    get: 'Short multilingual briefing or study video',
  },
];

const escapeHtml = value => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

export function renderUseCaseCardsHtml(filter = 'all') {
  const items = filter === 'all' ? USE_CASES : USE_CASES.filter(item => item.category === filter);
  return items.map(item => `
      <article class="usecase-card" data-category="${escapeHtml(item.category)}">
        <div>
          <span class="domain-pill ${escapeHtml(item.pillClass)}">${escapeHtml(item.badge)}</span>
          <h3>${escapeHtml(item.title)}</h3>
          <p>${escapeHtml(item.body)}</p>
        </div>
        <div class="usecase-recipe">
          <div><strong>Input:</strong> ${escapeHtml(item.have)}</div>
          <div><span>Output: ${escapeHtml(item.get)}</span></div>
        </div>
      </article>`).join('');
}

export function renderScenarioVariantsHtml(scenario, activeVariantIndex = 0) {
  return `<span class="variant-label">${escapeHtml(scenario.label)}</span>` +
    scenario.variants.map((item, idx) => `
        <button type="button" class="variant-pill ${idx === activeVariantIndex ? 'is-active' : ''}" aria-pressed="${idx === activeVariantIndex}" data-variant-idx="${idx}">
          ${escapeHtml(item.button)}
        </button>`).join('');
}

export function renderScenarioCanvasHtml(scenario, variant) {
  const cardsHtml = `
      <div class="mock-cards-row">
        ${variant.cards.map(card => `
          <div class="mock-target-box" data-target="${card.target ? 'true' : 'false'}">
            <strong>${escapeHtml(card.title)}</strong>
            <span>${escapeHtml(card.detail)}</span>
          </div>`).join('')}
      </div>`;
  return scenario.theme === 'theme-corporate'
    ? `
        <div class="corp-banner">
          <div class="mock-slide-top">
            <div class="mock-slide-kicker">${escapeHtml(variant.kicker)}</div>
            <span class="mock-slide-chip">${escapeHtml(variant.chip)}</span>
          </div>
          <h3 class="mock-slide-title">${escapeHtml(variant.title)}</h3>
        </div>
        <div class="corp-body">
          <p class="mock-slide-sub">${escapeHtml(variant.subnote)}</p>
          ${cardsHtml}
        </div>`
    : `
        <div>
          <div class="mock-slide-top">
            <div class="mock-slide-kicker">${escapeHtml(variant.kicker)}</div>
            <span class="mock-slide-chip">${escapeHtml(variant.chip)}</span>
          </div>
          <h3 class="mock-slide-title">${escapeHtml(variant.title)}</h3>
          <p class="mock-slide-sub">${escapeHtml(variant.subnote)}</p>
        </div>
        ${cardsHtml}`;
}

export function renderScenarioSpokenHtml(variant) {
  return variant.wordTimings.map((item, idx) => {
    const isCue = variant.cueWordIndices.includes(idx);
    return `<span class="spoken-word ${isCue ? 'is-cue-word' : ''}" data-word-idx="${idx}">${escapeHtml(item.w)}</span>`;
  }).join(' ');
}
