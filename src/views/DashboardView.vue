<template>
  <div class="dashboard">
    <p v-if="!store.initialized" role="status">Opening your shelves…</p>
    <WorkspaceWelcome v-else-if="isNewUser" />
    <div v-else>
      <section class="rail-heading binder-headline">
        <div>
          <p class="rail-kicker">Collector · Binder</p>
          <h1>My collection</h1>
        </div>
        <div v-if="heroItems" class="rail-actions">
          <router-link to="/search" class="btn btn-primary">Search cards</router-link>
          <button type="button" class="btn btn-secondary binder-export" :disabled="exportingExcel"
            :aria-label="selectedShelf ? 'Export this shelf to Excel' : 'Export all shelves to Excel'"
            @click="exportBinderExcel">
            {{ selectedShelf ? 'Export shelf (.xlsx)' : 'Export all (.xlsx)' }}
          </button>
        </div>
        <router-link v-else to="/guide/shelves" class="btn btn-secondary">Shelf guide</router-link>
      </section>
      <p v-if="excelExportError" class="text-danger mb-4" role="alert">Could not download the Excel file. Try exporting again.</p>

      <!-- ── Shelf chips: scope the hero, chart, movers + binder ───── -->
      <div v-if="store.portfolios.length > 1" class="shelf-picker mb-4" role="group" aria-label="Filter by shelf">
        <div class="shelf-chips" @focusin="revealShelfChip">
          <button type="button" class="shelf-chip" :class="{ active: !selectedShelfId }" :aria-pressed="!selectedShelfId" @click="selectedShelfId = null">All shelves</button>
          <button
            v-for="p in store.portfolios"
            :key="p.id"
            type="button"
            class="shelf-chip"
            :class="{ active: selectedShelfId === p.id }"
            :aria-pressed="selectedShelfId === p.id"
            @click="selectedShelfId = selectedShelfId === p.id ? null : p.id"
          >
            <span class="shelf-chip-dot" :style="{ background: p.color }" aria-hidden="true"></span>
            <span class="shelf-chip-name">{{ p.name }}</span>
          </button>
        </div>
      </div>

      <!-- ── Hero: what's it worth (all shelves, or the picked one) ── -->
      <div v-if="heroItems" class="card hero-card mb-4">
        <div class="hero-label">{{ selectedShelf ? selectedShelf.name : 'All shelves' }}</div>
        <ShelfValueSummary :items="visibleItems" />
        <div v-if="todayDelta != null || (isAllTimeHigh && !selectedShelfId)" class="hero-sub">
          <span v-if="todayDelta != null" class="badge hero-delta" :class="todayDelta >= 0 ? 'badge-success' : 'badge-danger'">
            {{ signedMoney(todayDelta) }} today
          </span>
          <span v-if="isAllTimeHigh && !selectedShelfId" class="sticker sticker-green hero-ath">All-time high</span>
        </div>
        <PortfolioChart :key="selectedShelfId || 'all'" :portfolios="visiblePortfolios" :height="310" />
      </div>

      <div v-else class="start-shelf card">
        <h2>{{ selectedShelf?.name || 'Start your first shelf' }}</h2>
        <p>Search a card, add a box or import a collection to start tracking value.</p>
        <div class="rail-actions">
          <router-link to="/search" class="btn btn-primary">Search cards</router-link>
          <router-link to="/settings#import" class="btn btn-secondary">Import</router-link>
        </div>
      </div>

      <nav class="binder-paths" aria-label="Collection tools">
        <div>
          <span class="rail-kicker">Collect</span>
          <router-link to="/sets">Explore Sets</router-link>
          <router-link to="/sets?tab=master">Master Sets</router-link>
        </div>
        <div>
          <span class="rail-kicker">Track</span>
          <router-link to="/search?add=sealed">Sealed products</router-link>
          <router-link to="/search?add=graded">Graded slabs</router-link>
        </div>
        <div>
          <span class="rail-kicker">Play</span>
          <router-link to="/decks">Deck Builder</router-link>
          <router-link to="/decks/meta">Meta decks</router-link>
        </div>
        <div>
          <span class="rail-kicker">Card shows</span>
          <router-link to="/show">{{ event && event.date >= today ? 'Show · ' + event.date : 'Plan a show' }}</router-link>
          <router-link to="/trade/analyzer?from=binder">Trade Analyzer</router-link>
        </div>
      </nav>
      <div class="dash-grid">
        <div class="dash-col dash-rail-a">
      <!-- ── Today: contextual, renders only when a trigger is live ── -->
      <router-link v-if="todayCard" :to="todayCard.to" class="card today-card mb-4">
        <span class="badge badge-info">Today</span>
        <span class="today-text">{{ todayCard.text }}</span>
        <span v-if="todayCard.more" class="today-more">+{{ todayCard.more }} more</span>
        <span class="today-arrow" aria-hidden="true">→</span>
      </router-link>

      <!-- ── Movers today ──────────────────────────────────────────── -->
      <template v-if="movers.length">
        <div class="section-header">
          <div class="section-title">Movers today</div>
        </div>
        <div class="movers-rail mb-4">
          <router-link v-for="m in movers" :key="m.id" :to="`/shelf/${m.portfolioId}`" class="mover-tile">
            <span class="mover-frame">
              <img v-if="m.img" :src="m.img" :alt="m.name" loading="lazy" draggable="false" @error="$event.target.style.display='none'" />
            </span>
            <span class="badge mover-delta" :class="m.delta >= 0 ? 'badge-success' : 'badge-danger'">
              {{ m.delta >= 0 ? '+' : '−' }}{{ Math.abs(m.pct).toFixed(1) }}%
            </span>
            <span class="mover-name">{{ m.name }}</span>
            <span class="mover-price">${{ m.value.toFixed(2) }}</span>
          </router-link>
        </div>
      </template>

        </div>
        <div class="dash-col dash-col-main">

      <!-- ── Binder progress ───────────────────────────────────────── -->
      <template v-if="binderList.length">
        <div class="section-header">
          <div class="section-title">Binder progress</div>
        </div>
        <div class="binder-list mb-4">
          <router-link
            v-for="row in binderList.slice(0, 5)"
            :key="row.portfolioId + row.key"
            :to="huntRoute(row.portfolioId, row.key)"
            class="card binder-row"
          >
            <div class="binder-head">
              <span class="binder-name">{{ row.name }}</span>
              <span class="binder-count">{{ row.owned }}/{{ row.total ?? '?' }}<template v-if="row.pct != null"> · {{ row.pct }}%</template></span>
            </div>
            <div class="progressbar" role="progressbar" :aria-valuenow="row.pct ?? 0" aria-valuemin="0" aria-valuemax="100" :aria-label="`${row.name} completion`">
              <div class="progressbar-fill" :class="{ complete: row.complete }" :style="{ width: (row.pct ?? 0) + '%' }"></div>
            </div>
            <div class="binder-foot">
              <span v-if="row.complete" class="badge badge-success">SET!</span>
              <span v-else-if="row.missing != null" class="binder-missing">
                {{ row.missing }} missing<template v-if="binderExtras[row.portfolioId + row.key]?.cost > 0"> · ≈ ${{ binderExtras[row.portfolioId + row.key].cost.toFixed(2) }} to finish</template>
              </span>
              <span v-else class="binder-missing">{{ row.owned }} owned</span>
              <span class="binder-shelf">{{ row.portfolioName }}</span>
            </div>
            <!-- "Want the rest" rides the lazy set fetch: only rows whose
                 missing cards are actually known offer the bulk-ISO -->
            <button
              v-if="!row.complete && binderExtras[row.portfolioId + row.key]?.missingCards?.length"
              type="button"
              class="btn btn-secondary btn-sm binder-iso-btn"
              :disabled="binderExtras[row.portfolioId + row.key].isoDone"
              @click.prevent.stop="wantTheRest(row)"
            >{{ binderExtras[row.portfolioId + row.key].isoDone ? '✓ On your wantlist' : `🎯 Want the rest (${binderExtras[row.portfolioId + row.key].missingCards.length})` }}</button>
          </router-link>
        </div>
      </template>

        </div>
        <div class="dash-col dash-rail-b">

      <!-- ── ISO wantlist preview ──────────────────────────────────── -->
      <template v-if="wantsPreview.length">
        <div class="section-header">
          <div class="section-title">Hunting</div>
          <router-link to="/show" class="btn btn-ghost btn-sm">Wantlist →</router-link>
        </div>
        <div class="wants-row mb-4">
          <router-link v-for="w in wantsPreview" :key="w.id" to="/show" class="card want-tile">
            <span class="mover-frame want-frame">
              <img v-if="w.img" :src="w.img" :alt="w.name" loading="lazy" draggable="false" @error="$event.target.style.display='none'" />
            </span>
            <span class="want-info">
              <span class="mover-name">{{ w.name }}</span>
              <span class="want-set">{{ w.setName }}</span>
            </span>
            <span v-if="w.maxPrice > 0" class="badge want-cap">max ${{ w.maxPrice }}</span>
          </router-link>
        </div>
      </template>

        </div>
      </div>

      <!-- New Releases (Pokémon sets — the only sets feed wired up so far) -->
      <div class="section-header">
        <div class="section-title">New Releases <span class="release-scope">Pokémon</span></div>
        <router-link to="/sets" class="btn btn-ghost btn-sm">View All Sets →</router-link>
      </div>
      <div class="new-releases-row mb-4">
        <div v-if="loadingReleases" class="releases-loading">
          <div class="spinner spinner-sm"></div>
          <span>Loading new releases…</span>
        </div>
        <p v-else-if="!latestSets.length" class="text-secondary">Release dates are unavailable. You can still explore sets.</p>
        <div v-else class="releases-grid">
          <router-link
            v-for="set in latestSets"
            :key="set.id"
            :to="'/sets/pokemon?set=' + set.id"
            class="release-card"
          >
            <div class="release-logo-wrap">
              <img v-if="set.images?.logo" :src="set.images.logo" :alt="set.name" class="release-logo" />
              <span v-else class="release-placeholder">⬡</span>
            </div>
            <div class="release-info">
              <div class="release-name">{{ set.name }}</div>
              <div class="release-meta">
                <span>{{ set.total }} cards</span>
                <span class="release-dot">·</span>
                <span>{{ formatReleaseDate(set.releaseDate) }}</span>
              </div>
            </div>
          </router-link>
        </div>
      </div>

      <!-- Individual portfolio cards -->
      <div class="section-header">
        <div class="section-title">Shelves</div>
        <div class="rail-actions">
          <router-link to="/guide/shelves" class="btn btn-ghost btn-sm">? How shelves work</router-link>
          <button class="btn btn-secondary btn-sm" @click="$emit('create-portfolio')">+ New Shelf</button>
        </div>
      </div>

      <div class="portfolios-grid">
        <router-link
          v-for="portfolio in store.portfolios"
          :key="portfolio.id"
          :to="`/portfolio/${portfolio.id}`"
          class="portfolio-card"
          :style="{ '--p-color': portfolio.color }"
        >
          <div class="portfolio-card-accent"></div>
          <div class="portfolio-card-body">
            <div class="portfolio-card-header">
              <span class="portfolio-dot" :style="{ background: portfolio.color }"></span>
              <span class="portfolio-card-name">{{ portfolio.name }}</span>
            </div>

            <div class="portfolio-card-stats">
              <div class="p-stat">
                <span class="p-stat-label">Value</span>
                <span class="p-stat-val text-accent">{{ money(getPortfolioValue(portfolio)) }}</span>
              </div>
              <div class="p-stat">
                <span class="p-stat-label">Items</span>
                <span class="p-stat-val">{{ portfolio.items.length }}</span>
              </div>
              <div class="p-stat">
                <span class="p-stat-label">Compared with paid</span>
                <span class="p-stat-val" :class="getPortfolioGain(portfolio) == null ? '' : getPortfolioGain(portfolio) >= 0 ? 'text-success' : 'text-danger'">
                  {{ getPortfolioGainPct(portfolio) == null ? signedMoney(getPortfolioGain(portfolio)) : signedPct(getPortfolioGainPct(portfolio)) }}
                </span>
              </div>
            </div>

            <div class="portfolio-mini-items" v-if="portfolio.items.length > 0">
              <img
                v-for="item in portfolio.items.filter(i => i.cardData?.images?.small).slice(0, 4)"
                :key="item.id"
                :src="item.cardData.images.small"
                class="mini-card-img"
                draggable="false"
              />
              <span v-if="portfolio.items.length > 4" class="mini-more">+{{ portfolio.items.length - 4 }}</span>
            </div>
            <div v-else class="portfolio-empty-items text-muted">No items yet</div>
          </div>
        </router-link>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import WorkspaceWelcome from '../components/WorkspaceWelcome.vue'
