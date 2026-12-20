<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { compareTradeSide, gradeMultiplier, parseTradeCash, tradeLineCents } from '../utils/tradeComparison.js'
import CameraViewfinder from '../components/scanner/CameraViewfinder.vue'
import RbIcon from '../components/icons/RbIcon.vue'
import { useTradeStore } from '../stores/trade'
import { smartSearch } from '../utils/searchIntel'
import { scanCard } from '../utils/scanPipeline'
import { preloadOcrWorker } from '../utils/ocrService'
import { preloadScanIndexes } from '../utils/scanMatch'

interface SearchResult {
  id: string
  name: string
  set: string
  number: string
  image: string
  price: number | null
  game: string
  sealed?: boolean
}

type Side = 'A' | 'B'
const sides = [
  { id: 'A' as const, title: 'You give', short: 'your side' },
  { id: 'B' as const, title: 'You get', short: 'their side' },
]
const tradeStore = useTradeStore()
const route = useRoute()
const back = computed(() => {
  const { from, boothId } = route.query
  if (from === 'booth') {
    return typeof boothId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(boothId)
      ? { to: { name: 'BoothTable', params: { id: boothId } }, label: 'Back to table' }
      : { to: { name: 'Booth' }, label: 'Back to Booth' }
  }
  if (from === 'show') return { to: { name: 'Show' }, label: 'Back to Show Mode' }
  if (from === 'binder') return { to: { name: 'Dashboard', query: { from: 'trade' } }, label: 'Back to Binder' }
  return { to: { name: 'TradeLanding' }, label: 'Back to Trade' }
})
const storeSide = (id: Side) => id === 'A' ? tradeStore.sideA : tradeStore.sideB
const cashDraft = ref<Partial<Record<Side, string>>>({})
const cashValue = (side: Side) => cashDraft.value[side] ?? (storeSide(side).cashCents ? (storeSide(side).cashCents / 100).toFixed(2) : '')
const cashInvalid = (side: Side) => parseTradeCash(cashValue(side)) == null
function setCash(side: Side, event: Event) {
  const raw = (event.target as HTMLInputElement).value
  cashDraft.value[side] = raw
  const cents = parseTradeCash(raw)
  if (cents != null) tradeStore.setCash(side, cents)
}
function clearSide(side: Side) {
  delete cashDraft.value[side]
  tradeStore.clearSide(side)
}
function resetTrade() {
  cashDraft.value = {}
  tradeStore.resetTrade()
}
const compare = computed(() => ({
  A: compareTradeSide(tradeStore.sideA.items, tradeStore.sideA.cashCents),
  B: compareTradeSide(tradeStore.sideB.items, tradeStore.sideB.cashCents),
}))
const haveBothSides = computed(() => compare.value.A.hasEntries && compare.value.B.hasEntries)
const missingQuotes = computed(() => compare.value.A.missing + compare.value.B.missing)
const cashError = computed(() => cashInvalid('A') || cashInvalid('B'))
const canCompare = computed(() => haveBothSides.value && !missingQuotes.value && !cashError.value)
const effectiveDelta = computed(() => compare.value.B.cents - compare.value.A.cents)
const combined = computed(() => compare.value.A.cents + compare.value.B.cents)
const fairnessPctA = computed(() => combined.value ? compare.value.A.cents * 100 / combined.value : 50)
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const fmt = (cents: number | null) => cents == null ? 'No quote' : usd.format(cents / 100)
const catalogMoney = (v: number | null) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? fmt(Math.round(v * 100)) : 'No quote'
const deltaLabel = computed(() => {
  if (cashError.value) return 'Check the cash amount'
  if (!haveBothSides.value) return 'Build both sides to compare'
  if (missingQuotes.value) return 'Some items have no price estimate'
  if (!effectiveDelta.value) return 'Same estimated value'
  return effectiveDelta.value > 0 ? 'You get more estimated value' : 'You give more estimated value'
})
const hasKnownValue = (side: Side) => storeSide(side).items.length > compare.value[side].missing || storeSide(side).cashCents > 0
const sideStatus = (side: Side) => !compare.value[side].hasEntries ? 'Nothing added'
  : !hasKnownValue(side) ? 'No quote'
  : compare.value[side].missing > 0 || cashInvalid(side) ? 'Priced subtotal' : 'Estimated value'
const focus = async (id: string) => {
  await nextTick()
  document.getElementById(id)?.focus()
}
function keepModalFocus(event: KeyboardEvent) {
  const modal = event.currentTarget as HTMLElement
  const items = Array.from(modal.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled])'))
  if (!items.length) return
  const first = items[0]
  const last = items.at(-1)!
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}
const canGrade = (item: { game: string, sealed?: boolean }) => !item.sealed && item.game !== 'riftbound' && item.game !== 'sealed'


