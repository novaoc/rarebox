<template>
  <div class="modal-overlay" @click.self="!saving && $emit('close')">
    <div ref="addDialog" class="modal" role="dialog" aria-modal="true" :aria-labelledby="modalTitle" tabindex="-1" @keydown="handleDialogKeys">
      <div class="modal-header">
        <h3 :id="modalTitle">Add to Shelf</h3>
        <button class="btn btn-ghost btn-icon" :disabled="saving" aria-label="Close Add to Shelf" @click="$emit('close')">✕</button>
      </div>

      <div class="modal-body">
        <!-- Game / TCG selector — only when adding freshly (not from a card) -->
        <div v-if="!props.card && !props.tcgCard" class="form-group mb-3">
          <label class="form-label">Game / TCG</label>
          <select v-model="game" class="select">
            <option v-for="g in games" :key="g.id" :value="g.id">{{ g.label }}</option>
          </select>
        </div>

        <!-- Type selector: card, graded, and sealed for all TCGs -->
        <div v-if="!props.defaultType && !props.tcgCard?.sealed" class="type-tabs mb-4">
          <button
            v-for="t in visibleTypes"
            :key="t.value"
            class="type-tab"
            :class="{ active: itemType === t.value }"
            @click="itemType = t.value"
          >
            <RbIcon :name="t.icon" :size="16" /> {{ t.label }}
          </button>
        </div>

        <!-- Card / Graded: show card info (Pokémon raw card or prefilled TCG card) -->
        <div v-if="cardNorm && (itemType === 'card' || itemType === 'graded')" class="card-preview">
          <img v-if="cardNorm.images?.small" :src="cardNorm.images.small" :alt="cardNorm.name" class="card-thumb" @error="$event.target.style.display='none'" />
          <div class="card-preview-info">
            <div class="card-preview-name">{{ cardNorm.name }}</div>
            <div class="card-preview-set">{{ cardNorm.set?.name }} · #{{ cardNorm.number }}</div>
            <div class="card-preview-price" v-if="currentPrice != null">
              {{ cardNorm._lang === 'ja' ? 'Price guide:' : 'Market:' }} <span class="text-accent font-bold">${{ currentPrice.toFixed(2) }}</span>
            </div>
          </div>
        </div>
        <div v-else-if="tcgCard && (itemType === 'card' || itemType === 'graded')" class="card-preview">
          <img v-if="tcgCard.image" :src="tcgCard.image" :alt="tcgCard.name" class="card-thumb" @error="$event.target.style.display='none'" />
          <div class="card-preview-info">
            <div class="card-preview-name">{{ tcgCard.name }}</div>
            <div class="card-preview-set">{{ tcgCard.set }} · #{{ tcgCard.number }}</div>
            <div class="card-preview-price" v-if="itemType === 'card' && browseMarketPrice(tcgCard) != null">
              Market: <span class="text-accent font-bold">${{ Number(tcgCard.price).toFixed(2) }}</span>
            </div>
          </div>
        </div>

        <!-- Graded non-Pokémon without a prefilled card: identity fields -->
        <div v-if="itemType === 'graded' && !isPokemon && !card && !tcgCard" class="mb-3">
          <div class="form-group">
            <label class="form-label">Card Name</label>
            <input v-model="form.name" class="input" placeholder="e.g. Ahri (Signature)" aria-label="Graded card name" />
          </div>
          <div class="form-group">
            <label class="form-label">Set</label>
            <input v-model="form.setName" class="input" placeholder="e.g. Origin" aria-label="Graded card set" />
          </div>
          <div class="form-group">
            <label class="form-label">Collector #</label>
            <input v-model="form.number" class="input" placeholder="e.g. 299" aria-label="Graded card collector number" />
          </div>
          <p v-if="isRiftbound" class="text-muted" style="font-size:11px;line-height:1.4;margin-top:4px">
            Riftbound graded fetch needs a collector number (or pick the card from search/browse). Manual value is always allowed.
          </p>
        </div>

        <label v-if="itemType === 'graded' && needsSlabFinish" class="form-group mt-2">
          <span class="form-label">Slab finish</span>
          <select v-model="form.priceVariant" class="select" aria-label="Slab finish">
            <option value="" disabled>Choose the exact finish</option>
            <option v-if="form.priceVariant && !variants.some(v => v.key === form.priceVariant)"
              :value="form.priceVariant">{{ formatVariantLabel(form.priceVariant) }}</option>
            <option v-for="v in variants" :key="v.key" :value="v.key">{{ v.label }}</option>
          </select>
        </label>
        <p v-else-if="itemType === 'graded' && form.priceVariant" class="text-muted">
          Finish: {{ formatVariantLabel(form.priceVariant) }}
        </p>

        <!-- Graded specific (all TCGs including Riftbound) — physical
             key-caps, same as the trade grading prompt: the selected key
             sits pressed-in (6.5) -->
        <div v-if="itemType === 'graded'" class="mt-3">
          <div class="form-group">
            <label class="form-label">Grading Company</label>
            <div class="keycap-row">
              <button v-for="c in gradeCompanies" :key="c" type="button" class="keycap keycap-sm" :class="{ selected: form.gradingCompany === c }" :aria-pressed="form.gradingCompany === c" @click="setGradeCompany(c)">{{ c }}</button>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Grade</label>
            <div class="keycap-row">
              <button v-for="g in gradeOptions" :key="g" type="button" class="keycap keycap-sm" :class="{ selected: String(form.grade) === g }" :aria-pressed="String(form.grade) === g" @click="form.grade = g">{{ g }}</button>
            </div>
          </div>
        </div>

        <label v-if="itemType === 'graded'" class="form-group">
          <span class="form-label">Certificate number (optional, private)</span>
          <input v-model.trim="form.certNumber" maxlength="64" class="input" autocomplete="off" placeholder="One slab per certificate" />
        </label>

        <template v-if="itemType === 'graded'">
          <SlabGuidePicker v-if="!needsSlabFinish || !!form.priceVariant" :slab="gradedSlab" :linked="Boolean(appliedGuide)" @apply="applyGradingPCPrice" />
          <label class="form-group mt-2">
            <span class="form-label">{{ appliedGuide ? 'Tracked guide ($)' : 'Manual value ($, optional)' }}</span>
            <input :value="form.currentValue ?? ''" @input="setManualGradeValue" class="input" type="number"
              min="0" step="0.01" placeholder="Leave blank if unknown" aria-label="Current graded market value" />
          </label>
        </template>

        <!-- Card variant selector -->
        <div v-if="itemType === 'card' && variants.length > 0" class="form-group mt-2">
          <label class="form-label">Variant / Finish</label>
          <select v-model="form.priceVariant" class="select" aria-label="Variant / Finish">
            <option v-if="cardNorm?._lang === 'ja' && !variants.some(v => v.key === 'normal')" value="">Base printing · no guide quote</option>
            <option v-for="v in variants" :key="v.key" :value="v.key">
              {{ v.label }} — ${{ v.market?.toFixed(2) || '—' }}
            </option>
          </select>
        </div>

        <!-- Sealed (Pokémon) + non-Pokémon raw/sealed search. Graded Riftbound
             uses the grade-aware section above — never this raw feed. -->
        <div v-if="itemType === 'sealed' || (!isPokemon && itemType !== 'graded')">
          <!-- Search -->
          <div v-if="!props.tcgCard?.sealed" class="form-group">
            <label class="form-label">{{ itemType === 'sealed' ? 'Find the exact sealed product' : 'Find a card' }}</label>
            <div class="flex gap-2">
              <input
                v-model="sealedQuery"
                aria-label="Product or card search"
                class="input"
                :placeholder="itemType === 'sealed' ? 'e.g. Surging Sparks Booster Box…' : 'e.g. card or set name…'"
                @keyup.enter="doSealedSearch"
              />
              <button
                class="btn btn-secondary btn-sm"
                :disabled="sealedSearching || !sealedQuery.trim()"
                @click="doSealedSearch"
                style="flex-shrink:0"
              >
                <span v-if="sealedSearching" class="spinner spinner-sm"></span>
                <span v-else>Search</span>
              </button>
            </div>
            <div v-if="sealedError" class="text-danger mt-1" style="font-size:12px">{{ sealedError }}</div>
          </div>

          <!-- Results -->
          <div v-if="sealedResults.length > 0" class="sealed-results mb-3">
            <button
              v-for="r in sealedResults"
              type="button"
              :key="r.sealed && r.id ? r.game + ':' + r.id : r.url"
              class="sealed-result"
              :class="{ selected: form.name === r.name && form.setName === r.set }"
              @click="selectSealed(r)"
            >
              <img v-if="r.image" :src="r.image" class="sealed-result-img" loading="lazy" />
              <div class="sealed-result-info">
                <div class="sealed-result-name">{{ r.name }}</div>
                <div class="sealed-result-set">{{ r.set }}</div>
              </div>
              <div class="sealed-result-price text-accent" v-if="r.price != null">${{ r.price.toFixed(2) }}</div>
              <div class="sealed-result-price text-muted" v-else>Not priced</div>
            </button>
          </div>

          <!-- Selected product preview -->
          <div v-if="form.name" class="sealed-selected mb-3">
            <div class="sealed-selected-label">Selected</div>
            <div class="sealed-selected-row">
              <img v-if="form.imageUrl" :src="form.imageUrl" class="sealed-selected-img" />
              <div>
                <div class="sealed-selected-name">{{ form.name }}</div>
                <div class="sealed-selected-set">{{ form.setName }}</div>
              </div>
            </div>
            <button class="btn btn-ghost btn-sm mt-1" style="font-size:11px" v-if="!props.tcgCard?.sealed" @click="clearSealed">✕ Clear</button>
          </div>

          <!-- Manual fallback -->
          <details v-if="!props.tcgCard?.sealed && !pickedSealed" class="mt-1 mb-2">
            <summary style="font-size:12px;color:var(--text-muted);cursor:pointer">Enter manually instead</summary>
            <div class="form-group mt-2">
              <label class="form-label">Product Name</label>
              <input v-model="form.name" class="input" placeholder="e.g. Scarlet & Violet Booster Box" />
            </div>
            <div class="form-group">
              <label class="form-label">Set / Series</label>
              <input v-model="form.setName" class="input" placeholder="e.g. Scarlet & Violet Base" />
            </div>
          </details>

          <div class="form-group">
            <label class="form-label">Current Market Value ($)</label>
            <input ref="currentMarketInput" v-model.number="form.currentValue" class="input" type="number" min="0" step="0.01" aria-label="Current market value" placeholder="Leave blank if unknown" />
          </div>
        </div>

        <!-- Shared fields -->
        <div class="form-row">
          <div class="form-group">
            <label for="add-item-purchase-price" class="form-label">Purchase Price ($, optional)</label>
            <input id="add-item-purchase-price" v-model.number="form.purchasePrice" class="input" type="number" min="0" step="0.01" placeholder="Leave blank if unknown" />
          </div>
          <div class="form-group">
            <label class="form-label">Quantity</label>
            <div class="stepper" role="group" aria-label="Quantity">
              <button type="button" class="stepper-btn" :disabled="(form.quantity || 1) <= 1" aria-label="Decrease quantity" @click="form.quantity = Math.max(1, (form.quantity || 1) - 1)">−</button>
              <span class="stepper-value">{{ form.quantity || 1 }}</span>
              <button type="button" class="stepper-btn" aria-label="Increase quantity" @click="form.quantity = (form.quantity || 1) + 1">+</button>
            </div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Purchase Date</label>
          <input v-model="form.purchaseDate" class="input" type="date" />
        </div>

        <div class="form-group">
          <label class="form-label">Shelf</label>
          <select v-model="form.portfolioId" class="select">
            <option v-for="p in store.portfolios" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>

        <div class="form-group">
          <label class="form-label">Notes (optional)</label>
          <textarea v-model="form.notes" class="textarea" placeholder="Any notes about this item..."></textarea>
        </div>
      </div>

      <div class="modal-footer">
        <p v-if="saveError" role="alert" class="text-danger">{{ saveError }}</p>
        <button class="btn btn-secondary" :disabled="saving" @click="$emit('close')">Cancel</button>
        <button class="btn btn-primary" :disabled="saving || !canSubmit" @click="submit">
          {{ saving ? 'Saving…' : 'Add to Shelf' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import RbIcon from './icons/RbIcon.vue'
import SlabGuidePicker from './SlabGuidePicker.vue'
import { ref, computed, watch, onMounted, onUnmounted, nextTick, useId } from 'vue'
import { usePortfolioStore } from '../stores/portfolio'
import { browseMarketPrice } from '../services/tcg/providers'
import { formatVariantLabel, getAllVariants, getMarketPrice, getRefreshMarketPrice } from '../services/pokemonApi'
import { searchSealed } from '../services/sealedIndex'
import { SUPPORTED_GAMES, searchProducts } from '../services/priceFeedService'
import { guidePriceUpdate, manualSlabValue, slabIdentityKey } from '../utils/gradedGuide.js'
import { connectAutomaticSlabGuide } from '../utils/autoSlabTracking.js'
import { finiteMoney, observedAtSource } from '../utils/shelfValuation.js'
import { validateSlabGrade } from '../utils/slabSearch.js'
import { resolveNonPokemonSubmitType } from '../utils/addItemSubmitType'

const props = defineProps({
  card: { type: Object, default: null },
  defaultPortfolioId: { type: String, default: null },
  defaultType: { type: String, default: null },
  defaultGrade: { type: Object, default: null },
  // Pre-filled non-Pokémon card from the Browse view:
  // { game, name, set, number, image, price }
  tcgCard: { type: Object, default: null }
})

const emit = defineEmits(['close', 'added'])
const store = usePortfolioStore()
const addDialog = ref(null)
const modalTitle = useId()
let returnFocus = null

function handleDialogKeys(event) {
  if (event.key === 'Escape' && !saving.value) {
    event.preventDefault()
    event.stopPropagation()
    emit('close')
  }
  if (event.key !== 'Tab' || !addDialog.value) return
  const targets = [...addDialog.value.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')]
    .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0)
  if (!targets.length) { event.preventDefault(); return }
  const index = targets.indexOf(document.activeElement)
  if (event.shiftKey ? index <= 0 : index < 0 || index === targets.length - 1) {
    event.preventDefault()
    targets[event.shiftKey ? targets.length - 1 : 0].focus()
  }
}

const itemType = ref(props.tcgCard?.sealed ? 'sealed' : props.defaultType || 'card')
const types = [
  { value: 'card', label: 'Raw Card', icon: 'card' },
  { value: 'graded', label: 'Graded Slab', icon: 'trophy' },
  { value: 'sealed', label: 'Sealed Product', icon: 'box' },
]

// Game / TCG. Pokémon keeps the rich pokemontcg.io flow; any other game is
// tracked via PriceCharting search (singles + sealed). A card passed in from
// Pokémon search locks the game to pokemon.
const game = ref(props.tcgCard?.game || 'pokemon')
const games = SUPPORTED_GAMES
const isPokemon = computed(() => game.value === 'pokemon')
const isRiftbound = computed(() => game.value === 'riftbound')
// Every graded slab uses grade-aware PriceCharting — never raw/TCGplayer.
// All TCGs get card / graded / sealed — including Riftbound graded slabs.
const visibleTypes = computed(() => types)
// Whether the currently-selected non-Pokémon product is a sealed product.
const selectedIsSealed = ref(false)
const pickedSealed = ref(null)
const currentMarketInput = ref(null)
const catalogSealed = computed(() => props.tcgCard?.sealed ? props.tcgCard : pickedSealed.value)
let sealedSearchSeq = 0

import { gradesByCompany } from '../utils/slabGrades.js'
const gradeOptions = computed(() => gradesByCompany[form.value.gradingCompany] || gradesByCompany.PSA)

// Search legs can hand a FLAT Pokémon card (JP index results: `image`
// instead of `images`, a string `set` like "Super Electric Breaker (SV8)",
// top-level `price`) — normalize to the rich pokemontcg.io shape once so
// the preview and both submit paths store images/set correctly. Cards
// added through the raw flat shape saved with no picture and no set.
const cardNorm = computed(() => {
  const c = props.card
  if (!c) return null
  // Set id from the card id's prefix before the LAST dash: SV8-136 → SV8,
  // x-mep-29 → x-mep. Ids without a dash carry no derivable set id.
  const cid = String(c.id || '')
  const set = typeof c.set === 'string'
    ? {
        id: cid.includes('-') ? cid.slice(0, cid.lastIndexOf('-')) : undefined,
        name: c.set.replace(/\s*\([^)]*\)\s*$/, ''),
      }
    : c.set
  const images = c.images || (c.image ? { small: c.image, large: c.image } : undefined)
  return { ...c, set, images }
})
const gradeCompanies = Object.keys(gradesByCompany)
function setGradeCompany(c) {
  form.value.gradingCompany = c
  const grades = gradesByCompany[c] || gradesByCompany.PSA
  // Single-grade companies (CGC Pristine, BGS Black) force their only grade
  if (!grades.includes(String(form.value.grade))) form.value.grade = grades[0]
}

// Graded PriceCharting fetch (all TCGs — grade-aware, never raw market)
const appliedGuide = ref(null)
const editedManualGradeValue = ref(false)
const saving = ref(false)
const saveError = ref('')

function gradedIdentitySrc() {
  if (props.card) {
    return {
      game: 'pokemon',
      name: props.card.name,
      setName: cardNorm.value?.set?.name,
      number: props.card.number,
      _lang: props.card._lang || null,
      priceVariant: form.value.priceVariant || props.card.priceVariant || null,
    }
  }
  if (props.tcgCard) {
    return {
      game: props.tcgCard.game || game.value,
      name: props.tcgCard.name || form.value.name,
      setName: props.tcgCard.set || form.value.setName,
      number: props.tcgCard.number || form.value.number,
      _lang: props.tcgCard._lang || null,
      priceVariant: form.value.priceVariant || props.tcgCard.priceVariant || null,
    }
  }
  return {
    game: game.value,
    name: form.value.name,
    setName: form.value.setName,
    number: form.value.number,
  }
}

const gradedSlab = computed(() => ({
  ...gradedIdentitySrc(),
  type: 'graded',
  cardId: props.card?.id || props.tcgCard?.id,
  currentValue: form.value.currentValue,
  slabPriceMode: editedManualGradeValue.value ? 'manual' : null,
  grade: form.value.grade,
  gradingCompany: form.value.gradingCompany,
  pcProductId: appliedGuide.value?.product_id,
  pcGuidePath: appliedGuide.value?.product_path,
}))

function applyGradingPCPrice(quote) {
  form.value.currentValue = quote.price
  editedManualGradeValue.value = false
  appliedGuide.value = quote
}
function setManualGradeValue(event) {
  editedManualGradeValue.value = true
  form.value.currentValue = event.target.value === '' ? null : event.target.valueAsNumber
  appliedGuide.value = null
}

// Sealed search
const sealedQuery = ref('')
const sealedSearching = ref(false)
const sealedResults = ref([])
const sealedError = ref('')

async function doSealedSearch() {
  const query = sealedQuery.value.trim()
  if (query.length < 2) return
  const seq = ++sealedSearchSeq
  sealedSearching.value = true
  sealedError.value = ''
  sealedResults.value = []
  try {
    const exact = itemType.value === 'sealed'
    const results = exact
      ? await searchSealed(query, { games: [game.value] })
      : (await searchProducts(query, game.value)).filter(row => !row.sealed)
    if (seq !== sealedSearchSeq) return
    sealedResults.value = results
    if (!results.length) sealedError.value = exact
      ? 'No matching catalog product. You can enter a manual item below.'
      : 'No cards found.'
  } catch (e) {
    if (seq !== sealedSearchSeq) return
    sealedError.value = e.message === 'timeout' ? 'Request timed out' : 'Search unavailable'
  } finally {
    if (seq === sealedSearchSeq) sealedSearching.value = false
  }
}

async function selectSealed(result) {
  pickedSealed.value = itemType.value === 'sealed' && result.sealed && result.id ? result : null
  form.value.name = result.name
  form.value.setName = result.set
  form.value.pcUrl = result.url
  form.value.imageUrl = result.image || ''
  form.value.currentValue = result.price ?? null
  // Pokémon results are always sealed; other TCGs carry an inferred `sealed` flag.
  selectedIsSealed.value = isPokemon.value ? true : (result.sealed !== false)
  sealedResults.value = []
  await nextTick()
  currentMarketInput.value?.focus({ preventScroll: true })
}

function clearSealed() {
  pickedSealed.value = null
  form.value.name = ''
  form.value.setName = ''
  form.value.currentValue = null
  form.value.pcUrl = ''
  form.value.imageUrl = ''
  selectedIsSealed.value = false
}

const incomingGrade = validateSlabGrade(props.defaultGrade)
const form = ref({
  name: '',
  setName: '',
  number: '',
  pcUrl: '',
  imageUrl: '',
  priceVariant: props.card?.priceVariant || props.tcgCard?.priceVariant || '',
  gradingCompany: incomingGrade?.gradingCompany || 'PSA',
  grade: incomingGrade?.grade || '10',
  certNumber: '',
  purchasePrice: null,
  currentValue: null,
  quantity: 1,
  purchaseDate: new Date().toISOString().split('T')[0],
  portfolioId: '',
  notes: ''
})

const variants = computed(() => {
  if (!props.card) return []
  return getAllVariants(props.card)
})

const needsSlabFinish = computed(() => itemType.value === 'graded' && variants.value.length > 1)
function chooseDefaultPokemonFinish() {
  if (!props.card || form.value.priceVariant || !variants.value.length) return
  if (itemType.value === 'graded' && variants.value.length > 1) return
  const priority = ['holofoil', '1stEditionHolofoil', 'unlimitedHolofoil', 'reverseHolofoil', 'normal']
  const best = priority.find(k => variants.value.some(v => v.key === k))
  form.value.priceVariant = props.card._lang === 'ja' ? (variants.value.some(v => v.key === 'normal') ? 'normal' : '') : best || variants.value[0]?.key || ''
}

function pokemonMarket() {
  if (!props.card) return null
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  if (props.card._lang === 'ja') {
    // Flat search rows supply a dated base guide while the rich picker loads.
    if (!props.card._exactJpPrices) {
      const observed = Date.parse(props.card.priceStamp)
      return Number.isFinite(observed) && observed <= Date.now() && Date.now() - observed <= 36 * 60 * 60 * 1000
        ? num(props.card.price) : null
    }
    return num(getRefreshMarketPrice(props.card, form.value.priceVariant))
  }
  if (props.card._exactEnPrices || (props.card._dataset && !props.card._lang)) {
    return num(getRefreshMarketPrice(props.card, form.value.priceVariant))
  }
  if (form.value.priceVariant) {
    const v = variants.value.find(v => v.key === form.value.priceVariant)
    // market ?? mid so mid-only variants still show; $0 market wins over mid
    return num(v?.market) ?? num(v?.mid)
  }
  const result = getMarketPrice(props.card)
  // Default path returns {price,variant}; never collapse $0 with ||.
  // Flat search shapes (JP index results) carry price top-level instead of
  // tcgplayer.prices — without this fallback they saved with NO price.
  return num(result?.price) ?? (typeof result === 'number' ? num(result) : null) ?? num(props.card.price)
}
const currentPrice = computed(() => itemType.value === 'card' ? pokemonMarket() : null)

const canSubmit = computed(() => {
  if (!Number.isSafeInteger(form.value.quantity) || form.value.quantity < 1) return false
  if (itemType.value === 'graded' && (needsSlabFinish.value && !form.value.priceVariant || form.value.certNumber && form.value.quantity !== 1)) return false
  if ([form.value.purchasePrice, form.value.currentValue].some(n => n !== '' && n != null && (!Number.isFinite(n) || n < 0))) return false
  if (!isPokemon.value) return form.value.name.trim().length > 0
  if (itemType.value === 'sealed') return form.value.name.trim().length > 0
  return !!props.card
})

async function submit() {
  if (!canSubmit.value || saving.value) return
  const portfolioId = form.value.portfolioId || store.portfolios[0]?.id
  if (!portfolioId) return

  const picked = catalogSealed.value
  const sealedId = String(picked?.tcgplayerId || picked?.id || '')
  let item = {
    type: itemType.value,
    quantity: form.value.quantity || 1,
    purchasePrice: finiteMoney(form.value.purchasePrice),
    purchasePriceRecorded: finiteMoney(form.value.purchasePrice) != null,
    purchaseDate: form.value.purchaseDate,
    notes: form.value.notes,
    ...(itemType.value === 'graded' && {
      certNumber: form.value.certNumber || undefined,
      priceVariant: form.value.priceVariant || props.tcgCard?.priceVariant || undefined,
    }),
    ...(itemType.value === 'sealed' && picked && /^\d+$/.test(sealedId) && {
      tcgplayerId: sealedId,
      upc: picked.upc || undefined,
      _lang: picked._lang || null,
      lastPriceUpdate: form.value.currentValue === picked.price ? picked.priceStamp : undefined,
    }),
  }

  if (!isPokemon.value) {
    // A missing market stays unknown. Store purchase cost separately.
    // Explicit itemType==='graded' always wins over a stale selectedIsSealed
    // flag (sealed→graded tab switch must never save a slab as sealed).
    const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    const value = num(form.value.currentValue)
    const kind = resolveNonPokemonSubmitType(itemType.value, selectedIsSealed.value)
    if (kind === 'graded') {
      item = {
        ...item,
        type: 'graded',
        game: game.value,
        tcgplayerId: props.tcgCard?.tcgplayerId || undefined,
        _lang: props.tcgCard?._lang || null,
        cardId: props.tcgCard?.id || undefined,
        cardData: {
          name: form.value.name,
          number: props.tcgCard?.number || form.value.number || '',
          set: { id: props.tcgCard?.setId || undefined, name: form.value.setName },
          images: { small: form.value.imageUrl },
          rarity: props.tcgCard?.rarity || '',
          _lang: props.tcgCard?._lang || null,
        },
        gradingCompany: form.value.gradingCompany,
        grade: form.value.grade,
        // Missing graded data stays unknown. Never manufacture a tracked $0
        // or purchase-price market value; an explicit manual $0 remains valid.
        currentValue: num(form.value.currentValue),
      }
    } else if (kind === 'sealed') {
      item = {
        ...item,
        type: 'sealed',
        game: game.value,
        name: form.value.name,
        setName: form.value.setName,
        pcUrl: form.value.pcUrl,
        imageUrl: form.value.imageUrl,
        sealedType: 'sealed',
        currentValue: value,
      }
    } else {
      // Recheck the source on submit in case the modal was left open.
      // An explicitly edited value is a new observation, not the old feed.
      const fromFeed = props.tcgCard && value != null && value === props.tcgCard.price
      item = {
        ...item,
        type: 'card',
        game: game.value,
        tcgplayerId: props.tcgCard?.tcgplayerId || undefined,
        priceVariant: form.value.priceVariant || props.tcgCard?.priceVariant || undefined,
        _lang: props.tcgCard?._lang || null,
        cardId: props.tcgCard?.id || undefined,
        cardData: {
          name: form.value.name,
          number: props.tcgCard?.number || '',
          set: { id: props.tcgCard?.setId || undefined, name: form.value.setName },
          images: { small: form.value.imageUrl },
          rarity: props.tcgCard?.rarity || '',
          _lang: props.tcgCard?._lang || null,
        },
        pcUrl: form.value.pcUrl,
        currentMarketPrice: fromFeed ? browseMarketPrice(props.tcgCard) : value,
        lastPriceUpdate: fromFeed ? props.tcgCard.priceStamp : undefined,
      }
    }
  } else if (itemType.value === 'card') {
    const c = cardNorm.value
    item = {
      ...item,
      cardId: c.id,
      _lang: c._lang || null,
      ...(c._lang === 'ja' && (!form.value.priceVariant || form.value.priceVariant === 'normal') && { tcgplayerId: c.tcgplayerId }),
      cardData: {
        name: c.name,
        number: c.number,
        images: c.images,
        set: { id: c.set?.id, name: c.set?.name },
        rarity: c.rarity,
        supertype: c.supertype,
        subtypes: c.subtypes,
      },
      priceVariant: form.value.priceVariant,
      currentMarketPrice: pokemonMarket(),
      lastPriceUpdate: c._lang === 'ja' ? c._priceStamp || c.priceStamp : c._exactEnPrices ? c._priceStamp : undefined,
    }
  } else if (itemType.value === 'graded') {
    const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    const c = cardNorm.value
    item = {
      ...item,
      cardId: c.id,
      tcgplayerId: c.tcgplayerId || undefined,
      _lang: c._lang || null,
      cardData: {
        name: c.name,
        number: c.number,
        images: c.images,
        set: { id: c.set?.id, name: c.set?.name },
        rarity: c.rarity,
      },
      gradingCompany: form.value.gradingCompany,
      grade: form.value.grade,
      // Explicit $0 graded market is valid; only fall back when unset.
      currentValue: num(form.value.currentValue),
    }
  } else {
    const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    item = {
      ...item,
      name: form.value.name,
      setName: form.value.setName,
      pcUrl: form.value.pcUrl,
      imageUrl: form.value.imageUrl,
      sealedType: 'sealed',
      currentValue: num(form.value.currentValue),
    }
  }

  if (item.type === 'sealed') {
    const observation = picked && picked.price === item.currentValue
      ? observedAtSource(item, item.currentValue, picked.priceStamp) : null
    item.marketObservation = observation
    item.sealedPriceMode = observation ? 'catalog' : item.currentValue != null ? 'manual' : undefined
    if (!observation) item.lastPriceUpdate = null
  }
  if (item.type === 'card') {
    const card = cardNorm.value
    const stamp = card?._lang === 'ja' || card?._exactEnPrices ? card._priceStamp
      : props.tcgCard?.price != null && form.value.currentValue === props.tcgCard.price
        ? props.tcgCard.priceStamp : null
    item.marketObservation = observedAtSource(item, item.currentMarketPrice, stamp)
  }

  if (item.type === 'graded' && appliedGuide.value) Object.assign(item, guidePriceUpdate(appliedGuide.value))
  else if (item.type === 'graded' && editedManualGradeValue.value) Object.assign(item, manualSlabValue(item.currentValue))
  if (item.type === 'graded' || item.type === 'sealed') {
    saving.value = true
    saveError.value = ''
    const added = store.addItem(portfolioId, item)
    try {
      if (!added || !await store.persistNow()) throw new Error('item_not_saved')
    } catch {
      if (added) store.removeItem(portfolioId, added.id)
      saveError.value = 'Could not save this item on this device. Try again.'
      return
    } finally {
      saving.value = false
    }
    // An unavailable guide should never delay adding a slab. If available,
    // pin the printing and selected grade, then persist the observed value.
    if (item.type === 'graded') {
      void connectAutomaticSlabGuide(store, portfolioId, added).then(updated => {
        if (updated) return store.persistNow()
      }).catch(() => {})
    }
  } else store.addItem(portfolioId, item)
  emit('added', item)
  emit('close')
}

onMounted(() => {
  returnFocus = document.activeElement
  nextTick(() => addDialog.value?.focus({ preventScroll: true }))
  form.value.portfolioId = props.defaultPortfolioId || store.activePortfolio?.id || store.portfolios[0]?.id || ''

  // Pre-fill from a Browse-view non-Pokémon card (skips the search step).
  if (props.tcgCard) {
    form.value.name = props.tcgCard.name || ''
    form.value.setName = props.tcgCard.set || ''
    form.value.number = props.tcgCard.number != null ? String(props.tcgCard.number) : ''
    form.value.imageUrl = props.tcgCard.image || ''
    // Raw market must never seed a graded slab value.
    if (itemType.value !== 'graded' && props.tcgCard.price != null) {
      form.value.currentValue = props.tcgCard.sealed ? props.tcgCard.price : browseMarketPrice(props.tcgCard)
    }
    selectedIsSealed.value = !!props.tcgCard.sealed
  }

  chooseDefaultPokemonFinish()
})

onUnmounted(() => {
  if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true })
})

