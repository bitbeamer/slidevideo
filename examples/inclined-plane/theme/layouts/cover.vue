<script setup lang="ts">
import { useSlots } from 'vue'

withDefaults(defineProps<{
  kicker?: string
  section?: string
  deckLabel?: string
}>(), {
  kicker: '',
  section: '',
  deckLabel: 'Mechanics Field Guide',
})

const slots = useSlots()
</script>

<template>
  <div class="slidev-layout ob-slide ob-cover surface-observatory">
    <LabChrome :dark="true" hide-progress />
    <main v-if="slots.visual" class="ob-cover-split">
      <section class="ob-cover-copy">
        <p v-if="kicker" class="ob-kicker">{{ kicker }}</p>
        <slot />
      </section>
      <div class="ob-cover-visual">
        <slot name="visual" />
      </div>
    </main>
    <main v-else class="ob-cover-stage">
      <p v-if="kicker" class="ob-kicker">{{ kicker }}</p>
      <slot />
    </main>
    <div />
  </div>
</template>