const showScanner = ref(false)
const showSearch = ref<'A' | 'B' | null>(null)
const showScanResults = ref(false)
const activeSide = ref<'A' | 'B'>('A')
const searchQuery = ref('')
const searchResults = ref<SearchResult[]>([])
const scanCandidates = ref<SearchResult[]>([])
const scanError = ref('')
const scanHint = ref('')
const searchBusy = ref(false)
const scanStatus = ref('')
let searchTimer: ReturnType<typeof setTimeout> | null = null
let searchSequence = 0
let disposed = false
const searchFinished = ref(false)

const searchCache = new Map<string, SearchResult[]>()

const searchCategory = ref<'cards' | 'sealed'>('cards')
const activeGradeCard = ref<string | null>(null)

const GRADE_COMPANIES = ['PSA', 'BGS', 'CGC', 'SGC'] as const
const GRADES: Record<string, string[]> = {
  PSA: ['10', '9', '8', '7', '6', '5', '4', '3', '2', '1'],
  BGS: ['10', '9.5', '9', '8.5', '8', '7', '6', '5', '4', '3', '2', '1'],
  CGC: ['10', '9.5', '9', '8.5', '8', '7', '6', '5', '4', '3', '2', '1'],
  SGC: ['10', '9.5', '9', '8', '7', '6', '5', '4', '3', '2', '1'],
}

// Grading prompt state
const pendingCard = ref<SearchResult | null>(null)
const pendingGraded = ref(false)
const pendingGradeCompany = ref('PSA')
const pendingGrade = ref('9')

function clearSearchWork() {
  searchSequence++
  if (searchTimer) clearTimeout(searchTimer)
  searchBusy.value = false
  searchFinished.value = false
}
function openScanner(side: Side) {
  preloadOcrWorker().catch(e => console.warn('OCR preload failed:', e))
  preloadScanIndexes()
  clearSearchWork()
  activeSide.value = side
  showSearch.value = null
  showScanner.value = true
}
function openSearch(side: Side) {
  clearSearchWork()
  activeSide.value = side
  showScanner.value = false
  showSearch.value = side
  searchCategory.value = 'cards'
  searchQuery.value = ''
  searchResults.value = []
  scanHint.value = ''
  focus('trade-search-' + side)
}
function closeSearch() {
  const side = showSearch.value
  clearSearchWork()
  showSearch.value = null
  if (side) focus('trade-find-' + side)
}
function switchCategory(cat: 'cards' | 'sealed') {
  clearSearchWork()
  searchCategory.value = cat
  searchQuery.value = ''
  searchResults.value = []
  focus('trade-search-' + activeSide.value)
}

// Normalize capture toward ~1100px wide: downscale huge frames for speed, but
// also UPSCALE small ones — tesseract needs ~20px+ glyph height to read card
// text, and a 400px-wide card frame is illegible to it.
function resizeImage(dataUrl: string, targetWidth = 1100): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      if (img.width >= targetWidth * 0.6 && img.width <= targetWidth * 1.3) { resolve(dataUrl); return }
      const scale = targetWidth / img.width
      const w = targetWidth
      const h = Math.round(img.height * scale)
      const c = document.createElement('canvas')
      c.width = w; c.height = h
      const ctx = c.getContext('2d')!
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, w, h)
      resolve(c.toDataURL('image/jpeg', 0.9))
    }
    img.onerror = () => resolve(dataUrl)
    img.src = dataUrl
  })
}

async function onCapture(imageData: string) {
  const side = activeSide.value
  scanStatus.value = 'Processing…'
  showScanner.value = false
  const resized = await resizeImage(imageData)
  if (disposed) return

  let result: any
  try {
    result = await Promise.race([
      scanCard(resized, (pct) => {
        if (disposed) return
        scanStatus.value = pct < 100 ? `Reading card… ${pct}%` : 'Identifying card…'
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 45000)),
    ])
  } catch (e: any) {
    if (disposed) return
    scanStatus.value = ''
    scanError.value = e?.message === 'timeout'
      ? 'Scan timed out. Try search instead.'
      : 'Could not identify card. Try search instead.'
    focus('trade-manual-after-scan')
    return
  }

  if (disposed) return
  scanStatus.value = ''
  if (!result || result.candidates.length === 0) {
    const guess = (result?.usedQuery || '').trim()
    if (guess.length >= 2) {
      // Hand the OCR text to the search box — fixing a few wrong characters
      // beats retaking the photo, especially on phones.
      openSearch(side)
      searchQuery.value = guess
      scanHint.value = 'Scanned text below — fix any wrong characters.'
      doSearch()
    } else {
      scanError.value = 'Could not read any text on the card. Try more light or find the card by name.'
      focus('trade-manual-after-scan')
    }
    return
  }

  if (result.candidates.length === 1 && result.ocrConfidence > 15) {
    const c = result.candidates[0]
    tradeStore.addToSide(side, {
      id: c.id,
      name: c.name,
      setName: c.setName,
      number: c.number,
      imageUrl: c.image,
      marketPrice: c.price ?? null,
      game: c.game,
    })
    focus('trade-scan-' + activeSide.value)
    return
  }

  scanCandidates.value = result.candidates.map((c: any) => ({
    id: c.id,
    name: c.name,
    set: c.setName || c.set || '',
    number: c.number,
    image: c.image,
    price: c.price,
    game: c.game,
  })) as SearchResult[]
  showScanResults.value = true
  focus('trade-candidate-close')
}

