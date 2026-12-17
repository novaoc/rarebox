<template>
  <div class="portfolio-chart-wrapper">
    <div v-if="loading" class="chart-loading flex-center" :style="{ height: height + 'px' }">
      <div class="spinner spinner-lg"></div>
    </div>
    <div v-else-if="noData" class="chart-nodata flex-center flex-col" :style="{ height: height + 'px' }">
      <span style="opacity:0.45"><RbIcon name="trend" :size="40" /></span>
      <span class="text-muted mt-2">Add items to see shelf value</span>
    </div>
    <div v-else>
      <div class="chart-top">
        <div v-if="summary">
          <div class="portfolio-value">{{ currentValue == null ? 'No valuation yet' : '$' + currentValue.toFixed(2) }}</div>
          <div v-if="totalChange != null" class="portfolio-change" :class="totalChange >= 0 ? 'text-success' : 'text-danger'">
            {{ totalChange >= 0 ? '▲' : '▼' }}
            ${{ Math.abs(totalChange).toFixed(2) }}
            <template v-if="totalChangePct != null">({{ Math.abs(totalChangePct).toFixed(1) }}%)</template>
            <span class="text-muted">from cost basis</span>
          </div>
        </div>
        <div class="chart-controls" aria-label="History source">
          <button v-for="option in sources" :key="option.id" class="range-btn"
            :class="{ active: source === option.id }" :aria-pressed="source === option.id"
            @click="source = option.id">{{ option.label }}</button>
        </div>
        <div class="chart-controls" aria-label="Time period">
          <button
            v-for="r in ranges"
            :key="r.value"
            class="range-btn"
            :class="{ active: activeRange === r.value }"
            :aria-pressed="activeRange === r.value" @click="activeRange = r.value"
          >{{ r.label }}</button>
        </div>
      </div>

      <p class="history-note" aria-live="polite">
        {{ selected.covered }} of {{ selected.total }} {{ selected.total === 1 ? 'holding' : 'holdings' }} · {{ filtered.length }} recorded {{ filtered.length === 1 ? 'date' : 'dates' }}
        <span v-if="filtered.length > 1"> · {{ dateText(filtered[0].x) }} to {{ dateText(filtered.at(-1).x) }}</span>
        <span v-if="filtered.length"> · Range ends at the last observation.</span>
      </p>
      <apexchart v-if="filtered.length > 1"
        type="area"
        :height="Math.max(height, 280)"
        :options="chartOptions"
        :series="chartSeries"
      />
      <p v-else class="history-empty" role="status">
        <template v-if="filtered.length">
          One recorded value: {{ dateText(filtered[0].x) }} · ${{ filtered[0].y.toFixed(2) }}.
        </template>
        <template v-else>No shared observations for this source.</template>
        A trend needs two shared dates. Try a longer period or another source.
      </p>
      <p class="history-note">
        {{ source === 'archive' ? 'Market history for matched singles only. Sealed products and slabs use shelf history.' : 'Shelf values saved on this device. Missing prices may use your purchase cost.' }}
        Uses current quantities, not past transactions.
        <template v-if="filtered.length > 1">The line connects recorded dates. It does not fill in missing values.</template>
      </p>
    </div>
  </div>
</template>

<script setup>
import RbIcon from './icons/RbIcon.vue'
import { ref, watch, onMounted, onBeforeUnmount, computed } from 'vue'
import { exactSeries, observedWindow, sharedHistory } from '../utils/portfolioHistory'
import { fetchPriceHistory, itemHistoryRef } from '../services/priceHistory'
import { usePortfolioStore } from '../stores/portfolio'

const store = usePortfolioStore()

const props = defineProps({
  portfolios: { type: Array, required: true },
  height: { type: Number, default: 300 },
  summary: { type: Boolean, default: true },
  label: { type: String, default: 'Shelf Value' }
})

