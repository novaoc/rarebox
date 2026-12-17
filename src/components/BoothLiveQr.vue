<template>
  <div class="blq" :style="accent ? { borderTopColor: accent } : null">
    <div class="blq-head">
      <img v-if="brand.logo && !logoFailed" :src="brand.logo" class="blq-logo" alt="" referrerpolicy="no-referrer" @error="logoFailed = true" />
      <span v-else class="blq-mark" :style="{ background: accent || 'var(--accent)', color: markInk }">{{ brand.mark || initial }}</span>
      <div class="blq-name">{{ booth?.name || 'Card booth' }}</div>
    </div>

    <canvas ref="canvas" v-show="frameCount" class="blq-qr"></canvas>
    <p v-if="qrError || encodeError" class="blq-mode-hint" role="alert">Couldn’t make a QR for this inventory. Try sharing a smaller binder.</p>
    <div v-if="frameCount > 1 && !guideOpen" class="blq-frames">{{ frame + 1 }} / {{ frameCount }} · Rarebox → Booth → Scan</div>

    <template v-if="large">
      <button v-if="!guideOpen" class="blq-guide-btn" @click="guideOpen = true">📷 Only have a phone camera? Start here</button>
      <div v-else class="blq-guide">
        <strong>Open the scanner on your phone:</strong>
        <ol>
          <li>Scan the code above to open Rarebox’s scanner. Load Rarebox first if it isn’t saved on your phone.</li>
          <li>Allow camera access when it asks.</li>
          <li>Tap below, then point your phone at the moving code until it finishes.</li>
        </ol>
        <button class="blq-guide-btn blq-guide-go" @click="guideOpen = false">▶ Ready — show the moving code</button>
      </div>
    </template>

    <div class="blq-sub">
      <span class="blq-live" :class="{ off: status !== 'live' }">● {{ statusLabel }}</span>
      <template v-if="booth"> {{ booth.items.length }} listing{{ booth.items.length !== 1 ? 's' : '' }} · {{ fmtMoney(total) }}</template>
    </div>
    <p v-if="remote && booth && status !== 'live'" class="blq-mode-hint">Showing the last received snapshot. Reconnect to get the seller’s updates.</p>
    <div v-if="frameCount" class="blq-hint">{{ guideOpen ? 'Step 1: scan to open Rarebox’s scanner' : large ? 'Moving QR · scan in Rarebox, even offline once the app is loaded' : 'Single QR · phone camera or Rarebox. Offline, use Rarebox with the app already loaded.' }}</div>

    <div class="blq-foot">
      <span class="blq-rb">RB</span> made with <strong>rarebox</strong>
    </div>
  </div>
</template>

<script setup>
import { ref, shallowRef, computed, watch, onBeforeUnmount } from 'vue'
import { boothTotal, encodeBoothBytes, boothShareUrl } from '../utils/booth'
import { SINGLE_BOOTH_QR_LIMIT, useBoothQr } from '../composables/useBoothQr'

const props = defineProps({
  booth: { type: Object, default: null },
  shareBytes: { type: Object, default: null }, // remote display passes received bytes verbatim
  status: { type: String, default: 'live' },
  remote: { type: Boolean, default: false },
  size: { type: Number, default: 480 },
})

const canvas = ref(null)
const guideOpen = ref(false)
const logoFailed = ref(false)
const encodeError = ref(false)
const snapshot = shallowRef(null)
const { frameCount, currentFrame: frame, qrError, reset, show } = useBoothQr(canvas, () => props.size)
const large = computed(() => Boolean(snapshot.value && snapshot.value.url.length > SINGLE_BOOTH_QR_LIMIT))
let revision = 0

