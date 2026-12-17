<template>
  <!-- Illustrations are explanatory, not real collection data or interactive controls. -->
  <div ref="poster" class="feature-demo" :class="['demo-' + kind, { played }]" aria-hidden="true">
    <template v-if="kind === 'binder'">
      <div class="mini-heading"><span class="mini-label">Master Set</span><span class="mini-tag"><i /> Checklist</span></div>
      <div class="pockets">
        <div class="pocket"><span class="art art-mint"><i/></span><b>✓ Owned</b></div>
        <div class="pocket"><span class="art art-blue"><i/></span><b>✓ Owned</b></div>
        <div class="pocket missing"><span class="art empty-slot"><i>+</i></span><b>Missing</b></div>
      </div>
    </template>
    <template v-else-if="kind === 'booth'">
      <div class="mini-heading"><span class="mini-label">Table mode</span><span class="mini-tag"><i /> Ready to show</span></div>
      <div class="stock-scene">
        <div class="stock-list">
          <span><i class="mini-swatch stock-single" /> Singles <small>Listed</small></span>
          <span><i class="mini-swatch stock-sealed" /> Sealed <small>Listed</small></span>
          <span><i class="mini-swatch stock-ledger" /> Day ledger <small>Local</small></span>
        </div>
        <div class="share-ticket">
          <svg viewBox="0 0 30 30" width="26" height="26" fill="none">
            <path d="M11 3H3v8m16-8h8v8M3 19v8h8m8 0h8v-8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            <path d="M10 14h10m-8 4h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
          <b>Share a QR</b>
        </div>
      </div>
    </template>
    <template v-else-if="kind === 'show'">
      <div class="mini-heading"><span class="mini-label">Show day</span><span class="mini-tag"><i /> Pick a date</span></div>
      <div class="hunt-scene">
        <div class="hunt-card">
          <span class="hunt-label">Your wantlist</span>
          <strong>Manga alt art</strong>
          <span class="hunt-note"><i /> Looking for a match</span>
        </div>
        <div class="hunt-card found-card">
          <span class="hunt-label">At this booth</span>
          <strong>Manga alt art</strong>
          <span class="hunt-note"><b>✓</b> Exact match</span>
        </div>
      </div>
    </template>
    <template v-else>
      <div class="mini-heading"><span class="mini-label">Deck builder</span><span class="mini-tag"><i /> Deck check</span></div>
      <div class="play-scene">
        <div class="deck-hand"><span class="art art-mint"><i/></span><span class="art art-blue"><i/></span><span class="art art-lilac"><i/></span></div>
        <div class="deck-rows">
          <span><i>✓</i><b>On your shelf</b></span>
          <span><i>+</i><b>Still needed</b></span>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps({ kind: { type: String, required: true } })
