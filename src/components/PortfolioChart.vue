<template>
  <section class="portfolio-chart-wrapper" aria-label="Value History">
    <div class="chart-top">
      <h2 class="section-title">Value History</h2>
      <div v-if="measured.length" class="chart-controls" role="group" aria-label="Time period">
        <button v-for="r in ranges" :key="r.value" class="range-btn"
          :class="{ active: activeRange === r.value }" :aria-pressed="activeRange === r.value"
          @click="activeRange = r.value">{{ r.label }}</button>
      </div>
    </div>
    <p v-if="pending" class="history-note" role="status">Checking recorded prices: {{ measured.length - pending }} of {{ measured.length }} holdings checked.</p>
    <template v-if="measured.length">
      <p v-if="sealedShelf && selected.source !== 'saved'" class="history-note history-source" aria-live="polite">
        Recorded guides available for {{ exactCount }} of {{ measured.length }} sealed holdings.
      </p>
      <p v-if="filtered.length" class="history-note history-coverage" aria-live="polite">
        <strong>{{ sourceLabel }}</strong> ·
        {{ selected.covered }} of {{ selected.total }} {{ selected.total === 1 ? 'holding' : 'holdings' }}
        · {{ filtered.length }} recorded {{ filtered.length === 1 ? 'date' : 'dates' }}
        <template v-if="filtered.length > 1"> · {{ dateText(filtered[0].x) }} to {{ dateText(filtered.at(-1).x) }}</template>
      </p>
      <p v-if="partial" class="history-note history-scope">
        <strong>Matched holdings only.</strong> This history is not the full shelf estimate.
      </p>
      <p v-if="sealedShelf && selected.source !== 'saved' && filtered.length > 1" class="history-note guide-change">
        Change between these dates: <strong>{{ signedMoney(guideChange) }}</strong>
      </p>
      <span v-if="filtered.length > 1" class="sr-only history-endpoints">
        {{ dateText(filtered[0].x) }} {{ money(filtered[0].y) }} to {{ dateText(filtered.at(-1).x) }} {{ money(filtered.at(-1).y) }}
      </span>
      <apexchart v-if="filtered.length > 1" type="area" :height="Math.max(height, 280)"
        :options="chartOptions" :series="chartSeries" />
      <div v-else-if="filtered.length === 1" class="history-empty single-observation" role="status">
        <span class="single-observation-dot" aria-hidden="true"></span>
        <div>
          <strong>One dated observation. A trend needs two dates.</strong>
          <p>{{ partial ? 'Matched holdings subtotal' : 'Recorded value' }}: {{ money(filtered[0].y) }} · {{ dateText(filtered[0].x) }}</p>
        </div>
      </div>
      <p v-else-if="!pending" class="history-empty" role="status">{{ emptyMessage }}</p>
      <button v-if="filtered.length < 2 && hasRecorded && activeRange !== 'all'"
        type="button" class="range-btn" @click="activeRange = 'all'">View all dates</button>
      <p v-if="filtered.length" class="history-note">
        Dates are UTC. The same holdings and current quantities are used at every point.
        <template v-if="selected.source === 'saved'">
          Older snapshots may include purchase costs. These are saved shelf estimates, not verified historical market prices.
        </template>
        <template v-else-if="sealedShelf"> These are archived price guides, not completed sales.</template>
        <template v-else-if="filtered.length > 1">The line connects recorded dates only. Conflicting prices for the same day are omitted.</template>
      </p>
      <button v-if="hasSaved" type="button" class="history-source-action" @click="toggleSource">
        {{ selected.source === 'saved' ? 'View recorded prices instead' : 'View saved shelf estimates instead' }}
      </button>
    </template>
  </section>
</template>

<script setup>
import { ref, shallowRef, watch, onMounted, onBeforeUnmount, computed } from 'vue'
import { DAY, exactSeries, mergeObservedPrices, mergeSealedObservations, readHistoryLots, savedShelfEstimates, selectShelfHistory } from '../utils/portfolioHistory'
import { estimatedTotal, exactCurrentObservation, lotQuantity, matchesSavedObservation, money, signedMoney } from '../utils/shelfValuation.js'
import { fetchPriceHistory, itemHistoryRef } from '../services/priceHistory'
import { fetchSealedHistory } from '../services/sealedHistory.js'
import { usePortfolioStore } from '../stores/portfolio'

const store = usePortfolioStore()

