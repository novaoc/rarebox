<template>
  <div class="meta-decks-view">
    <div class="meta-header">
      <router-link to="/decks" class="btn btn-secondary btn-sm" style="margin-bottom:8px">← All Decks</router-link>
      <h2>Meta Decks</h2>
      <p class="text-muted" style="font-size:13px;margin-top:2px">
        {{ sourceNote }}
        <a :href="META_SOURCES[activeGame].url" target="_blank" rel="noopener noreferrer">{{ META_SOURCES[activeGame].name }} deck lists ↗</a>
      </p>
      <p class="text-muted" style="font-size:13px;margin-top:4px">
        Save a list to track what you own and what you still need. Rarebox does not check tournament legality.
      </p>
    </div>

    <!-- TCG filter -->
    <div class="game-filter-bar">
      <button
        v-for="g in tcgOptions"
        :key="g.key"
        class="btn btn-sm"
        :class="g.key === activeGame ? 'btn-primary' : 'btn-secondary'"
        @click="switchGame(g.key)"
      >{{ g.label }}</button>
    </div>

    <!-- Loading state -->
    <div v-if="loading" class="meta-loading">
      <div class="spinner"></div>
      <p class="text-muted" style="margin-top:12px">Fetching latest meta decks...</p>
    </div>

    <!-- Empty state (live + bundled fallback both unavailable) -->
    <div v-else-if="metaDecks.length === 0" class="meta-loading">
      <p class="text-muted">Couldn't load meta decks right now.</p>
      <button class="btn btn-secondary btn-sm" style="margin-top:12px" @click="switchGame(activeGame)">Try again</button>
    </div>

    <div v-else class="meta-grid">
      <div v-for="deck in metaDecks" :key="[deck.name, deck.sourceUrl].join(':')" class="meta-card">
        <div class="meta-card-header">
          <h3>{{ deck.name }}</h3>
          <div class="meta-card-badges">
            <span class="badge badge-info">{{ deck.cards.reduce((s, c) => s + (c.quantity || 1), 0) }} cards</span>
            <span class="badge badge-accent">{{ listLabel(deck.listKind) }}</span>
            <span v-if="deck.meta?.share" class="badge badge-info">{{ deck.meta.share }}</span>
          </div>
        </div>
        <p class="meta-card-desc">{{ deck.description }}</p>
        <p v-if="deck.listKind === 'event' && deck.eventDate && deck.sourceUrl" class="meta-card-desc">
          {{ deck.eventDate }} · <a :href="deck.sourceUrl" target="_blank" rel="noopener noreferrer">Original played list ↗</a>
        </p>
        <div class="meta-card-actions">
          <button
            class="btn btn-primary btn-sm"
            @click="importDeck(deck)"
            :disabled="importing === (deck.archetype || deck.name)"
          >
            <span v-if="importing === (deck.archetype || deck.name)" class="spinner spinner-sm"></span>
            <span v-else>+ Add to My Decks</span>
          </button>
          <button class="btn btn-ghost btn-sm" @click="expanded = expanded === deck.name ? null : deck.name">
            {{ expanded === deck.name ? 'Hide List' : 'View List' }}
          </button>
          <DeckShareButton v-if="deck.cards.every(card => card.cardId)" :deck="deck" />
        </div>

        <!-- Expanded card list -->
        <div v-if="expanded === deck.name" class="meta-card-list">
          <div v-for="card in deck.cards" :key="[card.name, card.setCode, card.number].join(':')" class="meta-card-row">
            <div class="meta-row-info">
              <div class="meta-row-name">{{ card.name }}</div>
              <div class="meta-row-set">{{ card.setName || card.setCode }}<span v-if="card.identityStatus === 'source-only'"> · Unmatched printing</span></div>
            </div>
            <span class="meta-row-qty">×{{ card.quantity }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import DeckShareButton from '../components/DeckShareButton.vue'
import { useDeckStore } from '../stores/decks'
import { fetchLiveMetaDecks, getMetaExamples, META_SOURCES } from '../services/metaDecksApi'

const GAME_LABELS = {
  pokemon: 'Pokémon', mtg: 'MTG', lorcana: 'Lorcana',
  'one-piece': 'One Piece', riftbound: 'Riftbound', yugioh: 'Yu-Gi-Oh',
}
const GAME_KEYS = ['pokemon', 'mtg', 'lorcana', 'one-piece', 'riftbound', 'yugioh']

function listLabel(kind) {
  if (kind === 'core') return 'Core cards only'
  if (kind === 'example') return 'Sample only'
  if (kind === 'event') return 'Played list'
  return 'Completeness unverified'
}

const tcgOptions = GAME_KEYS.map(k => ({ key: k, label: GAME_LABELS[k] }))

const deckStore = useDeckStore()
const router = useRouter()

const importing = ref(null)
const expanded = ref(null)
const metaDecks = ref([])
const loading = ref(true)
const source = ref('loading')
const generatedAt = ref(null)
const stale = ref(false)
const cachedSource = ref(null)
const sourceNote = computed(() => {
  if (source.value === 'loading') return 'Checking tournament lists and saved snapshots.'
  if (source.value === 'examples') return 'No published tournament snapshot is available here. The lists below are not current meta rankings.'
  const day = generatedAt.value && new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium', timeZone: 'UTC',
  }).format(new Date(generatedAt.value))
  if (source.value === 'limitless' || (source.value === 'cached' && cachedSource.value === 'limitless')) {
    return `${source.value === 'cached' ? 'Saved copy. ' : ''}Recent played tournament lists (sampled events, not global rankings). Most recent event: ${day || 'unknown'} (UTC).${stale.value ? ' Most recent event is over two days old.' : ''}`
  }
  const date = day ? `Snapshot generated ${day} (UTC).` : 'Snapshot date unavailable.'
  return `${source.value === 'cached' ? 'Saved fallback snapshot, not necessarily current meta.' : 'Published fallback snapshot, not necessarily current meta.'} ${date}${stale.value ? ' This snapshot is over two days old.' : ''}`
})
const activeGame = ref('pokemon')

