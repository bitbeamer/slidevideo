<script setup lang="ts">
import { computed } from 'vue'
import { useSlideContext } from '@slidev/client'
import suitMark from '../assets/suit-mark.svg'

const props = defineProps<{
  dark?: boolean
  hideProgress?: boolean
}>()

const { $frontmatter, $page, $nav } = useSlideContext()

const total = computed(() => Math.max(1, $nav.value.total || 1))
const current = computed(() => Math.min(total.value, Math.max(1, $page.value || 1)))
const progressPct = computed(() => `${(current.value / total.value) * 100}%`)
const pageLabel = computed(() => `${String(current.value).padStart(2, '0')} / ${String(total.value).padStart(2, '0')}`)
</script>

<template>
  <header class="ut-chrome" :class="{ 'is-dark': props.dark }">
    <div v-if="!props.hideProgress" class="ut-progress-track" aria-hidden="true">
      <div class="ut-progress-fill" :style="{ width: progressPct }" />
    </div>
    <div class="ut-chrome-row">
      <div class="ut-brand">
        <img :src="suitMark" alt="" class="ut-brand-icon" />
        <span class="ut-brand-title">UNO Rulebook</span>
        <span v-if="$frontmatter.chapter" class="ut-chapter-pill">{{ $frontmatter.chapter }}</span>
      </div>
      <div class="ut-page-no">{{ pageLabel }}</div>
    </div>
  </header>
</template>