const loading = ref(true)
const noData = ref(false)
const chartSeries = ref([])
const activeRange = ref('1m')
const sources = [{ id: 'archive', label: 'Market' }, { id: 'shelf', label: 'Shelf' }]
const source = ref(null)
const archives = ref({ points: [], covered: 0, total: 0 })
const saved = ref({ points: [], covered: 0, total: 0 })
const selected = computed(() => source.value === 'shelf' ? saved.value : archives.value)
const filtered = computed(() => observedWindow(selected.value.points, activeRange.value))
const dateText = ms => new Date(ms).toLocaleDateString(undefined, { timeZone: 'UTC', dateStyle: 'medium' })

const ranges = [
  { label: '7D', value: '7d' },
  { label: '1M', value: '1m' },
  { label: '6M', value: '6m' },
  { label: '1Y', value: '1y' },
  { label: '3Y', value: '3y' },
]

// Date format for x-axis labels based on range
const rangeDateFormats = {
  '7d': { format: 'dd MMM' },
  '1m': { format: 'dd MMM' },
  '6m': { format: 'MMM yyyy' },
  '1y': { format: 'MMM yyyy' },
  '3y': { format: 'MMM yyyy' },
}

const finiteMoney = v => Number.isFinite(v) && v >= 0 ? v : null
const currentValue = computed(() => props.portfolios.flatMap(p => p.items).reduce((sum, item) => {
  const qty = item.quantity || 1
  const quote = finiteMoney(item.type === 'card' ? item.currentMarketPrice : item.currentValue)
  const value = quote ?? finiteMoney(item.purchasePrice)
  return value == null ? sum : (sum ?? 0) + value * qty
}, null))

const totalCost = computed(() => {
  const items = props.portfolios.flatMap(p => p.items)
  if (!items.length || items.some(i => finiteMoney(i.purchasePrice) == null)) return null
  return items.reduce((sum, item) => sum + item.purchasePrice * (item.quantity || 1), 0)
})

const totalChange = computed(() => currentValue.value != null && totalCost.value != null ? currentValue.value - totalCost.value : null)
const totalChangePct = computed(() => totalChange.value != null && totalCost.value > 0 ? totalChange.value / totalCost.value * 100 : null)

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
  noData.value = !lots.length
  if (noData.value) { loading.value = false; return }
  saved.value = sharedHistory(lots.map(({ item, shelfId }) => ({
    quantity: item.quantity ?? 1,
    series: (store.snapshots[shelfId] || []).map(row => ({
      x: Date.parse(row.date), y: row.values?.[item.id]
    }))
  })))
  const measured = []
  for (let i = 0; i < lots.length; i += 5) {
    if (request !== id) return
    const batch = await Promise.all(lots.slice(i, i + 5).map(async ({ item }) => {
      const result = { quantity: item.quantity ?? 1, series: [] }
      if (item.type !== 'card') return result
      try {
        const history = await fetchPriceHistory(itemHistoryRef(item))
        result.series = exactSeries(history, item.priceVariant)
      } catch { /* no matching archive series */ }
      return result
    }))
    measured.push(...batch)
  }
  if (id !== request) return
  archives.value = sharedHistory(measured)
  if (!source.value) source.value = archives.value.points.length >= 2 ? 'archive' : 'shelf'
  loading.value = false
}

watch([filtered, activeRange], ([display]) => {
  const color = display.length >= 2 && display.at(-1).y < display[0].y
    ? 'var(--danger-text)' : 'var(--rail)'
  // Set x-axis tick format based on range — prevents "hours" showing on 7D/1M
  const dtFmt = rangeDateFormats[activeRange.value] || { format: 'MMM yyyy' }
  chartOptions.value = {
    ...chartOptions.value,
    colors: [color],
    markers: { ...chartOptions.value.markers, size: display.length <= 12 ? 3 : 0 },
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
  chartSeries.value = [{ name: source.value === 'shelf' ? 'Shelf history' : 'Market history', data: display }]
})

// Debounce rebuild so rapid price refreshes don't trigger multiple full chart rebuilds
let rebuildTimer = null
function debouncedRebuild() {
  clearTimeout(rebuildTimer)
  rebuildTimer = setTimeout(buildPortfolioHistory, 500)
}

watch(() => props.portfolios, debouncedRebuild, { deep: true })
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
.history-empty { padding: 22px 0; max-width: 44ch; }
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
