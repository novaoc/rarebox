<template>
  <div class="search-view">
    <div class="search-bar-wrapper">
      <div class="search-types" role="group" aria-label="Search for">
        <button v-for="type in searchTypes" :key="type.id" :aria-pressed="kind === type.id"
          class="type-button" @click="chooseType(type.id)">{{ type.title }}</button>
      </div>
      <form class="search-input-row" role="search" @submit.prevent="doSearch()">
        <div class="search-input-wrap">
          <RbIcon class="search-icon" name="magnifier" :size="18" aria-hidden="true" />
          <input ref="input" v-model="query" class="input search-input" :maxlength="maxQueryLength"
            autocomplete="off" autocapitalize="off" enterkeyhint="search" spellcheck="false"
            :aria-label="kind === 'sealed' ? 'Search sealed products' : kind === 'graded' ? 'Search slab printings' : 'Search cards'"
            :placeholder="kind === 'sealed' ? 'Set, box or product' : 'Name, nickname, set or #'"
            @input="onInput" @keydown.esc="clearSearch" />
          <button type="button" v-if="query" class="btn btn-ghost search-clear" aria-label="Clear search" @click="clearSearch">✕</button>
        </div>
        <button class="btn btn-primary" :disabled="loading || !query.trim()">Search</button>
      </form>
      <p class="search-hint" v-if="kind === 'graded'">Find the exact card first. You can include a grade, like Moonbreon PSA 10, or choose the grade after selecting a printing.</p>
      <p class="search-hint" v-else-if="kind === 'sealed'">Find boxes, packs and sealed products by set or product name.</p>
      <p class="search-hint" v-else-if="!searched">{{ role === 'vendor' ? 'Check the printing and price before you buy or list.' : 'Find a printing to check its history or add to your shelf.' }}</p>
      <div class="examples" v-if="!searched">
        <span>Try</span>
        <button v-for="example in examples" :key="example" @click="runExample(example)">{{ example }}</button>
      </div>
    </div>

    <div v-if="searched">
      <div v-if="loading" class="search-loading flex-center" role="status" aria-label="Searching">
        <div class="spinner spinner-lg"></div>
      </div>
      <div v-if="suggestion && !pendingInput" class="query-suggestion">
        <p>That set code wasn’t recognized. No prices have been assumed.</p>
        <button class="btn btn-secondary" @click="runExample(suggestion)">Did you mean {{ suggestion }}?</button>
      </div>
      <div v-else-if="!loading || results.length" :inert="loading || pendingInput" :aria-busy="loading || pendingInput">
        <p v-if="understood.length" class="search-hint">{{ understood.join(' · ') }}</p>
        <div class="tcg-filters" role="group" aria-label="Filter by game">
          <button v-for="f in tcgFilters" :key="f.id" class="btn btn-sm"
            :class="activeFilter === f.id ? 'btn-primary' : 'btn-secondary'"
            :aria-pressed="activeFilter === f.id" @click="chooseGame(f.id)">{{ f.label }}</button>
        </div>
        <div class="search-meta" role="status">
          <span>{{ totalCount }} result{{ totalCount !== 1 ? 's' : '' }} for “{{ lastQuery }}”</span>
          <button v-if="otherCount && !relatedSealed.length" class="cross-link" @click="chooseType(kind === 'sealed' ? 'card' : 'sealed')">
            {{ kind === 'sealed' ? 'View cards' : 'View sealed products' }} ({{ otherCount }}{{ otherCount >= pageSize ? '+' : '' }})
          </button>
        </div>
        <div v-if="!results.length" class="empty-state">
          <div class="icon"><RbIcon name="magnifier" :size="44" /></div>
          <h3>{{ failed ? 'Search unavailable' : kind === 'sealed' ? 'No sealed products found' : 'No cards found' }}</h3>
          <p>{{ gradeSearchError || (failed ? 'Check your connection and try again.' : 'Try a different name, set code or game.') }}</p>
        </div>
        <section v-else v-for="group in resultGroups" :key="group.type" :aria-label="group.title">
          <h3 v-if="relatedSealed.length" class="result-group-title">{{ group.title }}</h3>
          <div class="cards-grid">
          <button v-for="card in group.rows" :key="resultPrintingKey(card)" class="card-result"
            @click="selectCard(card)" :class="{ selected: selectedCard === card }">
            <span class="card-img-wrap">
              <img :src="card.image || card.images?.small" :alt="card.name" loading="lazy" class="card-img"
                draggable="false" @error="fallbackArt" />
            </span>
            <span class="card-meta">
              <span class="card-name">{{ card.name }}</span>
              <span class="card-set-info">{{ gameLabel(card.game) }} · {{ card.set }}</span>
              <span class="card-printing">{{ printing(card) }}</span>
              <span class="card-price-row" v-if="group.type !== 'graded'">
                <span v-if="getPrice(card) != null" class="card-price">${{ getPrice(card).toFixed(2) }}</span>
                <span v-else class="text-muted">No price</span>
              </span>
              <span v-else class="card-price-row">Choose grade →</span>
            </span>
          </button>
          </div>
          <button v-if="relatedSealed.length && group.type === 'sealed'" class="cross-link related-search-link" @click="chooseType('sealed')">See all sealed products</button>
        </section>
        <div v-if="totalPages > 1" class="pagination">
          <button class="btn btn-secondary btn-sm" :disabled="page === 1" @click="goPage(page - 1)">← Prev</button>
          <span class="text-muted">Page {{ page }} of {{ totalPages }}</span>
          <button class="btn btn-secondary btn-sm" :disabled="page >= totalPages" @click="goPage(page + 1)">Next →</button>
        </div>
      </div>
    </div>

    <transition name="slide-up">
      <div v-if="selectedCard" ref="details" class="card-detail-panel" role="region" aria-labelledby="result-title"
        tabindex="-1" @keydown.esc="closeDetails">
        <button type="button" class="panel-grab-zone" aria-label="Close details" @click="closeDetails"
          @touchstart.passive="sheetTouchY = $event.changedTouches[0].clientY"
          @touchend="($event.changedTouches[0].clientY - sheetTouchY > 48) && closeDetails()">
          <span class="panel-grab" aria-hidden="true"></span>
        </button>
        <div class="panel-header">
          <h3 id="result-title">{{ selectedCard.name }}</h3>
          <button class="btn btn-ghost btn-icon" aria-label="Close card" @click="closeDetails">✕</button>
        </div>
        <div class="panel-body">
          <div class="panel-top">
            <div class="panel-art-frame">
              <img :key="selectedCard.id" :src="selectedCard._raw?.images?.large || selectedCard.image || selectedCard.images?.small"
                :alt="selectedCard.name" class="panel-card-img" draggable="false" @error="fallbackArt" />
            </div>
            <div class="panel-card-info">
              <div>{{ selectedCard.set }}</div>
              <div class="search-hint">{{ printing(selectedCard) }}</div>
              <div v-if="detailKind === 'graded' && slabGrade" class="search-hint">Selected grade: {{ slabGrade.gradingCompany }} {{ slabGrade.grade }}</div>
              <template v-if="detailKind === 'graded' && slabGrade">
                <strong v-if="slabQuote" class="detail-price">${{ slabQuote.price.toFixed(2) }}</strong>
                <small v-if="slabQuote">PriceCharting · {{ slabQuote.grade_label }}{{ slabQuote.grade.startsWith('grade') ? ' · combined graders' : '' }}</small>
                <small v-else role="status">{{ checkingSlab ? 'Checking guide…' : 'No verified guide available' }}</small>
              </template>
              <strong class="detail-price" v-if="detailKind !== 'graded'">
                {{ getPrice(selectedCard) == null ? 'No price' : '$' + getPrice(selectedCard).toFixed(2) }}
              </strong>
              <small v-if="selectedCard.priceStamp && detailKind !== 'graded'">Guide · {{ String(selectedCard.priceStamp).slice(0, 10) }}</small>
            </div>
          </div>
          <p v-if="detailKind === 'card' && selectedQuoteUnverified" class="search-hint">No verified market history for this printing.</p>
          <div v-else-if="detailKind === 'card'" class="panel-chart">
            <div class="section-title mb-3">Price History</div>
            <PriceChart :cardId="selectedCard.id" :cardRef="selectedHistoryRef"
              :priceVariant="selectedCard.priceVariant || null" :currentPrice="getPrice(selectedCard)" :height="280" />
          </div>
          <div v-else-if="detailKind === 'sealed' && selectedSealedHistoryItem" class="panel-chart">
            <div class="section-title mb-3">Price History</div>
            <PriceChart :sealedItem="selectedSealedHistoryItem" :currentPrice="getPrice(selectedCard)" :height="280" />
          </div>
          <div class="price-list" v-if="detailKind === 'card' && variants.length">
            <div class="price-row" v-for="v in variants" :key="v.key">
              <span>{{ v.label }}{{ v.market == null ? ' · mid' : '' }}</span>
              <strong>${{ (v.market ?? v.mid).toFixed(2) }}</strong>
            </div>
          </div>
          <UkPrices v-if="detailKind === 'card'" :cardRef="selectedHistoryRef" :name="selectedCard.name" />
          <div class="panel-actions">
            <template v-if="role === 'vendor'">
              <select v-if="booths.length > 1" v-model="boothId" class="select" aria-label="Booth">
                <option v-for="b in booths" :key="b.id" :value="b.id">{{ b.name }}</option>
              </select>
              <router-link :to="boothLink" class="btn btn-primary">{{ boothId ? 'Find in booth' : 'Set up a booth' }}</router-link>
            </template>
            <button class="btn" :class="role === 'vendor' ? 'btn-secondary' : 'btn-primary'" @click="openAddModal(selectedCard)">
              {{ detailKind === 'graded' ? 'Choose grade & price' : '+ Add to Shelf' }}
            </button>
          </div>
          <!-- Price alert -->
          <div v-if="detailKind === 'card'" class="alert-section mt-3">
            <div v-if="!showAlertForm && !activeAlert.length">
              <button class="btn btn-secondary btn-sm w-full" @click="showAlertForm = true">
                <RbIcon name="bell" :size="14" /> Set Price Alert
              </button>
            </div>
            <div v-if="activeAlert.length" class="active-alerts">
              <div v-for="a in activeAlert" :key="a.id" class="active-alert-row">
                <span class="alert-badge">
                  <RbIcon name="bell" :size="12" /> {{ a.condition === 'above' ? '↑' : '↓' }} ${{ a.threshold.toFixed(2) }}
                </span>
                <button class="btn btn-ghost btn-icon btn-sm" @click="removeAlertById(a.id)" title="Remove">✕</button>
              </div>
              <button class="btn btn-ghost btn-sm" style="font-size:11px" @click="showAlertForm = true">+ Add another</button>
            </div>
            <div v-if="showAlertForm" class="alert-form">
              <div class="alert-form-row">
                <select v-model="alertCondition" class="input" style="width:auto;font-size:13px;padding:4px 8px">
                  <option value="above">Above</option>
                  <option value="below">Below</option>
                </select>
                <span style="color:var(--text-muted);font-size:13px">$</span>
                <input v-model.number="alertThreshold" type="number" step="0.01" min="0" class="input" style="width:100px;font-size:13px;padding:4px 8px" placeholder="0.00" />
                <button class="btn btn-primary btn-sm" :disabled="!alertThreshold" @click="saveAlert">Set</button>
                <button class="btn btn-ghost btn-sm" @click="showAlertForm = false">Cancel</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <!-- Add modal -->
    <transition name="fade">
      <AddItemModal
        v-if="showAddModal"
        :card="modalCard"
        :default-type="detailKind === 'card' ? null : detailKind"
        :default-grade="detailKind === 'graded' ? slabGrade : null"
        :tcg-card="addingTcgCard"
        @close="showAddModal = false"
        @added="onAdded"
      />
    </transition>
  </div>
