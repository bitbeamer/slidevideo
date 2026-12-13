<script setup>
import Globe from './Globe.vue'
defineProps({ step: Number })
</script>

<template>
  <svg viewBox="0 0 1000 562.5" :class="{ aligned: step >= 1, casting: step >= 2 }">
    <defs>
      <radialGradient id="lunar"><stop stop-color="#384457"/><stop offset="1" stop-color="#0d1122"/></radialGradient>
      <linearGradient id="rays"><stop stop-color="#ffc169" stop-opacity=".7"/><stop offset="1" stop-color="#ffb751" stop-opacity="0"/></linearGradient>
      <radialGradient id="flare"><stop stop-color="#ffc05e"/><stop offset="1" stop-color="#ff8529" stop-opacity="0"/></radialGradient>
    </defs>
    <text class="tag" x="68" y="67">Solar eclipse</text>
    <text x="930" y="67" text-anchor="end" fill="#9db0c7" class="scale">Not to scale</text>
    <g stroke="url(#rays)" fill="none">
      <path v-for="n in 9" :key="n" :d="'M110 '+(146+23*n)+'H920'" stroke-width="1"/>
    </g>
    <circle cx="110" cy="261" r="220" fill="url(#flare)" />
    <foreignObject x="-1" y="150" width="222" height="222"><div class="photosphere" style="width:100%;height:100%;border-radius:50%"></div></foreignObject>
    <Globe uid="small" x="707" y="152" width="218" height="218" />
    <g class="beam">
      <path d="M554 235L814 151Q620 258 814 371L554 287Z" fill="#020510" opacity=".58"/>
      <path d="M110 150L554 235L714 253M110 372L554 287L714 269" stroke="#ffce80" stroke-opacity=".68" stroke-dasharray="4 5" fill="none" />
      <path d="M554 235L714 253V269L554 287Z" fill="#01030a"/>
      <ellipse cx="713" cy="261" rx="6" ry="10" stroke="#ffdda5" stroke-width="2" fill="#01030a"/>
    </g>
    <g class="orbiter">
      <circle cx="554" cy="261" r="26" fill="url(#lunar)" stroke="#d6b890" stroke-width="1.2"/>
      <text class="legend" x="554" y="322" text-anchor="middle">Moon</text>
    </g>
    <g text-anchor="middle">
      <text class="legend" x="110" y="417">Sun</text>
      <text class="legend" x="816" y="417">Earth</text>
    </g>
  </svg>
</template>

<style scoped>
.orbiter { transform:translate(18px,-110px) }
.aligned .orbiter { transform:translate(0); transition:transform 1.8s cubic-bezier(.25,.55,.3,1) }
.beam { opacity:0 }
.casting .beam { opacity:1; transition:opacity .85s }
</style>
