---
theme: default
title: Totality
name: twilight
canvasWidth: 1000
colorSchema: dark
clicks: 0
---

<div class="film intro">
<div class="title"><small>A solar eclipse</small><h1>Totality</h1></div>
</div>

---
name: alignment
clicks: 1
---

<div class="film alignment">
<small v-click.hide="1">Solar eclipse &nbsp; / &nbsp; Not to scale</small>
<div class="photosphere"></div>
<div class="planet"></div>
<svg v-click="1" class="shadow" viewBox="0 0 1000 562.5">
<path d="M470 174 L723 100 Q607 242 723 384 L470 310 Z" fill="#060911" fill-opacity=".54"/>
<path d="M470 174 L687 233 V251 L470 310 Z" fill="#010308"/>
<path d="M54 61 L687 233 M54 423 L687 251" stroke="#ffd398" stroke-width="1.5" fill="none" />
<ellipse cx="687" cy="242" rx="8" ry="11" fill="#02040a" stroke="#ffdb9c" stroke-width="2"/>
</svg>
<div class="lunar"></div>
<div v-click.hide="1" class="legend serif"><span>Sun</span><span>Moon</span><span>Earth</span></div>
</div>

---
name: path
clicks: 1
---

<div class="film path">
<div class="planet"></div>
<svg viewBox="0 0 1000 562.5">
<path d="M40 378 Q254 228 498 126" fill="none" stroke="#030814" stroke-width="14" opacity=".8"/>
<path d="M40 378 Q254 228 498 126" fill="none" stroke="#ffe0a2" stroke-width="3"/>
<path d="M320 209 L502 107 H595" fill="none" stroke="#ffe0a2"/>
<circle cx="320" cy="209" r="6" fill="#020815" stroke="#ffe0a2" stroke-width="2"/>
</svg>
<div class="inside"><small>Path of totality</small><div class="serif">A narrow path</div></div>
<div v-click="1" class="outside">
<svg viewBox="0 0 1000 562.5">
<path d="M326 260 L507 319 H592" fill="none" stroke="#fff9ed"/>
<circle cx="326" cy="260" r="6" fill="#fff9ed" stroke="#071325" stroke-width="2"/>
</svg>
<div class="crescent photosphere"><div class="lunar"></div></div>
<div class="partial"><small>Just outside</small><div class="serif">Partial eclipse</div></div>
</div>
<small class="scale">Illustrative path</small>
</div>

---
name: eclipse
clicks: 3
---

<div class="film closeup">
<Solar :phase="['approach','covered','corona','return'][$clicks]" />
</div>

---
name: close
clicks: 0
---

<div class="film end">
<Solar phase="credit" />
<div class="brand"><img src="/logo.svg" alt="" />SlideVideo</div>
<div class="address"><a href="https://slidevideo.dev/" target="_blank" rel="noopener noreferrer">slidevideo.dev</a></div>
</div>
