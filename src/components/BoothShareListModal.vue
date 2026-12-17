<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal slide-up-enter-active" style="max-width: 500px">
      <div class="modal-header">
        <h3>📣 Share your saved shops</h3>
        <button class="btn btn-ghost btn-icon" @click="$emit('close')">✕</button>
      </div>

      <div class="modal-body">
        <!-- Step 1: pick shops -->
        <template v-if="stage === 'pick'">
          <p class="share-desc">
            Bundle saved booths into one <strong>directory</strong>. The default
            link and QR include each booth, with no upload or internet needed
            to import in Rarebox once the app is loaded.
          </p>
          <div class="dirfield">
            <label>Directory title</label>
            <input v-model="title" class="input" placeholder="e.g. Anaheim Regionals — vendor hall" />
          </div>
          <div class="dir-pick-list">
            <label v-for="s in shops" :key="s.id" class="dir-pick-row">
              <input type="checkbox" v-model="selected" :value="s.id" />
              <span class="dir-pick-name">{{ s.booth.name }}</span>
              <span class="dir-pick-sub">{{ s.booth.items.length }} · {{ fmtMoney(boothTotal(s.booth)) }}</span>
            </label>
          </div>
          <p v-if="selected.length > MAX_DIRECTORY_ENTRIES" class="share-short-note" role="status">Choose {{ MAX_DIRECTORY_ENTRIES }} or fewer booths per directory.</p>
          <p v-if="buildError" class="share-short-note share-short-error">{{ buildError }}</p>
        </template>

        <!-- Step 2: building -->
        <template v-else-if="stage === 'building'">
          <p class="share-desc">Packing booths on this device…</p>
          <div class="dir-progress"><div class="bar"><i :style="{ width: (built / selected.length * 100) + '%' }"></i></div></div>
          <p class="dir-progress-label">{{ built }} / {{ selected.length }}</p>
        </template>

        <!-- Step 3: share artifacts -->
        <template v-else>
          <div class="qr-container">
            <canvas ref="qrCanvas" v-show="frameCount" class="qr-canvas"></canvas>
          </div>
          <p v-if="qrError" class="share-short-note share-short-error" role="alert">Couldn’t draw the QR. You can still copy the link.</p>
          <div v-else-if="frameCount > 1" class="share-frame-info">
            <span class="badge badge-accent">{{ currentFrame + 1 }} / {{ frameCount }}</span>
            <span class="text-muted" style="font-size: 12px">Moving QR · scan with Rarebox (Booth → Scan)</span>
          </div>
          <p v-else-if="frameCount" class="share-hint">Single QR · scan with a phone camera or Rarebox.</p>

          <div class="share-link-row">
            <input class="input share-link-input" :value="shareUrl" readonly @click="$event.target.select()" />
            <button class="btn btn-primary btn-sm" @click="copyLink">{{ copied ? '✓' : 'Copy link' }}</button>
          </div>

          <p v-if="usedShortener" class="share-short-note">
            Booth links inside the directory are stored by da.gd and need internet
            to download — once added, every shop works offline.
          </p>
          <p v-else class="share-short-note">
            Self-contained. Import offline with the Rarebox app already loaded.
          </p>

          <button v-if="usedShortener" class="btn btn-secondary btn-sm directory-switch" @click="useLocal">Show self-contained directory</button>
          <template v-else>
            <button class="btn btn-secondary btn-sm directory-switch" :disabled="!online || compacting" @click="makeCompact">
              {{ compacting ? 'Making online directory…' : 'Make compact online directory' }}
            </button>
            <p class="share-short-note">
              Optional: sends the selected booth links to da.gd. Buyers need internet to open the booths inside.
            </p>
          </template>
          <p v-if="compactError" class="share-short-note share-short-error" role="alert">{{ compactError }}</p>

          <div class="share-info">
            <span class="text-muted" style="font-size: 12px">
              {{ selected.length }} booth{{ selected.length !== 1 ? 's' : '' }} · link {{ urlSize }}
            </span>
          </div>
        </template>
      </div>

      <div class="modal-footer">
        <template v-if="stage === 'pick'">
          <button class="btn btn-secondary" @click="$emit('close')">Cancel</button>
          <button class="btn btn-primary" :disabled="!selected.length || selected.length > MAX_DIRECTORY_ENTRIES" @click="build">
            Build directory ({{ selected.length }})
          </button>
        </template>
        <button v-else-if="stage === 'done'" class="btn btn-secondary" @click="$emit('close')">Done</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, onBeforeUnmount } from 'vue'
import { boothToUrl, boothTotal, boothShareUrl, dagdShorten, encodeDirectoryBytes, MAX_DIRECTORY_ENTRIES } from '../utils/booth'
import { useBoothQr } from '../composables/useBoothQr'

const props = defineProps({ shops: { type: Array, required: true } })
defineEmits(['close'])

const stage = ref('pick')
const title = ref('')
const selected = ref(props.shops.map(s => s.id))
const built = ref(0)
const buildError = ref('')
const usedShortener = ref(false)
const compacting = ref(false)
const compactError = ref('')
const online = ref(navigator.onLine !== false)
const qrCanvas = ref(null)
const shareUrl = ref('')
const urlSize = computed(() => shareUrl.value.length < 1024 ? shareUrl.value.length + ' chars' : (shareUrl.value.length / 1024).toFixed(1) + 'k chars')
const copied = ref(false)
const { frameCount, currentFrame, qrError, show } = useBoothQr(qrCanvas)
let localEntries
let localDirectory
let request
let closed = false

