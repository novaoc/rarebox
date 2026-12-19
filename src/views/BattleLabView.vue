<template>
  <div class="battle-lab">
    <header class="battle-lab-hero">
      <p class="battle-kicker">Local preview</p>
      <h1>Battle Lab</h1>
      <span class="sticker">Preview</span>
      <p class="battle-lead">
        Step through a reduced Grass Pokémon TCG preview on this device.
        No account, no telemetry, and no remote inference.
      </p>
    </header>

    <section class="card battle-modes" aria-label="Battle Lab modes">
      <button
        v-for="item in modes"
        :key="item.id"
        type="button"
        class="mode-card"
        :class="[item.tone, { active: mode === item.id }]"
        :aria-pressed="mode === item.id"
        @click="mode = item.id"
      >
        <span class="mode-label">{{ item.label }}</span>
        <span class="badge" :class="badgeClass(item)">{{ item.badge }}</span>
      </button>
    </section>

    <section v-if="mode === 'adaptive-v5'" class="card blocked-panel" role="status">
      <div class="blocked-head">
        <h2>adaptive v5</h2>
        <span class="badge badge-danger">Unavailable / Blocked (Private Bundle Required)</span>
      </div>
      <p>{{ v5.message }}</p>
      <dl class="pin-list">
        <div><dt>Checkpoint SHA-256</dt><dd><code>{{ v5.checkpointSha256 }}</code></dd></div>
        <div><dt>Engine profile</dt><dd><code>{{ v5.engineProfile }}</code></dd></div>
        <div><dt>Missing</dt><dd>{{ v5.missing.join(' + ') }}</dd></div>
      </dl>
      <p class="text-muted">{{ v5.researchNote }} This page never claims private weights run in the browser.</p>
    </section>

    <section class="card setup-panel">
      <h2>Setup</h2>
      <div class="setup-grid">
        <label class="form-group">
          <span class="form-label">Player 1 deck</span>
          <select v-model="p1DeckId" class="select">
            <option v-for="deck in decks" :key="deck.id" :value="deck.id">{{ deck.name }}</option>
            <option value="full-standard-placeholder">Full Standard (unsupported)</option>
          </select>
        </label>
        <label class="form-group">
          <span class="form-label">Player 2 deck</span>
          <select v-model="p2DeckId" class="select">
            <option v-for="deck in decks" :key="deck.id" :value="deck.id">{{ deck.name }}</option>
            <option value="full-standard-placeholder">Full Standard (unsupported)</option>
          </select>
        </label>
        <label class="form-group">
          <span class="form-label">Format</span>
          <select v-model="format" class="select">
            <option value="reduced-grass">Reduced Grass</option>
            <option value="full-standard">Full Standard (unsupported)</option>
          </select>
        </label>
        <label class="form-group">
          <span class="form-label">Seed</span>
          <input v-model.number="seed" class="input" type="number" inputmode="numeric" min="0" step="1" />
        </label>
      </div>

      <label class="form-group">
        <span class="form-label">Custom card ID check</span>
        <input
          v-model="cardIdDraft"
          class="input"
          type="text"
          placeholder="applin, basic-grass-energy"
          autocomplete="off"
        />
      </label>
      <div class="setup-actions">
        <button type="button" class="btn btn-secondary" @click="validateCards">Validate card IDs</button>
        <label class="btn btn-secondary file-btn">
          Import replay JSON
          <input type="file" accept="application/json,.json" @change="onImport" />
        </label>
      </div>

      <div class="setup-actions run-row">
        <button
          type="button"
          class="btn btn-primary"
          :disabled="running || mode === 'adaptive-v5'"
          @click="runSelected"
        >{{ mode === 'adaptive-v5' ? 'Run adaptive v5 unavailable' : 'Run' }}</button>
        <button type="button" class="btn btn-danger" :disabled="!running" @click="cancelRun">Cancel</button>
      </div>
      <p v-if="statusMessage" class="status-line" :class="{ error: statusKind === 'error' }" role="status">{{ statusMessage }}</p>
    </section>

    <section v-if="viewer" class="card viewer-panel">
      <div class="viewer-head">
        <h2>Replay</h2>
        <span class="badge" :class="resultBadgeClass">{{ replayBadge }}</span>
      </div>

      <div class="step-meta">
        <div><span>Turn</span><strong>{{ currentStep.turn }}</strong></div>
        <div><span>Phase</span><strong>{{ currentStep.phase }}</strong></div>
        <div><span>Actor</span><strong>Player {{ currentStep.actor + 1 }}</strong></div>
        <div class="move-highlight"><span>Move</span><strong>{{ currentStep.action?.label || '—' }}</strong></div>
      </div>

      <div class="transport" role="group" aria-label="Replay controls">
        <button type="button" class="btn btn-secondary" @click="goFirst">First</button>
        <button type="button" class="btn btn-secondary" @click="goPrev">Prev</button>
        <button type="button" class="btn btn-primary" @click="togglePlay">{{ playing ? 'Pause' : 'Play' }}</button>
        <button type="button" class="btn btn-secondary" @click="goNext">Next</button>
        <button type="button" class="btn btn-secondary" @click="goLast">Last</button>
      </div>
      <label class="scrubber">
        <span>Step {{ cursor.index + 1 }} / {{ viewer.steps.length }}</span>
        <input
          type="range"
          min="0"
          :max="Math.max(0, viewer.steps.length - 1)"
          :value="cursor.index"
          @input="onScrub"
        />
      </label>

      <div class="boards">
        <article v-for="player in orderedPlayers" :key="player.id" class="player-board">
          <header>
            <h3>{{ player.name }}</h3>
            <span class="text-muted">{{ player.id === 0 ? 'Your view' : 'Opponent' }}</span>
          </header>
          <div class="zone">
            <p class="zone-label">Active</p>
            <div v-if="player.active" class="poke-slot filled">
              <strong>{{ player.active.name }}</strong>
              <span>{{ stageLabel(player.active.stage) }} · {{ player.active.hp }}/{{ player.active.maxHp }} HP · {{ player.active.damage }} dmg</span>
              <span>Energy {{ player.active.energy }}</span>
            </div>
            <div v-else class="poke-slot empty">Empty</div>
          </div>
          <div class="zone">
            <p class="zone-label">Bench</p>
            <div class="bench-row">
              <div v-for="(slot, idx) in paddedBench(player.bench)" :key="idx" class="poke-slot" :class="slot ? 'filled' : 'empty'">
                <template v-if="slot">
                  <strong>{{ slot.name }}</strong>
                  <span>{{ slot.hp }}/{{ slot.maxHp }} · E{{ slot.energy }}</span>
                </template>
                <template v-else>—</template>
              </div>
            </div>
          </div>
          <div class="counts">
            <span>Deck {{ player.deckCount }}</span>
            <span>Discard {{ player.discardCount }}</span>
            <span>Hand {{ player.handCount }}</span>
            <span>Prizes {{ player.prizesRemaining }}</span>
          </div>
          <div class="prize-row" aria-label="Face-down prizes">
            <span v-for="(_, idx) in player.prizes.slots" :key="idx" class="prize-slot">Prize</span>
          </div>
          <div class="zone">
            <template v-if="player.hand === null">
              <p class="zone-label">{{ player.id === 0 ? 'Player 1 hand (count only)' : 'Opponent hand (count only)' }}</p>
              <p class="hidden-hand">{{ player.handCount }} hidden card{{ player.handCount === 1 ? '' : 's' }} — withheld in recording</p>
            </template>
            <template v-else>
              <p class="zone-label">{{ player.id === 0 ? 'Your hand' : 'Opponent hand (count only)' }}</p>
              <div v-if="player.id === 0" class="hand-row">
                <span v-for="card in player.hand" :key="card.instanceId" class="hand-card">{{ card.name }}</span>
                <span v-if="!player.hand?.length" class="text-muted">No cards</span>
              </div>
              <p v-else class="hidden-hand">{{ player.handCount }} hidden card{{ player.handCount === 1 ? '' : 's' }}</p>
            </template>
          </div>
        </article>
      </div>

      <p class="stadium-line">
        Stadium:
        <strong>{{ currentStep.board.stadium ? currentStep.board.stadium.name : 'None' }}</strong>
      </p>

      <div v-if="viewer.result" class="result-box">
        <h3>Result</h3>
        <p>
          <span class="badge" :class="resultBadgeClass">{{ replayBadge }}</span>
          {{ resultText }}
        </p>
        <p class="text-muted">Turns {{ viewer.result.turns }} · Steps {{ viewer.result.steps ?? viewer.steps.length }} · Seed {{ viewer.result.seed ?? viewer.seed ?? 'withheld' }}</p>
        <ul v-if="provenanceFacts.length" class="provenance-facts">
          <li v-for="fact in provenanceFacts" :key="fact">{{ fact }}</li>
        </ul>
      </div>

      <div class="move-log">
        <h3>Move log</h3>
        <ol>
          <li
            v-for="step in viewer.steps"
            :key="step.index"
            :class="{ current: step.index === cursor.index }"
          >
            <button type="button" class="log-btn" @click="jump(step.index)">
              #{{ step.index + 1 }} · T{{ step.turn }} · P{{ step.actor + 1 }} · {{ step.action?.label }}
            </button>
          </li>
        </ol>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { createBattleLabAdapter, getAdaptiveV5Status } from '../features/battleLab/adapter.js'
