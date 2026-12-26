<template>
  <main class="shared-deck">
    <header>
      <router-link to="/" aria-label="Rarebox home"><img src="/favicon.svg" alt="" width="32" height="32" />Rarebox</router-link>
      <span>Deck Builder</span>
    </header>
    <div v-if="missingDictionary" class="card" role="alert">
      <h2>Card data unavailable</h2>
      <p>This link needs its game’s printing index. Reconnect to download it and open the deck.</p>
      <button class="btn btn-secondary" @click="openDeck">Retry</button>
    </div>
    <div v-else-if="unavailable" class="card" role="alert">
      <h2>{{ unavailable === '404' ? 'Deck link not found' : 'Short link unavailable' }}</h2>
      <p>Check the link or ask the sender for the full deck link.</p>
      <button v-if="unavailable !== '404'" class="btn btn-secondary" @click="openDeck">Retry</button>
    </div>
    <div v-else-if="invalid" class="card" role="alert">
      <h2>This deck link can’t be opened</h2>
      <p>It may be incomplete, too large or from a newer version of Rarebox. Ask the sender for a new link.</p>
    </div>
    <DeckBuilderView v-else-if="store.draft" shared :busy="loading">
      <div class="load-state" role="status">
        <span v-if="loading" class="spinner spinner-sm"></span>
        <span>{{ status }}</span>
        <button v-if="failed" class="btn btn-secondary" @click="load">Retry</button>
      </div>
    </DeckBuilderView>
    <p v-else role="status">Opening deck…</p>
  </main>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import DeckBuilderView from './DeckBuilderView.vue'
import { useDeckStore } from '../stores/decks'
import { DECK_GAMES, decodeDeck, deckPreview } from '../utils/deckShare.js'
import { buildSearchIndex, hasGameCards, isGameCached } from '../services/tcg/cardCache.js'
import { ShortLinkUnavailable, shortToken } from '../utils/shortDeck.js'
import { DictionaryUnavailable } from '../utils/deckDictionary.js'
import { deckPokemonIndex } from '../services/deckPokemon.js'
import { preloadGames } from '../services/tcg/cardPreloader.js'

const route = useRoute()
const store = useDeckStore()
const invalid = ref(false)
const unavailable = ref('')
const missingDictionary = ref(false)
const loading = ref(false)
const failed = ref(false)
const status = ref('')
let active = true

onMounted(openDeck)
async function openDeck() {
  missingDictionary.value = false
  try {
    unavailable.value = ''
    const token = route.name === 'ShortDeck' ? await shortToken(route.params.code) : route.query.d
    const snapshot = await decodeDeck(token)
    if (!active) return
    store.openDraft(snapshot)
    const { title, description } = deckPreview(snapshot)
    document.title = title
    for (const [tag, value] of Object.entries({ title, description })) {
      document.querySelector(`meta[property="og:${tag}"]`)?.setAttribute('content', value)
    }
    load()
  } catch (error) {
    if (!active) return
    if (error instanceof DictionaryUnavailable) {
      missingDictionary.value = true
      return
    }
    if (error instanceof ShortLinkUnavailable) {
      unavailable.value = error.message || '503'
      return
    }
    invalid.value = true
    document.title = 'Invalid deck link — Rarebox'
  }
}

async function load() {
  if (loading.value) return
  const deck = store.draft
  const game = deck.game
  const label = DECK_GAMES[game]
  loading.value = true
  failed.value = false
  let usingSnapshot = false
  status.value = `Checking saved ${label} cards…`
  try {
    // Reuse the normal cache without recording setup or subscribing to games.
    if (!isGameCached(game) && await hasGameCards(game)) await buildSearchIndex()
    if (!active) return
    const early = game === 'pokemon' || isGameCached(game)
    const prices = early ? store.refreshDeckPrices(deck.id).catch(() => { failed.value = true }) : null
    if (!navigator.onLine) {
      await prices
      failed.value = true
      return
    }
    // One failed set used to restart the entire English download twice.
    // The pinned catalog is already usable. Don't replay hundreds of requests.
    const builtIn = game === 'pokemon' && await deckPokemonIndex().then(() => true, () => false)
    if (!active) return
    const counts = await preloadGames([game], ({ phase, loaded, total }) => {
      status.value = `${label} · ${phase}${total ? ' ' + loaded + '/' + total : ''}`
    }, { retries: builtIn ? 0 : 2 })
    if (!active) return
    status.value = 'Checking exact printing prices…'
    await prices
    if (active && (!early || (counts[game] && game !== 'pokemon'))) await store.refreshDeckPrices(deck.id)
    const incomplete = counts[game] === 0 || !isGameCached(game)
    usingSnapshot = builtIn && incomplete
    failed.value ||= incomplete && !usingSnapshot
  } catch {
    failed.value = true
  } finally {
    loading.value = false
    status.value = !navigator.onLine ? 'Offline. Only saved card data is available.' : failed.value
      ? `Couldn’t update ${label}. You can still edit this list. Missing prices are excluded.`
      : usingSnapshot ? 'Using the built-in Pokémon index. The latest catalog is unavailable. Prices are checked separately.'
      : 'Editing a copy. Save it on this device or share a new link to keep changes.'
  }
}

onBeforeUnmount(() => {
  active = false
  store.closeDraft()
})
</script>

<style scoped>
.shared-deck { max-width: 1180px; margin: auto; padding: 12px clamp(10px, 3vw, 32px) 40px; }
header, header a, .load-state { display: flex; align-items: center; gap: 10px; }
header { justify-content: space-between; margin-bottom: 24px; border-bottom: var(--bw) solid var(--ink); padding-bottom: 10px; font-weight: 700; }
header a { min-height: 44px; color: var(--ink); font-weight: 900; font-size: 22px; letter-spacing: -0.8px; text-decoration: none; }
.load-state { color: var(--text-secondary); margin-bottom: 16px; font-size: 13px; }
.load-state .spinner { flex-shrink: 0; }
</style>
