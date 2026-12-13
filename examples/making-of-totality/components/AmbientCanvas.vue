<script setup lang="ts">
withDefaults(defineProps<{
  mood?: 'hero' | 'eclipse' | 'effects' | 'sound' | 'closing';
}>(), {
  mood: 'hero',
});
</script>

<template>
  <div class="ambient-canvas" :class="`ambient--${mood}`" aria-hidden="true">
    <div class="ambient-glow ambient-glow--gold" />
    <div class="ambient-glow ambient-glow--lime" />
    <div class="ambient-glow ambient-glow--cyan" />
    <div class="ambient-grid" />
    <div class="ambient-grain" />
    <div class="ambient-vignette" />
  </div>
</template>
