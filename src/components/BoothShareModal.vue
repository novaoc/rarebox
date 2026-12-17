<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal slide-up-enter-active" style="max-width: 480px">
      <div class="modal-header">
        <h3>📣 Share your booth</h3>
        <button class="btn btn-ghost btn-icon" @click="$emit('close')">✕</button>
      </div>

      <div class="modal-body">
        <p class="share-desc">
          The full link and default QR contain a snapshot of your booth. No upload is needed.
          For offline sharing, buyers should open Rarebox’s Booth scanner before the show.
        </p>

        <div v-if="building" class="share-building"><div class="spinner"></div></div>

        <template v-else>
          <div v-if="(booth.binders || []).length" class="share-scope">
            <label>QR for</label>
            <select v-model="scope" class="select select-sm">
              <option value="all">Whole booth ({{ booth.items.length }})</option>
              <option v-for="b in booth.binders" :key="b.id" :value="b.id">{{ b.icon }} {{ b.name }} ({{ binderItems(booth, b).length }})</option>
            </select>
          </div>
          <p v-if="buildError" class="share-short-note share-short-error" role="alert">{{ buildError }}</p>
          <template v-else>
            <div class="qr-container">
              <canvas ref="qrCanvas" v-show="frameCount" class="qr-canvas"></canvas>
            </div>
            <p v-if="qrError" class="share-short-note share-short-error" role="alert">Couldn’t draw the QR. You can still copy the full link.</p>
            <div v-else-if="frameCount > 1" class="share-frame-info">
              <span class="badge badge-accent">{{ currentFrame + 1 }} / {{ frameCount }}</span>
              <span class="text-muted" style="font-size: 12px">Moving QR · open Rarebox (Booth → Scan). Works offline with the app already loaded.</span>
            </div>
            <p v-else-if="shortQr" class="share-hint">Online short-link QR (TinyURL). Buyers need internet.</p>
            <p v-else-if="frameCount" class="share-hint">Single QR · scan with a phone camera or Rarebox. Offline, use Rarebox with the app already loaded.</p>

            <button v-if="!large || (shortUrl && online)" class="btn btn-secondary btn-sm share-poster-btn" :disabled="posterBusy" @click="downloadPoster">
              {{ posterBusy ? 'Building poster…' : large ? '🖼 Download online-link poster' : '🖼 Download as picture' }}
            </button>
            <p v-else class="share-hint">This booth won’t fit in a one-code poster. Scan the moving QR offline, choose a smaller binder, or create an online short link for a poster.</p>
            <p v-if="posterError" class="share-short-note share-short-error" role="alert">{{ posterError }}</p>

            <div class="share-link-row">
              <input class="input share-link-input" aria-label="Full booth link" :value="shareUrl" readonly @click="$event.target.select()" />
              <button class="btn btn-primary btn-sm" @click="copyLink">{{ copied ? '✓' : 'Copy link' }}</button>
            </div>

            <div v-if="shortUrl" class="share-link-row">
              <input class="input share-link-input share-link-short" aria-label="Online short booth link" :value="shortUrl" readonly @click="$event.target.select()" />
              <button class="btn btn-primary btn-sm" @click="copyShort">{{ copiedShort ? '✓' : 'Copy short' }}</button>
            </div>
            <button v-if="shortUrl && online" class="btn btn-secondary btn-sm share-shorten-btn" @click="shortQr = !shortQr">
              {{ shortQr ? 'Show self-contained QR' : 'Show online short-link QR' }}
            </button>
            <button v-else-if="!shortUrl" class="btn btn-secondary btn-sm share-shorten-btn" :disabled="shortening || !online" @click="shorten">
              {{ shortening ? 'Shortening…' : '✂️ Shorten for socials (online)' }}
            </button>
            <p class="share-short-note">
              {{ online ? 'Optional: shortening sends this booth’s full share link to TinyURL. Buyers need internet to open the short link.' : 'You’re offline. The full link and default QR still work in Rarebox with the app already loaded.' }}
            </p>
            <p v-if="shortenError" class="share-short-note share-short-error" role="alert">{{ shortenError }}</p>
          </template>

          <div class="share-info">
            <span class="text-muted" style="font-size: 12px">
              {{ sharedBooth.items?.length || 0 }} listing{{ (sharedBooth.items?.length || 0) !== 1 ? 's' : '' }} ·
              {{ fmtMoney(total) }} · link {{ urlSize }}
            </span>
          </div>
        </template>
      </div>

      <div class="modal-footer">
        <button class="btn btn-secondary" @click="$emit('close')">Done</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onBeforeUnmount, watch, computed } from 'vue'