</template>

<script setup>
import RbIcon from '../components/icons/RbIcon.vue'
import { ref, computed, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useWorkspace } from '../composables/useWorkspace.js'
import { loadBooths } from '../utils/booth.js'
import { sleeveDataUri } from '../utils/offlineArt.js'
import { attachExactEnPrices, getEnPriceAsset } from '../services/tcg/enPrices.js'
import { getMarketPrice, getAllVariants, getJapaneseCatalogCard, formatVariantLabel } from '../services/pokemonApi'
import { multiSearch } from '../services/tcg/multiSearch'
import { smartSearch, warmSearchIntel } from '../utils/searchIntel'
import { getAlertsForCard, addAlert, removeAlert, requestNotificationPermission } from '../utils/alerts'
import { searchHistoryRef, sealedSearchHistoryItem } from '../utils/searchHistory.js'
import { explicitlySealedSearch } from '../utils/sealedSearchQuery.js'
import { discoverSlabGuide } from '../services/priceServer.js'
import { catalogSlab, isPokemonEditionVariant, parseSlabSearchQuery, pokemonSlabEdition, pokemonSearchSelection, searchSlabCatalog } from '../utils/slabSearch.js'
import { unifiedSearchEnabled } from '../services/searchRollout/rank.js'
import { reviewedJpPromoAt } from '../services/tcg/jpReviewedPromos.js'
import PriceChart from '../components/PriceChart.vue'
import UkPrices from '../components/UkPrices.vue'
import AddItemModal from '../components/AddItemModal.vue'