function addScannedCard(card: SearchResult) {
  tradeStore.addToSide(activeSide.value, {
    id: card.id,
    name: card.name,
    setName: card.set,
    number: card.number,
    imageUrl: card.image,
    marketPrice: card.price ?? null,
    game: card.game,
  })
  showScanResults.value = false
  scanCandidates.value = []
}

function dismissError() {
  scanError.value = ''
  focus('trade-scan-' + activeSide.value)
}

function closeScanResults() {
  showScanResults.value = false
  scanCandidates.value = []
  scanError.value = ''
  focus('trade-scan-' + activeSide.value)
}

function onScannerClose() {
  showScanner.value = false
  scanStatus.value = ''
  focus('trade-scan-' + activeSide.value)
}

function onSearchAfterError() {
  scanError.value = ''
  openSearch(activeSide.value)
}

function onSearchInput() {
  clearSearchWork()
  const q = searchQuery.value.trim()
  searchResults.value = []
  if (q.length < 2) return
  const cacheKey = `${searchCategory.value}:${q}`
  if (searchCache.has(cacheKey)) {
    searchResults.value = searchCache.get(cacheKey)!
    searchFinished.value = true
    return
  }
  searchBusy.value = true
  searchTimer = setTimeout(doSearch, 150)
}

async function doSearch() {
  const q = searchQuery.value.trim()
  const cat = searchCategory.value
  const side = showSearch.value
  const seq = ++searchSequence
  if (q.length < 2 || !side) return
  searchBusy.value = true
  try {
    const res = await smartSearch(q, { pageSize: 30, sealedLimit: 30, sealedOnly: cat === 'sealed' })
    if (seq !== searchSequence || showSearch.value !== side) return
    const cards = ((cat === 'sealed' ? res.sealed : res.cards) || []) as SearchResult[]
    searchCache.set(`${cat}:${q}`, cards)
    if (searchCache.size > 50) {
      const first = searchCache.keys().next().value
      if (first) searchCache.delete(first)
    }
    searchResults.value = cards
  } catch {
    if (seq === searchSequence) searchResults.value = []
  } finally {
    if (seq === searchSequence) {
      searchBusy.value = false
      searchFinished.value = true
    }
  }
}

function addCard(card: SearchResult) {
  if (!canGrade(card)) {
    tradeStore.addToSide(activeSide.value, {
      id: card.id, name: card.name, setName: card.set, number: card.number,
      imageUrl: card.image, marketPrice: card.price ?? null, game: card.game, sealed: !!card.sealed,
    })
    searchQuery.value = ''
    searchResults.value = []
    searchFinished.value = false
    focus('trade-search-' + activeSide.value)
    return
  }

  pendingCard.value = card
  pendingGraded.value = false
  pendingGradeCompany.value = 'PSA'
  pendingGrade.value = '9'
  focus('trade-grade-cancel')
}

function confirmAddCard() {
  const card = pendingCard.value
  if (!card) return
  tradeStore.addToSide(activeSide.value, {
    id: card.id,
    name: card.name,
    setName: card.set,
    number: card.number,
    imageUrl: card.image,
    marketPrice: card.price ?? null,
    game: card.game,
    graded: pendingGraded.value,
    gradeCompany: pendingGraded.value ? pendingGradeCompany.value : undefined,
    grade: pendingGraded.value ? pendingGrade.value : undefined,
  })
  pendingCard.value = null
  searchQuery.value = ''
  searchResults.value = []
  searchFinished.value = false
  focus('trade-search-' + activeSide.value)
}

function cancelAddCard() {
  pendingCard.value = null
  focus('trade-search-' + activeSide.value)
}

onBeforeUnmount(() => { disposed = true; clearSearchWork() })
onMounted(async () => {
  if (!tradeStore.initialized) await tradeStore.init()
})
</script>