import QRCode from 'qrcode'
import { encodeBoothBytes, boothShareUrl, boothTotal, fmtBoothDate, binderItems } from '../utils/booth'
import { boothQrOptions, SINGLE_BOOTH_QR_LIMIT, useBoothQr } from '../composables/useBoothQr'

const props = defineProps({ booth: { type: Object, required: true } })
defineEmits(['close'])

const qrCanvas = ref(null)
const building = ref(true)
const shareUrl = ref('')
const urlSize = ref('')
const copied = ref(false)
const shortUrl = ref('')
const shortening = ref(false)
const shortenError = ref('')
const copiedShort = ref(false)
const posterBusy = ref(false)
const posterError = ref('')
const buildError = ref('')
const shortQr = ref(false)
const online = ref(navigator.onLine !== false)
const large = computed(() => shareUrl.value.length > SINGLE_BOOTH_QR_LIMIT)
const { frameCount, currentFrame, qrError, reset, show } = useBoothQr(qrCanvas)
let bytes
let revision = 0
let shortenRequest
// Per-binder QR: share one lens of the table as its own code — the
// buyer side just sees a smaller booth, no new share format needed
const scope = ref('all')
const sharedBooth = computed(() => {
  const b = props.booth
  if (scope.value === 'all') return b
  const binder = (b.binders || []).find(x => x.id === scope.value)
  if (!binder) return b
  return { ...b, name: `${b.name} — ${binder.name}`, items: binderItems(b, binder), binders: [] }
})
const total = computed(() => boothTotal(sharedBooth.value))

function fmtMoney(n) {
  return '$' + (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

async function prepare() {
  const run = ++revision
  reset()
  shortenRequest?.abort()
  shortening.value = false
  shortQr.value = false
  shortUrl.value = ''
  shortenError.value = ''
  posterError.value = ''
  building.value = true
  buildError.value = ''
  shareUrl.value = ''
  try {
    const payload = await encodeBoothBytes(sharedBooth.value)
    if (run !== revision) return
    shareUrl.value = boothShareUrl(payload)
    bytes = payload
    urlSize.value = shareUrl.value.length < 1024 ? shareUrl.value.length + ' chars' : (shareUrl.value.length / 1024).toFixed(1) + 'k chars'
    building.value = false
    await draw()
  } catch {
    if (run !== revision) return
    building.value = false
    buildError.value = 'Couldn’t make a booth QR. Try sharing a smaller binder.'
  }
}

function draw() {
  if (shareUrl.value && !building.value) return show(shortQr.value && online.value ? shortUrl.value : shareUrl.value, bytes)
}

async function shorten() {
  if (shortening.value || !online.value || !shareUrl.value) return
  const run = revision
  const request = new AbortController()
  shortenRequest = request
  shortening.value = true
  shortenError.value = ''
  try {
    const resp = await fetch('https://tinyurl.com/api-create.php?url=' + encodeURIComponent(shareUrl.value), {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]), referrerPolicy: 'no-referrer',
    })
    const text = (await resp.text()).trim()
    if (!resp.ok || !/^https:\/\/tinyurl\.com\/[a-z0-9_-]+$/i.test(text)) throw new Error('bad response')
    if (run === revision && !request.signal.aborted) shortUrl.value = text
  } catch {
    if (run === revision && !request.signal.aborted) {
      shortenError.value = 'Couldn’t shorten the link. You can still use the full link or default QR.'
    }
  } finally {
    if (shortenRequest === request) shortening.value = false
  }
}

