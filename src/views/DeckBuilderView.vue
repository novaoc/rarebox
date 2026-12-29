<template>
  <div class="deck-builder" :class="{ shared }" v-if="deck">
    <!-- Header -->
    <div class="deck-builder-header">
      <div>
        <router-link v-if="!shared" to="/decks" class="btn btn-secondary btn-sm" style="margin-bottom:8px">← All Decks</router-link>
        <div class="deck-title-row">
          <h2 v-if="!editingName"><button class="edit-title" aria-label="Edit deck name" @click="startEditName">{{ deck.name }}<span aria-hidden="true">✎</span></button></h2>
          <div v-else class="name-edit-row">
            <input v-model="editName" aria-label="Deck name" class="input name-input" @keyup.enter="saveName" @keyup.escape="editingName = false" ref="nameInputRef" />
            <button class="btn btn-primary btn-sm" @click="saveName">Save</button>
          </div>
        </div>
        <div class="deck-meta text-muted"><span class="badge badge-info">{{ gameLabel(deck.game) }}</span> <span v-if="deck.format">{{ deck.format }} · </span>{{ deck.cards.length }} {{ shared ? 'entries' : 'unique cards' }} · {{ stats?.totalCards || 0 }} total</div>
      </div>
      <div class="deck-builder-actions">
        <DeckShareButton :deck="deck" />
        <button v-if="deck.game === 'pokemon'" data-battle class="btn btn-secondary btn-sm"
          :disabled="busy || simulatorLoading" @click="openSimulator">
          {{ simulatorLoading ? 'Opening simulator…' : 'Simulate vs Meta' }}
        </button>
        <span v-if="simulatorError" role="alert">Open the simulator online once to load it.</span>
        <component :is="simulator" v-if="simulator && deck.game === 'pokemon'"
          :deck="deck" :shared="shared" @close="simulator = null" />
        <button v-if="shared" class="btn btn-secondary save-draft" :disabled="deckStore.draftSaved" @click="saveCopy">
          {{ deckStore.draftSaved ? '✓ Saved to My Decks' : 'Save to My Decks' }}
        </button>
        <button
          class="btn btn-ghost btn-sm"
          @click="refreshPrices"
          :disabled="refreshing || busy"
          v-if="!busy && deck.cards.some(c => c.identityStatus !== 'source-only' && !hasDeckPrice(c.price))"
          title="Fetch missing card prices"
        >
          <span v-if="refreshing" class="spinner spinner-sm"></span>
          <span v-else>↻ Refresh Prices</span>
        </button>
        <button v-if="!shared" class="btn btn-danger btn-sm" @click="confirmDelete = true">Delete</button>
      </div>
    </div>

    <p v-if="saveError" class="deck-note" role="alert">Couldn’t save on this device. Copy a link to keep your edits.</p>
    <slot />
    <div class="deck-builder-layout">
      <!-- Left: Card search -->
      <div class="deck-search-panel">
        <h3 v-if="shared">Add cards</h3>
        <div class="search-bar-wrapper">
          <div class="search-input-wrap">
            <span class="search-icon">⌕</span>
            <input
              v-model="query"
              class="input search-input"
              aria-label="Card search"
              :placeholder="shared ? 'Card name' : 'Search ' + gameLabel(deck?.game) + ' cards...'"
              @input="onInput"
              @keyup.enter="doSearch"
            />
            <button v-if="query" class="btn btn-ghost btn-icon search-clear" @click="clearSearch">✕</button>
          </div>
          <button class="btn btn-primary btn-sm" @click="doSearch" :disabled="searching">
            <span v-if="searching" class="spinner spinner-sm"></span>
            <span v-else>Search</span>
          </button>
        </div>

        <!-- Search results -->
        <div v-if="searchResults.length > 0" class="search-results">
          <div
            v-for="(card, index) in searchResults"
            :key="index"
            class="search-result"
            @click="addCard(card)"
          >
            <img :src="card.image || card.images?.small" class="search-result-img" loading="lazy" @error="$event.target.style.display='none'" />
            <div class="search-result-info">
              <div class="search-result-name">{{ card.name }}</div>
              <div class="search-result-set">{{ [card.set?.name || card.set, card.number, card._lang, card.priceVariant, card.rarity].filter(Boolean).join(' · ') }}</div>
            </div>
            <div class="search-result-price text-accent" v-if="getPrice(card) != null">${{ getPrice(card).toFixed(2) }}</div>
            <div class="search-result-price text-muted" v-else>—</div>
            <button class="btn btn-primary btn-icon btn-sm add-btn" @click.stop="addCard(card)">+</button>
          </div>
        </div>
        <div v-else-if="searched && !searching" class="text-muted" style="font-size:13px;padding:12px 0">No cards found</div>
      </div>

      <!-- Right: Deck list -->
      <div class="deck-list-panel">
        <p v-if="deck.listKind" class="deck-note text-muted">{{ importedListNote }}</p>
        <!-- Stats bar -->
        <div class="deck-stats-bar" v-if="shared">
          <div class="deck-stat-pill cost">
            <span class="pill-label">{{ stats.pricedCards < stats.totalCards ? 'Priced subtotal' : 'Est. full deck' }}</span>
            <span class="pill-num">{{ stats.pricedCards ? '$' + stats.fullCost.toFixed(2) : '—' }}</span>
          </div>
          <div class="coverage">
            <strong>{{ stats.pricedCards }} of {{ stats.totalCards }} copies priced</strong>
            <span>{{ stats.totalCards - stats.pricedCards }} unpriced · USD</span>
          </div>
        </div>
        <div class="deck-stats-bar" v-else-if="deck.cards.length > 0">
          <div class="deck-stat-pill" :class="stats?.neededCards > 0 ? 'needed' : 'complete'">
            <span class="pill-num">{{ stats?.neededCards || 0 }}</span>
            <span class="pill-label">Needed</span>
          </div>
          <div class="deck-stat-pill owned">
            <span class="pill-num">{{ stats?.ownedCards || 0 }}</span>
            <span class="pill-label">Owned</span>
          </div>
          <div class="deck-stat-pill cost">
            <span class="pill-num">{{ finishEstimate }}</span>
            <span class="pill-label">{{ stats?.unpricedNeededCards ? 'Priced copies only' : 'Est. to finish' }}</span>
          </div>
          <div class="deck-stat-pill pct" v-if="stats">
            <div class="pill-progress" role="progressbar" aria-label="Listed copies owned" :aria-valuenow="stats.completionPct">
              <div class="pill-bar" :style="{ width: stats.completionPct + '%' }" :class="stats.isComplete ? 'complete' : ''"></div>
            </div>
            <span class="pill-label">{{ stats.completionPct }}%</span>
          </div>
        </div>

        <p v-if="!shared && stats?.unpricedNeededCards" class="deck-note text-muted">
          {{ stats.unpricedNeededCards }} missing {{ stats.unpricedNeededCards === 1 ? 'copy has' : 'copies have' }} no price and {{ stats.unpricedNeededCards === 1 ? 'is' : 'are' }} not included.
        </p>
        <p v-if="!shared && stats?.unmatchedCards" class="deck-note text-muted">
          {{ stats.unmatchedCards }} listed {{ stats.unmatchedCards === 1 ? 'copy has' : 'copies have' }} no exact Rarebox match and don't count as owned.
        </p>
        <p v-if="guideDate" class="deck-note muted">Imported Rarebox price guide: {{ guideDate }} (UTC).</p>
        <!-- Deck cards -->
        <div v-if="deck.cards.length === 0" class="deck-empty">
          <p class="text-muted">Search for cards to add them to your deck.</p>
        </div>

        <div v-else class="deck-cards-list">
          <div v-for="(card, index) in sortedCards" :key="index" class="deck-card-row">
            <img v-if="card.image" :key="card.image" :src="card.image" :alt="card.name" class="deck-card-img" loading="lazy" @error="onArtError" />
            <div v-else-if="shared" class="deck-card-img placeholder" aria-hidden="true"><RbIcon name="card" :size="22" /></div>
            <div class="deck-card-info">
              <div class="deck-card-name">{{ card.name }}</div>
              <div class="deck-card-set">{{ printingLabel(card) }}</div>
              <span v-if="shared && card.identityStatus === 'source-only'" class="text-muted">Unmatched printing</span>
            </div>
            <div v-if="!shared" class="deck-card-owned" :title="card.identityStatus === 'source-only' ? 'Source printing not matched to Rarebox' : ownedTitle(card)">
              <span v-if="card.identityStatus === 'source-only'" class="badge badge-info">Unmatched</span>
              <span v-else-if="getOwnedQty(card.cardId) >= card.quantity" class="badge badge-success">✓ Owned</span>
              <span v-else-if="getOwnedQty(card.cardId) > 0" class="badge badge-accent">{{ getOwnedQty(card.cardId) }}/{{ card.quantity }}</span>
              <span v-else class="badge badge-danger">Need</span>
            </div>
            <div class="deck-card-price font-mono">
              <span v-if="hasDeckPrice(card.price)">${{ (Math.round(card.price * 100) * card.quantity / 100).toFixed(2) }}</span>
              <span v-else class="text-muted" title="Price unavailable">{{ shared ? 'Unpriced' : '—' }}</span>
            </div>
            <div class="deck-card-qty">
              <button class="btn btn-ghost btn-icon btn-sm" :aria-label="'Decrease ' + card.name" @click="changeQty(card, -1)">−</button>
              <span class="qty-num">{{ card.quantity }}</span>
              <button class="btn btn-ghost btn-icon btn-sm" :aria-label="'Increase ' + card.name" @click="changeQty(card, 1)">+</button>
            </div>
            <button class="btn btn-ghost btn-icon btn-sm" :aria-label="'Remove ' + card.name" @click="removeCard(card)" style="color:var(--danger)">✕</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Delete confirm -->
    <transition name="fade">
      <div v-if="confirmDelete" class="modal-overlay" @click.self="confirmDelete = false">
        <div class="modal" style="max-width:400px">
          <div class="modal-header">
            <h3>Delete Deck</h3>
            <button class="btn btn-ghost btn-icon" @click="confirmDelete = false">✕</button>
          </div>
          <div class="modal-body">
            <p class="text-secondary">Delete <strong>{{ deck.name }}</strong>? This cannot be undone.</p>
          </div>
          <div class="modal-footer">
            <button class="btn btn-secondary" @click="confirmDelete = false">Cancel</button>
            <button class="btn btn-danger" @click="deleteDeck">Delete</button>
          </div>
        </div>
      </div>
    </transition>
  </div>

  <div v-else class="empty-state">
    <div class="icon"><RbIcon name="card" :size="44" /></div>
    <h3>Deck not found</h3>
    <router-link to="/decks" class="btn btn-primary mt-3">All Decks</router-link>
  </div>
