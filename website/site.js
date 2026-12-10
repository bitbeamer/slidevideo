import {
  SCENARIOS,
  renderScenarioCanvasHtml,
  renderScenarioSpokenHtml,
  renderScenarioVariantsHtml,
  renderUseCaseCardsHtml,
} from './content-data.js';

const navHeader = document.querySelector('.site-header');
const navToggleInput = document.getElementById('nav-toggle-check');
const siteNav = document.getElementById('site-nav');
if (navHeader && navToggleInput && siteNav) {
  const closeNav = () => {
    navToggleInput.checked = false;
  };

  for (const link of siteNav.querySelectorAll('a')) {
    link.addEventListener('click', closeNav);
  }

  document.addEventListener('click', event => {
    if (navToggleInput.checked && !navHeader.contains(event.target)) {
      closeNav();
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && navToggleInput.checked) {
      closeNav();
      navToggleInput.focus();
    }
  });

  const desktopQuery = window.matchMedia('(min-width: 52.01rem)');
  desktopQuery.addEventListener('change', event => {
    if (event.matches) closeNav();
  });
}

for (const video of document.querySelectorAll('video')) {
  const error = video.closest('figure')?.querySelector('.video-error');
  if (!error) continue;
  const showError = () => { error.hidden = false; };
  video.addEventListener('error', showError);
  video.querySelector('source')?.addEventListener('error', showError);
  video.addEventListener('playing', () => { error.hidden = true; });
}

const copyIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
    <rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>
  </svg>`;
const checkIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
    <path d="M20 6 9 17l-5-5"/>
  </svg>`;

const copyTemplate = document.createElement('template');
copyTemplate.innerHTML = `<button type="button" class="copy-command">${copyIcon}</button><span class="copy-feedback" role="status"></span>`;

async function writeClipboard(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.style.position = 'fixed';
  area.style.left = '-9999px';
  document.body.append(area);
  area.select();
  try {
    return document.execCommand('copy');
  } finally {
    area.remove();
  }
}

for (const command of document.querySelectorAll('[data-copy-label]')) {
  const code = command.querySelector('code');
  const controls = copyTemplate.content.cloneNode(true);
  const button = controls.querySelector('button');
  const feedback = controls.querySelector('[role="status"]');
  button.title = command.dataset.copyLabel;
  button.setAttribute('aria-label', button.title);
  command.append(button, feedback);

  let timeout;
  button.addEventListener('click', async () => {
    clearTimeout(timeout);
    let copied = false;
    try {
      copied = await writeClipboard(code.textContent.trim());
    } catch {
      copied = false;
    }
    if (copied) {
      button.innerHTML = checkIcon;
      button.classList.add('is-copied');
      feedback.textContent = 'Copied';
    } else {
      window.getSelection().selectAllChildren(code);
      feedback.textContent = 'Text selected. Use your device Copy command.';
    }
    timeout = setTimeout(() => {
      button.innerHTML = copyIcon;
      button.classList.remove('is-copied');
      feedback.textContent = '';
    }, 2500);
  });
}

const usecaseGrid = document.getElementById('usecase-grid');
if (usecaseGrid) {
  if (!usecaseGrid.children.length) {
    usecaseGrid.innerHTML = renderUseCaseCardsHtml('all');
  }
  const applyFilter = filter => {
    for (const card of usecaseGrid.querySelectorAll('.usecase-card')) {
      card.hidden = filter !== 'all' && card.dataset.category !== filter;
    }
  };
  for (const button of document.querySelectorAll('.filter-btn')) {
    button.addEventListener('click', () => {
      for (const other of document.querySelectorAll('.filter-btn')) {
        const active = other === button;
        other.classList.toggle('is-active', active);
        other.setAttribute('aria-pressed', String(active));
      }
      applyFilter(button.dataset.filter);
    });
  }
}

