import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { usePortfolioStore } from './portfolio'
import { getMarketPrice } from '../services/pokemonApi'
import { multiSearch, resolveCard, searchRiftboundBySet, searchLorcanaBySet, collectorNumberKey } from '../services/tcg/multiSearch'

const STORAGE_KEY = 'rarebox_decks'
export const hasDeckPrice = price => Number.isFinite(price) && price >= 0

function generateId() {
  return crypto.randomUUID()
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}

function saveToStorage(decks) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(decks)) } catch {}
}

function metaCardNameKey(value) {
  return String(value ?? '').trim().toLowerCase()
}

function setDisplayName(set, fallback = '') {
  return (typeof set === 'object' ? set?.name : set) || fallback
}

export const useDeckStore = defineStore('decks', () => {
  const decks = ref(loadFromStorage())

  function persist() {
    if (typeof window !== 'undefined' && window.__rareboxImporting) return
    saveToStorage(decks.value)
  }

  // ── CRUD ──────────────────────────────────────────────────────────────

  function createDeck(name, game = 'pokemon') {
    const deck = {
      id: generateId(),
      name,
      game,
      cards: [],
      createdAt: new Date().toISOString(),
    }
    decks.value.push(deck)
    persist()
    return deck
  }

  function updateDeck(id, updates) {
    const idx = decks.value.findIndex(d => d.id === id)
    if (idx === -1) return
    decks.value[idx] = { ...decks.value[idx], ...updates }
    persist()
  }

  function deleteDeck(id) {
    decks.value = decks.value.filter(d => d.id !== id)
    persist()
  }

  // ── Card operations ───────────────────────────────────────────────────

  function addCardToDeck(deckId, card, quantity = 1) {
    const deck = decks.value.find(d => d.id === deckId)
    if (!deck) return

    const existing = deck.cards.find(c => c.cardId === card.id)
    if (existing) {
      existing.quantity += quantity
    } else {
      const rawSet = card.set
      const setName = setDisplayName(rawSet)
      const setCode = typeof rawSet === 'object' ? (rawSet?.id || '') : ''
      // $0 is a real market price — never collapse with || null
      const raw = card.price != null ? card.price : getMarketPrice(card)
      const p = typeof raw === 'number' ? raw : raw?.price
      const price = hasDeckPrice(p) ? p : null
      const image = card.image || card.images?.small || ''
      const game = card.game || deck.game || 'pokemon'

      deck.cards.push({
        cardId: card.id,
        name: card.name,
        setName,
        setCode,
        number: card.number || '',
        quantity,
        price,
        image,
        game,
      })
    }
    persist()
  }

  function addCardRaw(deckId, cardData) {
    const deck = decks.value.find(d => d.id === deckId)
    if (!deck) return

    const existing = deck.cards.find(c => c.cardId === cardData.cardId)
    if (existing) {
      existing.quantity += cardData.quantity || 1
    } else {
      deck.cards.push({
        cardId: cardData.cardId,
        name: cardData.name,
        setName: cardData.setName || '',
        setCode: cardData.setCode || '',
        number: cardData.number || '',
        quantity: cardData.quantity || 1,
        price: hasDeckPrice(cardData.price) ? cardData.price : null,
        ...(cardData.identityStatus === 'source-only' ? { identityStatus: 'source-only' } : {}),
        image: cardData.image || '',
        game: cardData.game || deck.game || 'pokemon',
      })
    }
    persist()
  }

  function updateCardQuantity(deckId, cardId, quantity) {
    const deck = decks.value.find(d => d.id === deckId)
    if (!deck) return
    if (quantity <= 0) {
      deck.cards = deck.cards.filter(c => c.cardId !== cardId)
    } else {
      const card = deck.cards.find(c => c.cardId === cardId)
      if (card) card.quantity = quantity
    }
    persist()
  }

  function removeCardFromDeck(deckId, cardId) {
    const deck = decks.value.find(d => d.id === deckId)
    if (!deck) return
    deck.cards = deck.cards.filter(c => c.cardId !== cardId)
    persist()
  }

  // ── Stats ─────────────────────────────────────────────────────────────

  const ownership = computed(() => {
    const portfolioStore = usePortfolioStore()
    const ownedMap = Object.create(null)
    for (const p of portfolioStore.portfolios) {
      for (const item of p.items) {
        if (item.type === 'card' && item.cardId) {
          ownedMap[item.cardId] = (ownedMap[item.cardId] || 0) + (item.quantity || 1)
        }
      }
    }

    return ownedMap
  })

  function getDeckStats(deckId) {
    const deck = decks.value.find(d => d.id === deckId)
    if (!deck) return null

    const ownedMap = ownership.value
    let totalCostCents = 0
    let pricedNeededCards = 0
    let unmatchedCards = 0
    let totalCards = 0
    let ownedCards = 0
    let neededCards = 0

    for (const card of deck.cards) {
      const needed = card.quantity || 1
      const unmatched = card.identityStatus === 'source-only'
      if (unmatched) unmatchedCards += needed
      const owned = unmatched ? 0 : Math.min(ownedMap[card.cardId] || 0, needed)
      const stillNeeded = needed - owned

      totalCards += needed
      ownedCards += owned
      neededCards += stillNeeded
      if (!unmatched && hasDeckPrice(card.price)) {
        // Market estimates are in USD. Sum in cents to avoid binary rounding drift.
        totalCostCents += Math.round(card.price * 100) * stillNeeded
        pricedNeededCards += stillNeeded
      }
    }

    return {
      totalCards,
      ownedCards,
      neededCards,
      totalCost: totalCostCents / 100,
      pricedNeededCards,
      unpricedNeededCards: neededCards - pricedNeededCards,
      unmatchedCards,
      completionPct: totalCards > 0 ? Math.round((ownedCards / totalCards) * 100) : 0,
      isComplete: neededCards === 0 && totalCards > 0,
    }
  }

  // ── Import from meta deck data ────────────────────────────────────────

  async function findRegularCard(name, setCode, game = 'pokemon', number) {
    // Riftbound fast path: only fetch one set's cards instead of all sets
    if (game === 'riftbound') {
      return await searchRiftboundBySet(name, setCode, number)
    }

    // Lorcana fast path: fetch only the matching set's cards
    if (game === 'lorcana') {
      return await searchLorcanaBySet(name, setCode, number)
    }

    const result = await multiSearch(name, { page: 1, pageSize: 50, providers: [game] })
    if (!result?.cards?.length) return null

    const q = String(setCode ?? '').trim().toLowerCase()
    const hasNumber = Boolean(collectorNumberKey(number))
    if (hasNumber && !q) return null

    const matches = result.cards.filter(c => {
      if (game === 'pokemon') {
        const setId = c.set?.id || c.setId || c.id?.split('-')[0]
        if (String(setId || '').toLowerCase() === q) return true
      }
      if (game === 'mtg') {
        if (c._raw?.set?.toLowerCase() === q) return true
      }
      if (game === 'lorcana') {
        if (c._raw?.set?.code?.toLowerCase() === q) return true
        if (c._raw?.set?.name?.toLowerCase().includes(q)) return true
      }
      if (game === 'one-piece') {
        if (c.id && c.id.startsWith(q)) return true
      }
      if (game === 'riftbound') {
        if (c._raw?.set?.set_id?.toLowerCase() === q) return true
        if ((c.set || '').toLowerCase().includes(q)) return true
      }
      if (game === 'yugioh') {
        if (c.number && c.number.toLowerCase().startsWith(q)) return true
      }
      return false
    })

    const scoped = matches.length > 0 || hasNumber ? matches : result.cards
    const candidates = hasNumber
      ? scoped.filter(card => metaCardNameKey(card.name) === metaCardNameKey(name)
        && collectorNumberKey(card.number) === collectorNumberKey(number))
      : scoped
    if (hasNumber && candidates.length !== 1) return null
    candidates.sort((a, b) => (a.price ?? 999) - (b.price ?? 999))

    return candidates[0] || null
  }

  async function importMetaDeck(metaDeck) {
    const deck = createDeck(metaDeck.name, metaDeck.game || 'pokemon')
    if (['core', 'example', 'event', 'unverified'].includes(metaDeck.listKind)) {
      updateDeck(deck.id, {
        listKind: metaDeck.listKind,
        quoteDate: typeof metaDeck.quoteDate === 'string' ? metaDeck.quoteDate : null,
      })
    }
    const promises = metaDeck.cards.map(async (card) => {
      if (card.cardId) {
        addCardRaw(deck.id, {
          cardId: card.cardId,
          name: card.name,
          setName: card.setName || '',
          setCode: card.setCode || '',
          number: card.number || '',
          quantity: card.quantity,
          price: card.price ?? null,
          identityStatus: card.identityStatus,
          image: card.image || '',
          game: card.game || metaDeck.game || 'pokemon',
        })
        return
      }

      let fullCard = null
      try {
        fullCard = await findRegularCard(card.name, card.setCode, metaDeck.game || 'pokemon', card.number)
      } catch {}

      if (fullCard) {
        addCardRaw(deck.id, {
          cardId: fullCard.id,
          name: card.name,
          setName: setDisplayName(fullCard.set, card.setName || ''),
          setCode: card.setCode || '',
          number: fullCard.number || '',
          quantity: card.quantity,
          price: fullCard.price ?? null,
          image: fullCard.image || '',
          game: metaDeck.game || 'pokemon',
        })
      } else {
        const game = metaDeck.game || 'pokemon'
        // Build a meaningful cardId fallback per TCG
        let fallbackId = `${card.setCode || ''}-${card.name}`
        if (game === 'pokemon' && card.number) {
          fallbackId = `${(card.setCode || '').toLowerCase()}-${card.number}`
        } else if (game === 'one-piece' && card.number) {
          fallbackId = `${card.setCode}-${card.number}`
        } else if (game === 'yugioh' && card.number) {
          fallbackId = `ygo-${card.number}`
        }
        addCardRaw(deck.id, {
          cardId: fallbackId,
          name: card.name,
          setName: card.setName || '',
          setCode: card.setCode || '',
          number: card.number || '',
          quantity: card.quantity,
          price: null,
          identityStatus: 'source-only',
          image: '',
          game,
        })
      }
    })
    await Promise.allSettled(promises)
    return deck
  }

  async function refreshDeckPrices(deckId) {
    const deck = decks.value.find(d => d.id === deckId)
    if (!deck) return
    const promises = deck.cards.map(async (card) => {
      if (card.identityStatus === 'source-only' || hasDeckPrice(card.price)) return
      try {
        const fullCard = await resolveCard(card.cardId, card.game)
        if (hasDeckPrice(fullCard?.price)) card.price = fullCard.price
      } catch {}
    })
    await Promise.allSettled(promises)
    persist()
  }

  return {
    decks,
    createDeck,
    updateDeck,
    deleteDeck,
    addCardToDeck,
    addCardRaw,
    updateCardQuantity,
    removeCardFromDeck,
    ownership,
    getDeckStats,
    importMetaDeck,
    refreshDeckPrices,
    persist,
  }
})
