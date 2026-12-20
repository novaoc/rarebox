<template>
  <div class="modal-overlay" @click.self="close">
    <div class="modal slide-up-enter-active" style="max-width: 480px">
      <div class="modal-header">
        <h3><RbIcon :name="mode === 'send' ? 'upload' : 'download'" :size="18" /> {{ mode === 'send' ? 'Send to Device' : 'Receive from Device' }}</h3>
        <button class="btn btn-ghost btn-icon" @click="close">✕</button>
      </div>

      <div class="modal-body">
        <!-- Mode tabs -->
        <div class="sync-tabs">
          <button class="sync-tab" :class="{ active: mode === 'send' }" @click="mode = 'send'">Send</button>
          <button class="sync-tab" :class="{ active: mode === 'receive' }" @click="mode = 'receive'">Receive</button>
        </div>

        <!-- SEND mode -->
        <template v-if="mode === 'send'">
          <p class="sync-desc">
            Both devices must have opened Rarebox first. No internet is needed for the transfer.
            On the other device, open <strong>Settings → Device Transfer → Receive</strong> and point its camera here.
            {{ frameCount > 1 ? 'The code animates — hold steady until the other side completes.' : '' }}
          </p>

          <label class="sync-history"><input v-model="includeHistory" type="checkbox"> Include saved price history</label>
          <p class="sync-desc sync-privacy">This QR contains private collection data, not a public booth listing. Show it only to the receiving device.</p>
          <div v-if="sendError" class="sync-error" role="alert">{{ sendError }}</div>
          <div v-if="building" class="sync-building">
            <div class="spinner"></div>
            <p class="text-muted" style="font-size: 13px">Packing your shelves…</p>
          </div>

          <template v-else>
            <div v-if="frameCount" class="qr-container">
              <canvas ref="qrCanvas" class="qr-canvas" aria-label="Device transfer QR"></canvas>
            </div>
            <p v-else-if="!sendError" class="sync-desc" role="status">
              This transfer is too large for a practical QR. Try without price history, copy the text if available, or download the full JSON backup.
            </p>
            <div v-if="frameCount > 1" class="sync-frame-info">
              <span class="badge badge-accent">{{ currentFrame + 1 }} / {{ frameCount }}</span>
              <span class="text-muted" style="font-size: 12px">full cycle ≈ {{ cycleSeconds }}s</span>
            </div>

            <!-- Copyable text fallback -->
            <div v-if="compressedBase64" class="sync-text-area">
              <textarea
                ref="sendTextarea"
                :value="compressedBase64"
                readonly
                class="input sync-textarea"
                rows="3"
                @click="selectText"
              ></textarea>
              <button class="btn btn-secondary btn-sm sync-copy-btn" @click="copyData">
                {{ copied ? '✓ Copied' : 'Copy' }}
              </button>
            </div>

            <div v-if="dataSize" class="sync-info">
              <span class="text-muted" style="font-size: 12px">
                {{ itemCount }} item{{ itemCount !== 1 ? 's' : '' }}{{ deckCount ? ` · ${deckCount} deck${deckCount !== 1 ? 's' : ''}` : '' }} · {{ dataSize }}
              </span>
            </div>
          </template>
          <button class="btn btn-secondary btn-sm sync-full-backup" type="button" :disabled="exportingFile" @click="downloadBackup">
            {{ exportingFile ? 'Saving backup…' : 'Download full JSON backup' }}
          </button>
        </template>

        <!-- RECEIVE mode -->
        <template v-if="mode === 'receive'">
          <template v-if="!scanning">
            <button class="btn btn-primary sync-scan-btn" @click="startScan"><RbIcon name="camera" :size="15" /> Scan QR from other device</button>
            <p class="sync-desc" style="text-align:center; margin: 12px 0 8px">— or paste the copied text —</p>
          </template>

          <div v-show="scanning" class="sync-camera">
            <video ref="videoEl" class="sync-video" playsinline muted></video>
            <div class="sync-scan-progress">
              <template v-if="collectorTotal">
                <div class="sync-progress-bar">
                  <div class="sync-progress-fill" :style="{ width: (collectorGot / collectorTotal * 100) + '%' }"></div>
                </div>
                <span>{{ collectorGot }} / {{ collectorTotal }} parts — keep pointing at the code</span>
              </template>
              <span v-else>Looking for a Rarebox code…</span>
            </div>
            <button class="btn btn-secondary btn-sm" style="margin-top:8px" @click="stopScan">Cancel scan</button>
          </div>

          <textarea
            v-if="!scanning"
            v-model="receiveInput"
            class="input sync-textarea"
            placeholder="Paste sync data here..."
            rows="5"
          ></textarea>

          <div v-if="parseError" class="sync-error" role="alert">{{ parseError }}</div>

          <div v-if="parsedBackup" class="sync-preview">
            <div class="sync-preview-title">Ready to import:</div>
            <div class="sync-preview-detail">
              {{ shelfCount === 1 ? '1 shelf' : `${shelfCount} shelves` }}<span v-if="parsedDeckCount"> · {{ parsedDeckCount }} deck{{ parsedDeckCount !== 1 ? 's' : '' }}</span><span v-if="parsedBackup.data?.trade"> · trade in progress</span>
            </div>
            <div class="sync-preview-detail" v-if="parsedBackup.exportedAt">
              Exported: {{ formatDate(parsedBackup.exportedAt) }}
            </div>
            <p class="sync-replace-note">Import replaces this device’s collection and applies any other data included in the transfer. Export a backup first if you want to keep the current data.</p>
          </div>
        </template>
      </div>

      <div class="modal-footer">
        <button class="btn btn-secondary" @click="close">Cancel</button>
        <button
          v-if="mode === 'receive'"
          class="btn btn-primary"
          :disabled="!parsedBackup || importing"
          @click="doImport"
        >
          <span v-if="importing" class="spinner spinner-sm"></span>
          <span v-else>Replace data on this device</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import RbIcon from './icons/RbIcon.vue'
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import QRCode from 'qrcode'
import jsQR from 'jsqr'
import { buildBackupPayload, exportBackup, importBackup, validateBackup, RESTORE_STORAGE_ERROR } from '../utils/backup'
import { usePortfolioStore } from '../stores/portfolio'
import { prepareDeviceTransfer, MAX_CLIPBOARD_BYTES, MAX_TRANSFER_BYTES } from '../utils/deviceTransfer'
import { FrameCollector, isFrame, gunzip, base64ToBytes } from '../utils/qrTransfer'