const poster = ref(null)
const played = ref(false)
let observer
onMounted(() => {
  if (!('IntersectionObserver' in window)) return
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return
  } catch { return }
  observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return
    played.value = true
    observer.disconnect()
  }, { threshold: .38 })
  observer.observe(poster.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.feature-demo {
  min-inline-size: 0;
  min-block-size: 155px;
  max-inline-size: 460px;
  margin-inline: auto;
  border: 1px solid color-mix(in srgb, var(--tour-ink) 47%, var(--border));
  border-radius: 12px;
  padding: clamp(8px, 1.5vw, 15px);
  background: color-mix(in srgb, var(--tour-ink) 4%, var(--bg-card));
  color: var(--text-primary);
  display: grid;
  grid-template-rows: auto 1fr;
  gap: 10px;
  overflow: hidden;
  box-shadow: 0 8px 20px color-mix(in srgb, var(--ink) 12%, transparent);
}
@media (min-width: 690px) { .feature-demo { min-block-size: 172px; } }
.mini-heading { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 3px 7px; padding-bottom: 5px; border-bottom: 1px solid var(--border-subtle); }
.mini-label { font-size: .83rem; font-weight: 850; letter-spacing: -.025em; }
.mini-tag { display: inline-flex; align-items: center; gap: 5px; padding: 2px 6px; border-radius: 5px; background: var(--bg-secondary); color: var(--text-secondary); font-size: .62rem; font-weight: 750; }
.mini-tag i, .hunt-note i { background: var(--rail); width: 6px; height: 6px; border-radius: 50%; flex: none; }
.pockets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; max-width: 298px; width: 100%; margin-inline: auto; }
.pocket { display: grid; min-width: 0; align-content: center; justify-items: center; gap: 4px; padding: 5px 1px; background: var(--bg-secondary); border: 1px solid var(--border-subtle); border-radius: 7px; }
.pocket > b { font-size: .67rem; color: var(--success-text); }
.pocket.missing { border-style: dashed; }
.pocket.missing > b { color: var(--text-secondary); }
.art { width: min(80%,55px); aspect-ratio: 5/6; border: 1px solid color-mix(in srgb, var(--ink) 55%, transparent); border-radius: 5px; margin-inline: auto; display: grid; place-items: center; position: relative; overflow: hidden; }
.art::before { content:""; position: absolute; inset: 5px 5px 11px; background: repeating-linear-gradient(140deg, transparent 0 7px, #fefefe42 7px 9px); border: 1px solid #17282a55; border-radius: 3px; }
.art::after { content:""; position:absolute; bottom: 4px; width: 40%; height: 3px; border-radius: 3px; background:#17282a60; }
.art > i { width: 30%; aspect-ratio: 1; position:relative; z-index: 1; background: #f8f3cc; border: 1px solid #27363b; transform: rotate(45deg) translate(-20%,-10%); border-radius: 2px; }
.art-mint { background:#91d1c2; }
.art-blue { background:#a7b7df; }
.art-lilac { background:#c6abd9; }
.empty-slot { border: 1px dashed var(--border); }
.empty-slot::before, .empty-slot::after { display:none; }
.empty-slot > i { border: 0; aspect-ratio:auto; background:transparent; transform:none; width:auto; color:var(--text-secondary); font-style:normal; font-size:1.3rem; }
.stock-scene, .play-scene { min-width:0; display:grid; grid-template-columns:minmax(0,1.55fr) minmax(70px,1fr); gap: 8px; align-content:stretch; }
.stock-list, .deck-rows { display:grid; align-content:center; gap:5px; min-width:0; }
.stock-list > span, .deck-rows > span { display:flex; align-items:center; gap:4px; border:1px solid var(--border-subtle); background:var(--bg-secondary); border-radius:6px; padding:4px 5px; font-size:.67rem; font-weight:780; }
.stock-list small { color:var(--text-secondary); margin-inline-start:auto; font-size:.57rem; font-weight:650; }
.mini-swatch { width:11px; height:13px; border: 1px solid #253e4a80; border-radius:2px; flex:none; }
.stock-single { background:#a9badf; }
.stock-sealed { background:#ead393; }
.stock-ledger { background:#9bc9c0; }
.share-ticket { display:grid; justify-items:center; align-content:center; gap:3px; border:1px dashed color-mix(in srgb, var(--tour-ink) 60%, var(--border)); border-radius:7px; background:var(--bg-secondary); font-size:.64rem; text-align:center; padding:3px; }
.share-ticket b { font-weight:800; }
.hunt-scene { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:7px; align-content:stretch; }
.hunt-card { position:relative; isolation:isolate; overflow:hidden; padding:5px 6px; display:grid; align-content:center; gap:4px; background:var(--bg-secondary); border:1px solid var(--border); border-radius:7px; }
.hunt-label { color:var(--text-secondary); font-weight:750; font-size:.65rem; }
.hunt-card strong { font-size:.79rem; line-height:1.2; }
.hunt-note { display:flex; flex-wrap:wrap; gap:3px; align-items:center; font-size:.61rem; font-weight:760; }
.hunt-note i { width:5px; height:5px; }
.found-card { border-color:color-mix(in srgb, var(--rail) 50%, var(--border)); }
.found-card .hunt-note { color:var(--success-text); }
.found-card::before { content:""; pointer-events:none; position:absolute; z-index:-1; inset:0; opacity:0; background:linear-gradient(155deg,transparent 35%,color-mix(in srgb,var(--rail) 20%,transparent),transparent 65%); transform:translateX(-100%); }
.play-scene { grid-template-columns:minmax(0,1fr) minmax(0,1fr); }
.deck-hand { min-width:0; display:flex; justify-content:center; align-items:center; padding-block:7px; }
.deck-hand .art { flex:none; width:36%; max-width:43px; margin:0 -6%; }
.deck-hand .art:first-child { transform:rotate(-12deg) translateY(5px); }
.deck-hand .art:last-child { transform:rotate(12deg) translateY(5px); }
.deck-hand .art:nth-child(2) { z-index:1; transform:translateY(-4px); }
.deck-rows i { font-style:normal; color:var(--success-text); font-weight:850; }
.deck-rows b { font-size:.68rem; }
@media (prefers-reduced-motion: no-preference) {
  .played .pocket, .played .deck-rows > span { animation: arrange .46s both; }
  .played .pocket:nth-child(2), .played .deck-rows > span:nth-child(2) { animation-delay:.07s; }
  .played .pocket:nth-child(3) { animation-delay:.14s; }
  .played .share-ticket { animation: ticket .52s both; }
  .played .found-card::before { animation: scan .7s .08s both; }
}
@keyframes arrange { from { transform:translateY(5px); } to { transform:translateY(0); } }
@keyframes ticket { from { transform:translateX(-5px) rotate(-2deg); } to { transform:translateX(0) rotate(0); } }
@keyframes scan { 20% {opacity:1;} 85% {opacity:1;} to {opacity:0;transform:translateX(100%);} }
</style>