</template>

<script setup>
import { sleeveDataUri } from '../utils/offlineArt.js'
import RbIcon from '../components/icons/RbIcon.vue'
import { ref, computed, nextTick, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { hasDeckPrice, useDeckStore } from '../stores/decks'
import { smartSearch } from '../utils/searchIntel'
import { getMarketPrice } from '../services/pokemonApi'
import DeckShareButton from '../components/DeckShareButton.vue'
import { multiSearch } from '../services/tcg/multiSearch.js'
import { searchJapanese, searchJapanesePrinting } from '../services/jpSearch.js'
import { opIntent, searchOpPrintings } from '../services/tcg/onePieceSearch.js'
import { DECK_GAMES } from '../utils/deckShare.js'

const props = defineProps({ shared: Boolean, busy: Boolean })
const simulator = shallowRef(null)
const simulatorLoading = ref(false)
const simulatorError = ref(false)
async function openSimulator() {
  if (simulatorLoading.value) return
  simulatorLoading.value = true
  simulatorError.value = false
  const path = route.fullPath
  try {
    // Let a fresh service worker claim this page before loading optional assets.
    const sw = navigator.serviceWorker
    if (sw && !sw.controller) {
      await new Promise(resolve => {
        const done = () => {
          clearTimeout(timer)
          sw.removeEventListener('controllerchange', done)
          resolve()
        }
        const timer = setTimeout(done, 5000)
        sw.addEventListener('controllerchange', done)
        if (sw.controller) done()
      })
    }
    if (path !== route.fullPath) return
    const module = await import('../components/BattleSimulatorDialog.vue')
    if (path === route.fullPath) simulator.value = module.default
  } catch {
    simulatorError.value = true
  } finally {
    simulatorLoading.value = false
  }
}
const saveError = ref(false)
function saveCopy() {
  saveError.value = !deckStore.saveDraft()
}

function onArtError(event) {
  const image = event.target
  if (!props.shared) image.style.display = 'none'
  else if (!image.src.startsWith('data:')) image.src = sleeveDataUri(image.alt)
}

function printingLabel(card) {
  const fields = [card.setName || card.setCode, card.number && '#' + card.number, card._lang?.toUpperCase(),
    card.priceVariant, card.rarity, card.tcgplayerId && 'SKU ' + card.tcgplayerId]
  if (!card.number || card.game === 'one-piece') fields.push(card.cardId)
  return fields.filter(Boolean).join(' · ')
}

const route = useRoute()
const router = useRouter()
const deckStore = useDeckStore()

watch(() => route.fullPath, () => {
  simulator.value = null
  simulatorError.value = false
})
const deck = computed(() => props.shared ? deckStore.draft : deckStore.decks.find(d => d.id === route.params.id))
const stats = computed(() => deck.value ? deckStore.getDeckStats(deck.value.id) : null)
const finishEstimate = computed(() => {
  const s = stats.value
  return !s || (s.neededCards && !s.pricedNeededCards) ? '—' : `$${s.totalCost.toFixed(2)}`
})
const guideDate = computed(() => {
  const time = Date.parse(deck.value?.quoteDate)
  return Number.isFinite(time)
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(time))
    : null
})
const importedListNote = computed(() => props.shared && deck.value?.listKind === 'event'
  ? 'Based on a tournament list. Edits may change its legality.' : ({
  core: 'Imported core cards only. Add the remaining cards from a complete tournament list.',
  example: 'Imported sample only. This list may be incomplete and is not checked for legality.',
  event: 'Imported played list. Rarebox tracks copies you own and does not check current format legality.',
  unverified: 'Imported list. Completeness and tournament legality are not verified.',
}[deck.value?.listKind] || ''))


