<script setup lang="ts">
withDefaults(defineProps<{
  tone?: 'rule' | 'myth' | 'penalty' | 'tip'
  label?: string
}>(), {
  tone: 'rule',
  label: 'Key rule',
})
</script>

<template>
  <aside class="ut-callout" :class="`tone-${tone}`">
    <span class="ut-callout-badge">{{ label }}</span>
    <div class="ut-callout-body"><slot /></div>
  </aside>
</template>