const query = ref('')
// Match the engine's bounded query size; some official sealed product
// titles exceed the previous UI-only limit of 120 characters.
const maxQueryLength = 240
const results = ref([])
const loading = ref(false)
const searched = ref(false)
const lastQuery = ref('')
const resultKind = ref('card')
const totalCount = ref(0)
const page = ref(1)
const pageSize = 30
const totalPages = computed(() => Math.ceil(totalCount.value / pageSize))
const selectedCard = ref(null)
const selectedHistoryRef = computed(() => searchHistoryRef(selectedCard.value))
const selectedQuoteUnverified = computed(() => selectedHistoryRef.value?.lang === 'ja' &&
  !!reviewedJpPromoAt(selectedHistoryRef.value.setId, selectedHistoryRef.value.number))
const selectedSealedHistoryItem = computed(() => sealedSearchHistoryItem(selectedCard.value))
const sheetTouchY = ref(0) // grab-handle swipe-down start
const showAddModal = ref(false)
const modalCard = ref(null)

// TCG filter
const activeFilter = ref('all')
const tcgFilters = [
  { id: 'all', label: 'All TCGs' },
  { id: 'pokemon', label: 'Pokémon' },
  { id: 'mtg', label: 'Magic' },
  { id: 'yugioh', label: 'Yu-Gi-Oh!' },
  { id: 'lorcana', label: 'Lorcana' },
  { id: 'one-piece', label: 'One Piece' },
  { id: 'riftbound', label: 'Riftbound' },
]
const gameLabels = { pokemon: 'PKM', mtg: 'MTG', yugioh: 'YGO', lorcana: 'LRC', 'one-piece': 'OP', riftbound: 'RIF' }
function gameLabel(game) { return gameLabels[game] || game }

