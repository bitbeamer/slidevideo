<script setup lang="ts">
import { useSlots } from 'vue'

withDefaults(defineProps<{
  kicker?: string
  section?: string
  brand?: boolean
  deckLabel?: string
}>(), {
  kicker: '',
  section: '',
  brand: true,
  deckLabel: '',
})

const slots = useSlots()
</script>

<template>
  <div class="slidev-layout sv-slide sv-cover surface-dark">
    <BrandHeader :dark="true" :brand="brand" :deck-label="deckLabel" :section="section" />
    <main v-if="slots.visual" class="sv-cover-split">
      <section>
        <p v-if="kicker" class="sv-kicker">{{ kicker }}</p>
        <slot />
      </section>
      <div class="sv-cover-visual">
        <slot name="visual" />
      </div>
    </main>
    <main v-else class="sv-cover-stage">
      <p v-if="kicker" class="sv-kicker">{{ kicker }}</p>
      <slot />
    </main>
    <div />
  </div>
</template>