const props = defineProps({
  portfolios: { type: Array, required: true },
  height: { type: Number, default: 300 }
})

const pending = ref(0)
const chartSeries = ref([])
const activeRange = ref('all')
const measured = shallowRef([])
const preferredSource = ref(null)
const sealedShelf = computed(() => measured.value.length > 0 && measured.value.every(lot => lot.type === 'sealed'))
const exactCount = computed(() => measured.value.filter(lot => lot.exact.length > 0).length)
const hasSaved = computed(() => measured.value.some(lot => lot.saved.length > 0))
const basis = computed(() => preferredSource.value || (sealedShelf.value ? 'exact' : 'auto'))
const selected = computed(() => selectShelfHistory(measured.value, activeRange.value, Date.now(), basis.value))
const filtered = computed(() => selected.value.points)
const hasRecorded = computed(() => exactCount.value > 0 || hasSaved.value)
const partial = computed(() => filtered.value.length > 0 && selected.value.covered < selected.value.total)
const sourceLabel = computed(() => selected.value.source === 'saved'
  ? 'Saved shelf estimates'
  : sealedShelf.value ? 'Archived sealed prices' : 'Recorded prices')
const emptyMessage = computed(() => {
  if (selected.value.source === 'saved') return 'No saved shelf estimates in this period.'
  if (exactCount.value) return 'No recorded prices in this period.'
  return 'No dated prices matched these holdings. The current estimates above are not a price history.'
})
function toggleSource() {
  preferredSource.value = selected.value.source === 'saved' ? 'exact' : 'saved'
}
const guideChange = computed(() => filtered.value.length > 1
  ? Math.round((filtered.value.at(-1).y - filtered.value[0].y) * 100) / 100
  : null)
const dateText = ms => new Date(ms).toLocaleDateString(undefined, { timeZone: 'UTC', dateStyle: 'medium' })

const ranges = [
  { label: '7D', value: '7d' },
  { label: '1M', value: '1m' },
  { label: '6M', value: '6m' },
  { label: '1Y', value: '1y' },
  { label: 'All', value: 'all' },
]

// Date format for x-axis labels based on range
const rangeDateFormats = {
  '7d': { format: 'dd MMM' },
  '1m': { format: 'dd MMM' },
  '6m': { format: 'MMM yyyy' },
  '1y': { format: 'MMM yyyy' },
  '3y': { format: 'MMM yyyy' },
}

const dark = () => document.documentElement.dataset.theme === 'dark'
const themeChunk = () => ({
  foreColor: dark() ? '#edf8f5' : '#17282a',
  gridColor: dark() ? '#3a5653' : '#cad8d4',
  labelColor: dark() ? '#aabfba' : '#465c5d',
  tooltipTheme: dark() ? 'dark' : 'light',
  areaFill: dark() ? '#203534' : '#e8f0ed'
})

function buildChartOptions() {
  const t = themeChunk()
  return {
    chart: {
      type: 'area',
      background: 'transparent',
      foreColor: t.foreColor,
      toolbar: { show: false },
      zoom: { enabled: false },
      animations: { enabled: false }
    },
    theme: { mode: t.tooltipTheme },
    dataLabels: { enabled: false },
    stroke: { curve: 'straight', width: 3 },
    fill: {
      type: 'solid',
      colors: [t.areaFill],
      opacity: 1
    },
    colors: [t.labelColor],
    xaxis: {
      type: 'datetime',
      labels: { style: { colors: t.labelColor, fontSize: '11px' } },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      labels: {
        style: { colors: t.labelColor, fontSize: '11px' },
        formatter: (v) => `$${v >= 1000 ? (v/1000).toFixed(1) + 'k' : v?.toFixed(0)}`
      }
    },
    tooltip: {
      theme: t.tooltipTheme,
      x: { format: 'MMM dd, yyyy' },
      y: { formatter: (v) => `$${v?.toFixed(2)}` }
    },
    grid: {
      borderColor: t.gridColor,
      strokeDashArray: 3,
      padding: { left: 4, right: 4 }
    },
    markers: { size: 0, hover: { size: 5 } }
  }
}

const chartOptions = ref(buildChartOptions())