import { DEFAULT_SEED, MODES } from '../features/battleLab/constants.js'
import { isRecordedAdaptiveV5Match, recordedAdaptiveV5Facts, stageLabel } from '../features/battleLab/hiddenInfo.js'
import {
  createReplayCursor,
  firstStep,
  jumpToStep,
  lastStep,
  nextStep,
  prevStep,
} from '../features/battleLab/replayCursor.js'
import { MAX_IMPORT_BYTES } from '../features/battleLab/constants.js'

const adapter = createBattleLabAdapter()
const modes = adapter.listModes()
const decks = adapter.listDecks()
const v5 = getAdaptiveV5Status()

const mode = ref(MODES.SAMPLE_REPLAY)
const p1DeckId = ref(decks[0].id)
const p2DeckId = ref(decks[1].id)
const format = ref('reduced-grass')
const seed = ref(DEFAULT_SEED)
const cardIdDraft = ref('')
const running = ref(false)
const statusMessage = ref('Sample replay is ready to inspect.')
const statusKind = ref('info')
const viewer = ref(null)
const cursor = ref(createReplayCursor({ steps: [] }))
const playing = ref(false)
let abortController = null
let playTimer = null
let completedViewer = null

const currentStep = computed(() => viewer.value?.steps?.[cursor.value.index] || null)
const orderedPlayers = computed(() => currentStep.value?.board?.players || [])
const modeLabel = computed(() => modes.find(item => item.id === (viewer.value?.mode || mode.value))?.label || mode.value)
const recordedMatch = computed(() => isRecordedAdaptiveV5Match(viewer.value))
const replayBadge = computed(() => (recordedMatch.value ? 'Recorded adaptive v5 match' : modeLabel.value))
const provenanceFacts = computed(() => recordedAdaptiveV5Facts(viewer.value))
const resultBadgeClass = computed(() => {
  if (recordedMatch.value) return 'badge-danger'
  return viewer.value?.mode === 'sample-replay' ? 'badge-info' : 'badge-accent'
})
const resultText = computed(() => {
  const result = viewer.value?.result
  if (!result) return ''
  if (result.draw) return `Draw — ${result.reason}`
  return `Player ${(result.winner ?? 0) + 1} wins — ${result.reason}`
})