<template>
  <!-- Scanner overlay -->
  <Teleport to="body">
    <transition name="fade">
      <div v-if="showScanner" class="modal-overlay" style="padding:0;align-items:stretch;background:#000" @click.self="onScannerClose">
        <CameraViewfinder @capture="onCapture" @close="onScannerClose" />
      </div>
    </transition>
  </Teleport>

  <!-- Processing overlay -->
  <Teleport to="body">
    <transition name="fade">
      <div v-if="scanStatus" class="modal-overlay scan-processing-overlay" role="status">
        <div class="scan-status-overlay">
          <div class="spinner" />
          <span>{{ scanStatus }}</span>
        </div>
      </div>
    </transition>
  </Teleport>

  <div class="trade-analyzer">
    <p v-if="!tradeStore.initialized" role="status" class="trade-hint">Opening your trade draft…</p>
    <div :inert="!tradeStore.initialized || pendingCard || showScanResults || showScanner || scanStatus ? true : undefined">
      <header class="trade-header">
        <router-link :to="back.to" class="return-link">← {{ back.label }}</router-link>
        <h1 class="section-title">Trade Analyzer</h1>
        <p>Compare what you give and what you get. This draft never changes your stock or logs a deal.</p>
      </header>

      <section class="card trade-summary" aria-label="Trade comparison">
        <div class="trade-totals">
          <div v-for="side in sides" :key="side.id">
            <button :id="'trade-jump-' + side.id" type="button" class="jump-side" @click="focus('trade-find-' + side.id)">
              {{ side.title }} <span aria-hidden="true">↓</span>
            </button>
            <strong class="side-value">{{ hasKnownValue(side.id) ? fmt(compare[side.id].cents) : '—' }}</strong>
            <small>{{ sideStatus(side.id) }}</small>
          </div>
        </div>
        <div
          v-if="canCompare && combined > 0"
          class="fairness-meter"
          role="img"
          :aria-label="`You give ${fairnessPctA.toFixed(0)}% of total value, you get ${(100 - fairnessPctA).toFixed(0)}%`"
        >
          <div class="fairness-a" :style="{ width: fairnessPctA + '%' }"></div>
          <div class="fairness-b"></div>
          <span class="fairness-tick" aria-hidden="true"></span>
        </div>
        <div class="delta-bar" role="status">
          <strong v-if="canCompare">{{ fmt(Math.abs(effectiveDelta)) }} difference</strong>
          <span>{{ deltaLabel }}</span>
        </div>
        <small v-if="missingQuotes > 0" class="quote-note">{{ missingQuotes }} without a quote. Subtotals exclude unpriced items.</small>
      </section>

      <div class="trade-split">
        <section v-for="side in sides" :key="side.id" class="card side-card" :aria-labelledby="'trade-side-' + side.id">
          <div class="side-header">
            <h2 :id="'trade-side-' + side.id">{{ side.title }}</h2>
            <button
              v-if="compare[side.id].hasEntries"
              type="button"
              class="btn btn-ghost trade-small"
              :aria-label="'Clear ' + side.short"
              @click="clearSide(side.id); focus('trade-find-' + side.id)"
            >Clear side</button>
          </div>

          <div class="side-actions">
            <button
              :id="'trade-find-' + side.id"
              type="button"
              class="btn btn-primary"
              :aria-expanded="showSearch === side.id"
              @click="showSearch === side.id ? closeSearch() : openSearch(side.id)"
            ><RbIcon name="magnifier" :size="16" /> Find a card</button>
            <button
              :id="'trade-scan-' + side.id"
              type="button"
              class="btn btn-secondary"
              @click="openScanner(side.id)"
            ><RbIcon name="camera" :size="16" /> Scan</button>
          </div>

          <div v-if="showSearch === side.id" class="search-panel" @keydown.esc.stop="closeSearch">
            <div class="search-category-toggle" aria-label="Item type" role="group">
              <button type="button" :class="['btn', searchCategory === 'cards' ? 'btn-primary' : 'btn-ghost']" :aria-pressed="searchCategory === 'cards'" @click="switchCategory('cards')">Cards</button>
              <button type="button" :class="['btn', searchCategory === 'sealed' ? 'btn-primary' : 'btn-ghost']" :aria-pressed="searchCategory === 'sealed'" @click="switchCategory('sealed')">Sealed</button>
            </div>
            <div v-if="scanHint" class="scan-hint-chip"><RbIcon name="camera" :size="14" /> {{ scanHint }}</div>
            <label class="trade-field">
              {{ searchCategory === 'cards' ? 'Name, set or card number' : 'Product or set name' }}
              <input
                :id="'trade-search-' + side.id"
                v-model="searchQuery"
                type="search"
                autocomplete="off"
                class="input"
                @input="onSearchInput"
              />
            </label>
            <p v-if="searchBusy" class="trade-hint" role="status">Searching…</p>
            <p v-else-if="searchFinished && !searchResults.length" class="trade-hint" role="status">No matches. Try the set and number, or check your connection.</p>
            <div v-if="searchResults.length" class="search-results">
              <button
                v-for="card in searchResults"
                :key="card.game + ':' + card.id"
                type="button"
                class="search-result-row"
                @click="addCard(card)"
              >
                <img decoding="async" loading="lazy" v-if="card.image" :src="card.image" alt="" class="search-result-thumb" @error="$event.target.style.display='none'" />
                <span class="search-result-info">
                  <span class="search-result-name">{{ card.name }}</span>
                  <span class="search-result-sub">{{ [card.set, card.number && '#' + card.number].filter(Boolean).join(' · ') }}</span>
                </span>
                <small>{{ catalogMoney(card.price) }}</small>
              </button>
            </div>
          </div>

          <div v-if="storeSide(side.id).items.length === 0" class="trade-empty">No cards or sealed products yet.</div>
          <ul v-else class="card-list trade-items">
            <li v-for="card in storeSide(side.id).items" :key="card.tradeId" class="card-row">
              <img decoding="async" loading="lazy" v-if="card.imageUrl" :src="card.imageUrl" alt="" class="card-thumb" draggable="false" @error="$event.target.style.display='none'" />
              <div class="card-row-info">
                <div class="card-row-name">{{ card.name }}</div>
                <div class="card-row-sub">{{ [card.setName, card.number && '#' + card.number, card.sealed && 'Sealed', card.quantity > 1 && '×' + card.quantity].filter(Boolean).join(' · ') }}</div>
                <button
                  v-if="canGrade(card)"
                  type="button"
                  :class="['grade-badge', !card.graded && 'ungraded']"
                  :aria-expanded="activeGradeCard === card.tradeId"
                  :aria-label="`${card.graded ? 'Edit' : 'Add'} grade for ${card.name}`"
                  @click="activeGradeCard = activeGradeCard === card.tradeId ? null : card.tradeId"
                >{{ card.graded ? card.gradeCompany + ' ' + card.grade : 'Add grade' }}</button>
                <div v-if="activeGradeCard === card.tradeId && canGrade(card)" class="grade-picker">
                  <label class="grade-toggle"><input type="checkbox" :checked="card.graded" @change="tradeStore.updateCardGrade(side.id, card.tradeId, { graded: !card.graded, gradeCompany: card.gradeCompany || 'PSA', grade: card.grade || '9' })" />Graded</label>
                  <div v-if="card.graded" class="grade-selects">
                    <label>Grader<select :value="card.gradeCompany" @change="tradeStore.updateCardGrade(side.id, card.tradeId, { graded: true, gradeCompany: ($event.target as HTMLSelectElement).value, grade: (GRADES[($event.target as HTMLSelectElement).value] || []).includes(card.grade) ? card.grade : '9' })">
                      <option v-for="co in GRADE_COMPANIES" :key="co" :value="co">{{ co }}</option>
                    </select></label>
                    <label>Grade<select :value="card.grade" @change="tradeStore.updateCardGrade(side.id, card.tradeId, { graded: true, gradeCompany: card.gradeCompany || 'PSA', grade: ($event.target as HTMLSelectElement).value })">
                      <option v-for="g in GRADES[card.gradeCompany] || []" :key="g" :value="g">{{ g }}</option>
                    </select></label>
                  </div>
                </div>
              </div>
              <div class="line-value">
                <b>{{ fmt(tradeLineCents(card)) }}</b>
                <small v-if="card.graded && tradeLineCents(card) != null">Grade estimate</small>
              </div>
              <button type="button" class="btn btn-ghost btn-icon trade-small" :aria-label="`Remove ${card.name}`" @click="tradeStore.removeFromSide(side.id, card.tradeId); focus('trade-find-' + side.id)">×</button>
            </li>
          </ul>

          <label class="cash-field">
            <span>Cash added <small>(USD, optional)</small></span>
            <input
              :value="cashValue(side.id)" type="text" inputmode="decimal" autocomplete="off"
              class="input" placeholder="0.00" :aria-invalid="cashInvalid(side.id)"
              :aria-describedby="cashInvalid(side.id) ? 'trade-cash-error-' + side.id : undefined"
              @input="setCash(side.id, $event)"
            />
          </label>
          <p v-if="cashInvalid(side.id)" :id="'trade-cash-error-' + side.id" class="trade-hint" role="alert">Enter an amount from $0 to $100,000 with up to two decimal places.</p>
        </section>
      </div>

      <footer class="trade-footer">
        <small>Catalog prices are estimates, not sale prices. Grade estimates use a multiplier on a raw card quote, not a slab sale. Drafts stay on this device.</small>
        <button v-if="compare.A.hasEntries || compare.B.hasEntries || cashError" type="button" class="btn btn-secondary"
          @click="resetTrade(); focus('trade-find-A')">Reset trade</button>
      </footer>
    </div>

    <!-- Scan error notification -->
    <transition name="fade">
      <div v-if="scanError" class="scan-error" role="alert">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
        <span style="flex:1">{{ scanError }}</span>
        <button id="trade-manual-after-scan" class="btn btn-sm" style="flex-shrink:0" @click="onSearchAfterError">Find manually</button>
        <button class="btn btn-ghost btn-icon btn-sm" style="flex-shrink:0;color:var(--danger)" aria-label="Dismiss scan issue" @click="dismissError">✕</button>
      </div>
    </transition>

    <!-- Scan candidates picker -->
    <transition name="fade">
      <div v-if="showScanResults" class="modal-overlay" @click.self="closeScanResults" @keydown.esc.stop="closeScanResults" @keydown.tab="keepModalFocus">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="trade-scan-title" style="max-width:480px">
          <div class="modal-header">
            <h3 id="trade-scan-title">Select a card</h3>
            <button id="trade-candidate-close" type="button" aria-label="Close scan results" class="btn btn-ghost btn-icon" @click="closeScanResults">✕</button>
          </div>
          <div class="modal-body">
            <div v-if="scanCandidates.length > 0" class="scan-candidate-list">
              <button
                v-for="card in scanCandidates"
                :key="card.game + ':' + card.id"
                class="scan-candidate-row"
                type="button"
                @click="addScannedCard(card)"
              >
                <img decoding="async" loading="lazy" v-if="card.image" :src="card.image" alt="" class="search-result-thumb" @error="$event.target.style.display='none'" />
                <div class="search-result-info">
                  <div class="search-result-name">{{ card.name }}</div>
                  <div class="search-result-sub">{{ card.set }} &middot; #{{ card.number }}</div>
                </div>
                <span class="font-bold font-mono" style="font-size:12px;flex-shrink:0">
                  {{ catalogMoney(card.price) }}
                </span>
              </button>
            </div>
            <p v-else class="text-secondary" style="font-size:13px">No candidates found.</p>
          </div>
          <div class="modal-footer">
            <button class="btn btn-secondary" @click="closeScanResults(); openSearch(activeSide)">Search Manually</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Grading prompt modal -->
    <transition name="fade">
      <div v-if="pendingCard" class="modal-overlay" @click.self="cancelAddCard" @keydown.esc.stop="cancelAddCard" @keydown.tab="keepModalFocus">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="trade-add-title" style="max-width:400px">
          <div class="modal-header">
            <h3 id="trade-add-title">Add to {{ activeSide === 'A' ? 'your side' : 'their side' }}</h3>
            <button id="trade-grade-cancel" type="button" aria-label="Close card confirmation" class="btn btn-ghost btn-icon" @click="cancelAddCard">✕</button>
          </div>
          <div class="modal-body">
            <div class="grade-pending-preview">
              <img v-if="pendingCard.image" :src="pendingCard.image" alt="" class="grade-pending-thumb" />
              <div>
                <div style="font-weight:500;font-size:14px">{{ pendingCard.name }}</div>
                <div style="font-size:12px;color:var(--text-muted)">{{ pendingCard.set }} · #{{ pendingCard.number }}</div>
                <div style="font-size:14px;font-weight:600;margin-top:4px">{{ catalogMoney(pendingCard.price) }}</div>
              </div>
            </div>
            <label class="grade-toggle" style="margin-top:12px">
              <input type="checkbox" v-model="pendingGraded" />
              This card is graded
            </label>
            <!-- Physical key-caps: the selected key sits pressed-in, and the
                 shown price recomputes the instant a grade is pressed —
                 teaching the multiplier system through touch -->
            <div v-if="pendingGraded" style="margin-top:10px">
              <div class="keycap-row">
                <button v-for="c in GRADE_COMPANIES" :key="c" type="button" class="keycap" :aria-pressed="pendingGradeCompany === c" :class="{ selected: pendingGradeCompany === c }" @click="pendingGradeCompany = c; if (!(GRADES[c] || []).includes(pendingGrade)) pendingGrade = '9'">{{ c }}</button>
              </div>
              <div class="keycap-row" style="margin-top:8px">
                <button v-for="g in GRADES[pendingGradeCompany] || []" :key="g" type="button" class="keycap keycap-sm" :aria-pressed="pendingGrade === g" :class="{ selected: pendingGrade === g }" @click="pendingGrade = g">{{ g }}</button>
              </div>
              <div class="grade-live-price" aria-live="polite">
                {{ pendingGradeCompany }} {{ pendingGrade }}:
                <strong>{{ pendingCard.price == null ? 'No quote' : catalogMoney(pendingCard.price * gradeMultiplier(pendingGradeCompany, pendingGrade)) }}</strong>
                <span v-if="pendingCard.price != null" class="grade-mult">estimated from raw</span>
              </div>
            </div>
          </div>
          <div class="modal-footer" style="gap:8px">
            <button class="btn btn-secondary" @click="cancelAddCard">Cancel</button>
            <button class="btn btn-primary" @click="confirmAddCard">Add card</button>
          </div>
        </div>
      </div>
    </transition>

  </div>
