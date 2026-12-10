<script setup lang="ts">
import { computed } from 'vue'
import { useSlideContext } from '@slidev/client'
import inclineMark from '../assets/incline-mark.svg'

const props = defineProps<{
  dark?: boolean
  hideProgress?: boolean
}>()

const { $frontmatter, $page, $nav } = useSlideContext()

const total = computed(() => Math.max(1, $nav.value.total || 1))
const current = computed(() => Math.min(total.value, Math.max(1, $page.value || 1)))
const steps = computed(() => Array.from({ length: total.value }, (_, i) => i + 1))
</script>

<template>
  <header class="ob-chrome" :class="{ 'is-dark': props.dark }">
    <div class="ob-chrome-row">
      <div class="ob-brand">
        <img :src="inclineMark" alt="" class="ob-brand-icon" />
        <span class="ob-brand-title">{{ $frontmatter.deckLabel || 'Mechanics Field Guide' }}</span>
        <span v-if="$frontmatter.section" class="ob-chapter-pill">{{ $frontmatter.section }}</span>
      </div>
      <div class="ob-rail" aria-hidden="true">
        <span class="ob-const-tag">θ = 30° · g = 9.8 m/s²</span>
        <div v-if="!props.hideProgress" class="ob-step-dots">
          <span
            v-for="s in steps"
            :key="s"
            class="ob-step-pip"
            :class="{ 'is-active': s === current, 'is-done': s < current }"
          />
        </div>
      </div>
    </div>
  </header>
</template>