function badgeClass(item) {
  if (item.tone === 'blocked') return 'badge-danger'
  if (item.tone === 'sample') return 'badge-info'
  return 'badge-accent'
}

function paddedBench(bench) {
  const slots = Array.isArray(bench) ? bench.slice(0, 5) : []
  while (slots.length < 5) slots.push(null)
  return slots
}

function stopPlay() {
  playing.value = false
  if (playTimer) {
    clearInterval(playTimer)
    playTimer = null
  }
}

function applyCursor(next) {
  cursor.value = next
}

function goFirst() { stopPlay(); applyCursor(firstStep(cursor.value)) }
function goPrev() { stopPlay(); applyCursor(prevStep(cursor.value)) }
function goNext() { applyCursor(nextStep(cursor.value)) }
function goLast() { stopPlay(); applyCursor(lastStep(cursor.value)) }
function jump(index) { stopPlay(); applyCursor(jumpToStep(cursor.value, index)) }
function onScrub(event) { stopPlay(); applyCursor(jumpToStep(cursor.value, Number(event.target.value))) }

function togglePlay() {
  if (!viewer.value) return
  if (playing.value) {
    stopPlay()
    return
  }
  playing.value = true
  playTimer = setInterval(() => {
    if (cursor.value.index >= cursor.value.last) {
      stopPlay()
      return
    }
    applyCursor(nextStep(cursor.value))
  }, 700)
}

