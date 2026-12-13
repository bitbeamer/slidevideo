<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { useIsSlideActive } from '@slidev/client';
import { watch } from 'vue';

const canvas = ref<HTMLCanvasElement | null>(null);
const active = useIsSlideActive();
let frame = 0;

let seed = 814;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const tau = Math.PI * 2;
const { sin, cos } = Math;

function atmosphere(ctx: CanvasRenderingContext2D) {
  const streams = Array.from({ length: 680 }, (_, i) => {
    const a = (i % 37) * (tau / 37) + 0.15 * sin(i % 37) + 0.09 * (random() - 0.5);
    return {
      a,
      phase: random(),
      rate: 0.18 + 0.28 * random(),
      width: 0.002 + 0.032 * random() ** 3,
      reach: 0.24 + 0.54 * (0.5 + 0.5 * cos(7 * a)) + 0.24 * random(),
      bend: -0.13 * sin(3 * a + 1) - 0.02 * sin(11 * a),
    };
  });
  return (t: number) => {
    ctx.strokeStyle = '#bfdeff';
    for (const { a, phase, rate, width, reach, bend } of streams) {
      const p = (phase + t * rate) % 1;
      const d = p * p * reach;
      const angle = a + d * bend + 0.016 * sin(3 * t + a * 13 - d * 6);
      const end = d + 0.06 + 0.21 * p;
      const tip = angle + (end - d) * bend;
      ctx.globalAlpha = 0.32 * sin(Math.PI * p) * (1 - p);
      ctx.lineWidth = width * (1 + p);
      ctx.beginPath();
      ctx.moveTo((1 + d) * cos(angle), (1 + d) * sin(angle));
      ctx.lineTo((1 + end) * cos(tip), (1 + end) * sin(tip));
      ctx.stroke();
    }
  };
}

onMounted(() => {
  const el = canvas.value;
  if (!el) return;
  const ctx = el.getContext('2d');
  if (!ctx) return;
  const extent = 2.4;
  const scale = el.width / (2 * extent);
  ctx.setTransform(scale, 0, 0, scale, el.width / 2, el.height / 2);
  ctx.lineCap = 'round';
  const draw = atmosphere(ctx);
  function paint(now: number) {
    ctx!.clearRect(-extent, -extent, 2 * extent, 2 * extent);
    draw(now / 1000);
    frame = requestAnimationFrame(paint);
  }
  watch(
    active,
    visible => {
      cancelAnimationFrame(frame);
      if (visible) paint(Number(document.timeline?.currentTime ?? performance.now()));
    },
    { immediate: true },
  );
});

onUnmounted(() => {
  cancelAnimationFrame(frame);
});
</script>

<template>
  <div class="tot-close-solar" aria-hidden="true">
    <div class="tot-close-streamers" />
    <div class="tot-close-rays">
      <canvas ref="canvas" width="1200" height="1200" class="tot-close-plasma" />
    </div>
    <div class="tot-close-disk" />
    <div class="tot-close-diamond" />
  </div>
</template>
