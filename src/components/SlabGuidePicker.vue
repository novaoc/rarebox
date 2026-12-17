<template>
  <div class="pc-fetch-section slab-guide-picker mt-2">
    <label class="pc-fetch-label" :for="uid">Slab price guide</label>
    <p class="guide-help text-muted">
      {{ linked ? 'Tracking this PriceCharting printing.' : eligibleForLookup
        ? 'Rarebox looks for an exact guide automatically. No guide linked yet.' : 'Not tracking a price guide.' }}
      Paste its PriceCharting product link or ID if search is unavailable.
    </p>
    <div class="flex gap-2 pc-fetch-row">
      <input :id="uid" ref="sourceInput" v-model.trim="source" class="input" aria-label="PriceCharting printing, link or ID"
        autocomplete="off" @keydown.enter.prevent="check" />
      <button type="button" class="btn btn-secondary pc-fetch-btn" :disabled="busy || !source"
        @click="check">{{ busy ? 'Checking…' : 'Check guide' }}</button>
    </div>
    <p v-if="error" class="text-danger guide-help" role="status">{{ error }}</p>
    <div v-if="quote" class="pc-result-box mt-2">
      <div class="pc-result-price-main">${{ quote.price.toFixed(2) }}</div>
      <div class="pc-result-meta">{{ quote.product_name }} · {{ quote.grade_label }} · PriceCharting</div>
      <p v-if="quote.grade.startsWith('grade')" class="guide-help text-muted">
        This number-grade guide can include other grading companies.
      </p>
      <button type="button" class="btn btn-primary pc-apply-btn mt-2" @click="apply">Track this guide</button>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue'
import { lookupSlabGuide, refreshSlabGuide } from '../services/priceServer.js'
import { canFindAutomaticSlabGuide, findSlabGuideQuery, slabIdentityKey, trackedSlabRef } from '../utils/gradedGuide.js'

const props = defineProps({
  slab: { type: Object, required: true },
  linked: { type: Boolean, default: false },
})
const emit = defineEmits(['apply'])
const uid = useId()
const eligibleForLookup = computed(() => canFindAutomaticSlabGuide(props.slab))
const source = ref(findSlabGuideQuery(props.slab))
const sourceInput = ref(null)
const quote = ref(null)
const error = ref('')
const busy = ref(false)
let request = 0
watch(() => slabIdentityKey(props.slab), () => {
  source.value = findSlabGuideQuery(props.slab)
  clear()
})
watch(source, clear)

function clear() {
  request++
  busy.value = false
  quote.value = null
  error.value = ''
}

const messages = {
  missing_number: 'Choose the matching card in Search or add its collector number before tracking. A manual value is still available.',
  no_results: 'No exact printing found. Try the matching PriceCharting product link or ID.',
  ambiguous_printing: 'More than one printing matched. Paste the exact PriceCharting product link or ID.',
  wrong_printing: 'This guide does not match the card’s name, set, number, or language.',
  invalid_product: 'Enter a valid PriceCharting product link or numeric ID.',
  search_unavailable: 'PriceCharting search is unavailable. Paste the exact product link or ID, or enter a manual value.',
  no_graded_data: 'No guide for this grade. You can enter a manual value. The raw card price is never used.',
  timeout: 'The guide timed out. Try again, or enter a manual value.',
}

async function check() {
  if (busy.value || !source.value) return
  const id = ++request
  busy.value = true
  quote.value = null
  error.value = ''
  const slab = props.slab
  try {
    const saved = trackedSlabRef(slab)
    const result = saved && source.value === findSlabGuideQuery(slab)
      ? await refreshSlabGuide(slab)
      : await lookupSlabGuide(slab, source.value)
    if (id === request) quote.value = result
  } catch (e) {
    if (id === request) error.value = messages[e.message] || 'The price guide is unavailable. Try again or enter a manual value.'
  } finally {
    if (id === request) busy.value = false
  }
}

async function apply() {
  if (!quote.value) return
  emit('apply', quote.value)
  quote.value = null
  await nextTick()
  sourceInput.value?.focus({ preventScroll: true })
}
</script>

<style scoped>
.slab-guide-picker .guide-help { font-size: var(--fs-xs, 0.8rem); line-height: 1.45; margin-block: 0.375rem; }
.slab-guide-picker .pc-result-price-main { color: var(--accent-text); font-weight: 700; font-size: 1.2rem; }
.slab-guide-picker .pc-result-box { padding: 0.75rem; border: var(--bw) solid var(--border); border-radius: var(--radius); }
.slab-guide-picker .pc-result-meta { color: var(--text-muted); font-size: var(--fs-xs, 0.8rem); }
.slab-guide-picker input { min-width: 0; }
.slab-guide-picker button { min-height: 44px; }
</style>
