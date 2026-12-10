<script setup lang="ts">
withDefaults(defineProps<{
  kicker?: string
  section?: string
  windowTitle?: string
  windowBadge?: string
  bareVisual?: boolean
  flush?: boolean
  surface?: 'paper' | 'deep' | 'dark'
  brand?: boolean
  deckLabel?: string
}>(), {
  kicker: '',
  section: '',
  windowTitle: 'slidevideo.yaml',
  windowBadge: '',
  bareVisual: false,
  flush: false,
  surface: 'paper',
  brand: true,
  deckLabel: '',
})
</script>

<template>
  <div class="slidev-layout sv-slide sv-demo" :class="`surface-${surface}`">
    <BrandHeader :dark="surface === 'dark'" :brand="brand" :deck-label="deckLabel" :section="section" />
    <main class="sv-demo-split">
      <section class="sv-demo-copy">
        <p v-if="kicker" class="sv-kicker">{{ kicker }}</p>
        <slot />
      </section>
      <div class="sv-demo-visual">
        <slot v-if="bareVisual" name="visual" />
        <MonitorWindow v-else :title="windowTitle" :badge="windowBadge" :flush="flush">
          <slot name="visual" />
        </MonitorWindow>
      </div>
    </main>
    <div />
  </div>
</template>