import { useWorkspace } from '../composables/useWorkspace'
import { usePortfolioStore } from '../stores/portfolio'
import { getCard, getRefreshMarketPrice, getSets } from '../services/pokemonApi'
import { createRawCardRefresh } from '../services/rawCardQuotes'
import { checkAlerts, notifyTriggered } from '../utils/alerts'
import { refreshUpdates } from '../utils/refreshHeal'
import PortfolioChart from '../components/PortfolioChart.vue'
import ShelfValueSummary from '../components/ShelfValueSummary.vue'
import { compareShelfCosts, exactCurrentObservation, finiteMoney, lotQuantity, matchesSavedObservation,
  money, signedMoney, signedPct } from '../utils/shelfValuation.js'
import { huntRoute, binderRows, msItemKey, missingFromList } from '../utils/binderProgress'
import { fetchSetCards } from '../utils/masterSets'
import { loadWantlist, isoCards } from '../utils/wantlist'
import { getTriggeredAlerts } from '../utils/alerts'
import { loadJournal, todayEntries } from '../utils/boothJournal'
import { loadBooths } from '../utils/booth'

const store = usePortfolioStore()
const { chosen, event, today } = useWorkspace()

// ── Home modules: change → progress → wants ───────────────────────────

const selectedShelfId = ref(null)

