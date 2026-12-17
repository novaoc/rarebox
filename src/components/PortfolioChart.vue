<template>
  <section class="portfolio-chart-wrapper" aria-label="Value History">
    <div class="chart-top">
      <h2 class="section-title">Value History</h2>
      <div v-if="!loading && hasRecorded" class="chart-controls" aria-label="Time period">
        <button v-for="r in ranges" :key="r.value" class="range-btn"
          :class="{ active: activeRange === r.value }" :aria-pressed="activeRange === r.value"
          @click="activeRange = r.value">{{ r.label }}</button>
      </div>
    </div>
    <p v-if="loading" class="history-note" role="status">Loading recorded prices…</p>
    <template v-else>
      <p v-if="sealedShelf && !showSaved" class="history-note history-source" aria-live="polite">
        Archived prices available for {{ exactCount }} of {{ measured.length }} sealed holdings.
      </p>
      <p v-if="filtered.length" class="history-note history-coverage" aria-live="polite">
        <strong>{{ sourceLabel }}</strong> ·
        {{ selected.covered }} of {{ selected.total }} {{ selected.total === 1 ? 'holding' : 'holdings' }}
        · {{ filtered.length }} recorded {{ filtered.length === 1 ? 'date' : 'dates' }}
        <template v-if="filtered.length > 1"> · {{ dateText(filtered[0].x) }} to {{ dateText(filtered.at(-1).x) }}</template>
      </p>
      <p v-if="sealedShelf && !showSaved && filtered.length > 1" class="history-note guide-change">
        Change between these dates: <strong>{{ signedMoney(guideChange) }}</strong>
      </p>
      <apexchart v-if="filtered.length > 1" type="area" :height="Math.max(height, 280)"
        :options="chartOptions" :series="chartSeries" />
      <div v-else-if="filtered.length === 1" class="history-empty single-observation" role="status">
        <span class="single-observation-dot" aria-hidden="true"></span>
        <div><strong>{{ money(filtered[0].y) }}</strong> · {{ dateText(filtered[0].x) }}
          <p>One dated observation. A trend needs two dates.</p>
        </div>
      </div>
      <p v-else class="history-empty" role="status">{{ emptyMessage }}</p>
      <button v-if="filtered.length < 2 && hasMoreDates"
        type="button" class="range-btn" @click="activeRange = 'all'">View all dates</button>
      <p v-if="filtered.length && selected.covered < selected.total" class="history-note">
        The line covers only these holdings, not your full shelf value.
      </p>
      <p v-if="filtered.length" class="history-note">
        Dates are UTC. The same holdings and current quantities are used at every point.
        <template v-if="selected.source === 'saved'">
          Older snapshots may include purchase costs. These are saved shelf estimates, not verified historical market prices.
        </template>
        <template v-else-if="sealedShelf"> These are archived price guides, not completed sales.</template>
        <template v-else-if="filtered.length > 1">The line connects recorded dates only. Conflicting prices for the same day are omitted.</template>
      </p>
      <button v-if="sealedShelf && hasSaved" type="button" class="history-source-action"
        :aria-pressed="showSaved" @click="showSaved = !showSaved">
        {{ showSaved ? 'Back to archived sealed prices' : 'View saved shelf estimates instead' }}
      </button>
    </template>
  </section>
</template>

<script setup>
import { ref, watch, onMounted, onBeforeUnmount, computed } from 'vue'
import { DAY, exactSeries, mergeObservedPrices, mergeSealedObservations, savedShelfEstimates, selectShelfHistory } from '../utils/portfolioHistory'
import { estimatedTotal, exactCurrentObservation, lotQuantity, matchesSavedObservation, money, signedMoney } from '../utils/shelfValuation.js'
import { fetchPriceHistory, itemHistoryRef } from '../services/priceHistory'
import { fetchSealedHistory } from '../services/sealedHistory.js'
import { usePortfolioStore } from '../stores/portfolio'

const store = usePortfolioStore()

const props = defineProps({
  portfolios: { type: Array, required: true },
  height: { type: Number, default: 300 }
})

