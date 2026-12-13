<script setup>
defineProps({ phase: String })
</script>

<template>
  <div class="shot" :class="phase">
    <div class="sun">
      <div class="streamers" />
      <div class="glow" />
      <div class="photosphere" />
      <div class="moon lunar" />
      <div class="bead" />
    </div>
    <div class="corona-label">
      <div class="serif">Corona</div>
      <span class="definition">Outer atmosphere</span>
    </div>
  </div>
</template>

<style scoped>
.shot { position:absolute; inset:0; }
.sun {
  position:absolute; width:245px; height:245px;
  top:48%; left:50%; transform:translate(-50%,-50%);
}
.credit .sun { width:750px; height:750px; top:125% }
.sun > div { position:absolute; inset:0; border-radius:50% }
.sun .streamers {
  inset:-74%; opacity:.045;
  background:url('/corona.png') center / 182.8% auto no-repeat;
  mask-image:radial-gradient(circle closest-side, #000 48%, transparent 98%);
}
.sun .glow {
  inset:-100%;
  background:radial-gradient(circle closest-side,#fffab2 29%,#ffa72eb0 33%,#ff812836 46%,#ff842100 89%);
}
.moon {
  width:102%; height:102%; margin:-1%;
  transform:translateX(-73%);
  box-shadow:inset 0 0 3px #162334;
}
.credit .moon { transform:translateX(0) }
.credit .glow { opacity:0 }
.credit .streamers { opacity:1 }
.credit .bead { inset:16% auto auto 83%; opacity:1 }
.covered .moon,.corona .moon { transform:translateX(0) }
.covered .moon { transition:transform 3.5s cubic-bezier(.33,.05,.54,1) }
.covered .glow,.corona .glow { opacity:0 }
.covered .glow { transition:opacity 2.45s .7s ease-in }
.covered .streamers,.corona .streamers { opacity:1 }
.covered .streamers { transition:opacity 1.15s 2.42s }
.sun .bead {
  inset:46% auto auto -5%; width:10%; height:10%;
  background:radial-gradient(circle,#fff 8%,#fff5b9 18%,#ffaf41a8 40%,transparent 71%);
  opacity:0;
}
.covered .bead { inset:46% -5% auto auto; animation: glint .75s 2.67s both }
@keyframes glint { 0%,100% { opacity:0 } 55% { opacity:1 } }
.corona-label { position:absolute; top:40%; left:72%; opacity:0; }
.corona-label .serif { font-size:62px }
.definition { display:inline-block; margin-top:16px; font-size:19px; color:#ffddab }
.corona .corona-label { opacity:1; transition:opacity .8s }
.return .moon { transform:translateX(23%); transition:transform 3s ease-in-out }
.return .bead { animation:glint 1.3s .12s both }
.return .glow { transition:opacity 2s .22s }
.return .streamers { transition:opacity 2s .3s }
.return .corona-label { transition:opacity .4s }
.return { animation: twilight 2.9s both }
@keyframes twilight { 0%,72% {opacity:1} 100% {opacity:0} }
</style>
