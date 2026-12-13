<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{
  clicks?: number;
}>(), {
  clicks: 0,
});

const phase = computed(() => {
  if (props.clicks <= 0) return 'exploded';
  if (props.clicks === 1) return 'approach';
  if (props.clicks === 2) return 'covered';
  return 'corona';
});
</script>

<template>
  <div id="eclipse-stage" class="tot-eclipse-stage" :class="`is-${phase}`">
    <div class="tot-eclipse-bar">
      <div class="tot-dots"><span /><span /><span /></div>
      <span class="tot-bar-title">Solar.vue</span>
      <span class="tot-bar-tag">{{ phase === 'exploded' ? '4 PNG layers' : `phase: ${phase}` }}</span>
    </div>

    <div class="tot-eclipse-viewport">
      <!-- Exploded 4-layer view ($clicks === 0) collapsing smoothly into registered composite ($clicks >= 1) -->
      <div class="tot-exploded-plate tot-plate--sky">
        <span class="tot-plate-label">01 · sky.png</span>
      </div>
      <div class="tot-exploded-plate tot-plate--corona">
        <span class="tot-plate-label">02 · corona.png</span>
      </div>
      <div class="tot-exploded-plate tot-plate--disc">
        <span class="tot-plate-label">03 · disc.png</span>
      </div>
      <div class="tot-exploded-plate tot-plate--moon">
        <span class="tot-plate-label">04 · moon.png</span>
      </div>

      <!-- Registered live Totality Solar composite ($clicks >= 1) -->
      <div class="tot-solar-live">
        <div class="tot-sun">
          <div class="tot-streamers" />
          <div class="tot-glow" />
          <div class="tot-photosphere" />
          <div class="tot-moon" />
          <div class="tot-bead" />
        </div>
        <div id="eclipse-corona-copy" class="tot-corona-label">
          <div class="tot-serif">Corona</div>
          <span class="tot-definition">Outer atmosphere</span>
        </div>
      </div>
    </div>
  </div>
</template>