// Alert state
const showAlertForm = ref(false)
const alertCondition = ref('below')
const alertThreshold = ref(null)

// Alerts live in plain localStorage — bump a version ref on mutation so the
// panel reflects saves/removes immediately instead of on reopen.
const alertsVersion = ref(0)
const activeAlert = computed(() => {
  alertsVersion.value
  if (!selectedCard.value) return []
  return getAlertsForCard(selectedCard.value.id)
})

async function saveAlert() {
  if (!selectedCard.value || !alertThreshold.value) return
  await requestNotificationPermission()
  addAlert(
    selectedCard.value.id,
    selectedCard.value.name,
    alertCondition.value,
    alertThreshold.value,
    getPrice(selectedCard.value)
  )
  showAlertForm.value = false
  alertThreshold.value = null
  alertsVersion.value++
}

function removeAlertById(id) {
  removeAlert(id)
  alertsVersion.value++
}

const route = useRoute()
const { role } = useWorkspace()
const searchTypes = [
  { id: 'card', title: 'Cards' },
  { id: 'sealed', title: 'Sealed' },
  { id: 'graded', title: 'Slabs' },
]
const kind = ref('card')
const relatedSealed = ref([])
const detailKind = computed(() => selectedCard.value?.sealed ? 'sealed' : kind.value)
const resultGroups = computed(() => [
  {type: kind.value, title: searchTypes.find(t => t.id === kind.value)?.title || 'Results', rows: results.value},
  ...(relatedSealed.value.length ? [{type: 'sealed', title: 'Sealed', rows: relatedSealed.value}] : []),
])
// An explicit tab choice wins over a guess from the query.
let pinnedType = null
let sealedPages = []
const examples = computed(() => kind.value === 'sealed'
  ? ['Riftbound Origins', 'Terastal Festival JP', 'Mega Evolution booster box']
  : ['Moonbreon', 'ME01', 'Luffy OP-05', 'Pikachu SV8 ENG'])