</template>

<style scoped>
.trade-analyzer {
  max-width: 960px;
  margin: 0 auto;
  padding: 0 16px 32px;
}

.trade-header {
  display: grid;
  align-items: start;
  gap: 4px;
  padding: 10px 0 16px;
  border: 0;
  background: transparent;
}
.trade-header h1, .trade-header p { margin: 0; }
.trade-header h1 { font-size: clamp(1.35rem, 4vw, 2.1rem); line-height: 1.16; }
.trade-header p, .trade-hint { color: var(--text-muted); font-size: .89rem; }
.return-link {
  display: flex;
  align-items: center;
  width: fit-content;
  min-height: 44px;
  color: var(--text-primary);
  font-weight: 660;
}
.trade-summary {
  padding: clamp(12px, 3vw, 20px);
  margin-bottom: 14px;
}
.trade-totals {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.trade-totals > div {
  display: grid;
  min-width: 0;
  background: var(--bg-hover);
  border-radius: var(--radius);
  padding: 4px 10px 8px;
}
.jump-side {
  width: fit-content;
  min-height: 44px;
  text-align: left;
  background: transparent;
  font-weight: 720;
  color: var(--text-primary);
}
.jump-side:hover { text-decoration: underline; }
.side-value {
  font-size: clamp(1.1rem, 4vw, 1.8rem);
  line-height: 1.14;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.trade-totals small, .line-value small, .quote-note, .trade-footer small {
  color: var(--text-muted);
}
.delta-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; margin-top: 8px; }
.delta-bar strong, .delta-bar span { overflow-wrap: anywhere; }

.trade-split {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  align-items: start;
}
@media (max-width: 720px) {
  .trade-split { grid-template-columns: minmax(0, 1fr); }
}
.side-card {
  min-width: 0;
  padding: clamp(10px, 2.5vw, 16px);
}
.side-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  min-height: 44px;
}
.side-header h2 { font-weight: 800; font-size: 1.1rem; margin: 0; }
.trade-small.btn { min-height: 44px; }
.trade-empty { margin: 13px 0; color: var(--text-muted); }
.card-list.trade-items { list-style: none; padding: 0; margin: 8px 0; }
.line-value { text-align: end; font-variant-numeric: tabular-nums; font-size: .85rem; max-width: 24%; overflow-wrap: anywhere; }
.line-value small { display: block; font-size: .68rem; }
.trade-footer { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 14px; }
.trade-footer small { flex: 1 1 200px; }
.trade-field, .cash-field { display: grid; gap: 4px; font-weight: 650; font-size: .82rem; }
.cash-field { max-width: 16rem; margin-top: 10px; }
.cash-field small { font-weight: 500; }
.trade-field input, .cash-field input { width: 100%; min-height: 44px; }
.trade-field input, .cash-field input, .side-actions button { scroll-margin-top: 72px; scroll-margin-bottom: 86px; }

