<template>
  <div class="price-chart-wrapper">
    <div v-if="loading" class="chart-loading flex-center">
      <div class="spinner"></div>
    </div>
    <div v-else-if="noData" class="chart-nodata flex-center flex-col">
      <span style="opacity:0.45"><RbIcon name="chart" :size="36" /></span>
      <span class="text-muted mt-2" style="font-size:12px">No price history available for this card</span>
      <span v-if="currentPrice != null" class="mt-2" style="font-size:14px;font-weight:700">
        Price reference: <span class="text-accent">${{ currentPrice?.toFixed(2) }}</span>
      </span>
      <span v-if="currentPrice == null" class="text-muted mt-1" style="font-size:11px">No recorded observations for this printing</span>
    </div>
    <div v-else>
      <div class="chart-header">
        <div class="chart-controls">
          <button
            v-for="r in ranges"
            :key="r.value"
            class="range-btn"
            :class="{ active: activeRange === r.value }"
            :aria-pressed="activeRange === r.value"
            @click="setRange(r.value)"
          >{{ r.label }}</button>
        </div>
        <div v-if="availableVariants.length > 1" class="variant-select-wrapper">
          <select v-model="selectedVariant" class="select select-sm" aria-label="Printing finish" @change="buildSeries">
            <option v-if="!selectedVariant" :value="null" disabled>Select a finish</option>
            <option v-for="v in availableVariants" :key="v" :value="v">
              {{ getVariantLabel(v) }}
            </option>
          </select>
        </div>
      </div>

      <p v-if="priceStats" class="text-muted mt-2" style="font-size:12px" aria-live="polite">
        {{ getVariantLabel(selectedVariant) }} · {{ priceStats.count }} recorded {{ priceStats.count === 1 ? 'date' : 'dates' }} · Range ends {{ priceStats.date }}.
      </p>
      <apexchart v-if="priceStats?.count > 1"
        type="area"
        :height="Math.max(height, 280)"
        :options="chartOptions"
        :series="chartSeries"
      />
      <p v-else-if="priceStats" class="text-muted mt-2" style="font-size:12px" role="status">
        One observation in this range. A trend needs two dates. Try a longer period.
      </p>
      <p v-else class="text-muted mt-2" style="font-size:12px" role="status">
        {{ selectedVariant ? 'No recorded observations for this finish. Choose another finish if shown.' : "Choose a finish to see that printing’s history." }}
      </p>

      <div class="price-stats" v-if="priceStats">
        <div class="price-stat">
          <span class="stat-label">Last recorded · {{ priceStats.date }}</span>
          <span class="stat-val">${{ priceStats.current?.toFixed(2) ?? '—' }}</span>
        </div>
        <div class="price-stat">
          <span class="stat-label">High</span>
          <span class="stat-val text-success">${{ priceStats.high?.toFixed(2) ?? '—' }}</span>
        </div>
        <div class="price-stat">
          <span class="stat-label">Low</span>
          <span class="stat-val text-danger">${{ priceStats.low?.toFixed(2) ?? '—' }}</span>
        </div>
        <div class="price-stat" v-if="priceStats.hasChange">
          <span class="stat-label">{{ rangeLabel }} Change</span>
          <span class="stat-val" :class="priceStats.change >= 0 ? 'text-success' : 'text-danger'">
            <template v-if="priceStats.changePct != null">{{ priceStats.change >= 0 ? '+' : '' }}{{ priceStats.changePct.toFixed(1) }}%</template>
            <template v-else>{{ priceStats.change >= 0 ? '+' : '−' }}${{ Math.abs(priceStats.change).toFixed(2) }}</template>
          </span>
        </div>
      </div>
      <p v-if="selectedVariant" class="text-muted mt-2" style="font-size:11px">
        {{ historySource }}. Historical references, not individual sales.
        <template v-if="priceStats?.count > 1"> The line connects recorded dates. It does not fill in missing values.</template>
        <template v-if="conflictDays"> Dates with conflicting prices are omitted.</template>
      </p>
    </div>
  </div>
</template>

<script setup>
import RbIcon from './icons/RbIcon.vue'
import { ref, watch, computed, onMounted, onBeforeUnmount } from 'vue'
import { observedWindow } from '../utils/portfolioHistory.js'
import { fetchPriceHistory, buildRecordedChartSeries, getVariantLabel } from '../services/priceHistory'

const props = defineProps({
  cardId: { type: String, default: '' },
  // Full card reference for non-Pokémon games / JP: { game, setId, setName, number, cardId, lang, tcgplayerId }
  cardRef: { type: Object, default: null },
  priceVariant: { type: String, default: null },
  currentPrice: { type: Number, default: null },
  height: { type: Number, default: 280 },
  compact: { type: Boolean, default: false }
})

const loading = ref(true)
const noData = ref(false)
const rawHistory = ref(null)
const chartSeries = ref([])
const conflictDays = ref(0)
const availableVariants = ref([])
const selectedVariant = ref(null)
const activeRange = ref('7d')

const historySource = computed(() => {
  const source = rawHistory.value?.sources?.[selectedVariant.value]
  if (source === 'tcgdex') return 'TCGdex archive'
  if (source === 'mixed') return 'Rarebox and TCGdex archives. Rarebox uses TCGplayer via TCGCSV, with median listings where Market Price is missing'
  return 'TCGplayer via TCGCSV. Median listings where Market Price is missing'
})

const rangeLabel = computed(() => {
  const map = { '7d': '7D', '1m': '1M', '6m': '6M', '1y': '1Y', '3y': '3Y' }
  return map[activeRange.value] || 'All'
})

