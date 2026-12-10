<script setup lang="ts">
import { computed } from 'vue'
import { useSlideContext } from '@slidev/client'

const { $frontmatter } = useSlideContext()
const isFelt = computed(() => $frontmatter.surface === 'felt')
</script>

<template>
  <div class="slidev-layout ut-page" :class="{ 'is-felt': isFelt }">
    <ThemeChrome :dark="isFelt" />
    <main class="ut-body">
      <slot />
    </main>
  </div>
</template>
