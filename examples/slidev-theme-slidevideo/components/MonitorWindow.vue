<script setup lang="ts">
withDefaults(defineProps<{
  title?: string
  badge?: string
  flush?: boolean
}>(), {
  title: 'slidevideo.yaml',
  badge: '',
  flush: false,
})
</script>

<template>
  <div class="sv-monitor">
    <div class="sv-monitor-bar">
      <div class="sv-monitor-dots" aria-hidden="true">
        <span /><span /><span />
      </div>
      <span v-if="title" class="sv-monitor-title">{{ title }}</span>
      <span v-if="badge" class="sv-monitor-badge">{{ badge }}</span>
      <span v-else />
    </div>
    <div class="sv-monitor-body" :class="{ 'is-flush': flush }">
      <slot />
    </div>
  </div>
</template>