const editingName = ref(false)
const editName = ref('')
const nameInputRef = ref(null)
const confirmDelete = ref(false)
const refreshing = ref(false)

async function refreshPrices() {
  refreshing.value = true
  try {
    await deckStore.refreshDeckPrices(deck.value.id)
  } finally {
    refreshing.value = false
  }
}

function startEditName() {
  editName.value = deck.value.name
  editingName.value = true
  nextTick(() => nameInputRef.value?.focus())
}

function saveName() {
  if (editName.value.trim()) {
    deckStore.updateDeck(deck.value.id, { name: editName.value.trim() })
  }
  editingName.value = false
}

function deleteDeck() {
  deckStore.deleteDeck(deck.value.id)
  router.push('/decks')
}

// Card search
const query = ref('')
const searchResults = ref([])
const searching = ref(false)
const searched = ref(false)
let debounceTimer = null
let request = 0
onBeforeUnmount(() => { clearTimeout(debounceTimer); request++ })

function onInput() {
  clearTimeout(debounceTimer)
  if (query.value.length >= 2) {
    debounceTimer = setTimeout(doSearch, 500)
  }
}

async function searchShared(text, { pageSize, providers }) {
  const game = providers[0]
  if (game === 'pokemon' && /\b(jp|ja|jpn|japanese)\b/i.test(text)) {
    const exact = await searchJapanesePrinting(text, { limit: pageSize })
    return exact || { cards: await searchJapanese(text.replace(/\b(jp|ja|jpn|japanese)\b/ig, '').trim(), { limit: pageSize }) }
  }
  if (game === 'one-piece') {
    const intent = opIntent(text, true)
    if (intent?.jp) return { cards: await searchOpPrintings(intent, pageSize) }
  }
  return multiSearch(text, { pageSize, providers })
}