function revealShelfChip(event) {
  const rail = event.currentTarget
  if (getComputedStyle(rail.parentElement).position !== 'sticky') return
  const chip = event.target.closest('.shelf-chip')
  if (!chip) return
  // External keyboard focus on a touch viewport can otherwise reveal only
  // the start of a long chip. Move the rail horizontally, not the page.
  const viewport = rail.getBoundingClientRect()
  const bounds = chip.getBoundingClientRect()
  const style = getComputedStyle(rail)
  const left = bounds.left - viewport.left - parseFloat(style.paddingLeft)
  const right = bounds.right - viewport.right + parseFloat(style.paddingRight)
  if (left < 0 || right > 0) rail.scrollLeft += left < 0 ? left : right
}

const visiblePortfolios = computed(() =>
  selectedShelfId.value
    ? store.portfolios.filter(p => p.id === selectedShelfId.value)
    : store.portfolios
)
const selectedShelf = computed(() =>
  store.portfolios.find(p => p.id === selectedShelfId.value) || null)

// Hero figures follow the chip selection: one shelf's holdings when picked.
const visibleItems = computed(() => visiblePortfolios.value.flatMap(p => p.items))
const heroItems = computed(() => visibleItems.value.length)

const exportingExcel = ref(false)
const excelExportError = ref(false)
async function exportBinderExcel() {
  if (exportingExcel.value) return
  const shelf = selectedShelf.value
  exportingExcel.value = true
  excelExportError.value = false
  try {
    const { exportPortfolioToExcel, exportAllPortfolios } = await import('../utils/excel.js')
    if (shelf) exportPortfolioToExcel(shelf)
    else exportAllPortfolios(store.portfolios)
  } catch {
    excelExportError.value = true
  } finally {
    exportingExcel.value = false
  }
}