function showViewer(nextViewer, message) {
  viewer.value = nextViewer
  completedViewer = nextViewer
  cursor.value = createReplayCursor(nextViewer)
  statusMessage.value = message
  statusKind.value = 'info'
}

function validateCards() {
  const ids = cardIdDraft.value.split(/[,\s]+/).map(part => part.trim()).filter(Boolean)
  const result = adapter.validateCardIds(ids)
  if (!ids.length) {
    statusKind.value = 'error'
    statusMessage.value = 'Enter one or more card IDs to validate against the closed reduced Grass pool.'
    return
  }
  statusKind.value = result.ok ? 'info' : 'error'
  statusMessage.value = result.ok
    ? `All ${ids.length} card ID${ids.length === 1 ? '' : 's'} are in the reduced Grass pool.`
    : result.error
}

async function onImport(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  if (file.size > MAX_IMPORT_BYTES) {
    statusKind.value = 'error'
    statusMessage.value = 'Replay JSON is too large to import.'
    return
  }
  try {
    const text = await file.text()
    const replay = adapter.loadReplayJson(text)
    const viewerReplay = adapter.projectForViewer(replay, 0)
    const recorded = isRecordedAdaptiveV5Match(viewerReplay)
    showViewer(
      viewerReplay,
      recorded
        ? 'Imported recorded adaptive v5 match. This is recorded-only playback, not live browser inference.'
        : 'Imported replay JSON. Hidden information stays projected in the default view.',
    )
  } catch (err) {
    statusKind.value = 'error'
    statusMessage.value = err.message
  }
}

async function runSelected() {
  stopPlay()
  if (mode.value === MODES.ADAPTIVE_V5) {
    statusKind.value = 'error'
    statusMessage.value = v5.message
    return
  }
  if (p1DeckId.value === 'full-standard-placeholder' || p2DeckId.value === 'full-standard-placeholder') {
    statusKind.value = 'error'
    statusMessage.value = 'Unsupported deck "Full Standard". Battle Lab preview only runs Festival Lead reduced and Mega Venusaur reduced.'
    return
  }

  abortController = new AbortController()
  running.value = true
  statusKind.value = 'info'
  statusMessage.value = mode.value === MODES.SAMPLE_REPLAY ? 'Loading sample replay…' : 'Running local rules baseline…'
  try {
    const output = await adapter.run({
      mode: mode.value,
      p1DeckId: p1DeckId.value,
      p2DeckId: p2DeckId.value,
      seed: seed.value,
      format: format.value,
    }, { signal: abortController.signal })
    showViewer(output.viewer, mode.value === MODES.SAMPLE_REPLAY
      ? 'Sample replay loaded. This fixture is synthetic and distributable.'
      : 'Rules baseline finished locally.')
  } catch (err) {
    if (err.name === 'AbortError' || err.code === 'ABORTED') {
      statusKind.value = 'info'
      statusMessage.value = 'Run cancelled. The last completed replay is unchanged.'
      if (completedViewer) viewer.value = completedViewer
    } else {
      statusKind.value = 'error'
      statusMessage.value = err.message
    }
  } finally {
    running.value = false
    abortController = null
  }
}

