<template>
  <Teleport to="body">
    <dialog ref="dialog" class="sim" aria-labelledby="sim-title" @cancel.prevent="close">
      <header>
        <div>
          <small>POKÉMON · ON THIS DEVICE</small>
          <h2 id="sim-title">Simulate vs Meta</h2>
        </div>
        <button class="btn btn-secondary" aria-label="Close simulator" @click="close">×</button>
      </header>
      <section>
        <h3>Your deck · {{ own.total }}/60</h3>
        <p v-if="own.id" class="ok">{{ describe(own.id) }} · verified list</p>
        <ul v-else data-gate-blocked>
          <li v-for="(issue, i) in own.issues" :key="i">{{ issue }}</li>
        </ul>
        <button v-if="!deck.cards.length && !shared" class="btn btn-secondary" @click="fillEmpty">
          Add 60 cards from Dragapult #30015
        </button>
        <label for="sim-opponent">Tournament opponent</label>
        <select id="sim-opponent" v-model="opponent" class="input" aria-label="Opponent" :disabled="busy">
          <option v-for="item in opponents" :key="item.id" :value="item.id">
            {{ item.label }}{{ item.id === '32032' ? ' · unsupported' : '' }}
          </option>
        </select>
        <small>Las Vegas Regional · 3 Dec 2026 · Pinned Standard lists</small>
        <details>
          <summary>View opponent’s 60 cards</summary>
          <ul>
            <li v-for="card in chosen.deck.cards" :key="card.cardId">
              {{ card.quantity }}× {{ card.name }} · {{ card.short || card.setName }}-{{ card.number }}
            </li>
          </ul>
          <a :href="chosen.source" target="_blank" rel="noreferrer noopener">Open list on Limitless ↗</a>
        </details>
        <ul v-if="!rival.id" data-gate-blocked>
          <li v-for="(issue, i) in rival.issues" :key="i">{{ issue }}</li>
        </ul>
      </section>
      <section v-if="own.id && rival.id">
        <p v-if="phase === 'checking'" role="status">Checking saved simulation files…</p>
        <template v-else-if="phase === 'downloading'">
          <h3 role="status">Downloading simulation model…</h3>
          <progress aria-label="Simulation download" :max="total" :value="received"></progress>
          <div class="transfer">
            {{ received.toLocaleString() }} / {{ total.toLocaleString() }} bytes ·
            {{ Math.floor((100 * received) / total) }}%
          </div>
          <small>{{ received === total ? 'Verifying files…' : 'Keep this window open.' }}</small>
          <button class="btn btn-secondary" data-stop-download @click="controller?.abort()">
            Cancel download
          </button>
        </template>
        <template v-else-if="phase !== 'ready'">
          <h3>Download {{ pointer.modelId }} for offline play?</h3>
          <p v-if="warning" role="alert">{{ warning }}</p>
          <p v-if="plan?.changed">
            The saved version has changed or some files are missing or damaged. Only the required files will
            be downloaded.
          </p>
          <p>One-time download of {{ mb(total) }}. Your decks stay on this device.</p>
          <small
            >Model {{ mb(modelBytes) }} · Runtime {{ mb(total - modelBytes) }} ·
            {{ total.toLocaleString() }} bytes</small
          >
          <small v-if="plan?.cache"
            >Rarebox saves verified files in this browser. Updates or cleared storage may require another
            download.</small
          >
          <small v-else
            >Browser storage is unavailable. The download will last only while this window is open.</small
          >
          <button class="btn btn-primary" data-download @click="downloadAssets">
            {{ phase === 'retry' ? 'Retry download' : 'Download &amp; continue' }}
          </button>
          <button class="btn btn-ghost" data-decline @click="close">Not now</button>
        </template>
        <template v-else>
          <p data-ready role="status" class="ok">
            Ready · {{ pointer.modelId }} · {{ persisted ? 'Available offline' : 'This session only' }}
          </p>
          <div class="row">
            <label
              >Games
              <select v-model.number="games" class="input" aria-label="Games" :disabled="busy">
                <option v-for="n in [4, 20, 100]" :key="n">{{ n }}</option>
              </select>
            </label>
            <label
              >Seed
              <input
                v-model.number="seed"
                aria-label="Seed"
                type="number"
                min="1"
                max="4294967270"
                class="input"
                :disabled="busy"
              />
            </label>
          </div>
          <small>Both decks use the same model and alternate who chooses the first player.</small>
          <button v-if="running" class="btn btn-danger" data-cancel @click="cancel">Cancel batch</button>
          <button v-else class="btn btn-primary" data-run :disabled="!ready" @click="run">
            Run {{ games }} games
          </button>
          <small v-if="!Number.isInteger(seed) || seed < 1 || seed > 4294967270" role="alert"
            >Choose a whole seed from 1 to 4294967270.</small
          >
          <p aria-live="polite" data-status>{{ status }}</p>
          <template v-if="report && (rows.length || !running)">
            <div class="results">
              <div v-for="(count, label) in totals" :key="label">
                <strong>{{ count }}</strong
                >{{ label }}
              </div>
            </div>
            <details v-if="rows.length">
              <summary>Game log · your perspective</summary>
              <p v-for="(g, i) in rows" :key="i">
                {{ i + 1 }} · {{ outcome(g) }} · {{ g.reason.replaceAll('_', ' ') }}
                <template v-if="g.decisions">
                  · {{ g.first === g.seat ? 'first' : 'second' }} · turn {{ g.turn }} ·
                  {{ g.decisions.length }} decisions</template
                >
              </p>
            </details>
            <button v-if="!running" class="btn btn-secondary" data-export @click="download">
              Export replay JSON
            </button>
          </template>
        </template>
      </section>
      <small>Only exact registered decks can run. Results reflect these games only.</small>
    </dialog>
  </Teleport>