// The most recent snapshot strictly before today, per shelf — the baseline
// for "what moved today". Snapshots store per-unit values keyed by item id.
function prevSnapshot(portfolioId) {
  const today = new Date().toISOString().split('T')[0]
  const list = store.snapshots[portfolioId] || []
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].date < today) return list[i]
  }
  return null
}

// Same exact printing and actual dates only; don't compare older purchase
// fallbacks, another grade, or a reused cached quote as "today".
const utcDay = ts => Math.floor(ts / 86400000)
function dailyMovement(item, snapshot) {
  const before = snapshot?.marketQuotes?.[item.id]
  const now = exactCurrentObservation(item)
  const today = utcDay(Date.now())
  if (!matchesSavedObservation(item, before) || !now || utcDay(now.x) !== today || utcDay(before.x) !== today - 1) return null
  return { before: before.y, now: now.y, delta: now.y - before.y }
}

const todayDelta = computed(() => {
  let delta = 0
  let matched = false
  for (const p of visiblePortfolios.value) {
    const prev = prevSnapshot(p.id)
    for (const item of p.items) {
      const change = dailyMovement(item, prev)
      if (!change) continue
      matched = true
      delta += change.delta * lotQuantity(item)
    }
  }
  return matched ? delta : null
})

// All-time-high sticker: only when the total crosses its previously stored
// peak — scarcity is what makes it land. Peak persists across sessions.
const ATH_KEY = 'rarebox_ath_peak'
const isAllTimeHigh = ref(false)
watch(() => compareShelfCosts(store.portfolios.flatMap(p => p.items)).estimated, (total) => {
  if (!total || total <= 0) return
  let peak = 0
  try { peak = Number(localStorage.getItem(ATH_KEY) || 0) } catch { /* private mode */ }
  if (total > peak) {
    if (peak > 0) isAllTimeHigh.value = true // first-ever value isn't a "high"
    try { localStorage.setItem(ATH_KEY, String(total)) } catch { /* private mode */ }
  }
}, { immediate: true })