const loading = ref(true)
const chartSeries = ref([])
const activeRange = ref('all')
const measured = ref([])
const showSaved = ref(false)
const sealedShelf = computed(() => measured.value.length > 0 && measured.value.every(lot => lot.type === 'sealed'))
const exactCount = computed(() => measured.value.filter(lot => lot.exact.length > 0).length)
const hasSaved = computed(() => measured.value.some(lot => lot.saved.length > 0))
const basis = computed(() => sealedShelf.value ? (showSaved.value ? 'saved' : 'exact') : 'auto')
const selected = computed(() => selectShelfHistory(measured.value, activeRange.value, Date.now(), basis.value))
const filtered = computed(() => selected.value.points)
const hasRecorded = computed(() => exactCount.value > 0 || hasSaved.value)
const hasMoreDates = computed(() => activeRange.value !== 'all' &&
  selectShelfHistory(measured.value, 'all', Date.now(), basis.value).points.length > filtered.value.length)
const sourceLabel = computed(() => selected.value.source === 'saved'
  ? 'Saved shelf estimates'
  : sealedShelf.value ? 'Archived sealed prices' : 'Recorded prices')
const emptyMessage = computed(() => {
  if (sealedShelf.value) {
    if (showSaved.value) return 'No saved shelf estimates in this period.'
    return exactCount.value ? 'No archived sealed prices in this period.' : 'No archived prices matched these sealed products.'
  }
  return hasRecorded.value ? 'No dated prices or saved estimates in this period.' : 'No dated prices or saved estimates yet.'
})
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
async function buildPortfolioHistory() {
  const id = ++request
  const lots = props.portfolios.flatMap(p => p.items.map(item => ({ item, shelfId: p.id })))
  if (!lots.length) {
    measured.value = []
    loading.value = false
    return
  }
  const records = []
  for (let i = 0; i < lots.length; i += 5) {
    if (request !== id) return
    const batch = await Promise.all(lots.slice(i, i + 5).map(async ({ item, shelfId }) => {
      // Legacy snapshot "values" may be cost fallbacks or a previous grade.
      // Only explicit quotes with a matching identity are safe to combine.
      const local = store.snapshots[shelfId] || []
      const observed = local.map(row => row.marketQuotes?.[item.id])
        .filter(row => matchesSavedObservation(item, row))
      const live = exactCurrentObservation(item)
      let archive = []
      if (item.type === 'card') {
        try {
          const history = await fetchPriceHistory(itemHistoryRef(item))
          archive = exactSeries(history, item.priceVariant)
        } catch { /* Exact archive searches may have no matching series. */ }
      } else if (item.type === 'sealed') {
        archive = await fetchSealedHistory(item)
      }
      const quantity = lotQuantity(item)
      return {
        type: item.type,
        quantity,
        currentCents: Math.round((estimatedTotal(item) ?? 0) * 100),
        exact: (item.type === 'sealed' ? mergeSealedObservations : mergeObservedPrices)(archive, observed, live ? [live] : []),
        saved: savedShelfEstimates(local, item.id),
      }
    }))
    records.push(...batch)
  }
  if (id !== request) return
  measured.value = records
  loading.value = false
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
  chartSeries.value = [{ name: sourceLabel.value, data: display }]
})

// Debounce rebuild so rapid price refreshes don't trigger multiple full chart rebuilds
let rebuildTimer = null
function debouncedRebuild() {
  clearTimeout(rebuildTimer)
  rebuildTimer = setTimeout(buildPortfolioHistory, 500)
}

watch([() => props.portfolios, () => store.snapshots], debouncedRebuild, { deep: true })
onMounted(() => {
  buildPortfolioHistory()
  window.addEventListener('rarebox-theme', applyTheme)
})
onBeforeUnmount(() => {
  request++
  clearTimeout(rebuildTimer)
  window.removeEventListener('rarebox-theme', applyTheme)
})
</script>

<style scoped>
.history-note { color: var(--text-secondary); font-size: 12px; line-height: 1.6; }
.history-source, .guide-change { margin-block: 4px; }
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