</template>

<script setup>
import { ref, shallowRef, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useDeckStore } from '../stores/decks.js'
import { inspect, snapshot, score, outcome, opponents } from '../features/simulator/registry.js'
import { inspectInstallation, install } from '../features/simulator/installation.js'
import pointer from '../features/simulator/default-policy.json'

const assets = __SIMULATION_ASSETS__
const phase = ref('checking'),
  plan = shallowRef(),
  persisted = ref(false)
const received = ref(0),
  warning = ref('')
const mb = (n) => (!n ? '0 MB' : n < 100000 ? Math.ceil(n / 1000) + ' KB' : (n / 1e6).toFixed(2) + ' MB')
const total = computed(() => plan.value?.missing.reduce((n, a) => n + a.bytes, 0) || 0)
const modelBytes = computed(
  () =>
    plan.value?.missing
      .filter((a) => a.key === 'model' || a.key === 'manifest')
      .reduce((n, a) => n + a.bytes, 0) || 0,
)
let controller, files, workerUrl, manifest
function enable(data, stored) {
  files = data
  persisted.value = stored
  manifest = JSON.parse(new TextDecoder().decode(files.manifest))
  workerUrl = URL.createObjectURL(new Blob([files.worker], { type: 'text/javascript' }))
  phase.value = 'ready'
}
async function checkCache() {
  const found = await inspectInstallation(assets)
  if (disposed) return
  plan.value = found
  if (found.missing.length) phase.value = 'confirm'
  else enable(found.files, true)
}
async function downloadAssets() {
  if (!plan.value || !['confirm', 'retry'].includes(phase.value) || !own.value.id || !rival.value.id) return
  phase.value = 'downloading'
  received.value = 0
  warning.value = ''
  controller = new AbortController()
  const signal = controller.signal
  try {
    const result = await install(assets, plan.value, signal, (n) => {
      received.value += n
    })
    if (!disposed) enable(result.files, result.persisted)
  } catch {
    if (disposed) return
    phase.value = 'retry'
    warning.value = signal.aborted
      ? 'Download cancelled.'
      : 'Download or verification failed. Check your connection and retry.'
  }
}

const props = defineProps({ deck: { type: Object, required: true }, shared: Boolean })
const emit = defineEmits(['close'])
const deckStore = useDeckStore()
const dialog = ref(null)
const own = computed(() => inspect(props.deck))
const opponent = ref(own.value.id === '30015' ? '30163' : '30015')
const chosen = computed(() => opponents.find((o) => o.id === opponent.value))
const rival = computed(() => inspect(chosen.value.deck))
const describe = (id) => opponents.find((o) => o.id === id)?.label || 'Custom Dragapult · ' + id
function fillEmpty() {
  if (window.__rareboxImporting || props.shared || props.deck.cards.length || props.deck.game !== 'pokemon')
    return
  const cards = opponents[0].deck.cards.map(({ short, ...c }) => ({ ...c, setName: short, _lang: 'en' }))
  deckStore.updateDeck(props.deck.id, { cards })
  opponent.value = '30163'
}
const games = ref(4),
  seed = ref((crypto.getRandomValues(new Uint32Array(1))[0] % 4294967270) + 1)
const running = ref(false)
const busy = computed(() => running.value || phase.value === 'downloading')
const status = ref(''),
  report = shallowRef(null),
  rows = shallowRef([])
const totals = computed(() => score(rows.value))
const ready = computed(
  () =>
    !busy.value &&
    phase.value === 'ready' &&
    own.value.id &&
    rival.value.id &&
    Number.isInteger(seed.value) &&
    seed.value > 0 &&
    seed.value <= 4294967270,
)
let worker,
  timer,
  disposed = false,
  started
