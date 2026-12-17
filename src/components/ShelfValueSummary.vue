<template>
  <div class="value-summary">
    <div class="market-total">
      <span class="value-label">Estimated value</span>
      <strong class="value-total">{{ money(stats.estimated) }}</strong>
      <small>{{ stats.priced }} of {{ stats.count }} {{ stats.count === 1 ? 'holding' : 'holdings' }} priced</small>
    </div>
    <dl v-if="stats.count" class="value-comparison">
      <div>
        <dt>Recorded purchase cost</dt><dd>{{ money(stats.recordedPaid) }}</dd>
        <small>{{ stats.costed }} of {{ stats.count }} with cost recorded</small>
      </div>
      <div>
        <dt>Estimated gain or loss</dt>
        <dd :class="stats.gain < 0 ? 'text-danger' : stats.gain > 0 ? 'text-success' : ''">
          {{ signedMoney(stats.gain) }}<small v-if="stats.gainPct != null"> · {{ signedPct(stats.gainPct) }}</small>
        </dd>
        <small>Based on {{ stats.comparable }} of {{ stats.count }} with both prices</small>
      </div>
    </dl>
    <p v-if="stats.count && !stats.costed" class="value-coverage">Add a purchase price to see how much your holdings are up or down.</p>
    <p v-else-if="stats.count && !stats.comparable" class="value-coverage">An estimate is needed before we can compare it with what you paid.</p>
    <details v-else-if="stats.comparable && stats.comparable < stats.count" class="value-coverage">
      <summary>How gain or loss is calculated</summary>
      <p>For those {{ stats.comparable }} holdings: {{ money(stats.compareEstimated) }} estimated value minus {{ money(stats.paid) }} paid.</p>
    </details>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { compareShelfCosts, money, signedMoney, signedPct } from '../utils/shelfValuation.js'
const props = defineProps({ items: { type: Array, required: true } })
const stats = computed(() => compareShelfCosts(props.items))
</script>

<style scoped>
.value-summary { margin-bottom: 1rem; }
.market-total { display: grid; gap: .12rem; }
.value-label, .market-total small, .value-comparison > div > small, .value-coverage { color: var(--text-secondary); }
.value-total { font-size: clamp(1.65rem, 5vw, 2.4rem); line-height: 1.2; font-variant-numeric: tabular-nums; }
.value-comparison { display: flex; gap: .8rem 1.8rem; flex-wrap: wrap; margin: .75rem 0 .2rem; }
.value-comparison dt { color: var(--text-secondary); font-size: .8rem; }
.value-comparison dd { margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; }
.value-coverage summary { cursor: pointer; }
.value-coverage { margin: .35rem 0 0; font-size: .78rem; }
</style>
