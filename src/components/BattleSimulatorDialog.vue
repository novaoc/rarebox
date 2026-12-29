<template>
  <Teleport to="body">
    <dialog ref="dialog" class="sim" aria-labelledby="sim-title" @cancel.prevent="close">
      <header>
        <div>
          <small>POKÉMON · LOCAL BETA</small>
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
        <h3>Local model</h3>
        <p>
          Choose an authorized, trusted .rbpolicy file. It stays in this tab until removed or reloaded. No
          upload.
        </p>
        <div v-if="packages.length" class="row">
          <select v-model="selected" class="input" aria-label="Local model" :disabled="busy">
            <option v-for="p in packages" :key="p.modelSha256" :value="p.modelSha256">
              {{ p.modelId }} · {{ p.modelSha256.slice(0, 12) }}
            </option>
          </select>
          <button class="btn btn-ghost" :disabled="busy" @click="forget">Remove</button>
        </div>
        <input ref="fileInput" hidden type="file" accept=".rbpolicy" @change="load" />
        <button
          v-if="packages.length < 2"
          class="btn btn-secondary"
          :disabled="busy"
          @click="fileInput.click()"
        >
          {{ packages.length ? 'Open another model' : 'Open local model' }}
        </button>
        <small v-else>Remove one model to open another.</small>
        <p v-if="warning" role="alert">{{ warning }}</p>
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
        <small
          >Both seats alternate who chooses the first player. Both decks use the same model. First run loads
          about 11 MB of runtime files.</small
        >
        <button v-if="running" class="btn btn-danger" data-cancel @click="cancel">Cancel batch</button>
        <button v-else class="btn btn-primary" data-run :disabled="!ready" @click="run">
          Run {{ games }} games
        </button>
        <small v-if="model && (!Number.isInteger(seed) || seed < 1 || seed > 4294967270)" role="alert"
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
      </section>
      <p>Only exact registered decks can run. Results describe these games, not tournament odds.</p>
    </dialog>
  </Teleport>
</template>

<script>
// Retain only explicitly opened immutable files. Never persist them in the deck store.
import { shallowRef } from 'vue'
const packages = shallowRef([])
</script>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useDeckStore } from '../stores/decks.js'
import { inspect, snapshot, score, outcome, opponents } from '../features/simulator/registry.js'
import { parsePackage } from '../features/simulator/package.js'

const props = defineProps({ deck: { type: Object, required: true }, shared: Boolean })
const emit = defineEmits(['close'])
const deckStore = useDeckStore()
const dialog = ref(null),
  fileInput = ref(null)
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
const preferred = () => (packages.value.find((p) => p.modelId === 'v12') || packages.value[0])?.modelSha256
const selected = ref(preferred()),
  model = computed(() => packages.value.find((p) => p.modelSha256 === selected.value))
const games = ref(4),
  seed = ref((crypto.getRandomValues(new Uint32Array(1))[0] % 4294967270) + 1)
const loading = ref(false),
  running = ref(false),
  busy = computed(() => running.value || loading.value)
const warning = ref(''),
  status = ref(''),
  report = shallowRef(null),
  rows = shallowRef([])
const totals = computed(() => score(rows.value))
const ready = computed(
  () =>
    !busy.value &&
    !warning.value &&
    model.value &&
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
watch([selected, opponent, seed, games], clear)
watch(
  () => JSON.stringify(snapshot(props.deck)),
  () => {
    stop()
    clear()
  },
)
watch(selected, () => {
  warning.value = ''
})
function forget() {
  packages.value = packages.value.filter((p) => p !== model.value)
  selected.value = preferred()
  warning.value = ''
  clear()
}
async function load(event) {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || busy.value || packages.value.length >= 2) return
  clear()
  warning.value = ''
  loading.value = true
  try {
    const { manifest } = await parsePackage(file)
    if (disposed) return
    packages.value = [
      ...packages.value.filter((p) => p.modelSha256 !== manifest.modelSha256),
      { ...manifest, file },
    ]
    selected.value = manifest.modelSha256
  } catch (e) {
    warning.value = /^(Incompatible |Invalid |Choose a valid |Model checksum)/.test(e.message)
      ? e.message
      : 'Unable to read this package. Open a trusted local file.'
  } finally {
    loading.value = false
  }
}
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
  const { file, ...manifest } = model.value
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
    const current = new Worker(new URL('../features/simulator/simulation.worker.js', import.meta.url), {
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
        if (data.manifest.modelSha256 !== manifest.modelSha256) return fail('Reopen the model file.')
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
    current.postMessage({ file, pair, games: games.value, initial: seed.value })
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
  stop()
  dialog.value?.close()
  emit('close')
}
onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => {
  disposed = true
  stop()
  dialog.value?.close()
})
</script>

<style scoped>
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
