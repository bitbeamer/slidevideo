const paths = {
  play: 'M6 4l13 8-13 8z', pause: 'M8 5v14M16 5v14',
  previous: 'M5 5v14M19 5L8 12l11 7z', next: 'M19 5v14M5 5l11 7-11 7z',
  sound: 'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q7 7 0 14',
  silent: 'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
  panel: 'M3 4h18v16H3zM14 4v16M17 8h1m-1 4h1',
  captions: 'M2 5h20v14H2zM10 10H7v4h3m7-4h-3v4h3',
  full: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  fullPanel: 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M14 4v16M17.5 9v6',
  exitFull: 'M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5',
  share: 'M4 13v6a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6M16 6l-4-4-4 4M12 2v13',
  settings: 'M4 7h6m4 0h6M4 17h10m4 0h2M10 5h4v4h-4zM14 15h4v4h-4z',
};

function icon(name: keyof typeof paths) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[name]}"/></svg>`;
}

export const heroIcon = icon('play');

function button(id: string, label: string, name: keyof typeof paths, alternate?: keyof typeof paths) {
  return `<button id="${id}" title="${label}" aria-label="${label}">${icon(name)}${alternate ? icon(alternate) : ''}</button>`;
}

export function viewerBar(dev: boolean) {
  return `<footer id="footer">
  <div id="timeline-host"></div>
  <div id="bar" role="region" aria-label="Playback controls">
    <img id="viewer-logo" alt="" hidden>
    ${button('play-btn', 'Play', 'play', 'pause')}
    ${button('prev-ch-btn', 'Previous chapter ([)', 'previous')}
    <button id="chapter-pill" title="Open chapters">Chapters</button>
    ${button('next-ch-btn', 'Next chapter (])', 'next')}
    <span id="time-label"></span>
    <span class="spacer"></span>
    ${button('mute-btn', 'Mute', 'sound', 'silent')}
    <span id="volume-slot"><input id="volume" type="range" min="0" max="1" step=".01" value="1" aria-label="Volume"></span>
    <span id="speed-slot"><select id="rate-select" aria-label="Playback speed">
      ${[0.5, 0.75, 1, 1.25, 1.5, 2].map(rate => `<option value="${rate}" ${rate === 1 ? 'selected' : ''}>${rate}×</option>`).join('')}
    </select></span>
    ${button('cc-btn', 'Captions', 'captions')}
    ${button('tr-btn', 'Companion', 'panel')}
    ${dev ? '' : button('share-btn', 'Share', 'share')}
    ${button('settings', 'Settings', 'settings')}
    ${button('fs-btn', 'Fullscreen with companion (F)', 'fullPanel', 'exitFull')}
    ${button('fs-stage-btn', 'Stage-only fullscreen (S)', 'full', 'exitFull')}
  </div>
  ${dev ? '' : `<div id="share-menu" class="viewer-menu share-menu" role="dialog" aria-label="Share video" hidden>
    <div class="share-title">Share video</div>
    <label class="share-opt"><input id="share-opt-time" type="checkbox"><span id="share-time-text">Start at 0:00</span></label>
    <label class="share-opt"><input id="share-opt-companion" type="checkbox" checked><span id="share-companion-text">Companion</span></label>
    <label class="share-opt" id="share-opt-captions-row"><input id="share-opt-captions" type="checkbox"><span id="share-captions-text">Captions</span></label>
    <input id="share-url" type="text" readonly aria-label="Shareable link">
    <button id="share-copy-btn" type="button">Copy link</button>
  </div>`}
  <div id="settings-menu" class="viewer-menu" hidden>
    <div id="compact-tools" hidden><label id="volume-small">Volume</label><label id="speed-small">Speed</label></div>
    <button id="restart-btn">Restart</button>
    <button id="cinema" aria-pressed="false">Cinema mode</button>
    <button id="shortcuts">Keyboard shortcuts (?)</button>
    <label>Theme <select id="theme"><option value="dark">Dark</option><option value="light">Light</option></select></label>
    <label>Accent <input type="color" id="accent" value="#adedd6"></label>
    ${dev ? '' : '<a id="source-pill" target="_blank" rel="noopener noreferrer" hidden></a>'}
  </div>
  <dialog id="guide" aria-labelledby="guide-title"><strong id="guide-title">Keyboard shortcuts</strong>
    <p>Space · Play or pause<br>← / → · Skip 5 seconds<br>[ / ] · Previous or next chapter<br>M · Mute<br>C · Captions<br>T · Companion<br>/ · Search<br>F · Fullscreen with companion<br>S · Stage only${dev ? '<br>R · Reload' : ''}<br>? · Shortcuts<br>Esc · Close</p>
    <form method="dialog"><button>Close</button></form>
  </dialog>
</footer>`;
}