async function doSearch() {
  clearTimeout(debounceTimer)
  if (!query.value.trim()) return clearSearch()
  const current = ++request
  searching.value = true
  searched.value = true
  try {
    // A shared editor must never warm cross-game search indexes.
    const search = props.shared ? searchShared : smartSearch
    const result = await search(query.value, {
      pageSize: 20,
      providers: [deck.value?.game || 'pokemon'],
    })
    if (current === request) searchResults.value = (result.cards || []).filter(c => !c.game || c.game === deck.value.game)
  } catch {
    if (current === request) searchResults.value = []
  } finally {
    if (current === request) searching.value = false
  }
}

function clearSearch() {
  clearTimeout(debounceTimer)
  request++
  searching.value = false
  query.value = ''
  searchResults.value = []
  searched.value = false
}

function getPrice(card) {
  if (card.price != null) return card.price
  const r = getMarketPrice(card)
  const p = typeof r === 'number' ? r : r?.price
  return (typeof p === 'number' && Number.isFinite(p)) ? p : null
}

function addCard(card) {
  const added = deckStore.addCardToDeck(deck.value.id, card)
  if (props.shared && added) deckStore.refreshDeckPrices(deck.value.id, [added])
}

// Deck card management
const sortedCards = computed(() => {
  if (!deck.value) return []
  if (props.shared) return deck.value.cards
  return [...deck.value.cards].sort((a, b) => {
    const aOwned = getOwnedQty(a.cardId) >= a.quantity
    const bOwned = getOwnedQty(b.cardId) >= b.quantity
    if (aOwned !== bOwned) return aOwned ? 1 : -1
    return a.name.localeCompare(b.name)
  })
})

