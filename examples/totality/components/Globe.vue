<script setup>
defineProps({ uid: String })
</script>

<template>
  <svg viewBox="-200 -200 400 400" overflow="visible" aria-label="Earth">
    <defs>
      <radialGradient :id="uid + '-sea'" cx=".16" cy=".35" r=".88">
        <stop stop-color="#487ead" />
        <stop offset=".45" stop-color="#285078" />
        <stop offset="1" stop-color="#091626" />
      </radialGradient>
      <radialGradient :id="uid + '-night'" cx=".02" cy=".43" r=".95">
        <stop stop-color="#d4f4ff" stop-opacity=".24" />
        <stop offset=".56" stop-color="#223b55" stop-opacity="0" />
        <stop offset=".78" stop-color="#020713" stop-opacity=".62" />
        <stop offset="1" stop-color="#000007" stop-opacity=".95" />
      </radialGradient>
      <clipPath :id="uid + '-rim'"><circle r="199" /></clipPath>
    </defs>
    <g :clip-path="'url(#' + uid + '-rim)'">
      <circle r="200" :fill="'url(#' + uid + '-sea)'" />
      <g fill="#739f9d" stroke="#abd3c5" stroke-width=".7">
        <path d="M-199 -129L-151 -162L-95 -157L-86 -137L-63 -145L-48 -128L-79 -113L-60 -83L-36 -102L-26 -80L-10 -81L-5 -69L-40 -58L-28 -50L-49 -43L-60 -33L-75 -14L-71 -4L-82 -13L-103 -10L-101 4L-81 17L-76 25L-88 21L-112 12L-149 -8L-166 -38L-194 -57Z"/>
        <path d="M-77 27L-65 19L-45 26L-38 34L-19 38L-12 51L14 62L4 88L-13 100L-22 119L-40 129L-50 150L-55 175L-65 161L-60 125L-66 95L-83 72L-88 51Z"/>
        <path d="M-51 -170L-20 -194L24 -187L37 -166L17 -153L-2 -148L-15 -118L-31 -123L-32 -151Z"/>
        <path d="M64 -31L87 -32L103 -20L139 -19L166 17L190 18L159 44L148 69L129 99L109 106L94 78L88 43L68 38L48 25L43 1Z"/>
        <path d="M68 -43L82 -62L69 -65L92 -81L103 -82L100 -109L127 -132L157 -138L215 -89L199 -7L173 -11L145 -27L122 -49L105 -43L92 -57L86 -37Z"/>
      </g>
      <g fill="none" stroke="#d7efff" stroke-opacity=".23" stroke-width=".9">
        <ellipse v-for="r in [74,140,184]" :key="r" :rx="r" ry="200"/>
        <path d="M0 -200V200M-200 0H200M-200 -69Q0 -32 200 -69M-200 69Q0 32 200 69M-200 -142Q0 -80 200 -142M-200 142Q0 80 200 142"/>
      </g>
      <circle r="200" :fill="'url(#' + uid + '-night)'"/>
    </g>
    <circle r="199" fill="none" stroke="#80c7f5" stroke-opacity=".5" stroke-width="1.5" />
  </svg>
</template>
