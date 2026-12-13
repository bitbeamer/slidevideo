<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{
  variant?: 'hero' | 'compass';
  progressive?: boolean;
  clicks?: number;
  active?: number[];
  bridgeLabel?: string;
}>(), {
  variant: 'hero',
  progressive: false,
  clicks: 3,
  active: () => [1, 2, 3],
  bridgeLabel: '',
});

const isShown = (layer: number) => {
  if (!props.progressive) return true;
  if (layer === 1) return true;
  if (layer === 2) return props.clicks >= 1;
  return props.clicks >= 2;
};

const isLit = (layer: number) => props.active.includes(layer);
const hasBridge12 = computed(() => props.variant === 'compass' && isLit(1) && isLit(2));
const hasBridge23 = computed(() => props.variant === 'compass' && isLit(2) && isLit(3));
</script>

<template>
  <div
    class="sv-layer-stack"
    :class="[`sv-layer-stack--${variant}`]"
  >
    <div class="sv-layer-stack__halo" aria-hidden="true" />
    <div class="sv-layer-stack__rail" aria-hidden="true" />

    <!-- Bridge indicators showing where capabilities meet in compass mode -->
    <div v-if="hasBridge23" class="sv-layer-bridge sv-layer-bridge--top" aria-hidden="true" />
    <div v-if="hasBridge12" class="sv-layer-bridge sv-layer-bridge--bottom" aria-hidden="true" />

    <!-- Layer 1 (Bottom): Slides -->
    <div
      class="sv-layer-item sv-layer-item--1"
      :class="{
        'is-hidden': !isShown(1),
        'is-dim': variant === 'compass' && !isLit(1),
        'is-lit': variant === 'compass' && isLit(1),
      }"
    >
      <img src="/layers/layer-1-slides.png" alt="Slides layer" />
      <span class="sv-layer-pill sv-layer-pill--left sv-layer-pill--cyan">01 · SLIDES</span>
    </div>

    <!-- Layer 2 (Middle): Speech & Sound -->
    <div
      class="sv-layer-item sv-layer-item--2"
      :class="{
        'is-hidden': !isShown(2),
        'is-dim': variant === 'compass' && !isLit(2),
        'is-lit': variant === 'compass' && isLit(2),
      }"
    >
      <img src="/layers/layer-2-sound.png" alt="Speech and sound layer" />
      <span class="sv-layer-pill sv-layer-pill--right sv-layer-pill--coral">02 · SPEECH &amp; SOUND</span>
    </div>

    <!-- Layer 3 (Top): Effects & Camera -->
    <div
      class="sv-layer-item sv-layer-item--3"
      :class="{
        'is-hidden': !isShown(3),
        'is-dim': variant === 'compass' && !isLit(3),
        'is-lit': variant === 'compass' && isLit(3),
      }"
    >
      <img src="/layers/layer-3-effects.png" alt="Effects and camera layer" />
      <span class="sv-layer-pill sv-layer-pill--left sv-layer-pill--lime">03 · EFFECTS</span>
    </div>

    <div v-if="bridgeLabel" class="sv-layer-caption">
      {{ bridgeLabel }}
    </div>
  </div>
</template>