// Movers: |Δ| ≥ 2% day-over-day, top 8 by absolute dollar move
const movers = computed(() => {
  const out = []
  for (const p of visiblePortfolios.value) {
    const prev = prevSnapshot(p.id)
    if (!prev) continue
    for (const item of p.items) {
      const change = dailyMovement(item, prev)
      if (!change || change.before <= 0) continue
      const { before, now, delta } = change
      const pct = (delta / before) * 100
      if (Math.abs(pct) < 2) continue
      out.push({
        id: item.id,
        portfolioId: p.id,
        name: item.cardData?.name || item.name || 'Card',
        img: item.cardData?.images?.small || item.imageUrl || '',
        value: now,
        delta,
        pct,
      })
    }
  }
  return out.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 8)
})

const binderList = computed(() => binderRows(visiblePortfolios.value))

// ── "≈ $X to finish" + "want the rest" — lazy per-set fetch ───────────
// Only the top 3 incomplete rows fetch their set list (fetchSetCards rides
// the same cached layers as Browse, so repeat visits are free). Rows whose
// showcase predates stored set ids keep the count-only fallback.
const binderExtras = ref({}) // rowId → { cost, missingCards, isoDone }
const _binderFetching = new Set()

watch(binderList, (rows) => {
  if (!navigator.onLine) return
  const targets = (rows || []).filter(r => !r.complete && r.setId).slice(0, 3)
  for (const row of targets) {
    const id = row.portfolioId + row.key
    if (binderExtras.value[id] || _binderFetching.has(id)) continue
    _binderFetching.add(id)
    fetchSetCards({ game: row.game, setId: row.setId, setName: row.name, lang: row.lang })
      .then(cards => {
        const p = store.portfolios.find(p => p.id === row.portfolioId)
        const items = (p?.items || []).filter(i => msItemKey(i) === row.key)
        const missingCards = missingFromList(items, cards)
        const cost = missingCards.reduce((s, c) => s + (c.price || 0), 0)
        binderExtras.value = { ...binderExtras.value, [id]: { cost, missingCards, isoDone: false } }
      })
      .catch(() => { /* count-only fallback stays */ })
      .finally(() => _binderFetching.delete(id))
  }
}, { immediate: true })

function wantTheRest(row) {
  const id = row.portfolioId + row.key
  const extra = binderExtras.value[id]
  if (!extra || extra.isoDone) return
  isoCards(extra.missingCards, { game: row.game || 'pokemon', setName: row.name || '' })
  binderExtras.value = { ...binderExtras.value, [id]: { ...extra, isoDone: true } }
  // The Hunting module reads the same wantlist — refresh it in place
  try { wants.value = loadWantlist() } catch { /* keep current */ }
}

const wants = ref([])
const wantsPreview = computed(() => wants.value.slice(0, 3))

// Today card — conservative triggers only (R4): triggered alerts, then an
// active booth day. No render when nothing is live.
const todayCard = computed(() => {
  const triggers = []
  const triggered = alertsToday.value
  if (triggered.length > 0) {
    const a = triggered[0]
    triggers.push({
      to: '/settings#alerts',
      text: `${a.cardName} crossed $${Number(a.threshold).toFixed(2)}`,
    })
  }
  if (boothToday.value) {
    triggers.push({
      to: `/booth/${boothToday.value.id}/table`,
      text: `Booth day — ${boothToday.value.name || 'your booth'} is live`,
    })
  }
  if (triggers.length === 0) return null
  return { ...triggers[0], more: triggers.length - 1 || null }
})
const alertsToday = ref([])
const boothToday = ref(null)

// New Releases — latest Pokémon sets (getSets is newest-first and localStorage-cached)
const latestSets = ref([])
const loadingReleases = ref(false)

function formatReleaseDate(dateStr) {
  if (!dateStr) return ''
  const [y, m] = dateStr.split('/')
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  const label = months[parseInt(m, 10) - 1]
  return label ? `${label} ${y}` : dateStr
}

async function loadLatestReleases() {
  loadingReleases.value = true
  try {
    const sets = await getSets()
    latestSets.value = sets.slice(0, 4)
  } catch (e) {
    console.warn('Failed to load latest releases:', e.message)
  } finally {
    loadingReleases.value = false
  }
}

// An explicitly chosen empty Binder is still an actual workspace.
const isNewUser = computed(() => !chosen.value &&
  store.portfolios.every(p => p.items.length === 0 && !Object.keys(p.masterSets || {}).length))

const getPortfolioValue = portfolio => compareShelfCosts(portfolio.items).estimated
const getPortfolioGain = portfolio => compareShelfCosts(portfolio.items).gain
const getPortfolioGainPct = portfolio => compareShelfCosts(portfolio.items).gainPct

