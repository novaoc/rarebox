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
            @click="setRange(r.value)"
          >{{ r.label }}</button>
        </div>
        <div v-if="availableVariants.length > 1" class="variant-select-wrapper">
          <select v-model="selectedVariant" class="select select-sm" @change="buildSeries">
            <option v-for="v in availableVariants" :key="v" :value="v">
              {{ getVariantLabel(v) }}
            </option>
          </select>
        </div>
      </div>

      <apexchart
        type="area"
        :height="Math.max(height, 280)"
        :options="chartOptions"
        :series="chartSeries"
      />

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
            {{ priceStats.change >= 0 ? '+' : '' }}{{ priceStats.changePct?.toFixed(1) }}%
          </span>
        </div>
      </div>
      <p class="text-muted mt-2" style="font-size:11px">
        {{ historySource }}. Historical references, not individual sales.
        <template v-if="conflictDays"> Dates with conflicting prices are omitted.</template>
      </p>
    </div>
  </div>
</template>

<script setup>
import RbIcon from './icons/RbIcon.vue'
import { ref, watch, computed, onMounted, onBeforeUnmount } from 'vue'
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
    stroke: { curve: 'smooth', width: 3 },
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
  const changePct = first > 0 ? (change / first) * 100 : 0

  const date = new Date(data[data.length - 1].x).toISOString().slice(0, 10)
  return { current, high, low, change, changePct, date, hasChange: prices.length > 1 }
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
  const result = buildRecordedChartSeries(rawHistory.value, selectedVariant.value)
  if (!result || (Array.isArray(result) && result.length === 0)) {
    noData.value = true
    return
  }
  conflictDays.value = result.conflictDays || 0
  const allSeries = Array.isArray(result) ? result : result.series
  selectedVariant.value = result.key || selectedVariant.value
  availableVariants.value = result.availableVariants || availableVariants.value
  applyRange(allSeries)
}

function setRange(range) {
  activeRange.value = range
  const result = buildRecordedChartSeries(rawHistory.value, selectedVariant.value)
  if (!result) return
  conflictDays.value = result.conflictDays || 0
  const allSeries = Array.isArray(result) ? result : result.series
  applyRange(allSeries)
}

function applyRange(allSeries) {
  if (!allSeries || allSeries.length === 0) {
    noData.value = true
    return
  }

  const DAY = 24 * 60 * 60 * 1000
  const rangeMap = { '7d': 7 * DAY, '1m': 30 * DAY, '6m': 182 * DAY, '1y': 365 * DAY, '3y': 1095 * DAY }
  const ms = rangeMap[activeRange.value] || 1095 * DAY
  const cutoff = Date.now() - ms

  const filtered = allSeries.filter(p => p.x >= cutoff)
  // Keep the last actual point if the selected window has no records.
  // Never relabel an old observation with the cutoff or today's date.
  const display = filtered.length ? filtered : allSeries.slice(-1)

  if (display.length === 0) {
    noData.value = true
    return
  }

  noData.value = false
  chartSeries.value = [{ name: 'Price reference', data: display }]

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
    markers: { ...chartOptions.value.markers, size: display.length === 1 ? 4 : 0 },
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