export const viewerCss = `
:root { --surface:#151d28; --ink:#f1f5f9; --canvas:#0b1018; --line:#8996aa42; --svc-accent:#adedd6; --accent-ink:#111827 }
:root[data-theme=light] { color-scheme:light; --surface:#fff; --ink:#152234; --canvas:#e6ecf2 }
html body, #workspace, #workspace #stage-wrap { background:var(--canvas); color:var(--ink) }
#footer, body header, .viewer-menu, #guide, #recorder { background:var(--surface); color:var(--ink); border-color:var(--line) }
#hero-play svg { width:32px; height:32px }
#footer { position:relative; padding:0 14px 8px; z-index:30; border-top:1px solid var(--line); font:14px/1.4 system-ui,sans-serif }
#bar { display:flex; align-items:center; gap:4px }
#bar .spacer { flex:1 }
#bar #tr-btn[data-resources] { display:flex; align-items:center; gap:5px }
#tr-btn[data-resources]::after { content:''; width:6px; height:6px; border-radius:50%; background:currentColor }
@media (min-width:1200px) {
  #tr-btn[data-resources]::after { content:attr(data-resources); width:auto; height:auto; background:none; font-size:12px; white-space:nowrap }
}
#footer :is(button,select), header button, #guide button { cursor:pointer; font:inherit; border:0; color:inherit; background:transparent; border-radius:9px; padding:0 8px; min-height:38px }
#footer option { color:CanvasText; background:Canvas }
#footer button:disabled { opacity:.4; cursor:default }
#footer button svg { display:block; width:21px; height:21px; margin:auto }
#footer button:not(.alternate) svg+svg, #footer button.alternate svg:first-child { display:none }
#footer button:enabled:hover, #footer select:hover, header button:enabled:hover { background:#8596ad30 }
#footer #play-btn, #footer button[aria-pressed=true], #companion-host .svc-word-active, #companion-host .svc-tab.active, header button[aria-pressed=true] { background:var(--svc-accent); color:var(--accent-ink) }
#footer #play-btn { border-radius:50%; width:38px; flex:none }
#bar #chapter-pill, #time-label, #source-pill { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:20vw }
#time-label { font-size:12px; font-variant-numeric:tabular-nums }
#viewer-logo { max-width:8vw; max-height:30px; object-fit:contain; margin-right:6px }
#volume { width:80px; accent-color:var(--svc-accent); vertical-align:middle }
.viewer-menu, #guide { border:1px solid var(--line); border-radius:14px; padding:10px; box-shadow:0 10px 40px #0005; max-height:85dvh; overflow:auto }
.viewer-menu { position:absolute; right:10px; bottom:54px; width:min(268px,calc(100vw - 20px)); max-height:calc(100dvh - 66px); z-index:40 }
.viewer-menu.share-menu { width:min(316px,calc(100vw - 20px)); padding:12px }
#footer .viewer-menu :is(button,label,a):not([hidden]), #compact-tools span { display:flex; width:100%; align-items:center; justify-content:space-between; padding:0 12px; min-height:40px; color:inherit }
#footer .share-menu .share-title { font-weight:700; font-size:13px; padding:2px 6px 8px; opacity:.9 }
#footer .share-menu label.share-opt:not([hidden]) { justify-content:flex-start; gap:10px; padding:0 8px; min-height:36px; border-radius:8px; cursor:pointer; font-size:13px }
#footer .share-menu label.share-opt:hover { background:#8596ad22 }
#footer .share-menu .share-opt input { accent-color:var(--svc-accent); width:15px; height:15px; margin:0; flex:none }
#footer .share-menu .share-opt span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
#share-url { display:block; width:100%; margin:8px 0 10px; padding:7px 10px; border-radius:8px; border:1px solid var(--line); background:var(--canvas); color:var(--ink); font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace }
#footer #share-copy-btn { justify-content:center; font-weight:700; background:var(--svc-accent); color:var(--accent-ink); border-radius:9px; min-height:38px }
#footer #share-copy-btn:hover { filter:brightness(1.06) }
#guide { padding:24px; line-height:1.9 }
#guide::backdrop { background:#0009 }
body :focus-visible { outline:3px solid currentColor; outline-offset:-3px }
#workspace { position:relative }
#workspace.panel-open { grid-template-columns:minmax(0,1fr) clamp(300px,var(--panel-width,370px),55vw); grid-template-rows:minmax(0,1fr) }
#divider { position:absolute; right:clamp(300px,var(--panel-width,370px),55vw); top:0; bottom:0; width:10px; transform:translateX(50%); -webkit-user-select:none; user-select:none; touch-action:none; cursor:col-resize; z-index:12 }
#workspace:has(#divider:active) { -webkit-user-select:none; user-select:none }
#divider:hover, #divider:focus-visible { background:var(--svc-accent) }
#workspace:not(.panel-open) #divider { display:none }
#companion-host .svc-para { font-size:15px; line-height:1.75 }
#companion-host .svc-word-active { border-radius:4px; font-weight:inherit }
[data-theme=light] #companion-host :is(.svc-panel,.svc-head,.svc-body,.svc-chapter,.svc-search,button) { background:var(--surface); color:var(--ink) }
[data-theme=light] #companion-host :is(.svc-panel,.svc-body) :is(span,p,a,div):not(.svc-word-active) { color:var(--ink) }
[data-theme=light] #companion-host :is(.svc-link,.svc-snippet-head,.svc-snippet) { background:#e2e8f0; color:var(--ink) }
[data-theme=light] #companion-host .svc-snippet-code { color:var(--ink) }
[data-theme=light] #companion-host .svc-tab.active { background:var(--svc-accent); color:var(--accent-ink) }
[data-theme=light] #companion-host .svc-word-future { opacity:.72 }
[data-theme=light] header :is(#deck,#status,#pacing) { color:var(--ink) }
.cinema header { display:none }
.cinema body:has(header) { grid-template-rows:minmax(0,1fr) auto }
.cinema #stage-wrap, .cinema main { padding:0 }
.cinema.idle #footer { position:absolute; bottom:0; width:100% }
#companion-host .svc-chapter.active { border-color:var(--svc-accent) }
#companion-host .svc-chapter-num { color:var(--accent-ink); background:var(--svc-accent) }
[data-theme=light] #companion-host .svc-panel span.svc-chapter-num { color:var(--accent-ink) }
#footer .viewer-menu button[aria-pressed=true] { color:var(--accent-ink) }
.idle #footer:not(:has(:focus-visible)) { opacity:0; pointer-events:none }
@media (max-width:960px) {
  #divider { display:none }
  #workspace.panel-open { grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(0,1fr) minmax(0,1fr) }
  #footer { padding:0 5px 5px }
  #bar { gap:0 }
  #companion-host :is(.svc-close,.svc-tab) { min-height:36px }
  #companion-host .svc-close { min-width:36px }
  #companion-host .svc-search { font-size:16px }
  #footer .svc-scrub { height:36px }
  #footer #bar button, #footer select { min-width:44px; min-height:44px }
  #volume-slot:empty, #speed-slot:empty, #bar #viewer-logo { display:none }
  #bar #chapter-pill { max-width:12vw }
  #companion-host .svc-head { gap:4px; padding:5px }
  body header { padding:4px; gap:4px }
  header .brand, header #deck, header #pacing { display:none }
  #stage #preview-captions, #stage-wrap #captions { font-size:clamp(11px,3vw,15px); bottom:4px; width:max-content; max-width:95%; padding:2px 6px }
}
@media (max-width:960px) and (orientation:landscape) {
  #workspace.panel-open { grid-template-columns:minmax(0,1fr) clamp(min(265px,55vw),42vw,340px); grid-template-rows:minmax(0,1fr) }
}
@media (max-width:720px) {
  #bar :is(#prev-ch-btn,#next-ch-btn,#chapter-pill) { display:none }
  #time-label { max-width:calc(100vw - 368px); margin-left:6px }
  #footer #bar #play-btn { width:44px }
}
@media (max-width:560px) {
  #bar #fs-stage-btn { display:none }
  #footer #bar button { min-width:36px; padding:0 5px }
  #footer #bar #play-btn { width:38px }
  #time-label { max-width:none; margin-left:4px; font-size:11px }
}
`;
