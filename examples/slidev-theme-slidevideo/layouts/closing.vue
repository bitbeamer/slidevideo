<script setup lang="ts">
withDefaults(defineProps<{
  kicker?: string
  section?: string
  ctaText?: string
  ctaHref?: string
  command?: string
  brand?: boolean
  deckLabel?: string
}>(), {
  kicker: '',
  section: '',
  ctaText: '',
  ctaHref: '',
  command: '',
  brand: true,
  deckLabel: '',
})
</script>

<template>
  <div class="slidev-layout sv-slide sv-closing surface-dark">
    <BrandHeader :dark="true" :brand="brand" :deck-label="deckLabel" :section="section" />
    <main class="sv-cover-stage">
      <p v-if="kicker" class="sv-kicker">{{ kicker }}</p>
      <slot />
      <div v-if="ctaText || command" class="sv-cta-row">
        <a v-if="ctaText" class="sv-btn-lime" :href="ctaHref || 'https://slidevideo.dev'">{{ ctaText }}</a>
        <code v-if="command" class="sv-cmd-pill">{{ command }}</code>
      </div>
    </main>
    <div />
  </div>
</template>
