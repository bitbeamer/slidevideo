import { stampFontFaceCss } from '../stamp-fonts.js';

const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none"><rect x="0.75" y="0.75" width="46.5" height="46.5" rx="11.25" fill="#121C26" stroke="#243648" stroke-width="1.5"/><rect x="4.5" y="17" width="22" height="18" rx="3.5" fill="#3D6080"/><rect x="9.5" y="13" width="24" height="21" rx="4" fill="#D8FF69"/><path d="M18.5 18.5L27.5 23.5L18.5 28.5V18.5Z" fill="#101820"/><rect x="36.5" y="16.5" width="3.2" height="15" rx="1.6" fill="#D8FF69"/><rect x="41.5" y="20" width="2.6" height="8" rx="1.3" fill="#FF6B4A"/></svg>`;
const logoDataUri = `data:image/svg+xml,${encodeURIComponent(logoSvg)}`;

export const playerPage = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Storyboard preview · SlideVideo</title>
<link rel="icon" type="image/svg+xml" href="${logoDataUri}">
<style>
${stampFontFaceCss()}
:root { color-scheme: dark; font: 15px Inter, system-ui, sans-serif; color: #e9edf1; background: #111419 }
* { box-sizing: border-box }
body { margin: 0; height: 100dvh; overflow: hidden; display: grid; grid-template-rows: auto minmax(0, 1fr) auto }
header, footer { padding: .85rem clamp(1rem, 4vw, 4rem); background: #191d23 }
header, .controls, .transport { display: flex; align-items: center; gap: .75rem }
header { border-bottom: 1px solid #333942 }
.brand { display: inline-flex; align-items: center; gap: .55rem }
.brand svg { width: 28px; height: 28px; flex: 0 0 auto; display: block }
header strong { letter-spacing: -.045em; font-size: 1.1rem }
#deck { color: #b7c0c9; padding-left: .75rem; border-left: 1px solid #525964; overflow-wrap: anywhere }
main { display: grid; place-items: center; min-height: 0; min-width: 0; padding: clamp(.5rem, 1.5vw, 1.5rem); container-type: size }
#stage { position: relative; width: min(100cqi, calc(100cqb * var(--ratio, 1.7778))); max-height: 100cqb; aspect-ratio: var(--ratio, 1.7778); background: #090b0d; overflow: hidden; box-shadow: 0 8px 32px #0005; cursor: pointer }
#stage[data-clickable="false"] { cursor: default }
iframe, canvas { display: block; width: 100%; height: 100%; border: 0; object-fit: contain }
iframe { pointer-events: none }
footer { border-top: 1px solid #333942 }
.controls { flex-wrap: wrap; justify-content: space-between }
.transport { flex-wrap: wrap }
button, select { font: inherit; font-weight: 600; border: 1px solid #48515c; border-radius: .45rem; color: inherit; background: #272e36; padding: .5rem .85rem; cursor: pointer }
select { font-weight: 500; max-width: 18rem; text-overflow: ellipsis }
#play { background: #adedd6; border-color: transparent; color: #112a22 }
#mute[aria-pressed="true"] { color: #9aa5b1 }
button:disabled, select:disabled { opacity: .42; cursor: default }
button:focus-visible, select:focus-visible, #timeline:focus-visible { outline: 2px solid #adedd6; outline-offset: 3px }
#clock { font-variant-numeric: tabular-nums; white-space: nowrap }
#timeline { position: relative; height: 1.5rem; display: flex; align-items: center; margin: 0 0 .85rem; cursor: pointer; touch-action: none; user-select: none; border-radius: .25rem }
#timeline[aria-disabled="true"] { opacity: .42; cursor: default; pointer-events: none }
.timeline-track { position: relative; width: 100%; height: .35rem; background: #303742; border-radius: 999px; transition: height .12s ease }
#timeline:hover .timeline-track, #timeline:focus-visible .timeline-track, #timeline.dragging .timeline-track { height: .48rem }
#timeline-fill { position: absolute; inset: 0 auto 0 0; width: 0%; background: #adedd6; border-radius: 999px; pointer-events: none }
#timeline-markers { position: absolute; inset: 0; pointer-events: none }
.scene-marker { position: absolute; top: 50%; transform: translate(-50%, -50%); width: 10px; height: 1.1rem; padding: 0; border: 0; border-radius: 2px; background: transparent; pointer-events: auto; cursor: pointer }
.scene-marker::after { content: ''; position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 2px; height: .75rem; border-radius: 1px; background: #8a96a6; transition: background-color .12s ease, height .12s ease }
.scene-marker:hover::after, .scene-marker:focus-visible::after { background: #ffffff; height: 1rem }
.scene-marker.active::after { background: #adedd6 }
#timeline-thumb { position: absolute; top: 50%; left: 0%; width: .85rem; height: .85rem; border-radius: 50%; background: #adedd6; border: 2px solid #111419; transform: translate(-50%, -50%); pointer-events: none; box-shadow: 0 1px 4px #0008; transition: transform .12s ease }
#timeline:hover #timeline-thumb, #timeline.dragging #timeline-thumb { transform: translate(-50%, -50%) scale(1.18) }
#status, #pacing { color: #bbc4ce }
#pacing { margin: .75rem 0 0; font-size: .9rem }
[data-error] #status { color: #ffb9ad }
@media (max-width: 550px) { .transport { gap: .4rem } #status { width: 100% } }
</style></head>
<body><header><span class="brand">${logoSvg.replace('<svg ', '<svg aria-hidden="true" ')}<strong>SlideVideo</strong></span><span id="deck">Storyboard preview</span></header>
<main><div id="stage"></div></main>
<footer>
<div id="timeline" role="slider" tabindex="0" aria-label="Playback position" aria-valuemin="0" aria-valuemax="1" aria-valuenow="0" aria-valuetext="0:00" aria-disabled="true">
  <div class="timeline-track"><div id="timeline-fill"></div><div id="timeline-markers"></div><div id="timeline-thumb"></div></div>
</div>
<div class="controls"><div class="transport">
<button id="play" disabled>Play</button><button id="pause" disabled>Pause</button><button id="restart" disabled>Replay</button><button id="mute" type="button" aria-pressed="false" disabled>Audio</button><button id="reload" type="button" title="Reload storyboard (R)">Reload</button><select id="scene" aria-label="Jump to scene" disabled></select>
</div><span id="status" role="status">Loading presentation…</span><span id="clock"></span></div><p id="pacing" hidden></p></footer>
<script type="module" src="/preview/player.js"></script></body></html>`;
