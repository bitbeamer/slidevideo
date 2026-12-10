<script setup lang="ts">
import { useSlideContext } from '@slidev/client'

const { $frontmatter } = useSlideContext()
</script>

<template>
  <div class="slidev-layout ut-page ut-cover is-felt">
    <ThemeChrome dark hide-progress />
    <main class="ut-cover-grid">
      <section class="ut-cover-copy">
        <slot />
        <div v-if="$frontmatter.players || $frontmatter.deckSize || $frontmatter.goal" class="ut-meta-strip">
          <div v-if="$frontmatter.players" class="ut-meta-item">
            <span class="ut-meta-kicker">Players</span>
            <strong>{{ $frontmatter.players }}</strong>
          </div>
          <div v-if="$frontmatter.deckSize" class="ut-meta-item">
            <span class="ut-meta-kicker">Deck</span>
            <strong>{{ $frontmatter.deckSize }}</strong>
          </div>
          <div v-if="$frontmatter.goal" class="ut-meta-item">
            <span class="ut-meta-kicker">Target</span>
            <strong>{{ $frontmatter.goal }}</strong>
          </div>
        </div>
      </section>
      <div class="ut-cover-visual">
        <slot name="visual" />
      </div>
    </main>
  </div>
</template>