const input = ref(null)
const details = ref(null)
const suggestion = ref(null)
const failed = ref(false)
const otherCount = ref(0)
const slabGrade = ref(null)
const slabQuote = ref(null)
const checkingSlab = ref(false)
// Only price a selected printing. Discard late responses after navigation,
// a grade change or enrichment of the selected card's finish.
watch([selectedCard, detailKind, slabGrade], async ([card, kind, grade], _, onCleanup) => {
  slabQuote.value = null
  checkingSlab.value = false
  if (!card || kind !== 'graded' || !grade) return
  let current = true
  onCleanup(() => { current = false })
  checkingSlab.value = true
  const quote = await discoverSlabGuide({ ...catalogSlab(card, searchHistoryRef(card)), ...grade })
  if (current) {
    slabQuote.value = quote
    checkingSlab.value = false
  }
})
const gradeSearchError = ref('')
const booths = ref([])
const boothId = ref('')
const boothLink = computed(() => {
  if (!boothId.value) return '/booth'
  // Pass a public catalog search, never a price, quantity or saved holding.
  // The booth picker still requires a user to confirm a matching printing.
  const card = selectedCard.value
  let q = lastQuery.value
  if (detailKind.value === 'graded' && card?.game === 'pokemon' && isPokemonEditionVariant(card.priceVariant)
    && !pokemonSlabEdition(q)) {
    const identity = searchHistoryRef(card)
    const grade = slabGrade.value
    q = [card.name, identity.setId || identity.setName, '#' + card.number, 'EN', formatVariantLabel(card.priceVariant),
      grade && grade.gradingCompany, grade && grade.grade].filter(Boolean).join(' ')
  }
  return { name: 'BoothEdit', params: { id: boothId.value }, query: detailKind.value === 'card' ? { q } : { q, type: detailKind.value } }
})
const variants = computed(() => getAllVariants(selectedCard.value?._raw || selectedCard.value)
  .filter(v => Number.isFinite(v.market ?? v.mid)))

function resultPrintingKey(card) {
  return JSON.stringify([card.game, card.id, card.setId || card.set, card.number, card.rarity, card.priceVariant, card.tcgplayerId])
}
function printing(card) {
  if (card.sealed) return 'Sealed · #' + card.id
  const printed = /-(\d+[a-z]*\*?)-\d+$/i.exec(card.printedCode || card._raw?.riftbound_id || '')?.[1] || card.number
  return [printed && '#' + printed, (card._lang === 'ja' || card.jp) && 'JP', card.printingLabel, card.rarity,
    card.priceVariant && formatVariantLabel(card.priceVariant)].filter(Boolean).join(' · ')
}

function fallbackArt(event) {
  const img = event.target
  if (!img.src.startsWith('data:')) img.src = sleeveDataUri(img.alt)
}

const pendingInput = ref(false)
let debounceTimer = null
let searchSeq = 0
let activeSearch = null
const understood = ref([])

function resetResults() {
  pendingInput.value = false
  activeSearch?.abort()
  relatedSealed.value = []
  sealedPages = []
  clearTimeout(debounceTimer)
  ++searchSeq
  loading.value = false
  searched.value = false
  selectedCard.value = null
  suggestion.value = null
  otherCount.value = 0
  results.value = []
  totalCount.value = 0
  understood.value = []
  slabGrade.value = null
  gradeSearchError.value = ''
  page.value = 1
}

function onInput() {
  if (query.value.trim().length < 3) return resetResults()
  activeSearch?.abort()
  ++searchSeq
  loading.value = false
  selectedCard.value = null
  clearTimeout(debounceTimer)
  pendingInput.value = true
  debounceTimer = setTimeout(doSearch, 450)
}

function chooseType(type) {
  pinnedType = type
  if (kind.value === type) {
    relatedSealed.value = []
    return
  }
  kind.value = type
  if (query.value.trim()) doSearch(1, { autoMode: false })
  else input.value?.focus()
}

function chooseGame(game) {
  if (activeFilter.value === game) return
  activeFilter.value = game
  doSearch()
}

function runExample(example) {
  query.value = example
  doSearch()
}

function clearSearch() {
  resetResults()
  query.value = ''
  activeFilter.value = 'all'
  input.value?.focus()
}

