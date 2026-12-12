<script setup lang="ts">
withDefaults(defineProps<{
  mood?: 'hero' | 'editorial' | 'tension' | 'code' | 'agents' | 'direction' | 'deliverables' | 'closing';
}>(), {
  mood: 'editorial',
});
</script>

<template>
  <div class="ambient-canvas" :class="`ambient--${mood}`" aria-hidden="true">
    <div class="ambient-glow ambient-glow--lime" />
    <div class="ambient-glow ambient-glow--cyan" />
    <div class="ambient-glow ambient-glow--coral" />
    <div class="ambient-beam" />
    <div class="ambient-grid" />
    <div class="ambient-grain" />
    <div class="ambient-vignette" />
  </div>
</template>
