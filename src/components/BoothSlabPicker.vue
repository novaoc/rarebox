<template>
  <details class="slab-tools">
    <summary>Choose slab</summary>
    <div class="slab-options">
      <label>Game
        <select v-model="game" class="select" :disabled="product.catalogSlab">
          <option value="" disabled>Select game</option>
          <option v-for="g in SUPPORTED_GAMES" :key="g.id" :value="g.id">{{ g.label }}</option>
        </select>
      </label>
      <label>Grader
        <select v-model="company" class="select">
          <option v-for="(_, key) in gradesByCompany" :key="key">{{ key }}</option>
        </select>
      </label>
      <label>Grade
        <select v-model="grade" class="select">
          <option v-for="g in gradesByCompany[company]" :key="g">{{ g }}</option>
        </select>
      </label>
      <label class="cert">Certificate (private, optional)
        <input v-model.trim="cert" maxlength="64" class="input" autocomplete="off" />
      </label>
      <button v-if="guide == null && !checked" type="button" class="btn btn-secondary" :disabled="busy" @click="lookup">
        {{ busy ? 'Checking…' : 'Check grade' }}
      </button>
      <span v-else role="status">{{ guide == null ? 'No guide' : '$' + guide.toFixed(2) }}</span>
      <label v-if="buy">Paid $
        <input v-model.number="paid" class="input" type="number" min="0" step="0.01" />
      </label>
      <button type="button" class="btn btn-primary" :disabled="disabled || !game || busy || (buy && moneyOrNull(paid) == null)" @click="pick">
        {{ buy ? 'Buy' : action }}
      </button>
    </div>
    <small v-if="grade !== '10'">The grade guide below 10 combines graders.</small>
  </details>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { gradesByCompany } from '../utils/slabGrades'
import { pcGradeForItem, extractCollectorNumber } from '../utils/gradedPriceQuery'
import { moneyOrNull } from '../utils/boothInventory'
import { SUPPORTED_GAMES } from '../services/priceFeedService'
import { discoverSlabGuide, gradedQuote } from '../services/priceServer'

const props = defineProps({ product: Object, buy: Boolean, disabled: Boolean, action: { type: String, default: 'List' } })
const emit = defineEmits(['pick'])
const norm = text => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const game = ref((props.product.game === 'mtg' ? 'magic' : props.product.game) || SUPPORTED_GAMES.find(g => norm(props.product.set).includes(norm(g.match)))?.id || '')
const company = ref(props.product.selectedGrade?.gradingCompany || 'PSA')
const grade = ref(props.product.selectedGrade?.grade || (props.product.catalogSlab || props.product.psa10 != null ? '10' : '9'))
const cert = ref('')
const paid = ref(null)
const busy = ref(false)
const checked = ref(false)
const fetched = ref(null)
const tier = computed(() => pcGradeForItem({ type: 'graded', gradingCompany: company.value, grade: grade.value }))
const guide = computed(() => {
  if (props.product.catalogSlab) return fetched.value?.price ?? null
  if (tier.value === 'grade9') return props.product.psa9
  if (tier.value === 'psa10') return props.product.psa10
  return fetched.value?.price ?? null
})
watch(company, c => {
  if (!gradesByCompany[c].includes(grade.value)) grade.value = gradesByCompany[c][0]
})
watch(tier, () => { checked.value = false; fetched.value = null })
async function lookup() {
  const key = tier.value
  busy.value = true
  try {
    const result = props.product.catalogSlab
      ? await discoverSlabGuide({ ...props.product, grade: grade.value, gradingCompany: company.value })
      : await gradedQuote(props.product.id, key)
    if (tier.value === key) fetched.value = result
  } catch { /* No guide: keep the slab unpriced. */ }
  finally { busy.value = false; checked.value = tier.value === key }
}
function pick() {
  emit('pick', {
    ...props.product, game: game.value, grade: grade.value, gradingCompany: company.value,
    number: props.product.number || extractCollectorNumber(props.product.name) || '',
    _lang: props.product._lang || (/japanese/i.test(props.product.set || '') ? 'ja' : undefined),
    ...(props.product.catalogSlab && fetched.value && {
      pcGuidePath: fetched.value.product_path, pcProductId: fetched.value.product_id,
      slabPriceMode: 'guide', priceStamp: fetched.value.observedAt,
    }),
    certNumber: cert.value || undefined, price: guide.value, _cost: paid.value,
  })
  cert.value = ''
  paid.value = null
}
</script>

<style scoped>
.slab-tools { flex: 1 1 100%; min-width: 0; font-size: 13px; }
.slab-tools summary { cursor: pointer; color: var(--accent-text); padding: 10px 0; }
.slab-options { display: grid; grid-template-columns: repeat(auto-fit,minmax(100px,1fr)); gap: 8px; align-items: end; }
.slab-options label { display: grid; gap: 4px; min-width: 0; }
.slab-options .cert { grid-column: 1 / -1; }
.slab-options :is(input, select, button) { width: 100%; min-height: 44px; min-width: 0; }
.slab-tools small { display: block; margin-top: 6px; color: var(--text-muted); }
</style>