function cancelRun() {
  abortController?.abort()
}

watch(mode, value => {
  if (value === MODES.SAMPLE_REPLAY && !viewer.value) {
    runSelected()
  }
})

onBeforeUnmount(() => {
  stopPlay()
  abortController?.abort()
})

runSelected()
</script>

<style scoped>
.battle-lab {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  max-width: 920px;
  margin: 0 auto;
  min-width: 0;
  overflow-x: clip;
}
.battle-lab-hero { display: grid; gap: 8px; justify-items: start; }
.battle-kicker {
  text-transform: uppercase;
  letter-spacing: 0.12em;
  font-size: 0.78rem;
  font-weight: 800;
  color: var(--rail, var(--accent-text));
}
.battle-lab h1 { font-size: clamp(1.8rem, 6vw, 2.6rem); letter-spacing: -0.04em; }
.battle-lead { color: var(--text-secondary); max-width: 42rem; }
.battle-modes { display: grid; gap: 10px; }
.mode-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 12px;
  border: var(--bw) solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
  color: var(--text-primary);
  text-align: left;
}
.mode-card.active { outline: 3px solid var(--rail, var(--info)); outline-offset: 2px; }
.mode-label { font-weight: 800; text-transform: lowercase; }
.blocked-panel, .setup-panel, .viewer-panel { display: grid; gap: 12px; min-width: 0; }
.blocked-head, .viewer-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
.pin-list { display: grid; gap: 8px; }
.pin-list dt { font-size: 11px; font-weight: 800; text-transform: uppercase; color: var(--text-secondary); }
.pin-list dd, .pin-list code { overflow-wrap: anywhere; word-break: break-word; }
.setup-grid { display: grid; grid-template-columns: 1fr; gap: 4px; }
.setup-actions, .run-row, .transport { display: flex; flex-wrap: wrap; gap: 8px; }
.setup-actions .btn, .run-row .btn, .transport .btn { flex: 1 1 120px; }
.file-btn { position: relative; overflow: hidden; }
.file-btn input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.status-line { color: var(--text-secondary); }
.status-line.error { color: var(--danger-text); font-weight: 700; }
.step-meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.step-meta div, .result-box, .poke-slot, .prize-slot, .hand-card {
  border: var(--bw) solid var(--border);
  border-radius: 10px;
  background: var(--bg-secondary);
  padding: 8px;
  min-width: 0;
}
.step-meta span, .zone-label { display: block; font-size: 11px; font-weight: 800; text-transform: uppercase; color: var(--text-secondary); }
.move-highlight { grid-column: 1 / -1; background: var(--accent-dim); }
.scrubber { display: grid; gap: 6px; }
.scrubber input { width: 100%; min-height: 44px; }
.boards { display: grid; gap: 12px; }
.player-board { display: grid; gap: 8px; min-width: 0; }
.player-board header { display: flex; justify-content: space-between; gap: 8px; }
.bench-row, .hand-row, .prize-row, .counts { display: flex; flex-wrap: wrap; gap: 6px; }
.poke-slot {
  flex: 1 1 92px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.poke-slot.filled { background: var(--bg-card); }
.poke-slot strong, .poke-slot span, .hand-card { overflow-wrap: anywhere; }
.prize-slot { min-width: 52px; text-align: center; font-size: 11px; font-weight: 800; }
.hidden-hand { color: var(--text-secondary); }
.provenance-facts { margin: 0; padding-left: 18px; color: var(--text-secondary); display: grid; gap: 4px; }
.move-log ol { list-style: none; display: grid; gap: 6px; max-height: 280px; overflow: auto; }
.log-btn {
  width: 100%;
  min-height: 44px;
  text-align: left;
  border: var(--bw) solid var(--border);
  border-radius: 10px;
  background: var(--bg-card);
  color: var(--text-primary);
  padding: 8px 10px;
}
.move-log li.current .log-btn { background: var(--accent-dim); }
@media (min-width: 720px) {
  .battle-modes { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .setup-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .boards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