const ranges = [
  { label: '7D', value: '7d' },
  { label: '1M', value: '1m' },
  { label: '6M', value: '6m' },
  { label: '1Y', value: '1y' },
  { label: '3Y', value: '3y' },
]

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
      id: 'price-chart',
      type: 'area',
      background: 'transparent',
      foreColor: t.foreColor,
      toolbar: { show: false },
      zoom: { enabled: true },
      animations: { enabled: true, speed: 400 }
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
        formatter: (v) => `$${v?.toFixed(0)}`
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
      xaxis: { lines: { show: false } },
      yaxis: { lines: { show: true } },
      padding: { left: 0, right: 0 }
    },
    markers: { size: 0, hover: { size: 4 } }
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

const priceStats = computed(() => {
  const data = chartSeries.value?.[0]?.data
  if (!data || data.length === 0) return null

  const prices = data.map(p => p.y).filter(v => v !== null && v !== undefined)
  if (prices.length === 0) return null

  const current = prices[prices.length - 1]
  const first = prices[0]
  const high = Math.max(...prices)
  const low = Math.min(...prices)
  const change = current - first
  const changePct = first > 0 ? (change / first) * 100 : null

  const date = new Date(data[data.length - 1].x).toISOString().slice(0, 10)
  return { current, high, low, change, changePct, date, count: prices.length, hasChange: prices.length > 1 }
})

let requestId = 0
async function load() {
  const id = ++requestId
  loading.value = true
  noData.value = false
  rawHistory.value = null
  chartSeries.value = []
  availableVariants.value = []
  selectedVariant.value = props.priceVariant || null
  try {
    const history = await fetchPriceHistory(props.cardRef || props.cardId)
    if (id !== requestId) return
    rawHistory.value = history
    availableVariants.value = Object.keys(history?.variants || {})
    // Never substitute another finish when the saved printing is absent.
    if (selectedVariant.value && !availableVariants.value.includes(selectedVariant.value)) {
      noData.value = true
      return
    }
    buildSeries()
  } catch {
    if (id === requestId) noData.value = true
  } finally {
    if (id === requestId) loading.value = false
  }
}

function buildSeries() {
  if (!selectedVariant.value && availableVariants.value.length > 1) {
    conflictDays.value = 0
    chartSeries.value = []
    noData.value = false
    return
  }
  const result = buildRecordedChartSeries(rawHistory.value, selectedVariant.value)
  conflictDays.value = result.conflictDays || 0
  selectedVariant.value = result.key || selectedVariant.value
  availableVariants.value = result.availableVariants
  applyRange(result.series)
}

function setRange(range) {
  activeRange.value = range
  buildSeries()
}

function applyRange(allSeries) {
  const display = observedWindow(allSeries || [], activeRange.value)
  // A selected finish with no valid observations must not hide the finish
  // picker when another finish is available. Never substitute it silently.
  noData.value = !display.length && availableVariants.value.length <= 1
  chartSeries.value = [{ name: 'Price reference', data: display }]
  if (!display.length) return

  const color = display.length >= 2
    ? (display[display.length - 1].y >= display[0].y ? '#2fbf71' : '#e4434f')
    : '#4f86f7'

  const dtFmtMap = {
    '7d': 'dd MMM', '1m': 'dd MMM', '6m': 'MMM yyyy', '1y': 'MMM yyyy', '3y': 'MMM yyyy',
  }
  const dtFmt = dtFmtMap[activeRange.value] || 'MMM yyyy'
  chartOptions.value = {
    ...chartOptions.value,
    colors: [color],
    markers: { ...chartOptions.value.markers, size: display.length <= 12 ? 3 : 0 },
    xaxis: {
      ...chartOptions.value.xaxis,
      labels: {
        ...chartOptions.value.xaxis.labels,
        datetimeFormatter: { year: 'yyyy', month: dtFmt, day: dtFmt, hour: 'HH:mm' },
      },
      tickAmount: activeRange.value === '7d' ? 7 : activeRange.value === '1m' ? 6 : undefined,
    },
  }
}

// Shelf detail builds a fresh ref object on every render.
watch(() => JSON.stringify([props.cardId, props.cardRef, props.priceVariant]), load)
onMounted(() => {
  load()
  window.addEventListener('rarebox-theme', applyTheme)
})
onBeforeUnmount(() => {
  ++requestId
  window.removeEventListener('rarebox-theme', applyTheme)
})
</script>

<style scoped>
.price-chart-wrapper { position: relative; }
.chart-loading, .chart-nodata {
  height: 200px;
  flex-direction: column;
  gap: 8px;
}
.chart-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  flex-wrap: wrap;
  gap: 8px;
}
.chart-controls { display: flex; flex-wrap: wrap; gap: 4px; }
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

.select-sm { width: auto; padding: 4px 8px; font-size: 11px; }

.price-stats {
  display: flex;
  gap: 0;
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius);
  overflow: hidden;
  margin-top: 8px;
  box-shadow: var(--shadow-xs);
}
.price-stat {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 4px;
  border-right: 1px solid var(--border-subtle);
}
.price-stat:last-child { border-right: none; }
.stat-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-muted); margin-bottom: 3px; }
.stat-val { font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }

/* Mobile */
@media (max-width: 640px) {
  .chart-header { flex-direction: column; align-items: flex-start; }
  .chart-controls { flex-wrap: wrap; overflow-x: auto; width: 100%; }
  .price-stats { flex-wrap: wrap; }
  .price-stat { min-width: 25%; }
  .stat-val { font-size: 12px; }
}
</style>
