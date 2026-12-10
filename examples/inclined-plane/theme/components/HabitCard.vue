<script setup lang="ts">
withDefaults(defineProps<{
  step: string
  pill: string
  tag: string
  title: string
  tone?: 'cobalt' | 'gold' | 'rose' | 'mint'
}>(), {
  tone: 'cobalt',
})
</script>

<template>
  <article class="ob-habit-card" :class="`tone-${tone}`">
    <div class="ob-habit-top">
      <div class="ob-habit-badge">
        <span class="ob-habit-num">{{ step }}</span>
        <span class="ob-habit-pill">{{ pill }}</span>
      </div>
      <span class="ob-habit-tag">{{ tag }}</span>
    </div>
    <h3 class="ob-habit-title">{{ title }}</h3>
    <div class="ob-habit-body">
      <slot />
    </div>
  </article>
</template>