.card-list {
  display: flex;
  flex-direction: column;
}

.card-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border-subtle);
}
.card-row:last-child { border-bottom: none; }

.card-thumb {
  width: 40px;
  height: 56px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  object-fit: cover;
  flex-shrink: 0;
}

.card-row-info {
  flex: 1;
  min-width: 0;
}

.card-row-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.card-row-sub {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 1px;
}

.side-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 4px;
}
.side-actions .btn { min-height: 44px; }

/* Search panel */
.search-panel {
  margin-top: 10px;
}

/* Scan hint chip — yellow fill, ink border */
.scan-hint-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  margin-bottom: 8px;
  background: var(--accent);
  border: var(--bw) solid var(--on-accent);
  border-radius: 8px;
  box-shadow: var(--shadow-pressed);
  font-size: 12px;
  font-weight: 700;
  color: var(--on-accent);
}

.search-results {
  margin-top: 8px;
  max-height: 240px;
  overflow-y: auto;
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius);
  background: var(--bg-card);
  box-shadow: var(--shadow-xs);
}

.search-result-row, .scan-candidate-row {
  width: 100%;
  min-height: 44px;
  text-align: left;
  color: var(--text-primary);
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  cursor: pointer;
  transition: background 0.15s, transform 0.12s;
  background: var(--bg-card);
  border-bottom: 1px solid var(--border-subtle);
}
.search-result-row:last-child { border-bottom: none; }
.search-result-row:hover { background: var(--bg-hover); }
.search-result-row:focus-visible, .scan-candidate-row:focus-visible { outline-offset: -3px; }
.search-result-row small { flex: 0 0 auto; max-width: 33%; overflow-wrap: anywhere; }