watch(() => props.card, chooseDefaultPokemonFinish)

// Switching to graded: drop any raw market seed, clear stale sealed selection,
// and rebuild the PC query so submit cannot save a slab as sealed.
function cancelSealedSearch() {
  sealedSearchSeq += 1
  sealedSearching.value = false
  sealedResults.value = []
  sealedError.value = ''
  sealedQuery.value = ''
}
watch(game, () => {
  if (itemType.value === 'sealed') clearSealed()
  cancelSealedSearch()
})
watch(itemType, (t, previousType) => {
  if (t === 'sealed' || previousType === 'sealed' || t === 'graded') cancelSealedSearch()
  if (previousType === 'sealed' && t === 'card') clearSealed()
  if (previousType === 'sealed' && t === 'graded') pickedSealed.value = null
  appliedGuide.value = null
  editedManualGradeValue.value = false
  form.value.currentValue = null
  if (t === 'sealed') clearSealed()
  if (t === 'graded') {
    const hadSealedSelection = selectedIsSealed.value
    selectedIsSealed.value = false
    sealedResults.value = []
    sealedError.value = ''
    sealedQuery.value = ''
    if (hadSealedSelection) {
      // Drop sealed product pick; restore browse card identity when present.
      if (props.tcgCard) {
        form.value.name = props.tcgCard.name || ''
        form.value.setName = props.tcgCard.set || ''
        form.value.number = props.tcgCard.number != null ? String(props.tcgCard.number) : ''
        form.value.imageUrl = props.tcgCard.image || ''
        form.value.pcUrl = ''
        form.value.currentValue = null
      } else if (!props.card) {
        form.value.name = ''
        form.value.setName = ''
        form.value.pcUrl = ''
        form.value.imageUrl = ''
        form.value.currentValue = null
      }
    }
    if (props.tcgCard?.price != null && form.value.currentValue === props.tcgCard.price) {
      form.value.currentValue = null
    }
  } else if (t === 'card' && props.tcgCard?.price != null && form.value.currentValue == null) {
    form.value.currentValue = browseMarketPrice(props.tcgCard)
  }
})

