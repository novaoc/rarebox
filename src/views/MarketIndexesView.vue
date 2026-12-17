<template>
  <article class="market-index-page">
    <template v-if="!selected">
      <header class="market-lead">
        <div class="market-intro">
          <p class="market-kicker"><span class="market-dot" aria-hidden="true"></span> Rarebox price archive</p>
          <h1>Market Indexes</h1>
          <p>Follow a tracked basket of cards or sealed products over time. Each index has its own starting point, sample and coverage.</p>
        </div>
        <nav class="market-tape" aria-label="Index groups">
          <button type="button" aria-controls="heading-singles" @click="jumpToGroup('heading-singles')"><span>Singles</span><strong>{{ singles.length }}</strong></button>
          <button type="button" aria-controls="heading-sealed" @click="jumpToGroup('heading-sealed')"><span>Sealed</span><strong>{{ sealed.length }}</strong></button>
          <button type="button" aria-controls="slab-index-title" @click="jumpToGroup('slab-index-title')"><span>Graded</span><strong aria-label="No index yet">—</strong></button>
        </nav>
      </header>
      <p id="market-status" class="market-provenance">
        <span>{{ data.currency }} price guides</span><span>Base {{ data.base }}</span><span>Published observations, not sales</span>
      </p>
      <p v-if="badHash" class="market-notice" role="status">That index isn’t available. Choose from the published indexes below.</p>
      <div id="market-games" class="market-groups">
        <section v-for="group in groups" :key="group.id" class="market-index-group" :aria-labelledby="'heading-' + group.id">
          <div class="market-group-heading">
            <div><p class="market-kicker">{{ group.kicker }}</p><h2 :id="'heading-' + group.id" tabindex="-1">{{ group.title }}</h2><p>{{ group.description }}</p></div>
            <span class="market-count">{{ group.cards.length }} {{ group.cards.length === 1 ? 'index' : 'indexes' }}</span>
          </div>
          <div v-if="group.cards.length || group.unavailable.length" class="market-index-grid">
            <router-link v-for="entry in group.cards" :key="entry.series.id" :to="{ name: 'MarketIndexes', hash: '#' + entry.series.id }" class="market-series" :data-index="entry.series.id">
              <div class="market-series-heading">
                <span class="market-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" aria-hidden="true"><path :d="entry.series.icon" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
                <div><h3>{{ entry.series.displayName }}</h3><p>{{ entry.series.subtitle }}</p></div>
                <span class="market-link-arrow" aria-hidden="true">↗</span>
              </div>
              <div class="market-card-reading">
                <div>
                  <strong v-if="entry.move !== null" :class="'market-' + direction(entry.move)">{{ change(entry.move) }}</strong>
                  <strong v-else class="market-no-move">30D unavailable</strong>
                  <span v-if="entry.move !== null" class="market-reading-label">{{ entry.series.intervalDays === 1 ? '30D window' : entry.series.intervalDays === 14 ? '30D · two-week buckets' : '30D · weekly buckets' }}</span>
                  <span v-else class="market-reading-label">{{ entry.series.latest ? 'Not enough observations' : 'No published levels' }}</span>
                </div>
                <svg v-if="entry.spark.line" class="market-spark" width="148" height="50" viewBox="0 0 148 50" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M0 45.5H148" class="market-spark-grid" vector-effect="non-scaling-stroke"/>
                  <path :d="entry.spark.area" fill="currentColor" opacity=".10"/>
                  <path v-if="entry.spark.gaps.length" :d="entry.spark.line" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 4" opacity=".56" vector-effect="non-scaling-stroke"/>
                  <path :d="entry.spark.observedLine" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
                  <ellipse :cx="entry.spark.points.at(-1).x" :cy="entry.spark.points.at(-1).y" rx="2.5" ry="2.5" fill="currentColor"/>
                </svg>
              </div>
              <div class="market-series-foot">
                <span>{{ entry.series.asOf ? 'As of ' + shortDate(entry.series.asOf) : 'Coverage pending' }}</span>
                <span v-if="entry.series.basketCount">{{ entry.series.basketCount }} {{ entry.series.unit }}</span>
              </div>
              <small v-if="entry.rangeLabel || entry.spark.gaps.length" class="market-card-observation">
                <span v-if="entry.rangeLabel">{{ entry.rangeLabel }}<span v-if="entry.spark.gaps.length"> · </span></span><span v-if="entry.spark.gaps.length">{{ entry.spark.gaps.length }} {{ entry.spark.gaps.length === 1 ? 'gap' : 'gaps' }}</span>
              </small>
            </router-link>
            <article v-for="market in group.unavailable" :key="market.id" class="market-series market-series-unavailable">
              <div class="market-series-heading"><span class="market-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" aria-hidden="true"><path :d="market.icon" stroke-linecap="round" stroke-linejoin="round"/></svg></span><div><h3>{{ market.displayName }}</h3><p>{{ market.subtitle }}</p></div></div>
              <p>{{ market.unavailableReason || 'Not enough matched guides to publish an index yet.' }}</p>
              <details v-if="market.basket?.some(item => item.name)" class="market-detail-section market-unavailable-members">
                <summary>See {{ market.basket.length }} tracked products</summary>
                <ul class="basket-list"><li v-for="item in market.basket" :key="item.productId || item.name">
                  <strong>{{ item.name }}</strong>
                  <small v-if="item.latestObservedDate">{{ usd(item.latestUsd) }} as of {{ date(item.latestObservedDate) }}<template v-if="Number.isFinite(item.monthChangePct)"> · {{ change(item.monthChangePct) }} over 30D</template></small>
                </li></ul>
                <small>Individual guides in USD. These are not a combined index.</small>
              </details>
            </article>
          </div>
          <p v-else class="market-notice">No index in this group has sufficient observations yet.</p>
        </section>

        <section class="market-graded" aria-labelledby="slab-index-title">
          <span class="market-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="2"/><path d="M6 8h12M10 13h4"/></svg></span>
          <div><p class="market-kicker">Graded cards</p><h2 id="slab-index-title" tabindex="-1">Pokémon slabs</h2><p>Not enough dated grades for an index. A graded trend needs history for the same printing, grader and grade. Raw-card guides aren’t a substitute.</p></div>
          <span class="market-count">No index yet</span>
        </section>
      </div>
    </template>

    <template v-else>
      <nav class="market-breadcrumb" aria-label="Index navigation">
        <router-link :to="{ name: 'MarketIndexes' }"><span aria-hidden="true">←</span> All indexes</router-link>
        <span>{{ selected.sealed ? 'Sealed products' : 'Singles' }}</span>
      </nav>
      <section class="market-detail" id="index-card" aria-labelledby="index-name">
        <header class="market-detail-header" :id="selected.id">
          <div class="market-detail-title">
            <span class="market-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" aria-hidden="true"><path :d="selected.icon" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
            <div><p class="market-kicker">{{ selected.subtitle }}</p><h1 id="index-name">{{ selected.displayName }}</h1></div>
          </div>
          <p id="index-scope">{{ selected.scopeNote || 'A fixed sample of exact ungraded printings. Not an estimate of the value of the whole market.' }}</p>
        </header>

        <div class="market-chart-panel">
          <div class="market-chart-head">
            <div>
              <p class="market-kicker">Latest index level</p>
              <div class="market-index-value">
                <output id="index-level">{{ level(selected.latest?.value) }}</output>
                <span v-if="selectedChange !== null" :class="'market-' + direction(selectedChange)" class="market-value-tag">{{ change(selectedChange) }} <small>{{ period === 'all' ? 'all' : period + 'D' }}</small></span>
              </div>
              <p id="index-latest">{{ selected.asOf ? 'Latest guide as of ' + date(selected.asOf) : 'Not enough matched quotes to publish a level' }}</p>
            </div>
            <div v-if="selected.observations.length" class="market-periods" role="group" aria-label="Index chart period">
              <button v-for="option in periods" :key="option" type="button" :data-period="option" :aria-pressed="period === option" @click="period = option">{{ option === 'all' ? 'All' : option + 'D' }}</button>
            </div>
          </div>

          <div class="market-chart">
            <div v-if="chart.line" class="index-y" aria-hidden="true"><span v-for="mark in chart.guideValues" :key="mark">{{ mark.toFixed(1) }}</span></div>
            <svg v-if="chart.line" id="index-chart" role="img" :aria-label="chartLabel" viewBox="0 0 640 240" preserveAspectRatio="none">
              <title>Historical index levels for {{ selected.displayName }}</title>
              <defs><linearGradient id="market-area" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity=".035"/></linearGradient></defs>
              <g id="index-coverage-bands" aria-hidden="true"><rect v-for="gap in chart.gaps" :key="gap.x" :x="gap.x" :width="gap.end - gap.x" y="15" height="210" fill="currentColor" opacity=".12"/></g>
              <path d="M0 15H640 M0 120H640 M0 225H640" fill="none" stroke="currentColor" stroke-dasharray="3 6" opacity=".28"/>
              <path v-if="chart.lo <= data.base && chart.hi >= data.base" :d="'M0 ' + chart.y(data.base) + 'H640'" fill="none" stroke="currentColor" stroke-dasharray="5 6" opacity=".46"/>
              <path :d="chart.area" fill="url(#market-area)"/>
              <path id="index-line" :d="chart.line" fill="none" stroke="currentColor" stroke-width="2.35" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
              <g id="index-points" aria-hidden="true"><circle v-for="(point, i) in chart.points" :key="point.date" :cx="point.x" :cy="point.y" :r="i === chart.points.length - 1 ? 4 : 1.65" fill="currentColor"><title>{{ date(point.date) }}: {{ level(point.value) }}<template v-if="hasQuoteRange(point)">; guides recorded {{ quoteRange(point) }}</template></title></circle></g>
            </svg>
            <p v-else id="index-plot-empty">{{ shown.length ? 'Only one published observation in this window. Try a longer period.' : 'No comparable observations in this window.' }}</p>
          </div>
          <div v-if="chart.line" class="index-x">
            <span id="index-start">{{ date(shown[0]?.date) }}</span><span id="index-end">{{ date(shown.at(-1)?.date) }}</span>
            <div v-if="chart.years.length" id="index-year-ticks" class="index-year-ticks" aria-label="Year markers"><span v-for="tick in chart.years" :key="tick.year" :style="{ left: tick.x + '%' }">{{ tick.year }}</span></div>
          </div>
          <p id="index-move" class="market-graph-caption">{{ selectedChange === null ? 'Not enough published points to calculate a change.' : 'Change compares the shown levels on ' + date(shown[0].date) + ' and ' + date(shown.at(-1).date) + '.' }}</p>
          <p v-if="chart.gaps.length" id="index-gap-note" class="market-graph-caption"><span class="market-gap-key" aria-hidden="true"></span> Shaded spans have no published level. The line connects the nearest published points.</p>

          <dl class="market-stats" id="index-coverage">
            <div><dt>Observations in view</dt><dd>{{ shown.length }}</dd><small>{{ period === 'all' ? 'Full history' : period + '-day window' }}</small></div>
            <div><dt>Tracked {{ selected.unit }}</dt><dd>{{ selected.basketCount ?? '—' }}</dd><small>Fixed sample</small></div>
            <div><dt>Latest shown coverage</dt><dd>{{ shown.at(-1)?.covered ?? '—' }}<template v-if="shown.at(-1)?.covered != null && selected.basketCount"> <span>/ {{ selected.basketCount }}</span></template></dd><small>With matching guides</small></div>
            <div><dt>Base {{ data.base }}</dt><dd class="market-base-date">{{ date(selected.baseDate) }}</dd><small>Reference date</small></div>
          </dl>
        </div>

        <details class="market-detail-section" id="index-basket-detail">
          <summary><span>{{ selected.sealed ? 'Products in this index' : 'Cards in this index' }}</span><span class="market-count">{{ basket.rows.length }}</span></summary>
          <p id="index-basket-caption" class="market-graph-caption">{{ basket.rows.length ? 'This is the fixed sample this index tracks. ' + (basket.named < basket.rows.length ? basket.named + ' of ' + basket.rows.length + ' names are verified.' : 'All names are verified.') : 'No basket members are available in this snapshot.' }}</p>
          <div v-if="basket.rows.length" class="basket-filters">
            <label for="basket-find">{{ selected.sealed ? 'Find a product' : 'Find a card' }}<input class="input" id="basket-find" type="search" v-model="query" :placeholder="selected.sealed ? 'Product name' : 'Card name or number'" autocomplete="off"></label>
            <label for="basket-set">{{ selected.sealed ? 'Format' : 'Set' }}<select class="input" id="basket-set" v-model="choice"><option value="">{{ selected.sealed ? 'All formats' : 'All sets' }}</option><option v-for="[value, name] in basket.groups" :key="value" :value="value">{{ name }}</option></select></label>
          </div>
          <p v-if="basket.rows.length" id="index-basket-results" class="market-graph-caption" role="status">{{ filtered.length ? 'Showing ' + Math.min(limit, filtered.length) + ' of ' + filtered.length + ' ' + (selected.sealed ? 'products' : 'cards') : 'No matches.' }}</p>
          <ul class="basket-list" id="index-basket"><li v-for="card in filtered.slice(0, limit)" :key="card.id"><strong>{{ card.name || (selected.sealed ? 'Product name unavailable' : card.number ? 'Card #' + card.number : 'Card name unavailable') }}</strong><small>{{ [card.setName, !selected.sealed && card.name && card.number ? '#' + card.number.replace(/^#/, '') : '', card.finish].filter(Boolean).join(' · ') }}</small></li></ul>
          <button v-if="limit < filtered.length" class="market-more" id="basket-more" ref="moreButton" type="button" @click="showMore">Show more {{ selected.sealed ? 'products' : 'cards' }}</button>
        </details>

        <details v-if="shown.length" class="market-detail-section">
          <summary><span>View recorded dates</span><span class="market-count">{{ shown.length }}</span></summary>
          <div class="index-table-wrap"><table aria-label="Published observations for selected range"><thead><tr><th>Date (UTC)</th><th>Level</th><th>Coverage</th></tr></thead><tbody id="index-observations"><tr v-for="row in [...shown].reverse()" :key="row.date"><td>{{ date(row.date) }}<small v-if="hasQuoteRange(row)" class="market-observed">Guides: {{ quoteRange(row) }}</small></td><td>{{ level(row.value) }}</td><td>{{ row.covered ?? '—' }}{{ row.covered != null && selected.basketCount ? ' / ' + selected.basketCount : '' }}</td></tr></tbody></table></div>
        </details>

        <section class="market-method" aria-labelledby="index-method-title">
          <p class="market-kicker">Methodology</p><h2 id="index-method-title">How to read it</h2>
          <p>{{ data.base }} is the basket’s reference level. A level of {{ data.base * 110 / 100 }} is 10% above that reference. Weekly and two-week buckets can overlap the start of a selected window. This is a guide-price benchmark, not a sales index or a measure of the whole market.</p>
          <p id="index-series-source">{{ selected.sourceNote || 'Rarebox public USD price-guide archive. TCGplayer market price or a median listing fallback; the archive does not distinguish them on each quote.' }}</p>
          <details class="market-detail-section">
            <summary><span>Calculation and coverage</span></summary>
            <p>{{ selected.methodNote || data.methodology?.formula }}</p>
            <p id="index-coverage-rule">{{ coverageNote }}</p>
            <p v-if="missingPeriods">{{ missingPeriods }} {{ missingPeriods === 1 ? 'period fell' : 'periods fell' }} below coverage in the displayed history. Missing observations are not estimates.</p>
            <p>{{ selected.limitationsNote || 'Sparse quote history and the choice of sampled products can affect results. An index change is not a portfolio return.' }}</p>
          </details>
          <p v-if="archive.revision" id="index-source" class="market-graph-caption">Source revision {{ archive.revision.slice(0, 12) }}</p>
          <a id="index-archive-link" class="market-archive-link" :href="archive.href" rel="noreferrer" referrerpolicy="no-referrer">View source archive <span aria-hidden="true">↗</span></a>
        </section>
      </section>
    </template>
  </article>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { archiveFor, basketFor, change, chartFor, date, level, marketIndexes, movement, normalize, rangeFor, shortDate, usd } from '../features/marketIndexes/mountMarketIndex.js'

const route = useRoute()
const data = marketIndexes()
const available = series => !series.unavailableReason && series.observations.length >= 2
const selected = computed(() => data.series.find(series => '#' + series.id === route.hash && available(series)))
const badHash = computed(() => route.hash && !selected.value)
const singles = data.series.filter(x => !x.sealed && available(x))
const sealed = data.series.filter(x => x.sealed && available(x))
const periods = ['30', '90', 'all']
const selectedDefault = () => selected.value && rangeFor(selected.value, '30').length > 1 ? '30' : '90'
const period = ref(selectedDefault())
const query = ref('')
const choice = ref('')
const limit = ref(12)
const moreButton = ref(null)
const hasQuoteRange = row => row?.observed?.length === 2 && (row.observed[0] !== row.date || row.observed[1] !== row.date)
const quoteRange = row => row.observed[0] === row.observed[1] ? date(row.observed[0]) : shortDate(row.observed[0]) + ' to ' + date(row.observed[1])
const direction = value => value < -.005 ? 'down' : value > .005 ? 'up' : 'flat'
function gallery(group) {
  return group.map(series => {
    const recent = rangeFor(series, '30')
    const move = movement(recent)
    const threeMonths = rangeFor(series, '90')
    const sparkPeriod = recent.length > 1 ? '30D' : threeMonths.length > 1 ? '90D' : 'Full history'
    const rows = sparkPeriod === '30D' ? recent : sparkPeriod === '90D' ? threeMonths : series.observations
    return {
      series, move, spark: chartFor(rows, series.intervalDays, { width: 148, height: 50, padX: 5, padY: 4 }),
      rangeLabel: rows.length < 2 ? '' : sparkPeriod !== '30D' ? sparkPeriod + ' chart'
        : shortDate(rows[0].observed?.[0] || rows[0].date) + ' to ' + shortDate(rows.at(-1).observed?.[1] || rows.at(-1).date),
    }
  })
}
const groups = [
  { id: 'singles', kicker: 'Ungraded cards', title: 'Singles', description: 'Separate baskets for games and languages.', cards: gallery(singles), unavailable: data.series.filter(x => !x.sealed && !available(x)) },
  { id: 'sealed', kicker: 'Unopened products', title: 'Sealed', description: 'Separate product baskets. The covered formats and dates vary by index.', cards: gallery(sealed), unavailable: data.series.filter(x => x.sealed && !available(x)) },
]
watch(selected, () => { period.value = selectedDefault(); query.value = ''; choice.value = ''; limit.value = 12 })
watch([query, choice], () => { limit.value = 12 })
const shown = computed(() => rangeFor(selected.value, period.value))
const chart = computed(() => chartFor(shown.value, selected.value?.intervalDays))
const selectedChange = computed(() => movement(shown.value))
const archive = computed(() => selected.value ? archiveFor(selected.value) : null)
const basket = computed(() => selected.value ? basketFor(selected.value) : { rows: [], groups: [], named: 0 })
const filtered = computed(() => {
  const terms = normalize(query.value).split(/\s+/).filter(Boolean)
  return basket.value.rows.filter(card => (!choice.value || choice.value === card.set) && terms.every(term => card.search.includes(term)))
})
const chartLabel = computed(() => selected.value?.displayName + ' index from ' + level(shown.value[0]?.value) + ' on ' + date(shown.value[0]?.date)
  + ' to ' + level(shown.value.at(-1)?.value) + ' on ' + date(shown.value.at(-1)?.date) + '. ' + shown.value.length + ' recorded observations.'
  + (chart.value.gaps.length ? ' The line bridges periods with no published value.' : ''))
const missingPeriods = computed(() => selected.value?.missingPeriods ?? selected.value?.missingWeeks?.length ?? 0)
const coverageNote = computed(() => {
  const s = selected.value
  if (!s) return ''
  if (s.coverageNote) return s.coverageNote
  const cadence = s.intervalDays === 1 ? 'Dated archive observations.' : s.intervalDays === 14 ? 'Two-week buckets.' : s.sealed ? 'Dated archive snapshots grouped into weekly buckets.' : 'Weekly buckets.'
  return cadence + ' At least 65% of the fixed sample must have comparable guides in both periods. A gap is not filled; the next point compares with the previous published one.'
})
function jumpToGroup(id) {
  const heading = document.getElementById(id)
  heading?.focus({ preventScroll: true })
  heading?.scrollIntoView({ block: 'start' })
}
async function showMore() {
  const el = moreButton.value
  const wasFocused = el === document.activeElement
  const section = el?.closest('details')
  limit.value += 12
  await nextTick()
  if (wasFocused && !moreButton.value) section?.querySelector('summary')?.focus()
}
</script>

<style>
.market-index-page {
  --market-paper: var(--bg-card);
  --market-inset: var(--bg-secondary);
  --market-ink: var(--text-primary);
  --market-muted: var(--text-secondary);
  --market-rule: var(--border);
  --market-fine: var(--border-subtle);
  --market-rail: var(--rail, var(--accent-text));
  width: 100%;
  max-width: 1160px;
  margin-inline: auto;
  color: var(--market-ink);
  padding: 4px 0 28px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.market-index-page .market-kicker { font-size: .72rem; line-height: 1.4; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: var(--market-rail); }
.market-index-page .market-lead {
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: minmax(0, 1.8fr) minmax(210px, .75fr);
  align-items: end;
  gap: clamp(1rem, 4vw, 4rem);
  border: 1px solid var(--market-rule);
  border-radius: 22px;
  padding: clamp(1.2rem, 4vw, 3.8rem);
  background-color: var(--market-inset);
  background-image: linear-gradient(90deg, var(--market-inset) 48%, transparent), repeating-linear-gradient(0deg, transparent 0 29px, var(--market-fine) 30px 31px), repeating-linear-gradient(90deg, transparent 0 29px, var(--market-fine) 30px 31px);
}
.market-index-page .market-dot { width: 7px; height: 7px; display: inline-block; border-radius: 50%; background: currentColor; margin-inline-end: 5px; vertical-align: .11em; }
.market-index-page .market-lead h1 { margin: 7px 0 12px; font-size: clamp(2.3rem, 7vw, 5.4rem); line-height: .96; letter-spacing: -.075em; font-weight: 850; }
.market-index-page .market-intro > p:last-child { max-width: 46ch; font-size: clamp(.94rem, 1.4vw, 1.07rem); line-height: 1.55; color: var(--market-muted); }
.market-index-page .market-tape { box-shadow: 6px 6px 0 color-mix(in srgb, var(--market-rail) 11%, transparent); background: var(--market-paper); border: 1px solid var(--market-rule); border-radius: 14px; padding: 5px 13px; font-variant-numeric: tabular-nums; }
.market-index-page .market-tape button { display: flex; width: 100%; min-height: 44px; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 3px; border-bottom: 1px solid var(--market-fine); cursor: pointer; }
.market-index-page .market-tape button:hover { color: var(--market-rail); background: var(--market-inset); }
.market-index-page .market-tape button:last-child { border-bottom: 0; }
.market-index-page .market-tape span { color: var(--market-muted); font-size: .8rem; font-weight: 670; }
.market-index-page .market-tape strong { font-weight: 800; line-height: 1.1; font-size: 1.24rem; }
.market-index-page .market-provenance { display: flex; gap: 4px 12px; flex-wrap: wrap; margin: 13px 0 27px; color: var(--market-muted); font-size: .78rem; }
.market-index-page .market-provenance span + span::before { content: '·'; margin-inline-end: 12px; }
.market-index-page .market-groups { display: grid; gap: clamp(28px, 5vw, 52px); }
.market-index-page :is(.market-group-heading h2, #slab-index-title) { scroll-margin-top: 80px; }
.market-index-page .market-group-heading { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: end; gap: 7px 14px; border-bottom: 1px solid var(--market-rule); margin-bottom: 13px; padding-bottom: 10px; }
.market-index-page :is(.market-group-heading, .market-graded, .market-method) h2 { font-size: clamp(1.44rem, 3vw, 2.2rem); letter-spacing: -.048em; line-height: 1.13; margin: 3px 0 4px; font-weight: 820; }
.market-index-page :is(.market-group-heading, .market-graded) p:not(.market-kicker) { color: var(--market-muted); font-size: .88rem; }
.market-index-page .market-count { display: inline-block; background: var(--market-inset); border: 1px solid var(--market-fine); color: var(--market-muted); border-radius: 24px; font-size: .71rem; font-weight: 750; line-height: 1.2; padding: 4px 8px; white-space: normal; }
.market-index-page .market-index-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.market-index-page .market-series {
  position: relative; isolation: isolate; min-width: 0; display: grid; align-content: start; gap: 11px; text-decoration: none;
  border: 1px solid var(--market-rule); border-top: 2px solid var(--market-rail); border-radius: 14px;
  padding: clamp(.75rem, 2vw, 1.05rem); color: var(--market-ink); background: var(--market-paper);
  transition: background-color .16s ease, border-color .16s ease, transform .16s ease;
}
.market-index-page a.market-series:hover { border-color: var(--market-rail); background: var(--market-inset); transform: translateY(-2px); }
.market-index-page .market-series-heading { display: grid; gap: 8px; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; }
.market-index-page .market-icon { display: inline-grid; place-items: center; flex: 0 0 auto; width: 2.55rem; height: 2.55rem; border: 1px solid var(--market-fine); border-radius: 10px; background: var(--market-inset); color: var(--market-rail); }
.market-index-page .market-icon svg { width: 64%; height: 64%; }
.market-index-page .market-series h3 { font-size: 1.06rem; font-weight: 820; line-height: 1.15; letter-spacing: -.025em; }
.market-index-page .market-series-heading p { font-size: .75rem; color: var(--market-muted); margin-top: 3px; }
.market-index-page .market-link-arrow { font-size: 1.2rem; font-weight: 700; color: var(--market-rail); align-self: start; }
.market-index-page .market-card-reading { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: end; gap: 8px; min-height: 51px; }
.market-index-page .market-card-reading strong { display: block; font-weight: 830; font-size: clamp(1.26rem, 2.45vw, 1.78rem); line-height: 1.1; letter-spacing: -.045em; font-variant-numeric: tabular-nums; }
.market-index-page .market-card-reading .market-no-move { font-size: .92rem; letter-spacing: -.015em; }
.market-index-page .market-reading-label { display: block; color: var(--market-muted); font-size: .72rem; line-height: 1.2; margin-top: 4px; }
.market-index-page .market-spark { width: 100%; height: 43px; color: var(--market-rail); display: block; }
.market-index-page .market-spark-grid { fill: none; stroke: currentColor; opacity: .28; }
.market-index-page .market-card-observation { color: var(--market-muted); font-size: .68rem; line-height: 1.25; margin-top: -4px; }
.market-index-page .market-series-foot { border-top: 1px solid var(--market-fine); padding-top: 8px; color: var(--market-muted); font-size: .72rem; line-height: 1.25; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 8px; }
.market-index-page .market-series-unavailable { border-top-color: var(--market-rule); color: var(--market-muted); }
.market-index-page .market-series-unavailable > p { font-size: .81rem; }
.market-index-page .market-unavailable-members { margin-top: 0; }
.market-index-page .market-unavailable-members summary { color: var(--market-rail); font-size: .8rem; }
.market-index-page .market-observed { display: block; color: var(--market-muted); font-size: .7rem; }
.market-index-page .market-up { color: var(--success-text, var(--market-rail)); }
.market-index-page .market-down { color: var(--danger-text, var(--market-ink)); }
.market-index-page .market-flat { color: var(--market-ink); }
.market-index-page .market-graded { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: start; gap: 11px; padding: clamp(.9rem, 3vw, 1.3rem); border: 1px solid var(--market-rule); border-radius: 14px; background: var(--market-paper); }
.market-index-page .market-graded h2 { font-size: 1.22rem; }
.market-index-page .market-notice { padding: .8rem; border: 1px solid var(--market-rule); border-radius: 12px; color: var(--market-muted); font-size: .9rem; }
.market-index-page .market-breadcrumb { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 13px; margin: 0 0 13px; color: var(--market-muted); font-size: .85rem; }
.market-index-page .market-breadcrumb a, .market-index-page .market-archive-link { display: inline-flex; align-items: center; gap: 7px; min-height: 44px; color: var(--market-rail); font-weight: 750; text-decoration: underline; text-underline-offset: .22em; }
.market-index-page .market-breadcrumb span:not([aria-hidden]) { border-left: 1px solid var(--market-rule); padding-inline-start: 13px; }
.market-index-page .market-detail { max-width: 960px; margin-inline: auto; }
.market-index-page .market-breadcrumb { max-width: 960px; margin-inline: auto; }
.market-index-page .market-detail-header { scroll-margin-top: 80px; margin-bottom: 16px; }
.market-index-page .market-detail-title { display: flex; align-items: center; gap: 11px; }
.market-index-page .market-detail-title .market-icon { width: clamp(2.85rem, 7vw, 4rem); height: clamp(2.85rem, 7vw, 4rem); }
.market-index-page .market-detail h1 { font-size: clamp(2rem, 7vw, 4.05rem); line-height: 1.04; letter-spacing: -.065em; font-weight: 850; }
.market-index-page #index-scope { color: var(--market-muted); line-height: 1.5; font-size: .94rem; margin-top: 9px; max-width: 75ch; }
.market-index-page .market-chart-panel { padding: clamp(.7rem, 2.6vw, 1.55rem); background: var(--market-paper); border: 1px solid var(--market-rule); border-radius: 16px; }
.market-index-page .market-chart-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: start; gap: 10px; margin-bottom: 14px; }
.market-index-page .market-index-value { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 12px; margin: 2px 0 7px; }
.market-index-page #index-level { font-variant-numeric: tabular-nums; font-weight: 860; line-height: 1; font-size: clamp(2.25rem, 8vw, 4.05rem); letter-spacing: -.07em; }
.market-index-page .market-value-tag { display: inline-flex; align-items: baseline; gap: 4px; padding: 4px 7px; font-weight: 800; border: 1px solid var(--market-fine); background: var(--market-inset); border-radius: 7px; font-variant-numeric: tabular-nums; font-size: .9rem; }
.market-index-page .market-value-tag small { font-size: .66rem; color: var(--market-muted); }
.market-index-page :is(#index-latest, .market-graph-caption) { color: var(--market-muted); font-size: .8rem; line-height: 1.5; }
.market-index-page .market-periods { display: flex; flex-wrap: wrap; gap: 3px; border: 1px solid var(--market-rule); border-radius: 10px; padding: 3px; background: var(--market-inset); }
.market-index-page .market-periods button { min-height: 44px; min-width: 44px; border: 0; border-radius: 7px; color: var(--market-muted); cursor: pointer; font-size: .83rem; font-weight: 750; padding: 0 7px; }
.market-index-page .market-periods button:hover { background: var(--market-paper); }
.market-index-page .market-periods button[aria-pressed=true] { background: var(--market-rail); color: var(--rail-text, var(--on-accent)); }
.market-index-page .market-chart { display: grid; grid-template-columns: 4.2ch minmax(0, 1fr); gap: 8px; padding: 3px 8px 2px; background: var(--market-inset); border: 1px solid var(--market-fine); border-radius: 11px; }
.market-index-page .market-chart svg { width: 100%; height: clamp(156px, 34vw, 310px); display: block; color: var(--market-rail); }
.market-index-page .index-y { display: flex; flex-direction: column; justify-content: space-between; font-size: .68rem; line-height: 1; color: var(--market-muted); font-variant-numeric: tabular-nums; text-align: right; padding: clamp(6px, 2vw, 15px) 0; }
.market-index-page #index-plot-empty { grid-column: 1 / -1; padding: 2rem .6rem; text-align: center; color: var(--market-muted); }
.market-index-page .index-x { display: flex; justify-content: space-between; gap: 7px; position: relative; margin: 6px 8px 7px calc(4.2ch + 17px); color: var(--market-muted); font-size: .74rem; font-variant-numeric: tabular-nums; }
.market-index-page .index-year-ticks { position: absolute; inset: 0; pointer-events: none; }
.market-index-page .index-year-ticks span { position: absolute; transform: translateX(-50%); }
.market-index-page #index-move { margin-top: 8px; }
.market-index-page #index-gap-note { margin-top: 5px; }
.market-index-page .market-gap-key { display: inline-block; width: 11px; height: 9px; background: color-mix(in srgb, var(--market-rail) 20%, var(--market-inset)); border: 1px solid var(--market-fine); margin-inline-end: 3px; }
.market-index-page .market-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 15px; border-top: 1px solid var(--market-fine); border-left: 1px solid var(--market-fine); border-radius: 10px; overflow: hidden; }
.market-index-page .market-stats > div { display: grid; align-content: start; border-right: 1px solid var(--market-fine); border-bottom: 1px solid var(--market-fine); padding: 9px 8px; }
.market-index-page .market-stats :is(dt,small) { color: var(--market-muted); font-size: .72rem; }
.market-index-page .market-stats dd { font-variant-numeric: tabular-nums; letter-spacing: -.03em; font-size: 1.2rem; font-weight: 810; line-height: 1.2; margin: 4px 0; }
.market-index-page .market-stats dd span { font-size: .83rem; font-weight: 720; }
.market-index-page .market-stats .market-base-date { font-size: .9rem; }
.market-index-page .market-detail-section { padding: 0 12px 0; margin-top: 10px; background: var(--market-paper); border-radius: 12px; border: 1px solid var(--market-rule); }
.market-index-page .market-detail-section[open] { padding-bottom: 12px; }
.market-index-page .market-detail-section summary { min-height: 44px; font-weight: 750; font-size: .94rem; cursor: pointer; list-style: none; display: flex; flex-wrap: wrap; gap: 7px; align-items: center; }
.market-index-page .market-detail-section summary::-webkit-details-marker { display: none; }
.market-index-page .market-detail-section summary::before { content: '+'; margin-inline-end: 1px; color: var(--market-rail); font-weight: 850; }
.market-index-page .market-detail-section[open] summary::before { content: '−'; }
.market-index-page .basket-filters { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 7px; margin: 9px 0; }
.market-index-page .basket-filters label { display: block; color: var(--market-muted); font-weight: 700; font-size: .8rem; }
.market-index-page :is(#basket-find,#basket-set) { min-height: 44px; width: 100%; margin-top: 4px; font-size: 16px; }
.market-index-page .basket-list { list-style: none; margin: 5px 0; }
.market-index-page .basket-list li { padding: 8px 4px; border-bottom: 1px solid var(--market-fine); }
.market-index-page .basket-list small { color: var(--market-muted); display: block; margin-top: 2px; }
.market-index-page .market-more { border: 1px solid var(--market-rule); color: var(--market-rail); min-height: 44px; padding: 4px 8px; border-radius: 6px; font-weight: 750; cursor: pointer; }
.market-index-page .index-table-wrap { max-height: 250px; overflow: auto; }
.market-index-page .index-table-wrap table { width: 100%; border-collapse: collapse; text-align: left; font-variant-numeric: tabular-nums; font-size: .82rem; }
.market-index-page .index-table-wrap :is(th,td) { padding: 5px 4px; border-bottom: 1px solid var(--market-fine); }
.market-index-page .index-table-wrap :is(th,td):not(:first-child) { text-align: right; }
.market-index-page .market-method { border-top: 1px solid var(--market-rule); margin-top: 25px; padding: 13px 0 0; }
.market-index-page .market-method h2 { font-size: 1.55rem; }
.market-index-page .market-method p:not(.market-kicker) { font-size: .86rem; color: var(--market-muted); max-width: 77ch; margin: 6px 0; }
.market-index-page .market-method .market-detail-section { margin-bottom: 10px; }
.market-index-page :is(a,button,input,select,summary):focus-visible { outline: 2px solid var(--market-rail); outline-offset: 3px; }
@media (max-width: 790px) {
  .market-index-page .market-index-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 600px) {
  .market-index-page .market-lead { grid-template-columns: minmax(0, 1fr); gap: 12px; background-image: linear-gradient(90deg, var(--market-inset) 36%, transparent), repeating-linear-gradient(0deg, transparent 0 29px, var(--market-fine) 30px 31px), repeating-linear-gradient(90deg, transparent 0 29px, var(--market-fine) 30px 31px); }
  .market-index-page .market-tape { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 0 8px; }
  .market-index-page .market-tape button { border-bottom: 0; padding-inline: 3px; }
  .market-index-page .market-tape span { font-size: .71rem; }
  .market-index-page .market-tape strong { font-size: 1rem; }
  .market-index-page .market-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .market-index-page .index-x:has(.index-year-ticks) { margin-bottom: 24px; }
  .market-index-page .index-year-ticks { top: 1.1rem; }
}
@media (max-width: 485px) {
  .market-index-page .market-index-grid { grid-template-columns: minmax(0, 1fr); }
  .market-index-page .market-lead { border-radius: 15px; }
  .market-index-page .market-graded { grid-template-columns: auto minmax(0, 1fr); }
  .market-index-page .market-graded .market-count { grid-column: 2; justify-self: start; }
}
@media (max-width: 345px) {
  .market-index-page .market-tape button { display: grid; justify-content: start; gap: 2px; }
  .market-index-page .basket-filters { grid-template-columns: minmax(0, 1fr); }
  .market-index-page .market-provenance span + span::before { margin-inline-end: 7px; }
}
</style>