const emit = defineEmits(['close'])
const store = usePortfolioStore()

const mode = ref('send')
const copied = ref(false)

// ── Send ──
const qrCanvas = ref(null)
const sendTextarea = ref(null)
const building = ref(true)
const compressedBase64 = ref('')
const itemCount = ref(0)
const deckCount = ref(0)
const dataSize = ref('')
const frameCount = ref(0)
const currentFrame = ref(0)
const includeHistory = ref(true)
const sendError = ref('')
const exportingFile = ref(false)
let sendGeneration = 0

const FRAME_MS = 400
const cycleSeconds = computed(() => Math.ceil((frameCount.value * FRAME_MS) / 1000))

let frames = []
let frameTimer = null

async function prepareSend() {
  const request = ++sendGeneration
  stopFrameLoop()
  building.value = true
  sendError.value = ''
  compressedBase64.value = ''
  frames = []
  frameCount.value = 0
  dataSize.value = ''
  try {
    if (await store.persistNow() === false) throw new Error('save unavailable')
    const payload = await buildBackupPayload({ includePriceCache: false })
    const portfolios = payload.data?.portfolios?.portfolios || []
    const transfer = await prepareDeviceTransfer(payload, { includeHistory: includeHistory.value })
    if (request !== sendGeneration || mode.value !== 'send') return
    itemCount.value = portfolios.reduce((s, p) => s + (p.items?.length || 0), 0)
    deckCount.value = Array.isArray(payload.data?.decks) ? payload.data.decks.length : 0
    compressedBase64.value = transfer.clipboard
    const kb = transfer.bytes / 1024
    dataSize.value = kb < 1 ? `${transfer.bytes} B` : `${kb.toFixed(1)} KB compressed`
    frames = transfer.frames
    frameCount.value = frames.length
    currentFrame.value = 0
    building.value = false
    await nextTick()
    if (request === sendGeneration && frames.length) startFrameLoop()
  } catch {
    if (request !== sendGeneration) return
    sendError.value = 'Couldn’t prepare the QR. Try downloading the full backup instead.'
    building.value = false
  }
}

async function downloadBackup() {
  exportingFile.value = true
  sendError.value = ''
  try {
    if (await store.persistNow() === false) throw new Error('save unavailable')
    await exportBackup()
  } catch {
    sendError.value = 'Couldn’t download your backup. Check device storage and try again.'
  } finally {
    exportingFile.value = false
  }
}

