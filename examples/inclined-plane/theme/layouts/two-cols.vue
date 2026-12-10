<script setup lang="ts">
withDefaults(defineProps<{
  kicker?: string
  heading?: string
  section?: string
  ratio?: '1:1' | '5:7' | '7:5'
  surface?: 'vellum' | 'observatory'
}>(), {
  kicker: '',
  heading: '',
  section: '',
  ratio: '1:1',
  surface: 'vellum',
})
</script>

<template>
  <div class="slidev-layout ob-slide ob-two-cols" :class="`surface-${surface}`">
    <LabChrome :dark="surface === 'observatory'" />
    <main class="ob-main">
      <div v-if="kicker || heading" class="ob-header-block">
        <p v-if="kicker" class="ob-kicker">{{ kicker }}</p>
        <h1 v-if="heading">{{ heading }}</h1>
      </div>
      <div
        class="ob-cols-grid"
        :class="ratio === '5:7' ? 'ob-cols-5-7' : ratio === '7:5' ? 'ob-cols-7-5' : 'ob-cols-1-1'"
      >
        <div class="ob-col-left"><slot /></div>
        <div class="ob-col-right"><slot name="right" /></div>
      </div>
    </main>
    <div />
  </div>
</template>