const brand = computed(() => props.booth?.brand || {})
const accent = computed(() => /^#[0-9a-f]{6}$/i.test(brand.value.color || '') ? brand.value.color : '')
const initial = computed(() => (props.booth?.name || 'R').trim().charAt(0).toUpperCase())
const markInk = computed(() => {
  const c = accent.value
  if (!c) return '#141414'
  const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
  return (0.299 * r + 0.587 * g + 0.114 * b) > 140 ? '#141414' : '#ffffff'
})
const total = computed(() => boothTotal(props.booth || {}))
const statusLabel = computed(() => ({ live: 'LIVE', connecting: 'CONNECTING', reconnecting: 'RECONNECTING', waiting: 'WAITING' }[props.status] || props.status.toUpperCase()))
watch(() => brand.value.logo, () => { logoFailed.value = false })

function fmtMoney(n) {
  return '$' + (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

watch(() => [props.shareBytes, props.shareBytes ? null : props.booth], async () => {
  const run = ++revision
  reset()
  snapshot.value = null
  encodeError.value = false
  if (!props.booth && !props.shareBytes) return
  try {
    const bytes = props.shareBytes || await encodeBoothBytes(props.booth)
    const url = boothShareUrl(bytes)
    if (run === revision) {
      if (url.length <= SINGLE_BOOTH_QR_LIMIT) guideOpen.value = false
      snapshot.value = { bytes, url }
    }
  } catch {
    if (run === revision) encodeError.value = true
  }
}, { deep: true, immediate: true })

watch([snapshot, guideOpen, () => props.size], () => {
  const current = snapshot.value
  if (!current) return
  // No link service: rotating frames always contain the current snapshot.
  // A website loading QR deliberately contains no booth data.
  const url = guideOpen.value ? window.location.origin + '/booth?scan=1' : current.url
  show(url, current.bytes)
})
onBeforeUnmount(() => { revision++ })
</script>

<style scoped>
.blq {
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  background: var(--bg-card, #fff);
  border: var(--bw, 3px) solid var(--ink, #141414);
  border-top-width: 8px;
  border-radius: var(--radius-lg, 18px);
  box-shadow: var(--shadow-sm, 5px 5px 0 #141414);
  padding: 18px clamp(16px, 4vw, 30px) 14px;
  max-width: min(92vw, 560px);
}
.blq-head { display: flex; align-items: center; gap: 12px; max-width: 100%; }
.blq-logo { height: 44px; max-width: 160px; object-fit: contain; border: 1.5px solid var(--ink, #141414); border-radius: 10px; background: #fff; padding: 3px; }
.blq-mark {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 44px; height: 44px; padding: 0 9px;
  border: 2px solid var(--ink, #141414); border-radius: 12px;
  font-size: 19px; font-weight: 900;
}
.blq-name { font-size: clamp(18px, 3.4vw, 26px); font-weight: 900; letter-spacing: -0.01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.blq-qr {
  border: 2.5px solid var(--ink, #141414); border-radius: 12px; background: #fff;
  width: min(74vw, 50vh) !important; height: auto !important;
}
.blq-frames { font-size: 12px; font-weight: 700; color: var(--text-secondary, #5f5a51); }
.blq-sub { font-size: 14.5px; font-weight: 800; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: center; }
.blq-live { color: #c92f2f; font-weight: 900; letter-spacing: 0.04em; animation: blq-pulse 1.6s ease infinite; }
.blq-live.off { color: var(--text-muted, #8a8478); animation: none; }
@keyframes blq-pulse { 50% { opacity: 0.45; } }
.blq-hint { text-align: center; font-size: 12.5px; font-weight: 700; color: var(--text-secondary, #5f5a51); }
.blq-foot {
  display: flex; align-items: center; gap: 7px;
  font-size: 12px; font-weight: 700; color: var(--text-secondary, #5f5a51);
  border-top: 1.5px solid var(--border-subtle, #e7dfd0);
  width: 100%; justify-content: center; padding-top: 9px; margin-top: 2px;
}
.blq-rb {
  display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; border-radius: 6px;
  background: var(--accent, #ffd23f); color: var(--on-accent, #141414);
  border: 1.5px solid var(--ink, #141414);
  font-size: 10px; font-weight: 900; transform: rotate(-6deg);
}
.blq-mode-hint { font-size: 11.5px; font-weight: 700; color: var(--text-secondary, #5f5a51); max-width: 420px; text-align: center; }
.blq-guide-btn {
  font: inherit; font-size: 14px; font-weight: 900;
  padding: 10px 18px; cursor: pointer;
  color: var(--on-accent, #141414); background: var(--accent, #ffd23f);
  border: 2px solid var(--ink, #141414); border-radius: 12px;
  box-shadow: var(--shadow-sm, 3px 3px 0 #141414);
}
.blq-guide-btn:active { box-shadow: none; transform: translate(1px, 1px); }
.blq-guide { display: flex; flex-direction: column; gap: 8px; max-width: 440px; font-size: 13px; text-align: left; }
.blq-guide ol { padding-left: 20px; display: flex; flex-direction: column; gap: 5px; line-height: 1.45; }
.blq-guide-go { align-self: center; }
</style>
