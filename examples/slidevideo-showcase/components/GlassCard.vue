<script setup lang="ts">
withDefaults(defineProps<{
  eyebrow?: string;
  title?: string;
  tag?: string;
  accent?: 'lime' | 'cyan' | 'coral' | 'slate';
  compact?: boolean;
}>(), {
  accent: 'lime',
  compact: false,
});
</script>

<template>
  <div class="sv-glass-card" :class="[`sv-glass-card--${accent}`, { 'sv-glass-card--compact': compact }]">
    <div v-if="eyebrow || tag" class="sv-glass-card__meta">
      <span v-if="eyebrow" class="sv-glass-card__eyebrow">
        <span class="sv-glass-card__dot" />
        {{ eyebrow }}
      </span>
      <span v-if="tag" class="sv-glass-card__tag">{{ tag }}</span>
    </div>
    <h3 v-if="title" class="sv-glass-card__title">{{ title }}</h3>
    <div class="sv-glass-card__body">
      <slot />
    </div>
  </div>
</template>
