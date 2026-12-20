<template>
  <div class="price-chart-wrapper">
    <div v-if="loading" class="chart-loading flex-center" :style="{ minHeight: Math.max(height, 280) + 52 + 'px' }">
      <div class="spinner"></div>
    </div>
    <div v-else-if="noData" class="chart-nodata flex-center flex-col">
      <span style="opacity:0.45"><RbIcon name="chart" :size="36" /></span>
      <span class="text-muted mt-2" style="font-size:12px">
        {{ sealedItem ? 'No dated guide available for this sealed product' : 'No price history available for this card' }}
      </span>
      <span v-if="currentPrice != null" class="mt-2" style="font-size:14px;font-weight:700">
        Price reference: <span class="text-accent">${{ currentPrice?.toFixed(2) }}</span>
      </span>
      <span v-if="currentPrice == null" class="text-muted mt-1" style="font-size:11px">No recorded observations for this printing</span>
    </div>
    <div v-else>
      <div class="chart-header">
        <div class="chart-controls" role="group" aria-label="Price history time period">
          <button
            v-for="r in ranges"
            :key="r.value"
            class="range-btn"
            :class="{ active: activeRange === r.value }"
            :aria-pressed="activeRange === r.value"
            @click="setRange(r.value)"
          >{{ r.label }}</button>
        </div>
        <div v-if="!sealedItem && (availableVariants.length > 1 || !selectedVariant || missingSavedVariant)" class="variant-select-wrapper">
          <select v-model="selectedVariant" class="select select-sm" aria-label="History series" @change="buildSeries">
            <option v-if="!selectedVariant" :value="null" disabled>Select a history series</option>
            <option v-if="missingSavedVariant" :value="missingSavedVariant">{{ getVariantLabel(missingSavedVariant) }} (no records)</option>
            <option v-for="v in availableVariants" :key="v" :value="v">
              {{ getVariantLabel(v) }}
            </option>
          </select>
        </div>
      </div>

      <p v-if="priceStats" class="text-muted mt-2" style="font-size:12px" aria-live="polite">
        {{ getVariantLabel(selectedVariant) }} · {{ priceStats.count }} recorded {{ priceStats.count === 1 ? 'date' : 'dates' }} ·
        {{ priceStats.count > 1 ? priceStats.firstDate + ' to ' + priceStats.date : priceStats.date }} (UTC).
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
        {{ !selectedVariant ? 'Choose a history series.' : unavailableSelection ? 'No recorded observations for this printing. You can view the other labeled series separately.' : 'No recorded observations in this period.' }}
      </p>
      <button v-if="!priceStats && selectedVariant && !unavailableSelection && activeRange !== 'all'"
        type="button" class="range-btn" @click="setRange('all')">View all dates</button>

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
      <p v-if="selectedVariant && !unavailableSelection" class="text-muted mt-2" style="font-size:11px">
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
import { shelfWindow } from '../utils/portfolioHistory.js'
import { fetchPriceHistory, buildRecordedChartSeries, defaultHistorySeries, getVariantLabel } from '../services/priceHistory'
import { fetchSealedHistory } from '../services/sealedHistory.js'

const props = defineProps({
  cardId: { type: String, default: '' },
  // Full card reference for non-Pokémon games / JP: { game, setId, setName, number, cardId, lang, tcgplayerId }
  cardRef: { type: Object, default: null },
  sealedItem: { type: Object, default: null },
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
const activeRange = ref('all')
const missingSavedVariant = computed(() => props.priceVariant && !availableVariants.value.includes(props.priceVariant) ? props.priceVariant : null)
const unavailableSelection = computed(() => !!selectedVariant.value && !availableVariants.value.includes(selectedVariant.value))

const historySource = computed(() => {
  const source = rawHistory.value?.sources?.[selectedVariant.value]
  if (source === 'tcgdex') return 'Frozen TCGdex condition averages. This series is separate from the market guide'
  if (source === 'sealed') return 'Exact sealed TCGplayer guide via TCGCSV and the Rarebox archive'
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
  { label: 'All', value: 'all' },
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

  const date = new Date(data.at(-1).x).toISOString().slice(0, 10)
  const firstDate = new Date(data[0].x).toISOString().slice(0, 10)
  return { current, high, low, change, changePct, firstDate, date, count: prices.length, hasChange: prices.length > 1 }
})

let requestId = 0
async function load() {
  const id = ++requestId
  loading.value = true
  noData.value = false
  rawHistory.value = null
  chartSeries.value = []
  availableVariants.value = []
  activeRange.value = 'all'
  selectedVariant.value = props.priceVariant || null
  try {
    let history
    if (props.sealedItem) {
      const sealed = await fetchSealedHistory(props.sealedItem)
      if (sealed.length) history = {
        variants: { sealedGuide: sealed.map(({ x, y }) => ({ date: new Date(x).toISOString().slice(0, 10), price: y })) },
        sources: { sealedGuide: 'sealed' },
      }
    } else history = await fetchPriceHistory(props.cardRef || props.cardId)
    if (id !== requestId) return
    rawHistory.value = history
    availableVariants.value = Object.keys(history?.variants || {})
    noData.value = !availableVariants.value.length
    if (!selectedVariant.value) selectedVariant.value = defaultHistorySeries(history)
    buildSeries()
  } catch {
    if (id === requestId) noData.value = true
  } finally {
    if (id === requestId) loading.value = false
  }
}

function buildSeries() {
  if (!selectedVariant.value || unavailableSelection.value) {
    conflictDays.value = 0
    chartSeries.value = []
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
  // Clip to the real calendar period, not a week before the last known quote.
  // Keep the independent range and series controls usable for empty ranges.
  const display = shelfWindow(allSeries || [], activeRange.value)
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
watch(() => JSON.stringify([props.cardId, props.cardRef, props.priceVariant, props.sealedItem]), load)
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

.variant-select-wrapper { min-width: 0; max-width: 100%; }
.select-sm { width: auto; max-width: 100%; min-height: 44px; padding: 4px 8px; font-size: 11px; }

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
  .chart-controls { flex-wrap: wrap; width: 100%; }
  .price-stats { flex-wrap: wrap; }
  .price-stat { min-width: 25%; }
  .stat-val { font-size: 12px; }
}
</style>