async function drawFrame(i) {
  if (!qrCanvas.value || !frames[i]) return
  try {
    await QRCode.toCanvas(qrCanvas.value, [{ data: frames[i], mode: 'byte' }], {
      width: 300,
      margin: 2,
      color: { dark: '#141414', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    })
  } catch (e) {
    console.error('QR draw failed:', e)
  }
}

function startFrameLoop() {
  stopFrameLoop()
  drawFrame(0)
  if (frames.length <= 1) return
  frameTimer = setInterval(() => {
    currentFrame.value = (currentFrame.value + 1) % frames.length
    drawFrame(currentFrame.value)
  }, FRAME_MS)
}

function stopFrameLoop() {
  if (frameTimer) { clearInterval(frameTimer); frameTimer = null }
}

function selectText() {
  sendTextarea.value?.select()
}

async function copyData() {
  try {
    await navigator.clipboard.writeText(compressedBase64.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  } catch {
    selectText()
  }
}

// ── Receive ──
const receiveInput = ref('')
const parseError = ref('')
const parsedBackup = ref(null)
const scanning = ref(false)
const videoEl = ref(null)
const collectorGot = ref(0)
const collectorTotal = ref(0)

const shelfCount = computed(() => {
  const portfolios = parsedBackup.value?.data?.portfolios
  return Array.isArray(portfolios) ? portfolios.length : portfolios?.portfolios?.length || 0
})
const parsedDeckCount = computed(() => Array.isArray(parsedBackup.value?.data?.decks) ? parsedBackup.value.data.decks.length : 0)

let mediaStream = null
let scanTimer = null
let collector = null
let scanCanvas = null
let scanGeneration = 0
let payloadGeneration = 0

async function acceptPayload(bytes, generation) {
  if (bytes.length > MAX_CLIPBOARD_BYTES) throw new RangeError('Transfer too large')
  const json = await gunzip(bytes, MAX_TRANSFER_BYTES)
  if (generation !== payloadGeneration) return
  const data = JSON.parse(json)
  const err = validateBackup(data)
  if (err) { parseError.value = err; return }
  parseError.value = ''
  parsedBackup.value = data
}

async function startScan() {
  parseError.value = ''
  parsedBackup.value = null
  const attempt = ++scanGeneration
  payloadGeneration++
  collector = new FrameCollector()
  collectorGot.value = 0
  collectorTotal.value = 0
  let stream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1280 } },
      audio: false,
    })
  } catch {
    if (attempt === scanGeneration) parseError.value = 'Camera unavailable. Paste the copied text or use a JSON backup instead.'
    return
  }
  if (attempt !== scanGeneration || mode.value !== 'receive') {
    stream.getTracks().forEach(track => track.stop())
    return
  }
  mediaStream = stream
  scanning.value = true
  await nextTick()
  if (attempt !== scanGeneration || !videoEl.value) return
  try {
    videoEl.value.srcObject = mediaStream
    await videoEl.value.play()
  } catch {
    if (attempt === scanGeneration) {
      stopScan()
      parseError.value = 'Camera preview unavailable. Paste the copied text or use a JSON backup instead.'
    }
    return
  }
  if (attempt !== scanGeneration) return
  scanCanvas = scanCanvas || document.createElement('canvas')
  scanTimer = setInterval(scanTick, 120)
}

async function scanTick() {
  const video = videoEl.value
  if (!video || video.readyState < 2) return
  const w = video.videoWidth, h = video.videoHeight
  if (!w) return
  scanCanvas.width = w
  scanCanvas.height = h
  const ctx = scanCanvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(video, 0, 0, w, h)
  const img = ctx.getImageData(0, 0, w, h)
  const code = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' })
  if (!code || !code.binaryData?.length) return
  const bytes = Uint8Array.from(code.binaryData)

  if (isFrame(bytes)) {
    if (collector.feed(bytes)) {
      collectorGot.value = collector.received
      collectorTotal.value = collector.total
    }
    if (collector.done) {
      stopScan()
      const generation = ++payloadGeneration
      try { await acceptPayload(collector.assemble(), generation) }
      catch { if (generation === payloadGeneration) parseError.value = 'Transfer corrupted — try scanning again.' }
    }
  } else {
    // Legacy single-QR transfer: the whole gzip blob in one code
    stopScan()
    const generation = ++payloadGeneration
    try { await acceptPayload(bytes, generation) }
    catch { if (generation === payloadGeneration) parseError.value = 'Not a Rarebox transfer code.' }
  }
}

function stopScan() {
  scanGeneration++
  if (scanTimer) { clearInterval(scanTimer); scanTimer = null }
  if (mediaStream) { mediaStream.getTracks().forEach(t => t.stop()); mediaStream = null }
  scanning.value = false
}

