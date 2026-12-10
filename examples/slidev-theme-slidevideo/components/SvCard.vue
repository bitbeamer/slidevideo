<script setup lang="ts">
withDefaults(defineProps<{
  title?: string
  tag?: string
  pill?: string
  tone?: 'work' | 'product' | 'life' | 'lime' | 'coral' | 'contrast-bad' | 'contrast-good' | 'neutral'
}>(), {
  title: '',
  tag: '',
  pill: '',
  tone: 'neutral',
})
</script>

<template>
  <article class="sv-card" :class="tone === 'contrast-bad' || tone === 'contrast-good' ? `tone-${tone}` : ''">
    <div v-if="pill || tag" class="sv-card-head">
      <span v-if="pill" class="sv-pill" :class="`tone-${tone === 'contrast-bad' ? 'coral' : tone === 'contrast-good' ? 'lime' : tone === 'neutral' ? 'work' : tone}`">{{ pill }}</span>
      <span v-if="tag" class="sv-card-tag">{{ tag }}</span>
    </div>
    <h3 v-if="title">{{ title }}</h3>
    <div class="sv-card-body">
      <slot />
    </div>
  </article>
</template>
