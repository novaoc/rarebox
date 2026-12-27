import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { usePortfolioStore } from './portfolio'
import { getMarketPrice } from '../services/pokemonApi'
import { multiSearch, searchRiftboundBySet, searchLorcanaBySet, collectorNumberKey } from '../services/tcg/multiSearch'
import { printingFields, printingKey } from '../utils/deckShare.js'

const DRAFT = Symbol('shared deck')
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

  // A draft never enters the array serialized by persist() or backup.
  const draft = ref(null)
  const draftSaved = ref(false)
  const findDeck = id => id === DRAFT ? draft.value : decks.value.find(d => d.id === id)

  function openDraft(snapshot) {
    draft.value = { ...snapshot, id: DRAFT }
    draftSaved.value = false
  }

  function closeDraft() {
    draft.value = null
  }

  function saveDraft() {
    if (!draft.value || draftSaved.value || window.__rareboxImporting) return false
    try {
      // Re-read before appending. A second tab could have saved since this link opened.
      const existing = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
      if (!Array.isArray(existing)) return false
      const copy = { ...draft.value, id: generateId(), createdAt: new Date().toISOString(),
        cards: draft.value.cards.map(card => ({ ...card })) }
      const next = [...existing, copy]
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      decks.value = next
      draftSaved.value = true
      return true
    } catch { return false }
  }

  function persist(id) {
    if (id === DRAFT) {
      draftSaved.value = false
      return
    }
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
    const deck = findDeck(id)
    if (!deck) return
    Object.assign(deck, updates)
    persist(id)
  }

  function deleteDeck(id) {
    decks.value = decks.value.filter(d => d.id !== id)
    persist()
  }

  // ── Card operations ───────────────────────────────────────────────────

  function addCardToDeck(deckId, card, quantity = 1) {
    const deck = findDeck(deckId)
    if (!deck || (card.game && card.game !== deck.game)) return
    const rawSet = card.set
    const raw = deckId === DRAFT ? null : card.price ?? getMarketPrice(card)
    const price = typeof raw === 'number' ? raw : raw?.price
    return addCardRaw(deckId, {
      cardId: card.id, name: card.name, quantity, price,
      setName: setDisplayName(rawSet),
      setCode: rawSet?.id || card.setId || card._raw?.set?.code || card._raw?.set?.set_id || card._raw?.set?.id || '',
      number: card.number ?? '',
      image: card.image || card.images?.small || '',
      ...printingFields(card),
    })
  }

  function addCardRaw(deckId, cardData) {
    const deck = findDeck(deckId)
    if (!deck) return
    const source = cardData.identityStatus === 'source-only'
    const card = {
      cardId: cardData.cardId,
      name: cardData.name,
      setName: cardData.setName || '',
      setCode: cardData.setCode || '',
      number: cardData.number ?? '',
      quantity: cardData.quantity || 1,
      price: !source && hasDeckPrice(cardData.price) ? cardData.price : null,
      ...(source ? { identityStatus: 'source-only' } : {}),
      image: cardData.image || '',
      game: cardData.game || deck.game || 'pokemon',
      ...printingFields(cardData),
    }
    const key = printingKey(card)
    const existing = deck.cards.find(c => printingKey(c) === key)
    if (existing) existing.quantity += card.quantity
    else deck.cards.push(card)
    persist(deckId)
    return existing || deck.cards.at(-1)
  }

  function updateCardQuantity(deckId, row, quantity) {
    const deck = findDeck(deckId)
    if (!deck) return
    const index = typeof row === 'object' ? deck.cards.indexOf(row) : deck.cards.findIndex(c => c.cardId === row)
    if (index < 0) return
    if (quantity <= 0) deck.cards.splice(index, 1)
    else deck.cards[index].quantity = quantity
    persist(deckId)
  }

  function removeCardFromDeck(deckId, row) {
    updateCardQuantity(deckId, row, 0)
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
    const deck = findDeck(deckId)
    if (!deck) return null

    const ownedMap = deckId === DRAFT ? Object.create(null) : ownership.value
    let fullCostCents = 0
    let pricedCards = 0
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
        fullCostCents += Math.round(card.price * 100) * needed
        pricedCards += needed
        totalCostCents += Math.round(card.price * 100) * stillNeeded
        pricedNeededCards += stillNeeded
      }
    }

    return {
      totalCards,
      fullCost: fullCostCents / 100,
      pricedCards,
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
    if (metaDeck.format) updateDeck(deck.id, { format: metaDeck.format })
    if (['core', 'example', 'event', 'unverified'].includes(metaDeck.listKind)) {
      updateDeck(deck.id, {
        listKind: metaDeck.listKind,
        quoteDate: typeof metaDeck.quoteDate === 'string' ? metaDeck.quoteDate : null,
      })
    }
    const promises = metaDeck.cards.map(async (card) => {
      if (card.cardId) {
        addCardRaw(deck.id, {
          ...printingFields(card),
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
          ...printingFields(fullCard),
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
          ...printingFields(card),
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

  async function refreshDeckPrices(deckId, rows = null) {
    const deck = findDeck(deckId)
    if (!deck) return
    const { priceDeck } = await import('../services/deckPrices.js')
    const cards = rows || deck.cards.filter(c => deckId === DRAFT || !hasDeckPrice(c.price))
    await priceDeck(deck.game, cards, (card, result) => {
      if (findDeck(deckId) !== deck) return false
      if (!deck.cards.includes(card)) return
      card.price = hasDeckPrice(result?.price) ? result.price : null
      if (result?.image) card.image = result.image
    }, deckId === DRAFT)
    if (deckId !== DRAFT) persist()
  }

  return {
    decks, draft, draftSaved, openDraft, closeDraft, saveDraft,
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