watch(receiveInput, async (val) => {
  // The textarea is available while getUserMedia awaits permission.
  // A newer paste takes priority, including when permission arrives late.
  stopScan()
  const generation = ++payloadGeneration
  parseError.value = ''
  parsedBackup.value = null
  if (!val.trim()) return

  const input = val.trim()
  const raw = input.startsWith('{')
  if (raw ? new Blob([input]).size > MAX_TRANSFER_BYTES : input.length > 4 * Math.ceil(MAX_CLIPBOARD_BYTES / 3)) {
    parseError.value = 'Transfer too large. Import the JSON backup file in Settings.'
    return
  }

  // Raw JSON (backwards compat)
  if (raw) {
    try {
      const data = JSON.parse(input)
      const err = validateBackup(data)
      if (err) { parseError.value = err; return }
      parsedBackup.value = data
    } catch {
      parseError.value = 'Invalid JSON backup'
    }
    return
  }

  // gzip + base64
  try {
    await acceptPayload(base64ToBytes(input), generation)
  } catch (error) {
    if (generation !== payloadGeneration) return
    parseError.value = error instanceof RangeError
      ? 'Transfer too large. Import the JSON backup file in Settings.'
      : 'Invalid data — make sure you copied the full text'
  }
})

// importBackup is async and ends in a page reload on success — awaiting it
// is what lets failures actually reach the catch instead of vanishing as an
// unhandled rejection while the modal sits there looking done.
const importing = ref(false)
async function doImport() {
  if (!parsedBackup.value || importing.value) return
  importing.value = true
  try {
    await importBackup(parsedBackup.value)
  } catch {
    parseError.value = RESTORE_STORAGE_ERROR
  } finally {
    importing.value = false
  }
}

function formatDate(iso) {
  try { return new Date(iso).toLocaleString() } catch { return iso }
}

function close() {
  payloadGeneration++
  sendGeneration++
  stopScan()
  stopFrameLoop()
  emit('close')
}

watch(mode, (m) => {
  if (m === 'send') prepareSend()
  else { sendGeneration++; stopFrameLoop() }
  if (m !== 'receive') {
    payloadGeneration++
    stopScan()
  }
})
watch(includeHistory, () => { if (mode.value === 'send') prepareSend() })
onMounted(() => { prepareSend() })
onBeforeUnmount(() => { sendGeneration++; payloadGeneration++; stopScan(); stopFrameLoop() })
</script>

<style scoped>
.sync-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 16px;
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius);
  padding: 3px;
}
.sync-tab {
  flex: 1;
  padding: 8px;
  border: 1.5px solid transparent;
  background: none;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 700;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}
.sync-tab.active {
  background: var(--accent);
  border-color: var(--on-accent);
  color: var(--on-accent);
}
.sync-tab:hover:not(.active) { color: var(--text-primary); }

.sync-desc {
  font-size: 13px;
  color: var(--text-secondary);
  margin-bottom: 16px;
}

.sync-history { display: flex; align-items: center; gap: 8px; min-height: 44px; font-size: 13px; }
.sync-privacy, .sync-replace-note { color: var(--text-secondary); font-size: 12px; }
.sync-replace-note { margin-top: 8px; }
.sync-full-backup { margin-top: 10px; }
.sync-building {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 40px 0;
}

.qr-container {
  display: flex;
  justify-content: center;
  margin-bottom: 10px;
}
.qr-canvas {
  max-width: 100%; height: auto;
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius);
  box-shadow: var(--shadow-xs);
  background: #fff;
}

.sync-frame-info {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-bottom: 14px;
}

.sync-text-area {
  position: relative;
  margin-bottom: 12px;
}
.sync-textarea {
  width: 100%;
  font-family: monospace;
  font-size: 11px;
  resize: none;
}
.sync-copy-btn {
  position: absolute;
  top: 6px;
  right: 6px;
}

.sync-info { text-align: center; }

.sync-scan-btn { width: 100%; }

.sync-camera {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 12px;
}
.sync-video {
  width: 100%;
  max-height: 280px;
  object-fit: cover;
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius);
  background: #000;
}
.sync-scan-progress {
  width: 100%;
  margin-top: 10px;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--text-secondary);
  text-align: center;
}
.sync-progress-bar {
  width: 100%;
  height: 10px;
  background: var(--bg-secondary);
  border: 1.5px solid var(--ink);
  border-radius: 999px;
  overflow: hidden;
  margin-bottom: 6px;
}
.sync-progress-fill {
  height: 100%;
  background: var(--success);
  transition: width 0.2s;
}

.sync-error {
  font-size: 13px;
  font-weight: 600;
  color: var(--danger);
  padding: 8px 12px;
  background: var(--danger-dim);
  border: 1.5px solid var(--ink);
  border-radius: var(--radius);
  margin-top: 12px;
}

.sync-preview {
  margin-top: 12px;
  padding: 12px;
  background: var(--success-dim);
  border: 1.5px solid var(--ink);
  border-radius: var(--radius);
}
.sync-preview-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--success-text);
  margin-bottom: 4px;
}
.sync-preview-detail {
  font-size: 12px;
  color: var(--text-secondary);
}
</style>