async function doSearch(targetPage = 1, { autoMode = true } = {}) {
  clearTimeout(debounceTimer)
  pendingInput.value = false
  const term = query.value.trim()
  if (!term) return clearSearch()
  activeSearch?.abort()
  const request = activeSearch = new AbortController()
  relatedSealed.value = []
  if (targetPage === 1 && autoMode && !pinnedType) {
    kind.value = explicitlySealedSearch(term) ? 'sealed'
      : parseSlabSearchQuery(term).selectedGrade ? 'graded' : 'card'
  }
  if (targetPage > 1 && kind.value === 'sealed') {
    page.value = targetPage
    results.value = sealedPages.slice((targetPage - 1) * pageSize, targetPage * pageSize)
    selectedCard.value = null
    return
  }
  sealedPages = []
  const seq = ++searchSeq
  selectedCard.value = null
  suggestion.value = null
  failed.value = false
  page.value = targetPage
  loading.value = true
  searched.value = true
  if (kind.value !== resultKind.value) results.value = []
  resultKind.value = kind.value
  const gradePlan = kind.value === 'graded' ? parseSlabSearchQuery(term) : null
  slabGrade.value = gradePlan?.selectedGrade || null
  gradeSearchError.value = gradePlan?.error || ''
  if (gradeSearchError.value) {
    lastQuery.value = term
    results.value = []
    totalCount.value = 0
    otherCount.value = 0
    understood.value = []
    loading.value = false
    return
  }
  const catalogTerm = gradePlan?.query || term
  const providers = activeFilter.value === 'all' ? null : [activeFilter.value]
  try {
    if (targetPage === 1) {
      // Keep the same parser as Table Mode, decks, wantlists and trades.
      const options = { pageSize, providers, confirmCodes: true, signal: request.signal }
      const search = kind.value === 'graded' ? (q, opts) => searchSlabCatalog(q, smartSearch, opts) : smartSearch
      const r = await search(catalogTerm, {
        ...options, sealedLimit: kind.value === 'sealed' ? Infinity : pageSize, sealedOnly: kind.value === 'sealed',
      })
      if (seq !== searchSeq) return
      const inGame = card => !providers || providers.includes(card.game)
      let sealed = r.sealed.filter(inGame)
      const cards = r.cards.filter(inGame)
      if (!pinnedType && autoMode && kind.value === 'card' && !cards.length && sealed.length) {
        const all = await smartSearch(term, { ...options, sealedLimit: Infinity, sealedOnly: true })
        if (seq !== searchSeq) return
        if (all.sealed.length) {
          sealed = all.sealed.filter(inGame)
          kind.value = 'sealed'
        }
      }
      if (kind.value === 'sealed') sealedPages = sealed
      const gradeLabel = slabGrade.value && (slabGrade.value.gradingCompany + ' ' + slabGrade.value.grade)
      suggestion.value = r.suggestion && [r.suggestion, gradeLabel].filter(Boolean).join(' ')
      understood.value = gradeLabel ? [...r.understood, 'Grade: ' + gradeLabel] : r.understood
      otherCount.value = kind.value === 'sealed' ? cards.length : sealed.length
      if (unifiedSearchEnabled && !pinnedType && autoMode && kind.value === 'card' && cards.length && sealed.length) {
        relatedSealed.value = sealed.slice(0, 4)
      }
      results.value = kind.value === 'sealed' ? sealedPages.slice(0, pageSize) : cards
      // A recognized shorthand must never be re-submitted as a literal
      // provider query on the next page.
      totalCount.value = r.unified ? results.value.length : kind.value === 'sealed' ? sealedPages.length
        : r.understood.length ? results.value.length : Math.max(r.total || 0, results.value.length)
    } else {
      const options = { page: targetPage, pageSize, providers, signal: request.signal }
      const data = kind.value === 'graded'
        ? await searchSlabCatalog(catalogTerm, multiSearch, options) : await multiSearch(catalogTerm, options)
      if (seq !== searchSeq) return
      results.value = data.cards || []
      totalCount.value = data.totalCount || 0
    }
  } catch {
    if (seq !== searchSeq) return
    failed.value = true
    otherCount.value = 0
    totalCount.value = 0
    results.value = []
    understood.value = []
  } finally {
    if (seq === searchSeq) {
      lastQuery.value = term
      loading.value = false
    }
  }
}

onMounted(() => {
  warmSearchIntel()
  input.value?.focus({ preventScroll: true })
})
// Deep links are supported; typed queries stay in memory, not browser history.
watch(() => [route.query.q, route.query.add], ([q, add]) => {
  resetResults()
  activeFilter.value = 'all'
  pinnedType = ['sealed', 'graded', 'card'].includes(add) ? add : null
  kind.value = pinnedType || 'card'
  query.value = typeof q === 'string' ? q.slice(0, maxQueryLength).trim() : ''
  if (query.value) doSearch()
}, { immediate: true })
onBeforeUnmount(resetResults)

