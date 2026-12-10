<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  color?: 'red' | 'yellow' | 'green' | 'blue' | 'wild' | 'back'
  value?: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
  tilt?: number
  dim?: boolean
  highlight?: boolean
  tag?: string
}>(), {
  color: 'red',
  value: '7',
  size: 'md',
  tilt: 0,
  dim: false,
  highlight: false,
  tag: '',
})

const cornerLabel = computed(() => {
  switch (props.value) {
    case 'skip': return 'Ø'
    case 'reverse': return '⇄'
    case 'draw2': return '+2'
    case 'wild': return 'W'
    case 'wild4': return '+4'
    case 'back': return ''
    default: return props.value
  }
})

const cardStyle = computed(() => (props.tilt ? { transform: `rotate(${props.tilt}deg)` } : undefined))
</script>

<template>
  <div class="ut-card-wrap" :class="[`size-${props.size}`, { 'is-dim': props.dim, 'is-highlight': props.highlight }]">
    <div class="ut-card" :class="`suit-${props.color}`" :style="cardStyle">
      <div class="ut-card-face">
        <template v-if="props.color === 'back' || props.value === 'back'">
          <div class="ut-card-back-grid" aria-hidden="true">
            <svg viewBox="0 0 60 60" class="ut-back-emblem">
              <polygon points="30,6 41,17 30,28 19,17" fill="#d92d20" />
              <polygon points="43,19 54,30 43,41 32,30" fill="#e5a000" />
              <polygon points="30,32 41,43 30,54 19,43" fill="#15803d" />
              <polygon points="17,19 28,30 17,41 6,30" fill="#1d5bd6" />
            </svg>
          </div>
        </template>
        <template v-else>
          <span class="ut-corner top">{{ cornerLabel }}</span>
          <div class="ut-center-frame">
            <svg v-if="props.value === 'skip'" viewBox="0 0 64 64" class="ut-symbol-svg">
              <circle cx="32" cy="32" r="21" fill="none" stroke="currentColor" stroke-width="6.5" />
              <line x1="17" y1="47" x2="47" y2="17" stroke="currentColor" stroke-width="6.5" stroke-linecap="round" />
            </svg>

            <svg v-else-if="props.value === 'reverse'" viewBox="0 0 64 64" class="ut-symbol-svg">
              <path d="M18 26 L38 26 L31 18" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
              <path d="M46 38 L26 38 L33 46" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>

            <div v-else-if="props.value === 'draw2'" class="ut-draw-stack">
              <span class="ut-mini-sheet s1" />
              <span class="ut-mini-sheet s2" />
              <span class="ut-draw-num">+2</span>
            </div>

            <svg v-else-if="props.value === 'wild'" viewBox="0 0 68 68" class="ut-wild-svg">
              <polygon points="34,5 48,19 34,33 20,19" fill="#d92d20" />
              <polygon points="49,20 63,34 49,48 35,34" fill="#e5a000" />
              <polygon points="34,35 48,49 34,63 20,49" fill="#15803d" />
              <polygon points="19,20 33,34 19,48 5,34" fill="#1d5bd6" />
            </svg>

            <div v-else-if="props.value === 'wild4'" class="ut-wild4-emblem">
              <div class="ut-wild4-fan">
                <i class="w-card c-red" />
                <i class="w-card c-blue" />
                <i class="w-card c-yellow" />
                <i class="w-card c-green" />
              </div>
              <span class="ut-wild4-text">+4</span>
            </div>

            <span v-else class="ut-number" :class="{ 'has-base-bar': props.value === '6' || props.value === '9' }">{{ props.value }}</span>
          </div>
          <span class="ut-corner bottom">{{ cornerLabel }}</span>
        </template>
      </div>
    </div>
    <span v-if="props.tag" class="ut-card-tag">{{ props.tag }}</span>
  </div>
</template>
