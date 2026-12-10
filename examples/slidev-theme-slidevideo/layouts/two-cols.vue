<script setup lang="ts">
withDefaults(defineProps<{
  kicker?: string
  heading?: string
  section?: string
  ratio?: '1:1' | '5:7' | '7:5'
  surface?: 'paper' | 'deep' | 'dark'
  brand?: boolean
  deckLabel?: string
}>(), {
  kicker: '',
  heading: '',
  section: '',
  ratio: '1:1',
  surface: 'paper',
  brand: true,
  deckLabel: '',
})
</script>

<template>
  <div class="slidev-layout sv-slide sv-two-cols" :class="`surface-${surface}`">
    <BrandHeader :dark="surface === 'dark'" :brand="brand" :deck-label="deckLabel" :section="section" />
    <main class="sv-main">
      <div v-if="kicker || heading" class="sv-header-block">
        <p v-if="kicker" class="sv-kicker">{{ kicker }}</p>
        <h1 v-if="heading">{{ heading }}</h1>
      </div>
      <div
        class="sv-cols-grid"
        :class="ratio === '5:7' ? 'sv-cols-5-7' : ratio === '7:5' ? 'sv-cols-7-5' : 'sv-cols-1-1'"
      >
        <div class="sv-col-left"><slot /></div>
        <div class="sv-col-right"><slot name="right" /></div>
      </div>
    </main>
    <div />
  </div>
</template>
