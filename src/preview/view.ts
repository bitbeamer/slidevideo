import { viewerBar, viewerCss } from '../viewer.js';
import { stampFontFaceCss } from '../stamp-fonts.js';

const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none"><rect x="0.75" y="0.75" width="46.5" height="46.5" rx="11.25" fill="#121C26" stroke="#243648" stroke-width="1.5"/><rect x="4.5" y="17" width="22" height="18" rx="3.5" fill="#3D6080"/><rect x="9.5" y="13" width="24" height="21" rx="4" fill="#D8FF69"/><path d="M18.5 18.5L27.5 23.5L18.5 28.5V18.5Z" fill="#101820"/><rect x="36.5" y="16.5" width="3.2" height="15" rx="1.6" fill="#D8FF69"/><rect x="41.5" y="20" width="2.6" height="8" rx="1.3" fill="#FF6B4A"/></svg>`;
const logoDataUri = `data:image/svg+xml,${encodeURIComponent(logoSvg)}`;
const loadingSplashSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 150" fill="none"><g transform="translate(152 10) scale(1.16)"><rect x="0.75" y="0.75" width="46.5" height="46.5" rx="11.25" fill="#121C26" stroke="#2A3F54" stroke-width="1.5"/><rect x="4.5" y="17" width="22" height="18" rx="3.5" fill="#3D6080"/><rect x="9.5" y="13" width="24" height="21" rx="4" fill="#D8FF69"/><path d="M18.5 18.5L27.5 23.5L18.5 28.5V18.5Z" fill="#101820"/><rect x="36.5" y="16.5" width="3.2" height="15" rx="1.6" fill="#D8FF69"/><rect x="41.5" y="20" width="2.6" height="8" rx="1.3" fill="#FF6B4A"/></g><text x="180" y="96" text-anchor="middle" fill="#E9EDF1" font-family="Inter,system-ui,sans-serif" font-size="24" font-weight="700" letter-spacing="-0.8">SlideVideo</text><text x="180" y="118" text-anchor="middle" fill="#D8FF69" font-family="Inter,system-ui,sans-serif" font-size="13" font-weight="600" letter-spacing="0.4">slidevideo.dev</text><text x="180" y="140" text-anchor="middle" fill="#8C99A6" font-family="Inter,system-ui,sans-serif" font-size="12">Loading presentation…</text></svg>`;
export const loadingSplashUri = `data:image/svg+xml,${encodeURIComponent(loadingSplashSvg)}`;

