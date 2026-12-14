<script setup>
import { onMounted, onUnmounted, ref } from 'vue'

const frame = ref(null)
const inline = ref(false)
let observer
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    inline.value = entry.contentRect.width >= 480
  })
  observer.observe(frame.value)
})
onUnmounted(() => observer?.disconnect())
</script>

<template>
  <div ref="frame" class="hero-demo">
    <iframe v-if="inline" title="What is SlideVideo?" allow="screen-wake-lock"
      src="https://slidevideo.dev/play/what-is-slidevideo?embed=1" allowfullscreen />
    <a v-else href="https://slidevideo.dev/play/what-is-slidevideo">
      <img src="https://slidevideo.dev/media/what-is-slidevideo-poster.jpg" alt="">
      <span>▶ Play the demo</span>
    </a>
  </div>
</template>

<style scoped>
iframe, a, img { display: block; width: 100%; height: 100%; border-radius: inherit }
a { position: relative; overflow: hidden }
span {
  position: absolute; bottom: 12px; left: 12px;
  padding: 8px 16px; border-radius: 24px; background: #d8ff69;
  color: #101820; font-size: 14px; font-weight: 600;
}
</style>