// A quote belongs to this printing and grade, never to a subsequently picked slab.
watch(() => slabIdentityKey(gradedSlab.value), () => {
  if (itemType.value !== 'graded') return
  appliedGuide.value = null
  editedManualGradeValue.value = false
  form.value.currentValue = null
})
watch(() => form.value.gradingCompany, (company) => {
  const options = gradesByCompany[company] || gradesByCompany.PSA
  if (!options.includes(String(form.value.grade))) form.value.grade = options[0]
})
</script>

<style scoped>
.type-tabs { display: flex; gap: 6px; }
.type-tab {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px 12px;
  min-height: 44px;
  border: var(--bw) solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 700;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.12s, box-shadow 0.12s;
}
.type-tab:hover { background: var(--bg-hover); }
.type-tab.active { background: var(--accent); color: var(--on-accent); box-shadow: var(--shadow-xs); }
.pc-fetch-row { align-items: stretch; }
/* Scoped ≥44px targets for graded Fetch/Apply (do not change global btn-sm) */
.pc-fetch-btn,
.pc-apply-btn {
  flex-shrink: 0;
  min-height: 44px;
  min-width: 44px;
  padding: 10px 14px;
}

.card-preview {
  display: flex;
  align-items: center;
  gap: 14px;
  background: var(--bg-card);
  border: var(--bw) solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow-xs);
  padding: 12px;
}
.card-thumb {
  width: 52px;
  height: 72px;
  object-fit: contain;
  border-radius: 4px;
}
.card-preview-name { font-weight: 600; font-size: 15px; }
.card-preview-set { font-size: 12px; color: var(--text-secondary); margin-top: 2px; }
.card-preview-price { font-size: 12px; color: var(--text-muted); margin-top: 4px; }