function getOwnedQty(cardId) {
  return deckStore.ownership[cardId] || 0
}

function ownedTitle(card) {
  const owned = getOwnedQty(card.cardId)
  if (owned >= card.quantity) return `You own ${owned}`
  if (owned > 0) return `You own ${owned} of ${card.quantity}`
  return 'Not in your collection'
}

function changeQty(card, delta) {
  deckStore.updateCardQuantity(deck.value.id, card, card.quantity + delta)
}

function removeCard(card) {
  deckStore.removeCardFromDeck(deck.value.id, card)
}

function gameLabel(game) {
  return DECK_GAMES[game] || game
}
</script>

<style scoped>
.deck-builder { max-width: 1200px; margin: 0 auto; }

.deck-builder-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 20px;
}
.deck-title-row h2 { font-size: 22px; font-weight: 700; cursor: pointer; }
.edit-title { text-align: left; display: flex; align-items: center; gap: 6px; font: inherit; letter-spacing: inherit; color: inherit; background: none; border: 0; min-height: 44px; cursor: pointer; }
.edit-title span { font-size: 16px; color: var(--text-muted); }
.name-edit-row { display: flex; gap: 8px; align-items: center; }
.name-input { width: 280px; font-size: 18px; font-weight: 600; }
.deck-meta { font-size: 12px; margin-top: 4px; }

