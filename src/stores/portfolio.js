/**
 * Rarebox — Pokémon TCG Portfolio Tracker
 * Built by Nova — GitHub: @novaoc
 * https://rarebox.io
 */
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { loadState, saveState, saveHuntMarks, isStale as _isStale, hasNeverPriced as _hasNeverPriced } from '../db.js'
import { findSafeRiftboundGradedMatch } from '../utils/riftboundVariant.js'
import { compareShelfCosts, estimatedUnit, exactCurrentObservation, finiteMoney, matchesSavedObservation } from '../utils/shelfValuation.js'
import { mergeObservedPrices } from '../utils/portfolioHistory.js'

// Legacy localStorage keys (for migration)
const LEGACY_PORTFOLIOS_KEY = 'rarebox_portfolios'
const LEGACY_SETTINGS_KEY = 'rarebox_settings'
const LEGACY_SNAPSHOTS_KEY = 'rarebox_snapshots'

const MAX_SNAPSHOTS = 1095 // 3 years of daily snapshots
const DEBOUNCE_MS = 3000

let debounceTimer = null
let beforeunloadRegistered = false

function generateId() {
  return crypto.randomUUID()
}

export const usePortfolioStore = defineStore('portfolio', () => {
  // State
  const portfolios = ref([])
  const activePortfolioId = ref(null)
  const settings = ref({ currency: 'USD', defaultPortfolioId: null })
  const snapshots = ref({})
  const initialized = ref(false)
  let appImportInProgress = false
  let promotion = null
  const huntStatus = ref({})
  const writes = new Map()

  // ── Persistence ──────────────────────────────────────────────────────

  function getState() {
    return JSON.parse(JSON.stringify({
      portfolios: portfolios.value,
      activePortfolioId: activePortfolioId.value,
      settings: settings.value,
      snapshots: snapshots.value,
    }))
  }

  function applyState(state) {
    if (state.portfolios) portfolios.value = state.portfolios
    if (state.activePortfolioId) activePortfolioId.value = state.activePortfolioId
    if (state.settings) settings.value = { ...settings.value, ...state.settings }
    if (state.snapshots) snapshots.value = state.snapshots
  }

  // Debounced save to IDB
  function persist() {
    if (!initialized.value || appImportInProgress || (typeof window !== 'undefined' && window.__rareboxImporting)) return
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(async () => {
      if (!initialized.value || appImportInProgress || (typeof window !== 'undefined' && window.__rareboxImporting)) return
      try {
        await persistNow()
      } catch (e) {
        console.error('IDB persist failed:', e)
      }
    }, DEBOUNCE_MS)
  }

  // Immediate save (for beforeunload, reset, critical paths)
  async function persistNow() {
    if (promotion) await promotion
    if (!initialized.value || appImportInProgress || (typeof window !== 'undefined' && window.__rareboxImporting)) return
    if (debounceTimer) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
    return saveState(getState())
  }

  // ── Init (async — loads from IDB, migrates from localStorage) ────────

  async function init() {
    // No delayed save or pagehide flush may run until storage is verified.
    initialized.value = false
    const idbState = await loadState()

    if (idbState) {
      // Existing IDB state does not prove any leftover legacy data was migrated.
      applyState(idbState)
    } else {
      const migrated = migrateFromLocalStorage()
      if (!migrated) {
        // 3. Fresh start — create default portfolio
        const defaultPortfolio = {
          id: generateId(),
          name: 'My Collection',
          color: '#f5a623',
          createdAt: new Date().toISOString(),
          items: []
        }
        portfolios.value = [defaultPortfolio]
        activePortfolioId.value = defaultPortfolio.id
      }
      if ((typeof window !== 'undefined' && window.__rareboxImporting) || !await saveState(getState())) {
        throw new Error('Could not save initial collection')
      }
      if (migrated) {
        // Delete the source only after the IndexedDB write committed.
        for (const key of [LEGACY_PORTFOLIOS_KEY, LEGACY_SETTINGS_KEY, LEGACY_SNAPSHOTS_KEY]) {
          try { localStorage.removeItem(key) } catch {}
        }
      }
    }

    // Safety: flush pending saves when the page goes away. pagehide is
    // the one that actually fires on iOS Safari (beforeunload often
    // doesn't), and visibilitychange:hidden covers app-switch on mobile —
    // the 3s debounce otherwise loses edits made just before backgrounding.
    if (typeof window !== 'undefined' && !beforeunloadRegistered) {
      beforeunloadRegistered = true
      window.addEventListener('beforeunload', () => { persistNow() })
      window.addEventListener('pagehide', () => { persistNow() })
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) persistNow()
      })
    }

    initialized.value = true
    cleanupSnapshots()
  }

  function migrateFromLocalStorage() {
    // Unreadable or malformed data is not an empty collection. Let init fail
    // without writing defaults or deleting the original recovery data.
    const raw = localStorage.getItem(LEGACY_PORTFOLIOS_KEY)
    if (raw === null) return false
    const saved = JSON.parse(raw)
    if (!Array.isArray(saved?.portfolios)) throw new Error('Invalid legacy collection')
    const savedSettings = localStorage.getItem(LEGACY_SETTINGS_KEY)
    const rawSnapshots = localStorage.getItem(LEGACY_SNAPSHOTS_KEY)
    portfolios.value = saved.portfolios
    activePortfolioId.value = saved.activePortfolioId || (saved.portfolios[0]?.id ?? null)
    if (savedSettings !== null) settings.value = { ...settings.value, ...JSON.parse(savedSettings) }
    if (rawSnapshots !== null) snapshots.value = JSON.parse(rawSnapshots)
    return true
  }

  // ── Getters ──────────────────────────────────────────────────────────

  const activePortfolio = computed(() =>
    portfolios.value.find(p => p.id === activePortfolioId.value) || portfolios.value[0]
  )

  const allShelfStats = computed(() => compareShelfCosts(portfolios.value.flatMap(p => p.items)))
  const totalPortfolioValue = computed(() => allShelfStats.value.estimated)
  const totalCostBasis = computed(() => allShelfStats.value.recordedPaid)

  // ── Portfolio CRUD ───────────────────────────────────────────────────

  function createPortfolio(name, color = '#58a6ff') {
    const portfolio = {
      id: generateId(),
      name,
      color,
      createdAt: new Date().toISOString(),
      items: []
    }
    portfolios.value.push(portfolio)
    persist()
    return portfolio
  }

  function updatePortfolio(id, updates) {
    const idx = portfolios.value.findIndex(p => p.id === id)
    if (idx === -1) return
    portfolios.value[idx] = { ...portfolios.value[idx], ...updates }
    persist()
  }

  function deletePortfolio(id) {
    portfolios.value = portfolios.value.filter(p => p.id !== id)
    if (activePortfolioId.value === id) {
      activePortfolioId.value = portfolios.value[0]?.id || null
    }
    delete snapshots.value[id]
    if (settings.value.defaultPortfolioId === id) settings.value.defaultPortfolioId = null
    persist()
    cleanupSnapshots()
  }

  function setActivePortfolio(id) {
    activePortfolioId.value = id
    persist()
  }

  // ── Item CRUD ────────────────────────────────────────────────────────

  // ── Master sets ─────────────────────────────────────────────────────
  // A master set is a showcased grouping of every card item from one set:
  // the shelf collapses those singles into a single binder-stack card with
  // combined value and completion. Pure view-layer grouping — items are
  // untouched, so un-showcasing restores the individual rows.
  // Keys: `${game}:${setId}` (game defaults to 'pokemon').

  function showcaseMasterSet(portfolioId, key, meta) {
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    if (!portfolio) return
    if (!portfolio.masterSets) portfolio.masterSets = {}
    portfolio.masterSets[key] = { name: '', game: 'pokemon', total: null, ...meta }
    persist()
  }

  function unshowcaseMasterSet(portfolioId, key) {
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    if (!portfolio?.masterSets) return
    delete portfolio.masterSets[key]
    persist()
  }

  function dismissMasterSetSuggestion(portfolioId, key) {
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    if (!portfolio) return
    if (!portfolio.masterSetsDismissed) portfolio.masterSetsDismissed = []
    if (!portfolio.masterSetsDismissed.includes(key)) portfolio.masterSetsDismissed.push(key)
    persist()
  }

  // Hunt marks: "GOT IT" ticks on missing cards while out card hunting —
  // a tally of the day's finds before they're promoted to shelf items.
  // Stored per master set as { [cardId]: timestamp }.
  // A running writer drains the newest marks, skipping superseded versions.
  // Keep status in the store so route changes cannot hide a failed write.
  function saveMarks(portfolioId, key) {
    const id = JSON.stringify([portfolioId, key])
    const active = writes.get(id)
    if (active) {
      active.dirty = true
      return active.done
    }
    const job = { dirty: true }
    writes.set(id, job)
    huntStatus.value[id] = 'saving'
    job.done = Promise.resolve().then(async () => {
      try {
        while (job.dirty) {
          job.dirty = false
          const set = portfolios.value.find(p => p.id === portfolioId)?.masterSets?.[key]
          if (!set || !initialized.value || appImportInProgress || globalThis.window?.__rareboxImporting) return false
          await saveHuntMarks(portfolioId, key, set.hunt)
        }
        huntStatus.value[id] = 'saved'
        return true
      } catch {
        return false
      } finally {
        if (huntStatus.value[id] === 'saving') huntStatus.value[id] = 'failed'
        writes.delete(id)
      }
    })
    return job.done
  }

  function toggleHuntMark(portfolioId, key, cardId) {
    if (promotion || !cardId || ['__proto__', 'prototype', 'constructor'].includes(cardId)) return
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    const ms = portfolio?.masterSets?.[key]
    if (!ms) return
    if (!ms.hunt) ms.hunt = {}
    if (ms.hunt[cardId]) delete ms.hunt[cardId]
    else ms.hunt[cardId] = Date.now()
    return saveMarks(portfolioId, key)
  }

  function clearHuntMarks(portfolioId, key, cardIds = null) {
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    const ms = portfolio?.masterSets?.[key]
    if (!ms?.hunt) return
    if (cardIds) for (const id of cardIds) delete ms.hunt[id]
    else ms.hunt = {}
    persist()
  }

  function makeItem(item) {
    const quote = finiteMoney(item.type === 'card' ? item.currentMarketPrice : item.currentValue)
    const newItem = {
      ...item,
      id: generateId(),
      addedAt: new Date().toISOString(),
      // A purchase cost or an empty form is not an observed quote. $0 is.
      lastPriceUpdate: quote == null ? null : (item.lastPriceUpdate ?? (item.type === 'sealed' ? null : new Date().toISOString()))
    }
    return newItem
  }

  // Stage one detached snapshot. A failed write leaves both the UI and
  // durable selection available for retry. Never replace live quote edits.
  async function promoteMarks(portfolioId, key, items) {
    if (promotion || !initialized.value || appImportInProgress || globalThis.window?.__rareboxImporting) return false
    const id = JSON.stringify([portfolioId, key])
    const shelf = portfolios.value.find(p => p.id === portfolioId)
    const set = shelf?.masterSets?.[key]
    if (!set?.hunt) return false
    const job = writes.get(id)
    promotion = (async () => {
      if (job && !await job.done) return false
      if (huntStatus.value[id] === 'failed' && !await saveMarks(portfolioId, key)) return false
      huntStatus.value[id] = 'adding'
      const unique = new Map(items.filter(item => item.cardId && Object.hasOwn(set.hunt, item.cardId))
        .map(item => [item.cardId, item]))
      const added = [...unique.values()].map(makeItem)
      if (!added.length) return false
      const next = getState()
      const target = next.portfolios.find(p => p.id === portfolioId)
      target.items.push(...JSON.parse(JSON.stringify(added)))
      for (const cardId of unique.keys()) delete target.masterSets[key].hunt[cardId]
      if (!await saveState(next)) return false
      shelf.items.push(...added)
      for (const cardId of unique.keys()) delete set.hunt[cardId]
      return true
    })().catch(() => false)
    const ok = await promotion
    promotion = null
    // A failed prerequisite mark write needs Retry save, even when Add
    // initiated the retry. Only offer Retry Add for a durable selection.
    if (huntStatus.value[id] !== 'failed') huntStatus.value[id] = ok ? 'saved' : 'add-failed'
    return ok
  }

  function addItem(portfolioId, item) {
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    if (!portfolio) return null
    const newItem = makeItem(item)
    portfolio.items.push(newItem)
    persist()
    return newItem
  }

  function updateItem(portfolioId, itemId, updates, index) {
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    if (!portfolio) return
    const idx = portfolio.items[index]?.id === itemId ? index : portfolio.items.findIndex(i => i.id === itemId)
    if (idx === -1) return
    portfolio.items[idx] = { ...portfolio.items[idx], ...updates }
    persist()
  }

  function moveItem(fromId, itemId, toId) {
    if (fromId === toId) return false
    const src = portfolios.value.find(p => p.id === fromId)
    const dst = portfolios.value.find(p => p.id === toId)
    if (!src || !dst) return false
    const at = src.items.findIndex(i => i.id === itemId)
    if (at === -1) return false
    const [item] = src.items.splice(at, 1)
    dst.items.push(item)
    persist()
    return true
  }

  function removeItem(portfolioId, itemId) {
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    if (!portfolio) return
    portfolio.items = portfolio.items.filter(i => i.id !== itemId)
    persist()
    cleanupSnapshots()
  }

  function removeItems(portfolioId, itemIds) {
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    if (!portfolio) return
    const idSet = new Set(itemIds)
    portfolio.items = portfolio.items.filter(i => !idSet.has(i.id))
    persist()
    cleanupSnapshots()
  }

  // Update market prices for items (cards + sealed/graded)
  function updateCardPrice(portfolioId, itemId, price) {
    updateItem(portfolioId, itemId, {
      currentMarketPrice: price,
      lastPriceUpdate: new Date().toISOString()
    })
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  function isJPCard(item) {
    if (item.type !== 'card') return false
    if (item._lang === 'ja') return true
    if (item.cardData?._lang === 'ja') return true
    return false
  }

  // Staleness check (per-type thresholds from db.js)
  function isPriceStale(item) {
    return _isStale(item)
  }

  function hasNeverPriced(item) {
    return _hasNeverPriced(item)
  }

  // ── Portfolio stats ──────────────────────────────────────────────────

  function getPortfolioStats(portfolioId) {
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    if (!portfolio) return null

    return compareShelfCosts(portfolio.items)
  }

  // ── Snapshot system ──────────────────────────────────────────────────

  function recordSnapshot(portfolioId) {
    const portfolio = portfolios.value.find(p => p.id === portfolioId)
    if (!portfolio) return

    const today = new Date().toISOString().split('T')[0]
    const ts = Date.now()

    const values = Object.create(null)
    const marketQuotes = Object.create(null)
    for (const item of portfolio.items) {
      const quote = exactCurrentObservation(item)
      if (quote) marketQuotes[item.id] = quote
      // Display estimates may be saved, but purchase cost is not a price.
      const estimate = estimatedUnit(item)
      if (estimate != null) values[item.id] = estimate
    }

    if (Object.keys(values).length === 0) return

    const list = snapshots.value[portfolioId] || []
    const todayIdx = list.findIndex(s => s.date === today)
    if (todayIdx >= 0) {
      list[todayIdx] = { date: today, ts, values, marketQuotes, valuesKind: 'estimate-v1' }
    } else {
      list.push({ date: today, ts, values, marketQuotes, valuesKind: 'estimate-v1' })
    }

    if (list.length > MAX_SNAPSHOTS) list.splice(0, list.length - MAX_SNAPSHOTS)
    snapshots.value[portfolioId] = list
    persist()
  }

  function autoSnapshot() {
    const today = new Date().toISOString().split('T')[0]
    for (const portfolio of portfolios.value) {
      if (portfolio.items.length === 0) continue
      const list = snapshots.value[portfolio.id] || []
      const lastSnap = list[list.length - 1]
      if (lastSnap?.date === today) continue
      recordSnapshot(portfolio.id)
    }
  }

  function getItemHistory(portfolioId, itemId) {
    const item = portfolios.value.find(p => p.id === portfolioId)?.items.find(i => i.id === itemId)
    if (!item) return []
    const latest = exactCurrentObservation(item)
    // Item IDs survive shelf moves, so exact history can span shelf snapshots.
    return mergeObservedPrices(
      Object.values(snapshots.value).flat().map(s => s.marketQuotes?.[itemId]).filter(row => matchesSavedObservation(item, row)),
      latest ? [latest] : [],
    )
  }

  // ── Bulk import (Collectr etc.) ─────────────────────────────────────

  // Adds the imported shelves alongside existing ones — an import must
  // never destroy the collection the user already has. Name collisions get
  // an "(imported)" suffix so both shelves stay distinguishable.
  // Prepare the additive state without changing the loaded shelves. Failed
  // writes leave the preview retryable and the active collection untouched.
  async function importAll(newPortfolios) {
    if (promotion) await promotion
    if (!initialized.value || appImportInProgress || (typeof window !== 'undefined' && window.__rareboxImporting)) {
      throw new Error('Collection storage unavailable')
    }
    appImportInProgress = true
    const pending = !!debounceTimer
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = null
    let committed = false
    try {
      const existingNames = new Set(portfolios.value.map(p => p.name.toLowerCase()))
      const imported = newPortfolios.map(p => {
        let name = p.name
        for (let i = 1; existingNames.has(name.toLowerCase()); i++) {
          name = p.name + (i === 1 ? ' (imported)' : ` (imported ${i})`)
        }
        existingNames.add(name.toLowerCase())
        return { ...p, name }
      })
      const next = getState()
      // Vue can supply proxied preview rows; store just serializable records.
      const detached = JSON.parse(JSON.stringify(imported))
      next.portfolios.push(...detached)
      next.activePortfolioId = detached[0]?.id || next.activePortfolioId
      if (!await saveState(next)) throw new Error('Collection import was not saved')
      portfolios.value = [...portfolios.value, ...detached]
      activePortfolioId.value = next.activePortfolioId
      committed = true
    } finally {
      appImportInProgress = false
      // Persist any in-memory updates queued while the additive save was running.
      if (committed || pending) persist()
    }
  }

  /**
   * Resolve imported items that have no cardId — look up each card by
   * name + number via the appropriate TCG API, update with images + price.
   * Runs silently in the background after a Collectr import.
   */
  async function resolveImportedItems(onProgress) {
    let resolved = 0

    // Collect all items that need resolving (no cardId, have cardData)
    const tasks = []
    for (const portfolio of portfolios.value) {
      for (const item of portfolio.items) {
        if (item.cardId) continue
        if (!item.cardData?.name || !item.cardData?.number) continue
        tasks.push({ portfolioId: portfolio.id, item })
      }
    }

    if (tasks.length === 0) return 0

    // ── MTG: Scryfall ────────────────────────────────────────────────
    const SCRY_BASE = 'https://api.scryfall.com/cards/named'
    const mtgCache = new Map()

    // ── Reverse mapping: JP English set name → tcgdex set IDs ────────
    // One English name can map to several tcgdex sets (e.g. paired sets),
    // so keep ALL ids and let resolution try each until the card exists.
    const { JP_EN_NAMES, jpSetToSeries } = await import('../services/pokemonApi.js')
    const normalizeSetKey = s => s
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // pokémon → pokemon
      .replace(/\s*\(.*\)/, '')
      .trim()
    const JP_NAME_TO_IDS = {}
    for (const [id, enName] of Object.entries(JP_EN_NAMES)) {
      const key = normalizeSetKey(enName)
      if (!JP_NAME_TO_IDS[key]) JP_NAME_TO_IDS[key] = []
      JP_NAME_TO_IDS[key].push(id)
    }
    // Collectr sometimes uses slightly different community names
    const JP_SET_ALIASES = {
      'pokemon 151': 'pokemon card 151',
      '151': 'pokemon card 151',
      'shiny treasure': 'shiny treasure ex',
      'terastal festival': 'terastal festival ex',
      'rebel clash': 'rebellion crash',
    }
    // Cached JP set metadata for validating card numbers before CDN fallback
    const jpSetCache = new Map()
    async function getJpSetInfo(setId) {
      if (!jpSetCache.has(setId)) {
        try {
          const res = await fetch(`https://api.tcgdex.net/v2/ja/sets/${setId}`)
          jpSetCache.set(setId, res.ok ? await res.json() : null)
        } catch {
          jpSetCache.set(setId, null)
        }
      }
      return jpSetCache.get(setId)
    }

    function padId(n) {
      return String(n).padStart(3, '0')
    }

    // Hoist dynamic import to avoid redundant module loading inside the loop
    const { multiSearch } = await import('../services/tcg/multiSearch.js')
    const { getRefreshMarketPrice } = await import('../services/pokemonApi.js')
    const { matchImportedEnglishCard } = await import('../services/englishPokemonCatalog.js')

    const CONCURRENCY = 5
    let completed = 0
    const taskQueue = [...tasks]

    async function resolveOne(task) {
      const { portfolioId, item } = task
      const idx = completed++
      if (onProgress) onProgress(idx + 1, tasks.length, resolved)

      const game = item.game || 'pokemon'
      const isJP = item._lang === 'ja' || (item.cardData?.name || '').includes('(JP)')

      try {
        if (game === 'pokemon' && !isJP) {
          const match = await matchImportedEnglishCard(
            item.cardData.name, item.cardData.number, item.cardData.set,
          )
          if (match) {
            const updates = {
              cardId: match.id,
              _lang: null,
              cardData: {
                ...item.cardData,
                name: match.name,
                number: match.number,
                images: match.images || { small: '', large: '' },
                set: { id: match.set?.id, name: match.set?.name },
                rarity: match.rarity || item.cardData.rarity,
              },
            }
            // Identity repair must not reprice an unknown or different printing.
            const market = item.priceVariant
              ? getRefreshMarketPrice(match, item.priceVariant) : null
            if (market != null) {
              updates.currentMarketPrice = market
              updates.lastPriceUpdate = new Date(Date.parse(match._priceStamp)).toISOString()
            }
            updateItem(portfolioId, item.id, updates)
            resolved++
          }
        } else if (game === 'pokemon' && isJP) {
          // ── Pokemon JP via tcgdex API (prices + images) ──────────────
          let lookupName = normalizeSetKey(
            (item.cardData.set?.name || '').replace(/\s*\(jp\)/i, '')
          )
          lookupName = JP_SET_ALIASES[lookupName] || lookupName
          const candidateIds = JP_NAME_TO_IDS[lookupName] || []
          const localId = padId(item.cardData.number.replace(/\/.*/, '').trim())

          if (!lookupName || candidateIds.length === 0) {
            console.warn(`JP set "${item.cardData.set?.name}" not found in JP_EN_NAMES — add it in pokemonApi.js`)
          }

          if (candidateIds.length > 0 && localId) {
            const { getJapaneseCardDetail } = await import('../services/pokemonApi.js')

            // Try every set that shares this English name — the card number
            // tells us which one actually contains the card.
            let cardData = null
            let matchedId = null
            for (const tcgdexId of candidateIds) {
              try {
                cardData = await getJapaneseCardDetail(`${tcgdexId}-${localId}`)
                if (cardData) { matchedId = tcgdexId; break }
              } catch { /* try next candidate set */ }
            }

            if (cardData && matchedId) {
              const cm = cardData.tcgplayer?.prices?.normal
              // $0 is a real market price — finite checks, not truthiness.
              const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
              const marketPrice = num(cm?.market) ?? num(cm?.mid)
              const updates = {
                cardId: `${matchedId}-${localId}`,
                _lang: 'ja',
                cardData: {
                  ...item.cardData,
                  name: cardData.name,
                  number: cardData.number,
                  images: cardData.images || { small: '', large: '' },
                  set: { id: matchedId, name: item.cardData.set?.name },
                  rarity: cardData.rarity || item.cardData.rarity,
                },
                lastPriceUpdate: new Date().toISOString(),
              }
              // Keep the imported price when tcgdex has none — never
              // overwrite a real value with null.
              if (marketPrice != null) updates.currentMarketPrice = marketPrice
              updateItem(portfolioId, item.id, updates)
              resolved++
            } else {
              // Card detail not in tcgdex — fall back to a CDN image, but only
              // for a set that exists and can plausibly contain this number.
              let fallbackId = null
              for (const tcgdexId of candidateIds) {
                const info = await getJpSetInfo(tcgdexId)
                if (info && parseInt(localId, 10) <= (info.cardCount?.total || 0)) {
                  fallbackId = tcgdexId
                  break
                }
              }
              if (fallbackId) {
                const series = jpSetToSeries(fallbackId)
                const imgBase = `https://assets.tcgdex.net/ja/${series}/${fallbackId}/${localId}`
                updateItem(portfolioId, item.id, {
                  cardId: `${fallbackId}-${localId}`,
                  _lang: 'ja',
                  cardData: {
                    ...item.cardData,
                    images: { small: imgBase + '/low.webp', large: imgBase + '/high.webp' },
                    set: { id: fallbackId, name: item.cardData.set?.name },
                  },
                  lastPriceUpdate: new Date().toISOString(),
                })
                resolved++
              } else {
                console.warn(`JP card ${item.cardData.name} #${localId} not found in any candidate set (${candidateIds.join(', ')})`)
              }
            }
          }
        } else if (game === 'magic') {
          // ── MTG via Scryfall ─────────────────────────────────────
          const name = item.cardData.name.replace(/\s*\(.*\)/i, '').trim()
          if (!mtgCache.has(name.toLowerCase())) {
            try {
              const res = await fetch(`${SCRY_BASE}?exact=${encodeURIComponent(name)}`)
              mtgCache.set(name.toLowerCase(), res.ok ? await res.json() : null)
            } catch {
              mtgCache.set(name.toLowerCase(), null)
            }
          }

          const card = mtgCache.get(name.toLowerCase())
          if (card) {
            // The named-exact lookup returns *a* printing, not necessarily
            // the imported one — only adopt its set/number identity when the
            // set actually matches; otherwise keep the imported identity.
            const importedSet = (item.cardData.set?.name || '').toLowerCase()
            const setMatches = !importedSet || card.set_name?.toLowerCase() === importedSet
            const updates = {
              cardId: card.id,
              cardData: {
                name: card.name,
                number: setMatches ? (card.collector_number || item.cardData.number) : item.cardData.number,
                images: { small: card.image_uris?.small || '', large: card.image_uris?.large || '' },
                set: setMatches ? { id: card.set, name: card.set_name } : item.cardData.set,
                rarity: card.rarity || item.cardData.rarity,
              },
              lastPriceUpdate: new Date().toISOString(),
            }
            // USD only — storing EUR as a USD figure corrupts totals. Only
            // trust the price when it belongs to the matching printing.
            const usd = parseFloat(card.prices?.usd)
            if (setMatches && Number.isFinite(usd)) updates.currentMarketPrice = usd
            updateItem(portfolioId, item.id, updates)
            resolved++
          }
        } else if (['yugioh', 'lorcana', 'one-piece', 'riftbound'].includes(game)) {
          // ── Other TCGs via multiSearch ─────────────────────────────
          try {
            const name = item.cardData.name.trim()
            const result = await multiSearch(name, { page: 1, pageSize: 10, providers: [game] })
            const candidates = result?.cards || []
            
            if (candidates.length > 0) {
              const setLower = (item.cardData.set?.name || '').toLowerCase()
              const numStr = (item.cardData.number || '').toLowerCase()
              const numDigits = numStr.replace(/\D/g, '').replace(/^0+/, '')

              // Score candidates: an exact card-number match beats a set-name
              // match, which beats result order. Picking the first OR-match
              // used to grab the wrong printing for cards with many reprints.
              const scoreMatch = () => {
                let match = null
                let bestScore = 0
                for (const c of candidates) {
                  const cSet = (c.set || '').toLowerCase()
                  const cNum = (c.number || '').toLowerCase()
                  const cDigits = cNum.replace(/\D/g, '').replace(/^0+/, '')
                  let score = 0
                  if (numStr && cNum === numStr) score += 4
                  else if (numDigits && cDigits === numDigits) score += 2
                  if (setLower && cSet && (cSet.includes(setLower) || setLower.includes(cSet))) score += 1
                  if (score > bestScore) { bestScore = score; match = c }
                }
                return match || candidates[0]
              }

              // Graded slabs: resolve identity/images only. Never overwrite
              // Collectr/imported currentValue with raw multiSearch prices.
              // Riftbound: scan all candidates for first safe variant+number match
              // (never accept/skip only a fuzzy first hit).
              if (item.type === 'graded') {
                const match = game === 'riftbound'
                  ? findSafeRiftboundGradedMatch(item, candidates, game)
                  : scoreMatch()
                if (match) {
                  const prev = item.cardData || {}
                  const updates = {
                    cardId: item.cardId || match.id,
                    cardData: {
                      // Preserve imported name/number/variant text when present.
                      name: prev.name || match.name,
                      number: prev.number || match.number || '',
                      images: (prev.images && prev.images.small)
                        ? prev.images
                        : { small: match.image || '', large: '' },
                      set: {
                        id: prev.set?.id || match.set || '',
                        name: prev.set?.name || match.set || '',
                      },
                      rarity: prev.rarity || match.rarity || '',
                    },
                  }
                  updateItem(portfolioId, item.id, updates)
                  resolved++
                }
              } else {
                const match = scoreMatch()
                const updates = {
                  cardId: match.id,
                  cardData: {
                    name: match.name,
                    number: match.number || item.cardData.number,
                    images: { small: match.image || '', large: '' },
                    set: { id: match.set || '', name: match.set || item.cardData.set?.name },
                    rarity: match.rarity || item.cardData.rarity,
                  },
                  lastPriceUpdate: new Date().toISOString(),
                }
                if (match.price != null) updates.currentMarketPrice = match.price
                updateItem(portfolioId, item.id, updates)
                resolved++
              }
            }
          } catch (e) {
            console.warn(`Failed to resolve ${game} card "${item.cardData.name}":`, e.message)
          }
        }
      } catch {}
    }

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, taskQueue.length) }, () =>
        (async () => {
          while (taskQueue.length > 0) {
            await resolveOne(taskQueue.shift())
          }
        })()
      )
    )

    if (resolved > 0) persistNow()
    return resolved
  }

  // ── Reset ────────────────────────────────────────────────────────────

  async function resetAll() {
    if (promotion) await promotion
    portfolios.value = []
    activePortfolioId.value = null
    snapshots.value = {}
    settings.value = { currency: 'USD', defaultPortfolioId: null }
    // Clear both IDB and any leftover localStorage
    await saveState(null)
    try { localStorage.clear() } catch {}
    await init()
  }

  function cleanupSnapshots() {
    const validItemIds = new Set()
    for (const portfolio of portfolios.value) {
      for (const item of Array.isArray(portfolio?.items) ? portfolio.items : []) {
        validItemIds.add(item.id)
      }
    }

    let changed = false
    for (const [portfolioId, storedList] of Object.entries(snapshots.value)) {
      const input = Array.isArray(storedList) ? storedList : []
      const list = input.filter(snap => {
        const valid = snap && typeof snap === 'object' && !Array.isArray(snap)
          && snap.values && typeof snap.values === 'object' && !Array.isArray(snap.values)
          && (snap.marketQuotes == null || (typeof snap.marketQuotes === 'object' && !Array.isArray(snap.marketQuotes)))
        if (!valid) changed = true
        return valid
      })
      if (!Array.isArray(storedList)) changed = true
      for (const snap of list) {
        for (const itemId of Object.keys(snap.values)) {
          if (!validItemIds.has(itemId)) {
            delete snap.values[itemId]
            if (snap.marketQuotes) delete snap.marketQuotes[itemId]
            changed = true
          }
        }
      }
      const nonEmpty = list.filter(s => Object.keys(s.values).length > 0)
      if (!Array.isArray(storedList) || nonEmpty.length !== input.length || nonEmpty.length !== list.length) {
        snapshots.value[portfolioId] = nonEmpty
        changed = true
      }
    }

    if (changed) persist()
  }

  return {
    portfolios,
    activePortfolioId,
    activePortfolio,
    settings,
    snapshots,
    initialized,
    totalPortfolioValue,
    totalCostBasis,
    init,
    persist,
    persistNow,
    createPortfolio,
    updatePortfolio,
    deletePortfolio,
    setActivePortfolio,
    addItem,
    showcaseMasterSet,
    unshowcaseMasterSet,
    dismissMasterSetSuggestion,
    toggleHuntMark,
    huntStatus,
    saveMarks,
    promoteMarks,
    clearHuntMarks,
    updateItem,
    moveItem,
    removeItem,
    removeItems,
    updateCardPrice,
    getPortfolioStats,
    recordSnapshot,
    getItemHistory,
    isJPCard,
    isPriceStale,
    hasNeverPriced,
    resetAll,
    importAll,
    resolveImportedItems,
    cleanupSnapshots,
    autoSnapshot,
  }
})