// Re-apply theme colors while preserving range-dependent bits (series color, x-axis format)
function applyTheme() {
  const t = themeChunk()
  const prev = chartOptions.value
  chartOptions.value = {
    ...prev,
    chart: { ...prev.chart, foreColor: t.foreColor },
    theme: { mode: t.tooltipTheme },
    fill: { ...prev.fill, colors: [t.areaFill] },
    xaxis: {
      ...prev.xaxis,
      labels: { ...prev.xaxis.labels, style: { ...prev.xaxis.labels.style, colors: t.labelColor } },
    },
    yaxis: {
      ...prev.yaxis,
      labels: { ...prev.yaxis.labels, style: { ...prev.yaxis.labels.style, colors: t.labelColor } },
    },
    tooltip: { ...prev.tooltip, theme: t.tooltipTheme },
    grid: { ...prev.grid, borderColor: t.gridColor },
  }
}

// Only recorded archive observations and real, saved snapshot rows enter
// the plot. In particular, do not invent purchase dates, range anchors or a
// price for today. Keep unique shelf/lot identity even after an import.
let request = 0
let batchTimer
let availableArchives = new Map()
function historyIdentity({ item, shelfId }) {
  const ref = item.type === 'sealed'
    ? [item.game, item._lang, item.cardData?._lang, item.tcgplayerId, item.upc, item.name, item.setName,
        item.cardData?.name, item.cardData?.set?.name, item.tcgplayerUrl, item.productUrl, item.pcUrl,
        item.imageUrl, item.cardData?.images?.small]
    : [itemHistoryRef(item), item.priceVariant]
  return JSON.stringify([shelfId, item.id, item.type, ref])
}

function measureLot({ item, shelfId }, archive) {
  // Legacy "values" may include purchase costs: older estimates are a
  // separate mode, never market observations for the holding's printing.
  const local = store.snapshots[shelfId] || []
  const observed = local.map(row => row.marketQuotes?.[item.id]).filter(row => matchesSavedObservation(item, row))
  const live = exactCurrentObservation(item)
  const merge = item.type === 'sealed' ? mergeSealedObservations : mergeObservedPrices
  return {
    type: item.type,
    quantity: lotQuantity(item),
    currentCents: Math.round((estimatedTotal(item) ?? 0) * 100),
    exact: merge(archive, observed, live ? [live] : []),
    saved: savedShelfEstimates(local, item.id),
  }
}

async function buildPortfolioHistory() {
  const id = ++request
  clearTimeout(batchTimer)
  batchTimer = null
  const lots = props.portfolios.flatMap(p => p.items.map(item => ({ item, shelfId: p.id })))
  const keys = lots.map(historyIdentity)
  const retained = new Map(keys.filter(key => availableArchives.has(key)).map(key => [key, availableArchives.get(key)]))
  availableArchives = retained
  // Keep the denominator, identities and quantities fixed even while
  // archived quotes are being checked. Never wait to show already valid data.
  const batch = lots.map((lot, slot) => measureLot(lot, retained.get(keys[slot]) || []))
  measured.value = batch.slice()
  pending.value = lots.length
  let remaining = lots.length
  function publish() {
    if (id !== request) return
    batchTimer = null
    measured.value = batch.slice()
    pending.value = remaining
  }
  await readHistoryLots(lots, async ({ item }) => {
    if (item.type === 'sealed') return fetchSealedHistory(item)
    if (item.type === 'card') return exactSeries(await fetchPriceHistory(itemHistoryRef(item)), item.priceVariant)
    return []
  }, (slot, rows) => {
    const key = keys[slot]
    // A temporary source outage must not erase previously verified dates.
    if (rows?.length) retained.set(key, lots[slot].item.type === 'sealed'
      ? mergeSealedObservations(rows, retained.get(key) || [])
      : rows)
    batch[slot] = measureLot(lots[slot], retained.get(key) || [])
    remaining--
    if (!remaining) {
      clearTimeout(batchTimer)
      publish()
    } else if (!batchTimer) {
      batchTimer = setTimeout(publish, 120)
    }
  }, () => id === request)
}

