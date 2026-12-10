<script setup lang="ts">
withDefaults(defineProps<{
  chapter?: string
  kicker?: string
  section?: string
  surface?: 'deep' | 'paper' | 'dark'
  brand?: boolean
  deckLabel?: string
}>(), {
  chapter: '',
  kicker: '',
  section: '',
  surface: 'deep',
  brand: true,
  deckLabel: '',
})
</script>

<template>
  <div class="slidev-layout sv-slide sv-section" :class="`surface-${surface}`">
    <BrandHeader :dark="surface === 'dark'" :brand="brand" :deck-label="deckLabel" :section="section" />
    <main class="sv-section-stage">
      <div v-if="chapter" class="sv-chapter-num">{{ chapter }}</div>
      <p v-if="kicker" class="sv-kicker">{{ kicker }}</p>
      <slot />
    </main>
    <div />
  </div>
</template>
