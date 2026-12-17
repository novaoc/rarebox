/**
 * Rarebox — Pokémon TCG Portfolio Tracker
 * Built by Nova — GitHub: @novaoc
 * https://rarebox.io
 */
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { loadTradeState, saveTradeState } from '../db'
import { compareTradeSide, MAX_TRADE_CASH } from '../utils/tradeComparison.js'

const DEBOUNCE_MS = 3000
let debounceTimer = null
let flushRegistered = false

export const useTradeStore = defineStore('trade', () => {
  // State
  const empty = () => ({ items: [], cashCents: 0, totalValue: 0 })
  const sideA = ref(empty()) // User's cards
  const sideB = ref(empty()) // Offered cards
  const initialized = ref(false)

  // ── Persistence ──────────────────────────────────────────────────────

  function getState() {
    return JSON.parse(JSON.stringify({
      sideA: sideA.value,
      sideB: sideB.value
    }))
  }

  function applyState(state) {
    for (const [side, row] of [[sideA, state.sideA], [sideB, state.sideB]]) {
      if (!Array.isArray(row?.items)) continue
      const cashCents = isValidCash(row.cashCents) ? row.cashCents : 0
      side.value = { ...row, cashCents, totalValue: compareTradeSide(row.items, cashCents).cents / 100 }
    }
  }

  function persist() {
    if (typeof window !== 'undefined' && window.__rareboxImporting) return
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(async () => {
      if (typeof window !== 'undefined' && window.__rareboxImporting) return
      try {
        await saveTradeState(getState())
      } catch (e) {
        console.error('IDB trade persist failed:', e)
      }
    }, DEBOUNCE_MS)
  }

  async function init() {
    const tradeState = await loadTradeState()
    if (tradeState) {
      applyState(tradeState)
    }
    // Flush the debounce when the page goes away — edits made <3s before
    // closing/backgrounding were silently dropped (portfolio store had
    // this safety net; trade didn't)
    if (typeof window !== 'undefined' && !flushRegistered) {
      flushRegistered = true
      const flush = () => {
        if (window.__rareboxImporting) return
        if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null }
        saveTradeState(getState()).catch(() => {})
      }
      window.addEventListener('pagehide', flush)
      document.addEventListener('visibilitychange', () => { if (document.hidden) flush() })
    }
    initialized.value = true
  }

  // ── Getters ──────────────────────────────────────────────────────────

  const priceDelta = computed(() => sideB.value.totalValue - sideA.value.totalValue)
  
  const isFairTrade = computed(() => {
    const a = compareTradeSide(sideA.value.items, sideA.value.cashCents)
    const b = compareTradeSide(sideB.value.items, sideB.value.cashCents)
    if (!a.hasEntries || !b.hasEntries || a.missing || b.missing) return false
    return Math.abs(a.cents - b.cents) <= a.cents * 0.1 // Within 10%
  })

  // ── Actions ──────────────────────────────────────────────────────────

  function isValidCash(cents) {
    return Number.isSafeInteger(cents) && cents >= 0 && cents <= MAX_TRADE_CASH
  }

  function refreshTotal(target) {
    target.value.totalValue = compareTradeSide(target.value.items, target.value.cashCents).cents / 100
    persist()
  }

  function setCash(side, cents) {
    if (!isValidCash(cents)) return false
    const target = side === 'A' ? sideA : sideB
    if (target.value.cashCents !== cents) {
      target.value.cashCents = cents
      refreshTotal(target)
    }
    return true
  }

  function addToSide(side, card) {
    const target = side === 'A' ? sideA : sideB
    const newItem = {
      ...card,
      tradeId: crypto.randomUUID(),
      graded: card.graded || false,
      gradeCompany: card.gradeCompany || '',
      grade: card.grade || '',
    }
    target.value.items.push(newItem)
    refreshTotal(target)
  }

  function updateCardGrade(side, tradeId, { graded, gradeCompany, grade }) {
    const target = side === 'A' ? sideA : sideB
    const item = target.value.items.find(i => i.tradeId === tradeId)
    if (!item) return
    item.graded = graded
    item.gradeCompany = graded ? (gradeCompany || 'PSA') : ''
    item.grade = graded ? (grade || '9') : ''
    refreshTotal(target)
  }

  function removeFromSide(side, tradeId) {
    const target = side === 'A' ? sideA : sideB
    target.value.items = target.value.items.filter(i => i.tradeId !== tradeId)
    refreshTotal(target)
  }

  function clearSide(side) {
    if (side === 'A') sideA.value = empty()
    else sideB.value = empty()
    persist()
  }

  function resetTrade() {
    sideA.value = empty()
    sideB.value = empty()
    persist()
  }

  return {
    sideA,
    sideB,
    initialized,
    priceDelta,
    isFairTrade,
    init,
    addToSide,
    setCash,
    updateCardGrade,
    removeFromSide,
    clearSide,
    resetTrade
  }
})