function onConnectivity() {
  online.value = navigator.onLine !== false
  if (!online.value) {
    shortenRequest?.abort()
    shortQr.value = false
  }
}
window.addEventListener('online', onConnectivity)
window.addEventListener('offline', onConnectivity)
watch(shortQr, draw)
watch(sharedBooth, prepare, { immediate: true })

/**
 * Downloadable QR poster — Tactile-branded (cream paper, RB sticker,
 * booth-name chip, QR on a white mat with a hard shadow, games band).
 * 1080×1350 (4:5) so it posts clean on socials and prints fine.
 * Large booths need a short link the seller explicitly created before
 * requesting an online-only poster. Download never uploads anything.
 */
async function downloadPoster() {
  posterBusy.value = true
  posterError.value = ''
  const run = revision
  const booth = sharedBooth.value
  const shortPoster = large.value
  try {
    const url = shortPoster ? shortUrl.value : shareUrl.value
    if (!url || (shortPoster && !online.value)) throw new Error('QR not available')
    const qr = document.createElement('canvas')
    await QRCode.toCanvas(qr, url, boothQrOptions(520))

    const W = 1080, H = 1350
    const canvas = document.createElement('canvas')
    canvas.width = W; canvas.height = H
    const ctx = canvas.getContext('2d')
    const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    const INK = '#141414', CREAM = '#faf6ef', YELLOW = '#ffd23f'

    ctx.fillStyle = CREAM
    ctx.fillRect(0, 0, W, H)

    // header: RB sticker + wordmark
    ctx.save()
    ctx.translate(120, 120)
    ctx.rotate(-6 * Math.PI / 180)
    ctx.fillStyle = INK
    ctx.beginPath(); ctx.roundRect(-36, -36, 84, 84, 20); ctx.fill() // hard shadow
    ctx.fillStyle = YELLOW
    ctx.beginPath(); ctx.roundRect(-44, -44, 84, 84, 20); ctx.fill()
    ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.stroke()
    ctx.fillStyle = INK
    ctx.font = `900 34px ${FONT}`
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText('RB', -2, 0)
    ctx.restore()
    ctx.fillStyle = INK
    ctx.font = `900 64px ${FONT}`
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
    ctx.fillText('rarebox', 188, 118)

    // booth name chip (rotated sticker) — painted in the booth's brand
    // color when one is set, Rarebox yellow otherwise
    const brandHex = /^#[0-9a-f]{6}$/i.test(booth.brand?.color || '') ? booth.brand.color : ''
    const chipBg = brandHex || YELLOW
    const [cr, cg, cb] = [1, 3, 5].map(i => parseInt(chipBg.slice(i, i + 2), 16))
    const chipInk = (0.299 * cr + 0.587 * cg + 0.114 * cb) > 140 ? INK : '#ffffff'
    const name = (booth.name || 'Card booth').slice(0, 34)
    ctx.font = `900 50px ${FONT}`
    const nameW = ctx.measureText(name).width + 72
    ctx.save()
    ctx.translate(W / 2, 268)
    ctx.rotate(-2 * Math.PI / 180)
    ctx.fillStyle = INK
    ctx.beginPath(); ctx.roundRect(-nameW / 2 + 7, -45 + 7, nameW, 90, 18); ctx.fill()
    ctx.fillStyle = chipBg
    ctx.beginPath(); ctx.roundRect(-nameW / 2, -45, nameW, 90, 18); ctx.fill()
    ctx.lineWidth = 5; ctx.strokeStyle = INK; ctx.stroke()
    ctx.fillStyle = chipInk
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(name, 0, 2)
    ctx.restore()

    // venue / table / date
    const meta = [booth.venue, booth.table && `Table ${booth.table}`, fmtBoothDate(booth.date)].filter(Boolean).join('  ·  ')
    if (meta) {
      ctx.fillStyle = '#5f5a51'
      ctx.font = `700 34px ${FONT}`
      ctx.textAlign = 'center'
      ctx.fillText(meta.slice(0, 52), W / 2, 358)
    }

    // QR on a white mat with hard shadow
    const matSize = 600, matX = (W - matSize) / 2, matY = 410
    ctx.fillStyle = INK
    ctx.beginPath(); ctx.roundRect(matX + 14, matY + 14, matSize, matSize, 28); ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.beginPath(); ctx.roundRect(matX, matY, matSize, matSize, 28); ctx.fill()
    ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.stroke()
    ctx.drawImage(qr, matX + 40, matY + 40, 520, 520)

    // scan hint + table line
    ctx.fillStyle = '#5f5a51'
    ctx.font = `700 32px ${FONT}`
    ctx.textAlign = 'center'
    ctx.fillText(shortPoster ? 'Scan to browse · internet needed' : 'Scan to browse this booth', W / 2, matY + matSize + 68)
    const count = booth.items?.length || 0
    ctx.fillStyle = INK
    ctx.font = `900 42px ${FONT}`
    ctx.fillText(`${count} listing${count !== 1 ? 's' : ''}  ·  ${fmtMoney(boothTotal(booth))} full table`, W / 2, matY + matSize + 128)

    // marketing line + games band
    ctx.font = `900 40px ${FONT}`
    ctx.fillText('Collect. Track. Trade. Win.', W / 2, H - 138)
    ctx.fillStyle = YELLOW
    ctx.fillRect(0, H - 78, W, 78)
    ctx.fillStyle = INK
    ctx.fillRect(0, H - 84, W, 6)
    ctx.font = `900 26px ${FONT}`
    ctx.fillText('POKÉMON  ★  MAGIC  ★  YU-GI-OH!  ★  ONE PIECE  ★  LORCANA  ★  RIFTBOUND', W / 2, H - 38)

    const blob = await new Promise(res => canvas.toBlob(res, 'image/png'))
    if (run !== revision) return
    if (!blob) throw new Error('No image')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${(booth.name || 'booth').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-qr.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  } catch {
    if (run === revision) posterError.value = 'Couldn’t build the poster. You can still share the QR or full link.'
  } finally {
    posterBusy.value = false
  }
}

async function copyShort() {
  try {
    await navigator.clipboard.writeText(shortUrl.value)
    copiedShort.value = true
    setTimeout(() => { copiedShort.value = false }, 2000)
  } catch { /* manual select */ }
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  } catch { /* user can select manually */ }
}