.search-result-thumb {
  width: 28px;
  height: 40px;
  border-radius: 4px;
  border: 1px solid var(--border-subtle);
  object-fit: cover;
  flex-shrink: 0;
}

.search-result-info {
  display: grid;
  flex: 1;
  min-width: 0;
}

.search-result-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.search-result-sub {
  font-size: 10px;
  color: var(--text-muted);
  margin-top: 1px;
}

.scan-photo-preview {
  margin-bottom: 16px;
  border-radius: var(--radius);
  overflow: hidden;
  border: var(--bw) solid var(--ink);
  background: var(--bg-card);
  display: flex;
  align-items: center;
  justify-content: center;
  max-height: 200px;
}
.scan-photo-preview img {
  max-width: 100%;
  max-height: 200px;
  object-fit: contain;
}

.scan-candidate-list {
  max-height: 280px;
  overflow-y: auto;
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius);
  background: var(--bg-card);
  box-shadow: var(--shadow-xs);
}

.scan-candidate-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  cursor: pointer;
  transition: background 0.15s, transform 0.12s;
  background: var(--bg-card);
  border-bottom: 1px solid var(--border-subtle);
}
.scan-candidate-row:last-child { border-bottom: none; }
.scan-candidate-row:hover { background: var(--bg-hover); transform: translateY(-1px); }

