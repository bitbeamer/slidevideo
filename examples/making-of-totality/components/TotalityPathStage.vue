<script setup lang="ts">
withDefaults(defineProps<{
  clicks?: number;
}>(), {
  clicks: 0,
});
</script>

<template>
  <div id="choreo-stage" class="tot-path-stage" :class="{ 'has-shadow': clicks >= 1 }">
    <div class="tot-eclipse-bar">
      <div class="tot-dots"><span /><span /><span /></div>
      <span class="tot-bar-title">totality &nbsp;·&nbsp; alignment + path</span>
      <span class="tot-bar-tag">word cues · laser · camera</span>
    </div>

    <div class="tot-path-canvas">
      <div class="tot-body-sun" />

      <!-- Shadow cone from Moon to Earth -->
      <svg class="tot-shadow-svg" viewBox="0 0 680 340">
        <g class="tot-cone-group">
          <path d="M254 114 L478 58 Q408 158 478 258 L254 202 Z" fill="#050912" fill-opacity="0.6" />
          <path d="M254 114 L462 153 V166 L254 202 Z" fill="#010308" />
          <path d="M40 42 L462 153 M40 274 L462 166" stroke="#ffd398" stroke-width="1.35" stroke-opacity="0.85" fill="none" />
        </g>
      </svg>

      <div class="tot-body-moon" />

      <div id="earth-zone" class="tot-body-earth">
        <svg class="tot-earth-track" viewBox="0 0 210 210">
          <path d="M22 142 Q94 88 176 50" fill="none" stroke="#030814" stroke-width="10" opacity="0.84" />
          <path d="M22 142 Q94 88 176 50" fill="none" stroke="#ffe0a2" stroke-width="2.6" />
        </svg>
        <!-- Exact DOM waypoints along M22 142 Q94 88 176 50 (viewBox 210x210) so laser tracks with 0px offset -->
        <span id="track-p1" class="tot-track-wp" style="left: 10.5%; top: 67.6%" />
        <span id="track-p2" class="tot-track-wp" style="left: 27.9%; top: 55.2%" />
        <span id="track-p3" class="tot-track-wp" style="left: 46.0%; top: 43.8%" />
        <span id="track-p4" class="tot-track-wp" style="left: 64.7%; top: 33.3%" />
        <span id="track-p5" class="tot-track-wp" style="left: 83.8%; top: 23.8%" />
        <span id="umbra-marker" class="tot-umbra-marker" />
      </div>

      <!-- Partial eclipse callout badge outside the narrow path -->
      <div id="partial-card" class="tot-partial-callout">
        <div class="tot-mini-crescent"><div class="tot-mini-moon" /></div>
        <div>
          <div class="tot-partial-kicker">Just outside</div>
          <div class="tot-partial-title">Partial eclipse</div>
        </div>
      </div>

      <!-- Stationary celestial legend for word-by-word highlight -->
      <div id="celestial-legend" class="tot-legend">
        <span>Sun</span>
        <span>Moon</span>
        <span>Earth</span>
      </div>
    </div>
  </div>
</template>
