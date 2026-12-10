<script setup lang="ts">
withDefaults(defineProps<{
  kicker?: string
  heading?: string
  subtitle?: string
  section?: string
  cols?: 2 | 3
  surface?: 'paper' | 'deep' | 'dark'
  brand?: boolean
  deckLabel?: string
}>(), {
  kicker: '',
  heading: '',
  subtitle: '',
  section: '',
  cols: 3,
  surface: 'paper',
  brand: true,
  deckLabel: '',
})
</script>

<template>
  <div class="slidev-layout sv-slide sv-grid" :class="`surface-${surface}`">
    <BrandHeader :dark="surface === 'dark'" :brand="brand" :deck-label="deckLabel" :section="section" />
    <main class="sv-main">
      <div v-if="kicker || heading || subtitle" class="sv-header-block">
        <p v-if="kicker" class="sv-kicker">{{ kicker }}</p>
        <h1 v-if="heading">{{ heading }}</h1>
        <p v-if="subtitle">{{ subtitle }}</p>
      </div>
      <div :class="Number(cols) === 2 ? 'sv-cards-grid-2' : 'sv-cards-grid-3'">
        <slot />
      </div>
    </main>
    <div />
  </div>
</template>
