<script setup lang="ts">
import { computed } from 'vue'
import { useSlideContext } from '@slidev/client'

const { $frontmatter } = useSlideContext()
const isFelt = computed(() => $frontmatter.surface === 'felt')
</script>

<template>
  <div class="slidev-layout ut-page ut-split" :class="{ 'is-felt': isFelt }">
    <ThemeChrome :dark="isFelt" />
    <main class="ut-split-grid">
      <section class="ut-split-copy">
        <slot />
      </section>
      <div class="ut-split-visual">
        <slot name="visual" />
      </div>
    </main>
  </div>
</template>