function clear() {
  rows.value = []
  report.value = null
  status.value = ''
}
watch([opponent, seed, games], clear)
watch(
  () => JSON.stringify(snapshot(props.deck)),
  () => {
    stop()
    clear()
  },
)
watch(
  () => !!(own.value.id && rival.value.id),
  (eligible) => {
    if (eligible && !plan.value) checkCache()
  },
  { immediate: true },
)
function stop() {
  clearTimeout(timer)
  worker?.terminate()
  worker = null
  running.value = false
}
function finish(label) {
  stop()
  report.value.elapsedMs = performance.now() - started
  report.value.status = label
  status.value =
    label +
    ' · ' +
    rows.value.length +
    '/' +
    games.value +
    ' · ' +
    (report.value.elapsedMs / 1000).toFixed(2) +
    ' s'
}
function fail(message) {
  rows.value = [...rows.value, { reason: 'error' }]
  finish('Stopped. ' + message)
}
function cancel() {
  finish('Cancelled')
}
function run() {
  if (!ready.value) return
  clear()
  const pair = [own.value.id, rival.value.id]
  report.value = {
    version: 1,
    pair,
    manifest,
    initial: seed.value,
    games: games.value,
    decks: [snapshot(props.deck), snapshot(chosen.value.deck)],
  }
  started = performance.now()
  running.value = true
  status.value = 'Loading local runtime…'
  const timeout = () => {
    clearTimeout(timer)
    timer = setTimeout(() => fail('Worker timed out.'), 90000)
  }
  try {
    const current = new Worker(workerUrl, {
      type: 'module',
    })
    worker = current
    current.onerror = () => {
      if (current === worker) fail('Unable to start simulator. Check offline assets.')
    }
    current.onmessage = ({ data }) => {
      if (current !== worker) return
      timeout()
      if (data.type === 'error') return fail(data.message)
      if (data.type === 'ready') {
        if (data.manifest.modelSha256 !== manifest.modelSha256)
          return fail('Policy version mismatch. Reload Rarebox.')
        Object.assign(report.value, {
          loadMs: data.loadMs,
          initMs: data.initMs,
          runtimeBytes: data.runtimeBytes,
          rulesBytes: data.rulesBytes,
        })
      }
      if (data.type === 'game') rows.value = [...rows.value, data.row]
      if (data.type === 'done') return finish('Finished')
      status.value = 'Playing · ' + rows.value.length + '/' + games.value
    }
    timeout()
    const { model, manifest: header, rules, runtime } = files
    current.postMessage({
      assets: { model, manifest: header, rules, runtime },
      pair,
      games: games.value,
      initial: seed.value,
    })
  } catch {
    fail('Unable to start simulator.')
  }
}
function download() {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify({ ...report.value, rows: rows.value })], { type: 'application/json' }),
  )
  link.download = 'rarebox-replay-' + seed.value + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
function close() {
  controller?.abort()
  stop()
  dialog.value?.close()
  emit('close')
}
onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => {
  disposed = true
  controller?.abort()
  if (workerUrl) URL.revokeObjectURL(workerUrl)
  stop()
  dialog.value?.close()
})
</script>

<style scoped>
progress {
  width: 100%;
  height: 14px;
  accent-color: var(--ink);
}
.transfer {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.ok {
  font-weight: 700;
}

.sim {
  margin: auto;
  color: var(--text-primary);
  background: var(--bg-card);
  width: min(32rem, 94vw);
  max-height: 90dvh;
  border: 2px solid var(--ink);
  border-radius: var(--radius);
  padding: clamp(12px, 4vw, 22px);
  box-shadow: var(--shadow-sm);
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
  font-size: 14px;
}
.sim::backdrop {
  background: rgb(0 0 0 / 0.5);
}
header,
.row,
.results {
  display: flex;
  align-items: center;
  gap: 10px;
}
header {
  justify-content: space-between;
}
h2 {
  font-size: clamp(19px, 5vw, 24px);
}
small {
  font-size: 12px;
  color: var(--text-muted);
}
section {
  display: grid;
  gap: 10px;
  grid-template-columns: minmax(0, 1fr);
  padding: 16px 0;
  margin: 12px 0;
  border-top: 1px solid var(--border);
}
.row > *:first-child,
.row label {
  flex: 1;
  min-width: 0;
}
label,
summary,
[data-status] {
  font-weight: 700;
}
summary {
  cursor: pointer;
  padding: 10px 0;
  min-height: 44px;
}
a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}
ul {
  list-style: disc;
  padding-left: 18px;
}
.sim .btn,
.sim .input {
  min-height: 44px;
  white-space: normal;
  min-width: 0;
  max-width: 100%;
}
.sim .input {
  font-size: 16px;
  width: 100%;
}
.results {
  justify-content: space-around;
  gap: 3px;
  background: var(--bg-secondary);
  border-radius: var(--radius);
  padding: 8px 0;
  font-size: 12px;
  text-align: center;
}
.results strong {
  display: block;
  font-size: 21px;
}
</style>
