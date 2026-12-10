<script setup lang="ts">
import { computed } from 'vue'
import { useSlideContext } from '@slidev/client'

const { $frontmatter } = useSlideContext()
const isFelt = computed(() => $frontmatter.surface !== 'linen')
</script>

<template>
  <div class="slidev-layout ut-page ut-versus" :class="{ 'is-felt': isFelt }">
    <ThemeChrome :dark="isFelt" />
    <main class="ut-versus-stack">
      <header class="ut-versus-head">
        <slot />
      </header>
      <div class="ut-versus-columns">
        <section class="ut-versus-col col-left">
          <slot name="left" />
        </section>
        <section class="ut-versus-col col-right">
          <slot name="right" />
        </section>
      </div>
      <footer v-if="$slots.callout" class="ut-versus-foot">
        <slot name="callout" />
      </footer>
    </main>
  </div>
</template>