// Silently refresh prices for all card items on mount (background, no blocking).
// Module-level guard: rapid Home↔elsewhere navigation must not stack several
// of these loops (each is minutes of sequential fetches on a big shelf).
let _refreshRunning = false
// Local-storage-backed modules load once per mount (all cheap, all local)
function loadHomeModules() {
  try { wants.value = loadWantlist() } catch { wants.value = [] }
  try { alertsToday.value = getTriggeredAlerts() } catch { alertsToday.value = [] }
  try {
    // "Booth day" = a booth with ledger activity today — conservative on purpose
    const todays = todayEntries(loadJournal())
    if (todays.length > 0) {
      const boothId = todays[todays.length - 1].boothId
      boothToday.value = loadBooths().find(b => b.id === boothId) || null
    }
  } catch { boothToday.value = null }
}

watch(() => store.initialized && !isNewUser.value, async ready => {
  if (!ready) return
  loadHomeModules()
  loadLatestReleases()
  if (_refreshRunning) return
  _refreshRunning = true
  try {
    await refreshAllPrices()
  } finally {
    _refreshRunning = false
  }
}, { immediate: true })

async function refreshAllPrices() {

  const allCardItems = store.portfolios.flatMap(p =>
    p.items.filter(i => i.type === 'card' && i.cardId).map(i => ({ ...i, portfolioId: p.id }))
  )

  // Split into Pokemon and non-Pokemon cards
  const pokemonCards = allCardItems.filter(i => !i.game || i.game === 'pokemon')
  const otherTcgCards = allCardItems.filter(i => i.game && i.game !== 'pokemon')

  // Pokemon EN cards — refresh all (pokemontcg.io is fast and bulk-friendly)
  const enCards = pokemonCards.filter(i => !store.isJPCard(i))
  const jpCards = pokemonCards.filter(i => store.isJPCard(i))

  // Faceless items (no stored image) bypass the staleness window: the
  // refresh fetch carries the missing images/set, so healing shouldn't
  // wait a day for the price to go stale
  const faceless = i => !(i.cardData?.images?.small || i.imageUrl)

  for (const item of enCards) {
    if (!store.isPriceStale(item) && !faceless(item)) continue // 24h staleness window — was refetching everything every visit
    try {
      const card = await getCard(item.cardId, item._lang)
      const price = getRefreshMarketPrice(card, item.priceVariant)
      const updates = refreshUpdates(item, card, price)
      if (updates) store.updateItem(item.portfolioId, item.id, updates)
    } catch (e) {
      console.warn(`Failed to refresh EN card ${item.cardId}:`, e.message)
    }
    await new Promise(r => setTimeout(r, 100))
  }

  // Pokemon JP cards — only refresh stale ones (tcgdex needs one request per card)
  for (const item of jpCards) {
    if (!store.isPriceStale(item) && !faceless(item)) continue
    try {
      const card = await getCard(item.cardId, 'ja')
      if (card?._lang !== 'ja') continue
      const updates = refreshUpdates(item, card, getRefreshMarketPrice(card, item.priceVariant))
      if (updates) store.updateItem(item.portfolioId, item.id, updates)
    } catch (e) {
      console.warn(`Failed to refresh JP card ${item.cardId}:`, e.message)
    }
    await new Promise(r => setTimeout(r, 500)) // 500ms between tcgdex requests
  }

  // Non-Pokémon card refresh must identify the actual printing, not just a name.
  const rawCardRefresh = createRawCardRefresh()
  for (const item of otherTcgCards) {
    try {
      const updates = await rawCardRefresh(item)
      if (updates) store.updateItem(item.portfolioId, item.id, updates)
    } catch (e) {
      console.warn(`Failed to refresh ${item.game} card "${item.cardData?.name}":`, e.message)
    }
    await new Promise(r => setTimeout(r, 100))
  }

  // Check price alerts after refresh
  const priceMap = new Map()
  for (const portfolio of store.portfolios) {
    for (const item of portfolio.items) {
      if (item.type === 'card' && item.cardId) {
        // Alerts compare against real market prices only — falling back to
        // purchase price or 0 makes "below $X" fire on unpriced cards.
        const mp = finiteMoney(item.currentMarketPrice)
        if (mp != null) priceMap.set(item.cardId, mp)
      }
    }
  }
  const triggered = checkAlerts(priceMap)
  if (triggered.length > 0) notifyTriggered(triggered)

  // Record a snapshot for each portfolio with the newly refreshed prices
  for (const portfolio of store.portfolios) {
    if (portfolio.items.length > 0) store.recordSnapshot(portfolio.id)
  }
}
</script>