.scan-error {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  margin-bottom: 16px;
  background: var(--danger-dim);
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius);
  box-shadow: var(--shadow-sm);
  color: var(--ink);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.scan-status-overlay {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  padding: 28px 36px;
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow);
  color: var(--ink);
  font-size: 15px;
  font-weight: 700;
}

.scan-processing-overlay {
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0,0,0,0.85);
  z-index: 1000;
}

/* Grade picker */
.grade-badge {
  display: inline-flex;
  align-items: center;
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--accent);
  border: 1.5px solid var(--on-accent);
  color: var(--on-accent);
  cursor: pointer;
  min-height: 44px;
  vertical-align: middle;
  margin-top: 3px;
  letter-spacing: 0.3px;
}
.grade-badge.ungraded {
  background: var(--bg-card);
  border-color: var(--border-subtle);
  color: var(--text-secondary);
  font-weight: 600;
}
.grade-picker {
  margin-top: 6px;
  padding: 8px 10px;
  background: var(--bg-hover);
  border-radius: var(--radius);
  border: 1px solid var(--border-subtle);
}
.grade-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-primary);
  cursor: pointer;
}
.grade-toggle input { margin: 0; }
.grade-selects {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}
.grade-selects label { display: grid; gap: 4px; }
.grade-selects select {
  min-height: 44px;
  font-size: 12px;
  padding: 3px 6px;
  border: var(--bw) solid var(--ink);
  border-radius: 8px;
  background: var(--bg-card);
  color: var(--text-primary);
}

/* Grade pending preview */
.grade-pending-preview {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  background: var(--bg-hover);
  border-radius: var(--radius);
  border: 1px solid var(--border-subtle);
}
.grade-pending-thumb {
  width: 48px;
  height: 68px;
  border-radius: var(--radius);
  object-fit: cover;
  flex-shrink: 0;
}

/* Search category toggle */
.search-category-toggle {
  display: flex;
  gap: 4px;
  margin-bottom: 6px;
}
.search-category-toggle .btn {
  font-size: 12px;
  padding: 4px 12px;
  min-height: 44px;
}

@media (max-width: 640px) {
  .trade-analyzer { padding: 0 8px 22px; }
  .card-row { gap: 5px; }
  .card-thumb { width: 30px; height: 42px; }
  .card-row-name { font-size: 13px; }
}
@media (max-width: 320px) {
  .side-actions .btn { padding-inline: 7px; }
  .card-row { flex-wrap: wrap; }
  .card-row-info { flex: 1 1 40%; }
}

/* ── Fairness meter ─────────────────────────────────────────────────── */
.fairness-meter {
  position: relative;
  display: flex;
  height: 16px;
  margin: 10px 0 14px;
  border: var(--bw) solid var(--ink);
  border-radius: 999px;
  overflow: hidden;
  background: var(--bg-card);
}
.fairness-a { background: var(--info); border-right: var(--bw) solid var(--ink); transition: width 0.25s ease; }
.fairness-b { flex: 1; background: var(--accent); }
.fairness-tick {
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--ink);
  opacity: 0.35;
}
@media (prefers-reduced-motion: reduce) {
  .fairness-a { transition: none; }
}


.keycap-row { display: flex; gap: 6px; flex-wrap: wrap; }
.keycap-sm { min-height: 44px; padding: 6px 11px; font-size: 12.5px; }
.grade-live-price { margin-top: 10px; font-size: 13.5px; }
.grade-mult { color: var(--text-secondary); font-size: 12px; margin-left: 4px; }

</style>