.sealed-results {
  background: var(--bg-card);
  border: var(--bw) solid var(--border);
  border-radius: var(--radius);
  overflow: hidden;
  max-height: 240px;
  overflow-y: auto;
}
.sealed-result {
  width: 100%; text-align: start; background: transparent; color: inherit;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-subtle);
  cursor: pointer;
  transition: background 0.12s;
}
.sealed-result:last-child { border-bottom: none; }
.sealed-result:hover { background: var(--bg-hover); }
.sealed-result.selected { background: var(--accent-dim); }
.sealed-result-img {
  width: 36px;
  height: 36px;
  object-fit: contain;
  border-radius: 4px;
  background: var(--bg-secondary);
  flex-shrink: 0;
}
.sealed-result-info { flex: 1; min-width: 0; }
.sealed-result-name { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sealed-result-set { font-size: 11px; color: var(--text-muted); flex-shrink: 0; }
.sealed-result-price { font-size: 13px; font-weight: 700; flex-shrink: 0; margin-left: 8px; }

.sealed-selected {
  background: var(--accent-dim);
  border: var(--bw) solid var(--border);
  border-radius: var(--radius);
  padding: 10px 12px;
}
.sealed-selected-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-muted); margin-bottom: 2px; }
.sealed-selected-row { display: flex; align-items: center; gap: 12px; }
.sealed-selected-img {
  width: 48px;
  height: 48px;
  object-fit: contain;
  border-radius: 6px;
  background: var(--bg-card);
  border: 1px solid var(--border-subtle);
  flex-shrink: 0;
}
.sealed-selected-name { font-size: 14px; font-weight: 600; }
.sealed-selected-set { font-size: 12px; color: var(--text-secondary); }

