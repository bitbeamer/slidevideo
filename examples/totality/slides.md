---
theme: default
title: Totality
name: twilight
canvasWidth: 1000
colorSchema: dark
clicks: 0
---

<div class="film intro">
<Solar phase="opening" />
<div class="title"><small>A solar eclipse</small><h1>Totality</h1></div>
</div>

---
name: alignment
clicks: 2
---

<div class="film">
<Shadow :step="$clicks" />
</div>

---
name: path
clicks: 2
---

<div class="film">
<Track :step="$clicks" />
</div>

---
name: eclipse
clicks: 3
---

<div class="film closeup">
<Solar :phase="['approach','covered','corona','return'][$clicks]" />
</div>
