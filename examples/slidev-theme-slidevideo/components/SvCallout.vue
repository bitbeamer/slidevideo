<script setup lang="ts">
withDefaults(defineProps<{
  badge?: string
}>(), {
  badge: 'Note',
})
</script>

<template>
  <div class="sv-callout">
    <span v-if="badge" class="sv-callout-badge">{{ badge }}</span>
    <div><slot /></div>
  </div>
</template>
