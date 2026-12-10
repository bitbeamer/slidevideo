<script setup lang="ts">
withDefaults(defineProps<{
  kicker?: string
  stat?: string
  section?: string
  surface?: 'paper' | 'deep' | 'dark'
  brand?: boolean
  deckLabel?: string
}>(), {
  kicker: '',
  stat: '',
  section: '',
  surface: 'dark',
  brand: true,
  deckLabel: '',
})
</script>

<template>
  <div class="slidev-layout sv-slide sv-fact" :class="`surface-${surface}`">
    <BrandHeader :dark="surface === 'dark'" :brand="brand" :deck-label="deckLabel" :section="section" />
    <main class="sv-fact-stage">
      <p v-if="kicker" class="sv-kicker">{{ kicker }}</p>
      <div v-if="stat" class="sv-fact-number">{{ stat }}</div>
      <slot />
    </main>
    <div />
  </div>
</template>
