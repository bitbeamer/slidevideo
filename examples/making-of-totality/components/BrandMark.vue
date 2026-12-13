<script setup lang="ts">
withDefaults(defineProps<{
  size?: 'sm' | 'md' | 'lg';
}>(), {
  size: 'md',
});
</script>

<template>
  <div class="sv-brand-lockup" :class="`sv-brand-lockup--${size}`">
    <svg class="sv-brand-lockup__icon" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="11.25" fill="#121C26" stroke="#243648" stroke-width="1.5" />
      <rect x="4.5" y="17" width="22" height="18" rx="3.5" fill="#3D6080" />
      <rect x="9.5" y="13" width="24" height="21" rx="4" fill="#D8FF69" />
      <path d="M18.5 18.5L27.5 23.5L18.5 28.5V18.5Z" fill="#101820" />
      <rect x="36.5" y="16.5" width="3.2" height="15" rx="1.6" fill="#D8FF69" />
      <rect x="41.5" y="20" width="2.6" height="8" rx="1.3" fill="#FF7859" />
    </svg>
    <span class="sv-brand-lockup__name">Slide<span>Video</span></span>
  </div>
</template>