watch([filtered, activeRange], ([display]) => {
  const color = display.length >= 2 && display.at(-1).y < display[0].y
    ? 'var(--danger-text)' : 'var(--rail)'
  // Set x-axis tick format based on range — prevents "hours" showing on 7D/1M
  const span = (display.at(-1)?.x || 0) - (display[0]?.x || 0)
  const dtFmt = rangeDateFormats[activeRange.value] || { format: span <= 180 * DAY ? 'dd MMM' : 'MMM yyyy' }
  let low = Infinity, high = -Infinity
  for (const { y } of display) { low = Math.min(low, y); high = Math.max(high, y) }
  const flat = display.length > 1 && low === high
  const pad = flat ? Math.max(.05, low * .01) : Math.max(.02, (high - low) * .05)
  const precision = (flat ? pad * 2 : high - low) < 20 ? 2 : 0
  const axisDollar = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD',
    minimumFractionDigits: precision, maximumFractionDigits: precision })
  chartOptions.value = {
    ...chartOptions.value,
    colors: [color],
    markers: { ...chartOptions.value.markers, size: display.length <= 12 ? 3 : 0 },
    yaxis: {
      ...chartOptions.value.yaxis,
      min: display.length > 1 ? Math.max(0, low - pad) : undefined,
      max: display.length > 1 ? high + pad : undefined,
      tickAmount: 4,
      labels: { ...chartOptions.value.yaxis.labels, formatter: value => axisDollar.format(value) },
    },
    xaxis: {
      ...chartOptions.value.xaxis,
      labels: {
        ...chartOptions.value.xaxis.labels,
        datetimeFormatter: {
          year: 'yyyy',
          month: dtFmt.format,
          day: dtFmt.format,
          hour: 'HH:mm',
        },
      },
      // Force tick amount for short ranges so dates are evenly spaced
      tickAmount: activeRange.value === '7d' ? 7 : activeRange.value === '1m' ? 6 : undefined,
    },
  }
  chartSeries.value = [{ name: partial.value ? 'Matched holdings' : sourceLabel.value, data: display }]
})

// Debounce rebuild so rapid price refreshes don't trigger multiple full chart rebuilds
let rebuildTimer = null
function debouncedRebuild() {
  clearTimeout(rebuildTimer)
  rebuildTimer = setTimeout(buildPortfolioHistory, 500)
}

// The store replaces edited items. Watching the shelf recursively would
// traverse every holding and rebuild history for an unrelated hunt mark.
watch(() => props.portfolios.map(p => [p.id, ...p.items]), debouncedRebuild)
watch(() => props.portfolios.map(p => store.snapshots[p.id]), debouncedRebuild, { deep: true })
onMounted(() => {
  buildPortfolioHistory()
  window.addEventListener('rarebox-theme', applyTheme)
  window.addEventListener('online', debouncedRebuild)
})
onBeforeUnmount(() => {
  request++
  clearTimeout(batchTimer)
  clearTimeout(rebuildTimer)
  window.removeEventListener('rarebox-theme', applyTheme)
  window.removeEventListener('online', debouncedRebuild)
})
</script>

<style scoped>
.history-endpoints { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.history-note { color: var(--text-secondary); font-size: 12px; line-height: 1.6; }
.history-source, .guide-change { margin-block: 4px; }
.history-scope { padding-left: 8px; border-left: 2px solid var(--rail); margin-block: 4px; }
.history-source-action { min-height: 44px; padding: 6px 0; color: var(--text-primary); text-decoration: underline; background: none; border: none; cursor: pointer; text-align: left; font: inherit; font-size: .78rem; }
.history-empty { padding: 18px 0; max-width: 48ch; }
.single-observation { display: flex; align-items: flex-start; gap: 10px; }
.single-observation-dot { margin-top: .42em; width: .72em; height: .72em; flex-shrink: 0; border-radius: 50%; background: var(--rail); }
.single-observation p { margin: .15em 0 0; color: var(--text-secondary); font-size: .8rem; }

.chart-loading, .chart-nodata {
  flex-direction: column;
  gap: 8px;
}
.chart-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 12px;
  flex-wrap: wrap;
  gap: 8px;
}
@media (max-width: 640px) {
  .chart-top { flex-direction: column; }
  .chart-controls { width: 100%; justify-content: flex-start; overflow-x: auto; }
  .portfolio-value { font-size: 22px; }
  .range-btn { padding: 4px 10px; font-size: 12px; }
}
.portfolio-value { font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; }
.portfolio-change { font-size: 13px; margin-top: 4px; }

.chart-controls { display: flex; flex-wrap: wrap; gap: 4px; align-items: flex-start; }
.range-btn {
  min-height: 44px; min-width: 44px;
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.range-btn:hover { color: var(--text-primary); background: var(--bg-secondary); }
.range-btn.active { background: var(--rail); color: var(--rail-text); box-shadow: var(--shadow-pressed); }
</style>