.deck-builder-layout {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}

/* Search panel */
.deck-search-panel {
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius-lg);
  padding: 16px;
  box-shadow: var(--shadow-sm);
  align-self: flex-start;
}
.search-bar-wrapper { display: flex; gap: 8px; margin-bottom: 12px; }
.search-input-wrap {
  flex: 1; position: relative; display: flex; align-items: center;
}
.search-icon {
  position: absolute; left: 10px; font-size: 14px; color: var(--text-muted); pointer-events: none;
}
.search-input { padding-left: 30px; padding-right: 30px; font-size: 13px; }
.search-clear { position: absolute; right: 2px; }

.search-results { display: flex; flex-direction: column; gap: 2px; max-height: 500px; overflow-y: auto; }
.search-result {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 10px; border-radius: var(--radius); cursor: pointer;
  transition: background 0.12s;
}
.search-result:hover { background: var(--bg-hover); }
.search-result-img { width: 32px; height: 44px; object-fit: contain; border-radius: 3px; flex-shrink: 0; }
.search-result-info { flex: 1; min-width: 0; }
.search-result-name { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.search-result-set { font-size: 10px; color: var(--text-muted); }
.search-result-price { font-size: 12px; font-weight: 700; flex-shrink: 0; margin-right: 4px; }
.add-btn { flex-shrink: 0; }

/* Deck list panel */
.deck-list-panel {
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius-lg);
  padding: 16px;
  box-shadow: var(--shadow-sm);
}

.deck-stats-bar {
  display: flex; gap: 8px; margin-bottom: 16px; flex-wrap: wrap;
}
.deck-stat-pill {
  display: flex; flex-direction: column; align-items: center;
  padding: 8px 14px; border-radius: var(--radius);
  background: var(--bg-primary); border: var(--bw) solid var(--ink);
  box-shadow: var(--shadow-pressed);
  min-width: 64px;
}
.deck-stat-pill.needed { background: var(--accent-dim); }
.deck-stat-pill.needed .pill-num { color: var(--ink); }
.deck-stat-pill.complete { background: var(--success-dim); }
.deck-stat-pill.owned { background: var(--success-dim); }
.deck-stat-pill.owned .pill-num { color: var(--ink); }
.deck-stat-pill.cost { background: var(--accent); }
.deck-stat-pill.cost .pill-num { color: var(--on-accent); }
.deck-stat-pill.cost .pill-label { color: var(--on-accent); }
.deck-stat-pill.pct { min-width: 80px; }
.pill-num { font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; }
.pill-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-secondary); margin-top: 2px; }
.pill-progress { width: 100%; height: 8px; background: var(--bg-card); border: 1.5px solid var(--ink); border-radius: 4px; overflow: hidden; margin-bottom: 4px; }
.pill-bar { height: 100%; background: var(--success); transition: width 0.3s; }
.pill-bar.complete { background: var(--success); }

.deck-note { font-size: 13px; margin: 0 0 12px; }

.deck-empty { padding: 40px 20px; text-align: center; }