export const playerPage = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Storyboard preview · SlideVideo</title>
<link rel="icon" type="image/svg+xml" href="${logoDataUri}">
<style>
${stampFontFaceCss()}
:root { color-scheme: dark; font: 15px Inter, system-ui, sans-serif; color: #e9edf1; background: #111419; --svc-accent: #adedd6; }
* { box-sizing: border-box }
body { margin: 0; height: 100dvh; overflow: hidden; display: grid; grid-template-rows: auto minmax(0, 1fr) auto }
header { padding: .75rem clamp(1rem, 3vw, 2.5rem); background: #191d23 }
header { display: flex; align-items: center; gap: .6rem }
header { border-bottom: 1px solid #333942; justify-content: space-between }
.header-left { display: flex; align-items: center; gap: .75rem; min-width: 0 }
.header-actions { display: flex; align-items: center; gap: .5rem; flex-wrap:wrap; justify-content:flex-end }
.brand { display: inline-flex; align-items: center; gap: .55rem; flex: none }
.brand svg { width: 28px; height: 28px; flex: 0 0 auto; display: block }
header strong { letter-spacing: -.045em; font-size: 1.1rem }
#deck { color: #b7c0c9; padding-left: .75rem; border-left: 1px solid #525964; overflow-wrap: anywhere; font-size: .92rem }
.workspace { display: grid; grid-template-columns: minmax(0, 1fr); min-height: 0; min-width: 0; overflow: hidden }
main { display: grid; place-items: center; min-height: 0; min-width: 0; padding: clamp(.5rem, 1.5vw, 1.5rem); container-type: size }
#stage { position: relative; width: min(100cqi, calc(100cqb * var(--ratio, 1.7778))); max-height: 100cqb; aspect-ratio: var(--ratio, 1.7778); background: #090b0d; overflow: hidden; box-shadow: 0 8px 32px #0005; cursor: pointer }
#stage[data-clickable="false"] { cursor: default }
#stage > * { transition: opacity .18s ease }
#stage[data-loading="true"] > * { opacity: 0 }
#stage[data-loading="true"]::after { content: ""; position: absolute; inset: 0; background: url("${loadingSplashUri}") center / min(360px, 72%) no-repeat, radial-gradient(circle at 50% 45%, #16212c 0%, #090b0d 72%); z-index: 20; pointer-events: none }
#stage:fullscreen, #stage:-webkit-full-screen { width: min(100vw, calc(100vh * var(--ratio, 1.7778))); height: min(100vh, calc(100vw / var(--ratio, 1.7778))); max-height: 100vh; margin: auto; box-shadow: none }
iframe, canvas { display: block; width: 100%; height: 100%; border: 0; object-fit: contain }
iframe { pointer-events: none }
#companion-host { display: none; min-height: 0; min-width: 0; border-left: 1px solid #333942; overflow: hidden }
.workspace.panel-open #companion-host { display: block }
#recorder button { font: inherit; font-weight: 600; font-size: .88rem; border: 1px solid #48515c; border-radius: .45rem; color: inherit; background: #272e36; padding: .45rem .75rem; cursor: pointer }
#recorder button:hover:not(:disabled) { background: #333c47 }
#preview-captions { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); max-width: min(820px, calc(100% - 32px)); padding: 6px 14px; border-radius: 8px; background: rgba(15, 23, 42, 0.88); color: #f8fafc; font-size: 15px; line-height: 1.4; text-align: center; pointer-events: none; display: none; z-index: 25 }
#recorder button:disabled { opacity: .42; cursor: default }
#status, #pacing { color: #bbc4ce; font-size: .9rem }
[data-error] #status { color: #ffb9ad }
#recorder { max-width: min(32rem, 90vw); background: #191d23; border: 1px solid #46515b; border-radius: 1rem; color: inherit; padding: 1.5rem }
#recorder::backdrop { background: #000a }
#recorder p { font-size: 1.25rem; line-height: 1.5; white-space: pre-wrap }
#recorder output { display: block; margin: 1rem 0 }
#recorder audio { width: 100% }
#recorder select { font: inherit; padding: .3rem }
#accept:enabled { color: #111419; background: var(--svc-accent) }
#pacing { font-size:.85rem; max-width:30vw; overflow:auto; max-height:3em; margin:0 }
${viewerCss}
</style></head>
<body><header><div class="header-left"><span class="brand">${logoSvg.replace('<svg ', '<svg aria-hidden="true" ')}<strong>SlideVideo</strong></span><span id="deck">Storyboard preview</span></div><p id="pacing" hidden></p><span id="status" role="status">Loading presentation…</span>
<div class="header-actions"><button id="preview-voice" aria-pressed="false" hidden>Preview voice</button><button id="record" hidden>Record</button><button id="reload" title="Reload storyboard (R)">Reload</button></div></header>
<div id="workspace" class="workspace panel-open"><main><div id="stage" data-loading="true"></div></main><div id="companion-host"></div></div>
${viewerBar(true)}
<dialog id="recorder" aria-label="Record narration">
<label>Segment <select></select></label><p></p><audio controls hidden></audio><output></output>
<button id="take">Start recording</button> <button id="accept" disabled>Accept</button> <button id="cancel">Cancel</button>
</dialog>
<script type="module" src="/preview/player.js"></script></body></html>`;