/* Graded PC fetch */
.pc-fetch-section {
  border: 1px solid var(--border-subtle);
  background: var(--bg-primary);
  border-radius: var(--radius);
  padding: 10px;
}
.pc-fetch-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--text-muted);
  margin-bottom: 8px;
}
.pc-result-box {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 8px 10px;
  background: var(--bg-card);
}
.pc-result-price-main {
  font-size: 20px;
  font-weight: 700;
  color: var(--accent-text);
}
.pc-result-meta {
  font-size: 11px;
  color: var(--text-muted);
}

/* Grade key-caps (6.5) */
.keycap-row { display: flex; gap: 6px; flex-wrap: wrap; }
.keycap-sm { min-height: 42px; padding: 6px 11px; font-size: 12.5px; }

/* Mobile responsive */
@media (max-width: 640px) {
  .modal-overlay { align-items: flex-end; padding: 0; }
  .modal {
    max-height: 92vh;
    width: 100%;
    max-width: 100%;
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  }
  .modal-body { padding: 16px; overflow-y: auto; }
  .type-tab { font-size: 12px; padding: 10px 6px; gap: 4px; min-height: 44px; }
  .card-preview { flex-direction: column; text-align: center; gap: 8px; }
  .form-row { flex-direction: column; gap: 0; }
  .sealed-result { flex-wrap: wrap; }
  .sealed-result-price { margin-left: 0; }
}
</style>