let switchSeq = 0
async function switchGame(game) {
  activeGame.value = game
  loading.value = true
  metaDecks.value = []
  source.value = 'loading'
  generatedAt.value = null
  stale.value = false
  cachedSource.value = null
  expanded.value = null
  const seq = ++switchSeq // rapid tab clicks: only the latest fetch may land
  const result = await fetchLiveMetaDecks(game).catch(() => getMetaExamples(game))
  if (seq !== switchSeq) return
  metaDecks.value = result.decks
  source.value = result.source
  generatedAt.value = result.generatedAt
  stale.value = result.stale
  cachedSource.value = result.cachedSource || null
  loading.value = false
}

onMounted(async () => {
  await switchGame('pokemon')
})

async function importDeck(metaDeck) {
  importing.value = metaDeck.archetype || metaDeck.name
  try {
    const deck = await deckStore.importMetaDeck(metaDeck)
    if (deck?.id) router.push(`/decks/${deck.id}`)
  } catch (e) {
    console.warn('Meta deck import failed:', e)
    alert('Import failed — check your connection and try again.')
  } finally {
    importing.value = null
  }
}
</script>

<style scoped>
.meta-decks-view { max-width: 1200px; margin: 0 auto; }

.meta-header { margin-bottom: 16px; }
.meta-header h2 { font-size: 22px; font-weight: 700; }

.game-filter-bar { display: flex; gap: 4px; margin-bottom: 20px; flex-wrap: wrap; }

.meta-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(340px, 100%), 1fr));
  gap: 16px;
}

.meta-card {
  background: var(--bg-card);
  border: var(--bw) solid var(--ink);
  border-radius: var(--radius-lg);
  padding: 16px;
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.meta-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.meta-card-header h3 { font-size: 16px; font-weight: 700; }
.meta-card-badges { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }

.meta-card-desc {
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.5;
}

.meta-card-preview { display: flex; gap: 4px; align-items: center; }
.meta-preview-img { width: 30px; height: 42px; object-fit: contain; border-radius: 2px; }
.meta-preview-more { font-size: 11px; color: var(--text-muted); margin-left: 4px; }

.meta-card-actions { display: flex; flex-wrap: wrap; gap: 8px; }

/* Expanded card list */
.meta-card-list {
  border-top: var(--bw) solid var(--border-subtle);
  padding-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 300px;
  overflow-y: auto;
}
.meta-card-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--radius);
}
.meta-card-row:hover { background: var(--bg-hover); }
.meta-row-img { width: 28px; height: 38px; object-fit: contain; border-radius: 2px; flex-shrink: 0; }
.meta-row-info { flex: 1; min-width: 0; }
.meta-row-name { font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.meta-row-set { font-size: 10px; color: var(--text-muted); }
.meta-row-qty { font-size: 13px; font-weight: 700; flex-shrink: 0; }

/* Loading */
.meta-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 60px 0;
}

@media (max-width: 640px) {
  .meta-grid { grid-template-columns: 1fr; }
}
</style>
