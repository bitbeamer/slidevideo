<script setup lang="ts">
withDefaults(defineProps<{
  kicker?: string
  heading?: string
  subtitle?: string
  cols?: 2 | 3
  surface?: 'vellum' | 'observatory'
}>(), {
  kicker: '',
  heading: '',
  subtitle: '',
  cols: 3,
  surface: 'observatory',
})
</script>

<template>
  <div class="slidev-layout ob-slide ob-grid" :class="`surface-${surface}`">
    <LabChrome :dark="surface === 'observatory'" />
    <main class="ob-main">
      <div v-if="kicker || heading || subtitle" class="ob-header-block">
        <p v-if="kicker" class="ob-kicker">{{ kicker }}</p>
        <h1 v-if="heading">{{ heading }}</h1>
        <p v-if="subtitle" class="ob-subtitle">{{ subtitle }}</p>
      </div>
      <div class="ob-grid-cards" :class="cols === 2 ? 'cols-2' : 'cols-3'">
        <slot />
      </div>
    </main>
    <div />
  </div>
</template>
