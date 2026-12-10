<script setup lang="ts">
withDefaults(defineProps<{
  kicker?: string
  surface?: 'vellum' | 'observatory'
}>(), {
  kicker: '',
  surface: 'vellum',
})
</script>

<template>
  <div class="slidev-layout ob-slide ob-default" :class="`surface-${surface}`">
    <LabChrome :dark="surface === 'observatory'" />
    <main class="ob-main">
      <p v-if="kicker" class="ob-kicker">{{ kicker }}</p>
      <slot />
    </main>
    <div />
  </div>
</template>