.deck-cards-list { display: flex; flex-direction: column; gap: 4px; }
.deck-card-row {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 10px; border-radius: var(--radius);
  transition: background 0.12s;
}
.deck-card-row:hover { background: var(--bg-hover); }
.deck-card-img { width: 32px; height: 44px; object-fit: contain; border-radius: 3px; flex-shrink: 0; }
.deck-card-info { flex: 1; min-width: 0; }
.deck-card-name { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.deck-card-set { font-size: 12px; color: var(--text-muted); }
.deck-card-owned { flex-shrink: 0; }
.deck-card-price { font-size: 13px; font-weight: 700; flex-shrink: 0; min-width: 60px; text-align: right; }
.deck-card-qty { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }
.qty-num { font-size: 14px; font-weight: 700; min-width: 20px; text-align: center; font-variant-numeric: tabular-nums; }

@media (max-width: 768px) {
  .deck-builder-layout { grid-template-columns: minmax(0, 1fr); }
  .deck-builder-header { flex-direction: column; gap: 12px; }
  .deck-stats-bar { gap: 6px; }
  .deck-card-qty { min-width: auto; }
  .deck-card-price { min-width: auto; }
  .deck-card-owned { display: none; }
}
.deck-builder-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.deck-builder .btn { min-height: 44px; }
.deck-builder-header { gap: 12px; flex-wrap: wrap; }
.deck-builder-header > div, .deck-search-panel, .deck-list-panel, .search-input-wrap, .name-input { min-width: 0; }
.deck-title-row h2, .deck-meta, .deck-card-set, .search-result-set { overflow-wrap: anywhere; }
.deck-title-row h2 { line-height: 1.25; }
.name-input { max-width: 100%; }
.coverage { display: grid; align-content: center; font-size: 13px; }
.coverage span { color: var(--text-secondary); }
.shared .deck-stats-bar { align-items: center; gap: 16px; }
.shared .deck-stat-pill { align-items: flex-start; }
.shared .pill-num { font-size: 22px; }
.shared .pill-label { font-weight: 800; font-size: 11px; }
.shared .deck-title-row h2 { font-size: clamp(23px, 3vw, 32px); letter-spacing: -0.025em; }
.shared .deck-card-img { width: 48px; height: 66px; background: var(--bg-secondary); padding: 2px; border: 1px solid var(--ink); }
.placeholder { display: grid; place-items: center; color: var(--text-muted); }
.shared .deck-card-row .btn-icon { min-width: 44px; font-size: 16px; }
.shared .deck-card-row { border-top: 1px solid var(--border-subtle); border-radius: 0; padding-inline: 0; }
.shared .deck-card-name { font-size: 15px; }
.shared .deck-card-qty { border: 1px solid var(--border); border-radius: var(--radius); }
.shared .deck-builder-header { margin-bottom: 12px; }
.shared .deck-builder-actions { align-self: center; }
@media (max-width: 768px) {
  .shared .deck-builder-actions { align-self: stretch; }
  .shared .deck-builder-actions > .btn { flex-grow: 1; }
}
.shared .deck-search-panel h3 { margin-bottom: 8px; font-size: 15px; }
.shared .search-bar-wrapper { margin-bottom: 0; }
@media (max-width: 768px) {
  .shared .deck-search-panel h3 { display: none; }
  .shared .deck-builder-layout { gap: 12px; }
}
.shared .search-results { margin-top: 12px; }
.shared .search-input { font-size: 16px; }
.shared .search-result-set { overflow-wrap: anywhere; }
@media (min-width: 769px) {
  .shared .deck-builder-layout { grid-template-columns: minmax(0, 1fr) minmax(280px, 34%); }
  .shared .deck-list-panel { grid-area: 1 / 1; }
  .shared .deck-search-panel { position: sticky; top: 12px; }
}
@media (max-width: 580px), (min-width: 769px) and (max-width: 1040px) {
  .deck-card-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; gap: 4px 8px; padding-inline: 0; }
  .deck-card-img { grid-row: 1 / 3; grid-column: 1; }
  .deck-card-info { grid-area: 1 / 2 / 2 / -1; }
  .deck-card-price { grid-column: 2; min-width: 0; text-align: left; overflow-wrap: anywhere; }
  .deck-card-owned { display: none; }
  .deck-search-panel, .deck-list-panel { padding: 10px; }
}
@media (max-width: 360px) {
  .deck-builder-actions > .btn { flex-grow: 1; }
  .deck-card-price { grid-area: 2 / 2 / 3 / -1; }
  .deck-card-qty { grid-area: 3 / 2 / 4 / 4; }
  .deck-card-row > button { grid-area: 3 / 4; }
  .search-result { padding-inline: 0; gap: 5px; }
}
</style>