onBeforeUnmount(() => {
  revision++
  shortenRequest?.abort()
  window.removeEventListener('online', onConnectivity)
  window.removeEventListener('offline', onConnectivity)
})
</script>

<style scoped>
.share-desc { font-size: 13px; color: var(--text-secondary); margin-bottom: 16px; }
.share-building { display: flex; justify-content: center; padding: 50px 0; }
.qr-container { display: flex; justify-content: center; margin-bottom: 10px; }
.qr-canvas {
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius);
  box-shadow: var(--shadow-xs);
  background: #fff;
  max-width: 100%; height: auto;
}
.share-frame-info { display: flex; align-items: center; justify-content: center; gap: 10px; margin-bottom: 12px; }
.share-hint { text-align: center; font-size: 12px; color: var(--text-muted); margin-bottom: 12px; }
.share-link-row { display: flex; gap: 8px; margin-bottom: 10px; }
.share-link-short { font-size: 13px; font-weight: 700; }
.share-shorten-btn { width: 100%; margin-bottom: 10px; }
.share-poster-btn { display: block; margin: 0 auto 12px; }
.share-short-note { font-size: 11.5px; color: var(--text-muted); text-align: center; margin-bottom: 10px; line-height: 1.4; }
.share-short-error { color: var(--danger); font-weight: 600; }
.share-link-input { flex: 1; min-width: 0; font-family: monospace; font-size: 11px; }
.share-info { text-align: center; }
.share-scope { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; font-size: 12.5px; font-weight: 800; }
.share-scope .select { flex: 1; }
</style>
