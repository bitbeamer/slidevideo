<script setup>
import Globe from './Globe.vue'
defineProps({ step: Number })
</script>

<template>
  <div class="track" :class="{ mapped: step >= 1, partial: step >= 2 }">
    <svg viewBox="0 0 1000 562.5">
      <defs>
        <linearGradient id="track-color">
          <stop stop-color="#fbb35b" stop-opacity=".2"/>
          <stop offset=".45" stop-color="#fff5b4"/>
          <stop offset="1" stop-color="#fcc86a" stop-opacity=".5"/>
        </linearGradient>
        <mask id="cutout">
          <circle cx="665" cy="324" r="44" fill="white"/>
          <circle cx="650" cy="319" r="46" fill="black"/>
        </mask>
      </defs>
      <Globe uid="map" x="55" y="52" width="420" height="420" />
      <g fill="none" class="route">
        <path d="M75 354 Q238 183 455 173" stroke="#010818" opacity=".8" stroke-width="14"/>
        <path d="M75 354 Q238 183 455 173" stroke="url(#track-color)" stroke-width="6"/>
      </g>
      <g class="inside">
        <path d="M260 222 L407 118 H530" fill="none" stroke="#ffdfa1" stroke-width="1.3"/>
        <circle cx="260" cy="222" r="8" fill="#060815" stroke="#ffdfa1" stroke-width="3"/>
        <text x="550" y="123" class="tag">Inside the path</text>
        <text x="547" y="184" class="map-title">Total eclipse</text>
      </g>
      <g class="outside">
        <path d="M282 274 L427 323 H593" fill="none" stroke="#fff9ed" stroke-width="1.3"/>
        <circle cx="282" cy="274" r="7" fill="#fff9ed" stroke="#193552" stroke-width="3"/>
        <circle cx="665" cy="324" r="55" fill="#010308" stroke="#475362"/>
        <circle cx="665" cy="324" r="44" fill="#ffda7e" mask="url(#cutout)"/>
        <text x="745" y="308" class="tag">Outside</text>
        <text x="744" y="352" class="map-subtitle">Partial eclipse</text>
      </g>
      <text x="265" y="489" text-anchor="middle" fill="#94acbc" class="scale">Illustrative path</text>
    </svg>
  </div>
</template>

<style scoped>
svg { fill:#fff9ed }
.route { stroke-dasharray:520; stroke-dashoffset:520 }
.mapped .route { stroke-dashoffset:0; transition:stroke-dashoffset 1.4s ease-in-out }
.inside,.outside { opacity:0 }
.mapped .inside { opacity:1; transition:opacity .55s .65s }
.partial .outside { opacity:1; transition:opacity .65s }
</style>