<style scoped>
.dashboard { max-width: 1200px; margin: 0 auto; }

/* ── New Releases ── */
.new-releases-row {
  min-height: 80px;
}
.releases-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  height: 80px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  color: var(--text-muted);
  font-size: 13px;
}
.release-scope {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 1px 8px;
  margin-left: 8px;
  vertical-align: middle;
}
.releases-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}
.release-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: 12px 16px;
  display: flex;
  align-items: center;
  gap: 14px;
  text-decoration: none;
  color: inherit;
  transition: all 0.2s;
}
.release-card:hover {
  border-color: var(--accent);
  transform: translateY(-1px);
  background: var(--bg-secondary);
}
.release-logo-wrap {
  width: 60px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.release-logo {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.release-placeholder {
  font-size: 20px;
  color: var(--text-muted);
}
.release-info {
  flex: 1;
  min-width: 0;
}
.release-name {
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.release-meta {
  font-size: 11px;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
}
.release-dot {
  opacity: 0.5;
}

/* ── Existing Dashboard ── */
.stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }

/* Hero value sticker — the one Tactile moment on the dashboard */
.total-value-sticker {
  font-size: 20px;
  padding: 2px 12px;
  text-transform: none;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  transform: rotate(-2deg);
}

.portfolios-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
  margin-top: 16px;
}

.portfolio-card {
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: var(--shadow-sm);
  transition: transform 0.15s, box-shadow 0.15s;
  text-decoration: none;
  color: inherit;
  display: block;
  position: relative;
}
.portfolio-card:hover {
  transform: translate(-2px, -2px);
  box-shadow: var(--shadow);
  text-decoration: none;
}
.portfolio-card-accent {
  height: 4px;
  background: var(--p-color, var(--accent));
  border-bottom: var(--bw) solid var(--ink);
}
.portfolio-card-body { padding: 16px; }

.portfolio-card-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}
.portfolio-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
.portfolio-card-name { font-size: 15px; font-weight: 700; }

.portfolio-card-stats { display: flex; gap: 16px; margin-bottom: 14px; }
.p-stat { display: flex; flex-direction: column; gap: 2px; }
.p-stat-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-muted); }
.p-stat-val { font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }

.portfolio-mini-items {
  display: flex;
  align-items: center;
  gap: 4px;
}
.mini-card-img { width: 30px; height: 42px; object-fit: contain; border-radius: 2px; pointer-events: none; -webkit-user-drag: none; user-drag: none; }
.mini-more { font-size: 11px; color: var(--text-muted); margin-left: 4px; }
.portfolio-empty-items { font-size: 12px; height: 42px; display: flex; align-items: center; }

@media (max-width: 640px) {
  .dashboard { padding: 0; }
  .stats-row { grid-template-columns: 1fr 1fr; gap: 8px; }
  .portfolios-grid { grid-template-columns: 1fr; gap: 12px; }
  .portfolio-card-stats { gap: 12px; }
  .portfolio-card-body { padding: 12px; }
}

.binder-headline { margin-bottom: 20px; }
.start-shelf { display: grid; gap: 12px; }
.start-shelf h2 { font-size: 1.35rem; font-weight: 740; }
.binder-paths {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 152px), 1fr));
  gap: 14px; margin: 20px 0; padding: 16px 0; border-block: 1px solid var(--border);
}
.binder-paths > div { display: grid; }
.binder-paths a { display: flex; align-items: center; min-height: 44px; font-weight: 680; }
.binder-paths a:hover { color: var(--rail); }
@media (min-width: 330px) and (max-width: 680px) { .binder-paths { grid-template-columns: repeat(2,minmax(0,1fr)); } }
.section-header, .portfolio-card-stats { flex-wrap: wrap; }
.dashboard .hero-value, .portfolio-card-name { overflow-wrap: anywhere; }
.dashboard .hero-label { color: var(--rail); }

/* ── Redesigned Home modules ───────────────────────────────────────── */
.hero-card { padding: 20px; }
.hero-label {
  font-family: var(--font-mono, monospace);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.hero-value-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 4px 0 6px; }