const studio = document.getElementById('live-studio');
if (studio) {
  let activeScenarioKey = 'recipe';
  let activeVariantIndex = 0;
  let animFrame = null;
  let isPlaying = false;
  const studioAudio = new Audio();
  studioAudio.preload = 'metadata';

  const variantsContainer = document.getElementById('studio-variants');
  const yamlCodeEl = document.getElementById('studio-yaml-code');
  const fileBadgeEl = document.getElementById('studio-file-badge');
  const runNameEl = document.getElementById('studio-run-name');
  const screenEl = document.getElementById('studio-screen');
  const canvasEl = document.getElementById('studio-canvas');
  const spokenLineEl = document.getElementById('studio-spoken-line');
  const progressEl = document.getElementById('studio-progress');
  const cuePinEl = document.getElementById('studio-cue-pin');
  const statusEl = document.getElementById('studio-status');
  const timeEl = document.getElementById('studio-time');
  const replayBtn = document.getElementById('studio-replay');

  const playBtnHtml = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg><span>Play voice &amp; cues</span>';
  const stopBtnHtml = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5"/></svg><span>Stop audio</span>';

  const stopPlayback = () => {
    if (animFrame !== null) {
      cancelAnimationFrame(animFrame);
      animFrame = null;
    }
    studioAudio.pause();
    studioAudio.currentTime = 0;
    isPlaying = false;
    replayBtn.innerHTML = playBtnHtml;
  };

  const playStudioSequence = () => {
    stopPlayback();
    isPlaying = true;
    replayBtn.innerHTML = stopBtnHtml;

    const variant = SCENARIOS[activeScenarioKey].variants[activeVariantIndex];
    const totalSec = variant.durationSec;
    const start = performance.now();
    let useFallbackClock = false;

    studioAudio.src = variant.audio;
    studioAudio.currentTime = 0;
    studioAudio.play().catch(() => {
      useFallbackClock = true;
    });

    const wordEls = [...spokenLineEl.querySelectorAll('.spoken-word')];
    const targetCards = [...canvasEl.querySelectorAll('[data-target="true"]')];

    const tick = now => {
      const rawSec = useFallbackClock
        ? (now - start) / 1000
        : studioAudio.currentTime || Math.min(0.12, (now - start) / 1000);
      const sec = Math.min(rawSec, totalSec);
      const ratio = sec / totalSec;

      progressEl.style.width = `${(ratio * 100).toFixed(1)}%`;
      timeEl.textContent = `${sec.toFixed(1)}s / ${totalSec.toFixed(1)}s`;

      wordEls.forEach((el, idx) => {
        el.classList.toggle('is-spoken', sec >= variant.wordTimings[idx].s);
      });

      const cueActive = sec >= variant.cueStartSec && sec <= variant.cueEndSec;
      for (const card of targetCards) {
        card.classList.toggle('is-highlighted', cueActive);
      }

      const ended = useFallbackClock ? sec >= totalSec : studioAudio.ended || sec >= totalSec;
      statusEl.textContent = ended
        ? 'Completed · edit a detail above or switch voice to replay'
        : cueActive
        ? `Phrase cue active · ${variant.voiceBadge}`
        : `Speaking · ${variant.voiceBadge}`;

      if (ended) {
        isPlaying = false;
        replayBtn.innerHTML = playBtnHtml;
        animFrame = null;
        return;
      }
      animFrame = requestAnimationFrame(tick);
    };

    animFrame = requestAnimationFrame(tick);
  };

  const renderStudioState = autoPlay => {
    stopPlayback();
    const scenario = SCENARIOS[activeScenarioKey];
    const variant = scenario.variants[activeVariantIndex];

    variantsContainer.innerHTML = renderScenarioVariantsHtml(scenario, activeVariantIndex);
    for (const pill of variantsContainer.querySelectorAll('[data-variant-idx]')) {
      pill.addEventListener('click', () => {
        activeVariantIndex = Number(pill.dataset.variantIdx);
        renderStudioState(true);
      });
    }

    yamlCodeEl.innerHTML = variant.yaml;
    fileBadgeEl.textContent = variant.voiceBadge;
    runNameEl.textContent = variant.run;
    screenEl.className = `preview-screen ${scenario.theme}`;
    cuePinEl.style.left = `${Math.round((variant.cueStartSec / variant.durationSec) * 100)}%`;
    canvasEl.innerHTML = renderScenarioCanvasHtml(scenario, variant);
    spokenLineEl.innerHTML = renderScenarioSpokenHtml(variant);

    progressEl.style.width = '0%';
    timeEl.textContent = `0.0s / ${variant.durationSec.toFixed(1)}s`;
    statusEl.textContent = `Ready · ${variant.voiceBadge}`;

    if (autoPlay) playStudioSequence();
  };

  const studioTabs = [...studio.querySelectorAll('.studio-tab')];
  const studioPanel = document.getElementById('studio-panel');
  const activateStudioTab = (tab, moveFocus = false) => {
    activeScenarioKey = tab.dataset.scenario;
    activeVariantIndex = 0;
    for (const other of studioTabs) {
      const selected = other === tab;
      other.classList.toggle('is-active', selected);
      other.setAttribute('aria-selected', String(selected));
      other.tabIndex = selected ? 0 : -1;
    }
    studioPanel?.setAttribute('aria-labelledby', tab.id);
    if (moveFocus) tab.focus();
    renderStudioState(true);
  };

  for (const [index, tab] of studioTabs.entries()) {
    tab.addEventListener('click', () => activateStudioTab(tab));
    tab.addEventListener('keydown', event => {
      let nextIndex = -1;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % studioTabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + studioTabs.length) % studioTabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = studioTabs.length - 1;
      if (nextIndex < 0) return;
      event.preventDefault();
      activateStudioTab(studioTabs[nextIndex], true);
    });
  }

  replayBtn.addEventListener('click', () => {
    if (isPlaying) {
      renderStudioState(false);
    } else {
      playStudioSequence();
    }
  });

  const requestedScenario = new URLSearchParams(window.location.search).get('scenario');
  const requestedTab = requestedScenario && studioTabs.find(tab => tab.dataset.scenario === requestedScenario);
  if (requestedTab && requestedTab.dataset.scenario !== activeScenarioKey) {
    activeScenarioKey = requestedTab.dataset.scenario;
    for (const other of studioTabs) {
      const selected = other === requestedTab;
      other.classList.toggle('is-active', selected);
      other.setAttribute('aria-selected', String(selected));
      other.tabIndex = selected ? 0 : -1;
    }
    studioPanel?.setAttribute('aria-labelledby', requestedTab.id);
  }
  renderStudioState(false);
}
