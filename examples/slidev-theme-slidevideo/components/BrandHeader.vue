<script setup lang="ts">
import iconUrl from '../assets/speaking-deck-icon.svg'

withDefaults(defineProps<{
  dark?: boolean
  brand?: boolean
  deckLabel?: string
  section?: string
}>(), {
  dark: false,
  brand: true,
  deckLabel: '',
  section: '',
})
</script>

<template>
  <header v-if="brand || deckLabel || section" class="sv-topbar">
    <div v-if="brand" class="sv-lockup" :class="dark ? 'is-dark' : 'is-light'">
      <img class="sv-lockup-icon" :src="iconUrl" alt="" />
      <span>Slide<span class="sv-wordmark-accent">Video</span></span>
    </div>
    <div v-else-if="deckLabel" class="sv-lockup" :class="dark ? 'is-dark' : 'is-light'">
      <span>{{ deckLabel }}</span>
    </div>
    <span v-else />
    <span v-if="section" class="sv-section-chip">{{ section }}</span>
  </header>
</template>
