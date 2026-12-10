<script setup lang="ts">
withDefaults(defineProps<{
  kicker?: string
  section?: string
  surface?: 'paper' | 'deep' | 'dark'
  brand?: boolean
  deckLabel?: string
}>(), {
  kicker: '',
  section: '',
  surface: 'paper',
  brand: true,
  deckLabel: '',
})
</script>

<template>
  <div class="slidev-layout sv-slide sv-default" :class="`surface-${surface}`">
    <BrandHeader :dark="surface === 'dark'" :brand="brand" :deck-label="deckLabel" :section="section" />
    <main class="sv-main">
      <p v-if="kicker" class="sv-kicker">{{ kicker }}</p>
      <slot />
    </main>
    <div />
  </div>
</template>
