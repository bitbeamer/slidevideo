<script setup lang="ts">
import { computed } from 'vue'
import { useSlideContext } from '@slidev/client'

const { $frontmatter } = useSlideContext()
const isFelt = computed(() => $frontmatter.surface === 'felt')
</script>

<template>
  <div class="slidev-layout ut-page ut-cards-layout" :class="{ 'is-felt': isFelt }">
    <ThemeChrome :dark="isFelt" />
    <main class="ut-cards-stack">
      <header class="ut-cards-head">
        <slot />
      </header>
      <section class="ut-cards-stage">
        <slot name="grid" />
      </section>
      <footer v-if="$slots.callout" class="ut-cards-foot">
        <slot name="callout" />
      </footer>
    </main>
  </div>
</template>