.hero-value { font-size: clamp(30px, 6vw, 40px); font-weight: 900; letter-spacing: -0.03em; }
.hero-ath { transform: rotate(-2deg); font-size: 12px; }
.hero-sub { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.hero-delta { font-family: var(--font-mono, monospace); }
.hero-cost { font-size: 12.5px; color: var(--text-secondary); }

.shelf-chips { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; -webkit-overflow-scrolling: touch; }
.shelf-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  min-height: 40px;
  padding: 8px 14px;
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  border-radius: 999px;
  box-shadow: var(--shadow-xs);
  font-size: 13px;
  font-weight: 800;
  color: var(--ink);
  cursor: pointer;
}
.shelf-chip:active { box-shadow: var(--shadow-pressed); transform: translate(1px, 1px); }
.shelf-chip.active { background: var(--accent); box-shadow: var(--shadow-pressed); transform: translate(1px, 1px); }
.shelf-chip-dot { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--ink); }

@media (max-width: 849px) {
  /* Keep the outer rail sticky, not the inner horizontal scroll container. */
  .shelf-picker {
    position: sticky;
    top: var(--app-header-height);
    z-index: 30;
    background: var(--bg-primary);
  }
  .shelf-chips {
    padding: 6px;
    scroll-padding-inline: 6px;
    touch-action: pan-x pan-y;
  }
  .shelf-chip { min-height: 44px; max-width: 100%; white-space: nowrap; }
  .shelf-chip-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .shelf-chip-dot { flex-shrink: 0; }
}

.today-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  text-decoration: none;
  color: var(--ink);
}
.today-card:hover { text-decoration: none; }
.today-text { font-weight: 800; font-size: 14px; flex: 1; min-width: 0; }
.today-more { font-size: 12px; color: var(--text-secondary); flex-shrink: 0; }
.today-arrow { font-weight: 800; flex-shrink: 0; }

.movers-rail { display: flex; gap: 12px; overflow-x: auto; padding: 4px 2px 8px; -webkit-overflow-scrolling: touch; }
.mover-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 118px;
  flex-shrink: 0;
  text-decoration: none;
  color: var(--ink);
}
.mover-tile:hover { text-decoration: none; }
.mover-frame {
  display: block;
  width: 100%;
  aspect-ratio: 5 / 7;
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  border-radius: 8px;
  padding: 4px;
  box-shadow: var(--shadow-xs);
}
.mover-frame img { width: 100%; height: 100%; object-fit: contain; }
.mover-delta {
  position: absolute;
  top: 6px;
  right: 6px;
  font-family: var(--font-mono, monospace);
  font-size: 11px;
  box-shadow: var(--shadow-xs);
}
.mover-name { font-size: 12.5px; font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mover-price { font-family: var(--font-mono, monospace); font-size: 12px; color: var(--text-secondary); }

.binder-list { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); }
.binder-row { display: block; padding: 14px 16px; text-decoration: none; color: var(--ink); }
.binder-row:hover { text-decoration: none; }
.binder-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 8px; }
.binder-name { font-weight: 800; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.binder-count { font-family: var(--font-mono, monospace); font-size: 12.5px; font-weight: 700; flex-shrink: 0; }
.binder-foot { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 8px; }
.binder-missing { font-size: 12.5px; color: var(--text-secondary); }
.binder-shelf { font-size: 11.5px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.binder-iso-btn { margin-top: 10px; width: 100%; }

.wants-row { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); }
.want-tile { display: flex; align-items: center; gap: 12px; padding: 10px 12px; text-decoration: none; color: var(--ink); }
.want-tile:hover { text-decoration: none; }
.want-frame { width: 44px; aspect-ratio: 5 / 7; flex-shrink: 0; padding: 2px; }
.want-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.want-set { font-size: 12px; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.want-cap { font-family: var(--font-mono, monospace); font-size: 11px; flex-shrink: 0; }

@media (max-width: 360px) {
  .mover-tile { width: 100px; }
  .hero-card { padding: 16px; }
}


/* ── Desktop review posture (6.8): two-column dashboard ≥1280px ──────
   Three wrappers so BOTH layouts hold: below 1280 they dissolve
   (display:contents) and DOM order = the phone's value → change →
   progress → wants sequence; at ≥1280 binder progress takes the left
   column while Today/movers (rail-a) and the wantlist (rail-b) stack
   in the right rail. */
.dash-col { display: contents; }

@media (min-width: 1280px) {
  .dash-grid {
    display: grid;
    grid-template-columns: 5fr 4fr;
    grid-template-rows: auto auto;
    gap: 0 20px;
    align-items: start;
    max-width: 1160px;
    margin: 0 auto;
  }
  .dash-col { display: block; min-width: 0; }
  .dash-col-main { grid-column: 1; grid-row: 1 / span 2; }
  .dash-rail-a { grid-column: 2; grid-row: 1; }
  .dash-rail-b { grid-column: 2; grid-row: 2; }
}

</style>
