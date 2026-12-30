<template>
  <section v-if="prices.length || message" class="uk-prices" aria-label="UK prices">
    <div class="section-title">UK prices</div>
    <p v-if="message" class="uk-note" role="status">{{ message }}</p>
    <ul v-else class="uk-list">
      <li v-for="price in prices" :key="price.variant" class="uk-row">
        <span>{{ formatVariantLabel(price.variant) }}</span>
        <span class="uk-value">
          <strong>£{{ price.amount.toFixed(2) }}</strong>
          <small>{{ price.basis === 'uk_sales' ? 'UK sales' : 'Estimate' }}</small>
        </span>
      </li>
    </ul>
    <p class="uk-note">
      <a :href="UK_SOURCE_URL" target="_blank" rel="noopener noreferrer" class="uk-source">Prices by WhatTrack</a>
      <template v-if="asOf"> · {{ asOf }}</template>
    </p>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { formatVariantLabel, getSets } from '../services/pokemonApi'
import { fetchUkPrices, getUkPriceKey, pricesForVariant, UK_SOURCE_URL } from '../services/ukPrices.js'

const props = defineProps({
  // { game, setId, setName, number, lang } as used for price history
  cardRef: { type: Object, default: null },
  name: { type: String, default: '' },
  // Printing saved on a shelf. Empty in search: every printing is listed.
  priceVariant: { type: String, default: null },
})

const MESSAGES = {
  invalid_key: 'WhatTrack does not accept your API key. Check it in Settings.',
  limit_reached: 'Your WhatTrack request limit is reached. Try again later.',
  unavailable: 'WhatTrack could not be reached.',
}

const result = ref(null)
const message = ref('')
const asOf = computed(() => String(result.value?.asOf || '').slice(0, 10))
const prices = computed(() => pricesForVariant(result.value?.prices || [], props.priceVariant, props.cardRef?.lang))

let latest = 0
async function load() {
  const run = ++latest
  result.value = null
  message.value = ''
  const card = props.cardRef
  // No key: nothing is requested and nothing is shown.
  if (!card || (card.game || 'pokemon') !== 'pokemon' || !getUkPriceKey()) return
  try {
    let setName = card.setName
    if (card.lang !== 'ja') {
      // A card opened from the compact index may carry the set id as its name.
      const sets = await getSets().catch(e => {
        console.warn('[UK prices] set list unavailable:', e)
        return []
      })
      setName = sets.find(set => set.id === card.setId)?.name || setName
    }
    const found = await fetchUkPrices({ ...card, setName, name: props.name })
    if (run === latest) result.value = found
  } catch (e) {
    if (run === latest) message.value = MESSAGES[e.reason] || MESSAGES.unavailable
  }
}

watch(() => JSON.stringify([props.cardRef, props.name]), load, { immediate: true })
</script>

<style scoped>
.uk-prices { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border-subtle); }
.uk-list { list-style: none; margin: 0; padding: 0; }
.uk-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-block: 7px; font-size: 14px; }
.uk-value { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: flex-end; gap: 0 8px; font-variant-numeric: tabular-nums; }
.uk-value small, .uk-note { font-size: 12px; color: var(--text-secondary); }
.uk-source { display: inline-flex; align-items: center; min-height: 44px; text-decoration: underline; text-underline-offset: 4px; }
</style>