async function goPage(p) {
  await doSearch(p)
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

let trigger
function closeDetails() {
  selectedCard.value = null
  trigger?.focus({ preventScroll: true })
}

async function selectCard(card) {
  trigger = document.activeElement
  showAlertForm.value = false
  alertThreshold.value = null
  if (role.value === 'vendor') {
    const saved = loadBooths()
    booths.value = Array.isArray(saved) ? saved.filter(b => b?.id) : []
    boothId.value = booths.value[0]?.id || ''
  }
  selectedCard.value = card
  await nextTick()
  details.value?.focus({ preventScroll: true })
  if (details.value) details.value.scrollTop = 0
  if (kind.value === 'sealed' || card.game !== 'pokemon' || card.sealed) return
  if (card.jp || card._lang === 'ja') {
    const raw = await getJapaneseCatalogCard(card.id)
    if (selectedCard.value !== card || !raw) return
    // The archive carries its own actual finish keys. The legacy JP quote
    // map calls the numbered base SKU "normal" even when it is holographic.
    // A reviewed, unpriced promo is not evidence for any market finish.
    const priceVariant = raw._reviewedJpPromo ? null : card.priceVariant || 'normal'
    const price = raw._reviewedJpPromo ? null : getMarketPrice(raw, priceVariant)
    selectedCard.value = { ...card, _raw: raw, price, priceVariant, priceStamp: price == null ? null : raw._priceStamp }
    if (showAddModal.value && modalCard.value?.id === card.id) {
      modalCard.value = pokemonSearchSelection(selectedCard.value, searchHistoryRef(selectedCard.value))
    }
    return
  }
  let raw = card._raw
  if (!raw && !card.id?.startsWith('x-')) {
    // Compact offline rows hold only a display scalar. Rebuild the original
    // variant map by exact catalog ID, not by name, before adding to a shelf.
    const asset = await getEnPriceAsset()
    if (selectedCard.value !== card || !asset.variants) return
    raw = attachExactEnPrices({ ...card, _dataset: true }, asset)
  }
  if (!raw?.tcgplayer?.prices) return
  const requested = card.priceVariant
  const quote = requested ? (raw.tcgplayer.prices[requested] ? getMarketPrice(raw, requested) : null) : getMarketPrice(raw)
  selectedCard.value = { ...card, _raw: raw, price: typeof quote === 'number' ? quote : quote?.price ?? null,
    priceVariant: requested || quote?.variant || null, priceStamp: raw._priceStamp || card.priceStamp }
  if (showAddModal.value && modalCard.value?.id === card.id) {
    modalCard.value = pokemonSearchSelection(selectedCard.value, searchHistoryRef(selectedCard.value))
  }
}

function openAddModal(card) {
  if (card.sealed) {
    modalCard.value = null
    addingTcgCard.value = { ...card, tcgplayerId: card.id, price: getPrice(card) }
  } else if (card.game && card.game !== 'pokemon') {
    // Non-Pokémon card — use tcgCard prop
    modalCard.value = null
    const identity = searchHistoryRef(card)
    addingTcgCard.value = {
      game: card.game,
      id: card.id,
      name: card.name,
      set: identity.setName || '',
      setId: identity.setId,
      tcgplayerId: identity.tcgplayerId,
      number: card.number,
      image: card.image,
      price: card.price,
      priceStamp: card.priceStamp,
      priceSource: card.priceSource,
      rarity: card.rarity || '',
      _lang: identity.lang,
      priceVariant: card.priceVariant || card._raw?.priceVariant || null,
    }
  } else {
    addingTcgCard.value = null
    modalCard.value = pokemonSearchSelection(card, searchHistoryRef(card))
  }
  showAddModal.value = true
}

const addingTcgCard = ref(null)

function getPrice(card) {
  // Only the sealed index uses 0 as its missing-price sentinel.
  if (card.sealed && card.price === 0) return null
  // Multi-TCG cards have price pre-extracted ($0 is real)
  if (card.price != null) return card.price
  // Pokémon cards from old flow use getMarketPrice on _raw
  if (card._raw) {
    if (card.priceVariant && !card._raw.tcgplayer?.prices?.[card.priceVariant]) return null
    const r = getMarketPrice(card._raw, card.priceVariant || undefined)
    const p = typeof r === 'number' ? r : r?.price
    return (typeof p === 'number' && Number.isFinite(p)) ? p : null
  }
  return null
}

function onAdded() {
  showAddModal.value = false
  addingTcgCard.value = null
}
</script>

<style scoped>
.search-view { max-width: 1160px; margin: 0 auto; overflow-wrap: anywhere; }
.result-group-title { margin: 18px 0 10px; font-size: 1rem; }
.related-search-link { margin-top: 12px; }
.search-bar-wrapper { margin-bottom: 18px; }
.search-types { display: flex; margin-bottom: 16px; border-bottom: 1px solid var(--border-subtle); }
.type-button, .examples button, .cross-link {
  min-height: 44px; color: var(--text-secondary); font: inherit; font-weight: 600;
  background: none; border: 0; cursor: pointer; padding: 0 12px;
}
.type-button { font-size: 15px; padding-inline: clamp(6px, 3vw, 20px); border-bottom: 3px solid transparent; }
.type-button[aria-pressed="true"] { color: var(--text-primary); border-color: currentColor; }
.search-input-row { display: flex; gap: 8px; }
.search-input-wrap { display: flex; flex: 1; min-width: 0; position: relative; align-items: center; }
.search-icon { position: absolute; left: 12px; color: var(--text-muted); pointer-events: none; }
.search-input { font-size: 16px; padding-inline: 38px 44px; min-width: 0; min-height: 48px; }
.search-clear { position: absolute; right: 2px; min-height: 44px; min-width: 44px; padding: 0; }
.search-hint, .examples, .search-meta, .query-suggestion { font-size: 14px; color: var(--text-secondary); margin: 10px 0; }
.examples, .search-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 0 12px; }
.examples button, .cross-link { padding: 0; text-decoration: underline; text-underline-offset: 4px; }
.query-suggestion button { margin-top: 12px; max-width: 100%; white-space: normal; }
.tcg-filters { display: flex; gap: 6px; margin: 12px 0; flex-wrap: wrap; }
.search-view .btn { min-height: 44px; white-space: normal; }
.search-loading { padding: 8px; }
.cards-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(min(155px,100%), 1fr));
  gap: 20px 14px; margin-bottom: 20px;
}
.card-result {
  border: 0; cursor: pointer; text-align: left; min-width: 0; padding: 0;
  background: none; color: inherit; font: inherit; align-self: start;
}
.card-img-wrap {
  display: block; overflow: hidden; padding: 5%; background: var(--bg-secondary);
  border: 1px solid var(--border-subtle); border-radius: var(--radius); aspect-ratio: 2.5/3.5;
}
.card-img { width: 100%; height: 100%; object-fit: contain; display: block; }
.card-result:is(:hover,:focus-visible,.selected) .card-img-wrap { outline: 2px solid currentColor; }
.card-meta { display: grid; padding-top: 8px; gap: 3px; }
.card-name { font-size: 15px; font-weight: 700; }
.card-printing, .card-set-info { font-size: 12px; color: var(--text-secondary); }
.card-price-row { font-size: 14px; font-weight: 650; font-variant-numeric: tabular-nums; }
.pagination { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; }
.card-detail-panel {
  position: fixed; bottom: 0; right: 0; width: min(100%, 620px); max-height: 90dvh;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  overflow-y: auto; overscroll-behavior: contain; z-index: 100;
}
.panel-header, .panel-top, .price-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.panel-header {
  padding: 8px 16px; border-bottom: 1px solid var(--border-subtle);
  position: sticky; top: 0; background: var(--bg-card); z-index: 1;
}
.panel-header h3 { font-size: 18px; }
.panel-body { padding: 16px 16px calc(24px + env(safe-area-inset-bottom)); }
.panel-top { justify-content: start; margin-bottom: 16px; }
.panel-art-frame { flex: none; width: clamp(62px, 18vw, 96px); padding: 4px; background: var(--bg-secondary); border: 1px solid var(--border-subtle); }
.panel-card-img { width: 100%; display: block; }
.panel-grab-zone { display: none; }
.detail-price { font-size: clamp(20px, 4vw, 28px); display: block; font-variant-numeric: tabular-nums; }
.panel-chart { border-block: 1px solid var(--border-subtle); padding-block: 12px; }
.price-row { padding-block: 7px; font-size: 14px; }
.panel-actions { display: grid; gap: 10px; margin-top: 12px; }
.panel-actions .select { min-width: 0; width: 100%; min-height: 44px; }

/* Alert styles */
.active-alerts { display: flex; flex-direction: column; gap: 4px; }
.active-alert-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  background: var(--accent-dim);
  border: 1.5px solid var(--ink);
  border-radius: var(--radius);
}
.alert-badge { font-size: 13px; font-weight: 700; color: var(--ink); }
.alert-form-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

@media (max-width: 768px) {
  .panel-grab-zone { display: grid; place-items: center; width: 100%; min-height: 44px; background: transparent; border: none; cursor: grab; }
  .panel-grab { width: 44px; height: 4px; border-radius: 4px; background: var(--border); }
}
@media (max-width: 480px) {
  .cards-grid { grid-template-columns: repeat(2, minmax(0,1fr)); gap: 16px 10px; }
}
@media (max-width: 400px) {
  .search-input-row { flex-direction: column; }
  .search-input-wrap { flex: auto; }
}
</style>