function fmtMoney(n) {
  return '$' + (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

async function pack(entries) {
  const bytes = await encodeDirectoryBytes(title.value, entries)
  return { bytes, url: boothShareUrl(bytes, 'd') }
}

function showDirectory(directory, shortened) {
  if (closed) return
  usedShortener.value = shortened
  shareUrl.value = directory.url
  stage.value = 'done'
  return show(directory.url, directory.bytes)
}

function useLocal() {
  if (localDirectory) showDirectory(localDirectory, false)
}

async function build() {
  if (!selected.value.length || selected.value.length > MAX_DIRECTORY_ENTRIES || stage.value !== 'pick') return
  stage.value = 'building'
  built.value = 0
  buildError.value = ''
  try {
    localEntries = []
    for (const s of props.shops.filter(s => selected.value.includes(s.id))) {
      const ref = await boothToUrl(s.booth)
      if (closed) return
      // v1 readers support embedded booth links up to this length.
      if (ref.length > 65536) throw new Error('Embedded booth is too large')
      localEntries.push({
        name: s.booth.name, venue: s.booth.venue,
        count: s.booth.items.length, total: boothTotal(s.booth), ref,
      })
      built.value++
    }
    localDirectory = await pack(localEntries)
    await showDirectory(localDirectory, false)
  } catch {
    if (!closed) {
      stage.value = 'pick'
      buildError.value = 'These booths won’t fit in one offline directory. Select fewer booths and try again.'
    }
  }
}

async function makeCompact() {
  if (!online.value || compacting.value || !localEntries) return
  const current = new AbortController()
  request = current
  compactError.value = ''
  compacting.value = true
  try {
    const entries = []
    // Bound concurrent requests and stop queued work if one link fails.
    for (const entry of localEntries) {
      if (current.signal.aborted) return
      const code = await dagdShorten(entry.ref, current.signal)
      entries.push({ ...entry, ref: 'dgd:' + code })
    }
    const directory = await pack(entries)
    if (!current.signal.aborted && online.value) await showDirectory(directory, true)
  } catch {
    if (!closed && !current.signal.aborted) compactError.value = 'Couldn’t make a compact directory. Your self-contained QR and link are unchanged.'
  } finally {
    if (request === current) compacting.value = false
  }
}

function onConnectivity() {
  online.value = navigator.onLine !== false
  if (!online.value) {
    request?.abort()
    if (usedShortener.value) useLocal()
  }
}
window.addEventListener('online', onConnectivity)
window.addEventListener('offline', onConnectivity)

async function copyLink() {
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  } catch { /* manual select */ }
}

onBeforeUnmount(() => {
  closed = true
  request?.abort()
  window.removeEventListener('online', onConnectivity)
  window.removeEventListener('offline', onConnectivity)
})
</script>

<style scoped>
.share-desc { font-size: 13px; color: var(--text-secondary); margin-bottom: 14px; }
.dirfield { margin-bottom: 12px; }
.dirfield label { display: block; font-size: 12px; font-weight: 800; margin-bottom: 5px; }
.dir-pick-list { max-height: 38vh; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
.dir-pick-row {
  display: flex; align-items: center; gap: 10px;
  padding: 9px 10px; border: 1.5px solid var(--border-subtle); border-radius: 10px;
  cursor: pointer; font-size: 13.5px;
}
.dir-pick-row:hover { background: var(--bg-hover); }
.dir-pick-row input { width: 18px; height: 18px; accent-color: var(--accent); }
.dir-pick-name { font-weight: 700; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dir-pick-sub { font-size: 11.5px; color: var(--text-muted); white-space: nowrap; }

.dir-progress { margin: 14px 0 8px; }
.bar { height: 14px; border: 2px solid var(--ink); border-radius: 8px; background: var(--bg-secondary); overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--success); transition: width .3s ease; }
.dir-progress-label { text-align: center; font-size: 12.5px; font-weight: 700; color: var(--text-secondary); }

.qr-container { display: flex; justify-content: center; margin-bottom: 10px; }
.qr-canvas { border: var(--bw) solid var(--ink); border-radius: var(--radius); box-shadow: var(--shadow-xs); background: #fff; }
.share-frame-info { display: flex; align-items: center; justify-content: center; gap: 10px; margin-bottom: 12px; }
.share-hint { text-align: center; font-size: 12px; color: var(--text-muted); margin-bottom: 12px; }
.share-link-row { display: flex; gap: 8px; margin-bottom: 10px; }
.share-link-input { flex: 1; min-width: 0; font-family: monospace; font-size: 11px; }
.share-short-note { font-size: 11.5px; color: var(--text-muted); text-align: center; margin-bottom: 10px; line-height: 1.4; }
.share-short-error { color: var(--danger); font-weight: 600; }
.share-info { text-align: center; }
.directory-switch { display: block; margin: 0 auto 10px; }
</style>
