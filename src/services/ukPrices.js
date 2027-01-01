// Optional UK prices in pounds for raw Pokémon cards, from WhatTrack.
//
// Off until the collector saves their own free API key in Settings. The browser
// then asks api.whattrack.io directly, one card at a time, when a card is opened:
// its set, number and language and, if those find too much, its name.
// Display only. Nothing here reaches shelf values, price history, alerts,
// snapshots or backups, and pounds are never mixed into the dollar totals.

import db from '../db.js'
import { normEnNumber } from './tcg/enPriceKey.js'

export const UK_KEY_STORAGE = 'rarebox_whattrack_key'
export const UK_KEY_HELP_URL = 'https://whattrack.io/api/'
export const UK_SOURCE_URL = 'https://whattrack.io/'

const API = 'https://api.whattrack.io/v2'
const TIMEOUT = 10_000
// The free plan has 100 requests a day and its prices are a day old, so asking
// again sooner would only spend the allowance.
const PRICE_TTL = 12 * 60 * 60 * 1000
const MAX_PAUSE = 24 * 60 * 60
const PAGE_SIZE = 50
const DB_PREFIX = 'uk:'

// English sets that WhatTrack lists under another name. Compared by exact set id.
const EN_SET_NAMES = {
  base1: 'Base Set',
  'x-mep': 'MEP Black Star Promos',
  'x-mee': 'Mega Evolution Energy',
  'x-m23': "McDonald's Collection 2023",
  'x-m24': "McDonald's Collection 2024",
}

// Japanese sets whose TCGdex id is not the code WhatTrack uses.
const JA_SET_CODES = { PMCG4: 'RO', BW8a: 'BW8' }

// WhatTrack finish → Rarebox variant. A finish missing here is not shown.
const FINISH_VARIANTS = {
  normal: 'normal',
  holo: 'holofoil',
  reverse_holo: 'reverseHolofoil',
  first_edition: '1stEditionNormal',
  first_edition_holo: '1stEditionHolofoil',
}

// Saved variant → finishes that are the same printing. A saved variant missing
// here (Shadowless, Master Ball, …) gets no price instead of a related one.
const SAVED_VARIANT_FINISHES = {
  normal: ['normal'],
  unlimitedNormal: ['normal'],
  holofoil: ['holo'],
  unlimitedHolofoil: ['holo'],
  reverseHolofoil: ['reverse_holo'],
  '1stEditionNormal': ['first_edition'],
  '1stEditionHolofoil': ['first_edition_holo'],
}

/** `reason` is one of invalid_key, limit_reached, unavailable. */
export class UkPriceError extends Error {
  constructor(reason, retryAfter = 0) {
    super(reason)
    this.reason = reason
    this.retryAfter = retryAfter
  }
}

const pending = new Map()
let pausedUntil = 0

// ── The collector's own key ─────────────────────────────────────────────────

export function getUkPriceKey() {
  try { return localStorage.getItem(UK_KEY_STORAGE) || '' } catch { return '' }
}

export function isPlausibleUkKey(value) {
  return /^[A-Za-z0-9_-]{8,200}$/.test(String(value ?? '').trim())
}

/** Checks the key with WhatTrack (this call is not counted), then stores it. */
export async function saveUkPriceKey(value) {
  const key = String(value ?? '').trim()
  if (!isPlausibleUkKey(key)) throw new UkPriceError('invalid_key')
  await request('/usage', null, key)
  localStorage.setItem(UK_KEY_STORAGE, key)
  pausedUntil = 0
}

export async function removeUkPriceKey() {
  localStorage.removeItem(UK_KEY_STORAGE)
  pausedUntil = 0
  try {
    await db.state.where('key').startsWith(DB_PREFIX).delete()
  } catch (e) {
    console.warn('[UK prices] saved prices could not be cleared:', e)
  }
}

// ── Requests and cache ──────────────────────────────────────────────────────

async function request(path, params, key) {
  let res
  try {
    res = await fetch(`${API}${path}${params ? `?${new URLSearchParams(params)}` : ''}`, {
      headers: { Authorization: `Bearer ${key}` },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(TIMEOUT),
    })
  } catch {
    throw new UkPriceError('unavailable')
  }
  if (res.status === 401) throw new UkPriceError('invalid_key')
  if (res.status === 429) {
    const seconds = Number.parseInt(res.headers.get('retry-after'), 10)
    throw new UkPriceError('limit_reached', Math.min(Math.max(seconds || 60, 1), MAX_PAUSE))
  }
  if (!res.ok) throw new UkPriceError('unavailable')
  try {
    return await res.json()
  } catch {
    throw new UkPriceError('unavailable')
  }
}

async function readCache(key) {
  try {
    const row = await db.state.get(key)
    return row && Date.now() - row.ts < PRICE_TTL ? row.value : null
  } catch { return null } // blocked storage: ask again instead
}

function writeCache(key, value) {
  db.state.put({ key, value, ts: Date.now() }).catch(e => {
    console.warn('[UK prices] could not be kept for later:', e)
  })
}

// ── Matching: no price is better than another printing's price ──────────────

const plain = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const compact = value => plain(value).replace(/[^a-z0-9]/g, '')
// "HS—Undaunted" and "Undaunted" are one set
const setNameKey = value => compact(String(value ?? '').replace(/^HS\s*[—–-]\s*/, ''))

/** Names in any script, without case, accents, punctuation or a trailing number. */
export function cardNameKey(value) {
  return plain(String(value ?? '')
    .replace(/[☆★]/g, ' Star')
    .replace(/\s-\s(?:[a-z0-9]+\/[a-z0-9-]+|[a-z]*\d+)$/i, ''))
    .replace(/[^\p{L}\p{M}\p{N}\p{S}]/gu, '')
}

/** How WhatTrack names this card's set: { code } for Japanese, { name } for English. */
export function ukSetOf({ lang, setId, setName }) {
  if (lang !== 'ja') {
    const name = EN_SET_NAMES[setId] || setName
    return setNameKey(name) ? { name } : null
  }
  // Parts of one printed Japanese set share its code; the number settles the card.
  // TCGdex writes "SM5+" as "SM5p".
  return setId ? { code: JA_SET_CODES[setId] || String(setId).replace(/^(SM\d+)p$/, '$1+') } : null
}

/** The one ordinary printing with this number and name, or null. */
export function findUkCard({ number, name }, cards) {
  const num = normEnNumber(number)
  const key = cardNameKey(name)
  if (!num || !key) return null
  const hits = cards.filter(card => !card.variant && normEnNumber(card.number) === num &&
    [card.name, card.name_local].some(value => value && cardNameKey(value) === key))
  return hits.length === 1 ? hits[0] : null
}

/** Ungraded prices of one card, at most one per variant. */
export function rawUkPrices(card) {
  const byVariant = new Map()
  for (const price of Array.isArray(card?.prices) ? card.prices : []) {
    const variant = Object.hasOwn(FINISH_VARIANTS, price?.finish) ? FINISH_VARIANTS[price.finish] : null
    if (!variant || price.grader || !['uk_sales', 'estimate'].includes(price.basis)) continue
    if (typeof price.price !== 'number' || !Number.isFinite(price.price) || price.price <= 0) continue
    const row = { finish: price.finish, variant, amount: price.price / 100, basis: price.basis }
    // Two prices for one finish: which one belongs to this copy is unknown.
    byVariant.set(variant, byVariant.has(variant) ? null : row)
  }
  return [...byVariant.values()].filter(Boolean)
}

/** Limits the prices to the printing saved on a shelf. No saved variant: all of them. */
export function pricesForVariant(prices, variant, lang) {
  if (!variant) return prices
  const finishes = Object.hasOwn(SAVED_VARIANT_FINISHES, variant) ? SAVED_VARIANT_FINISHES[variant] : []
  const exact = prices.filter(price => finishes.includes(price.finish))
  // Japanese cards are saved as "normal" even when their only printing is holo.
  if (!exact.length && lang === 'ja' && variant === 'normal') {
    return prices.length === 1 && prices[0].finish === 'holo' ? prices : []
  }
  return exact
}

/** What to search for: 138 for "0138", and both "BW04" and "bw4", as either is in use. */
function searchNumbers(number) {
  const printed = String(number ?? '').split('/')[0].trim()
  const short = normEnNumber(printed)
  return /^\d+$/.test(printed) ? [short] : [...new Set([printed, short])].filter(Boolean)
}

async function searchCards(card, set, number, key) {
  // English cards are searched by set name, Japanese ones by set code. Both can find
  // too much, such as the whole set "151" for number 151. The name then narrows it down.
  for (const q of [set.name ? `${number} ${set.name}` : number, `${number} ${card.name}`]) {
    const page = await request('/cards', {
      q, ...(set.code && { set: set.code }), lang: card.lang, game: 'pokemon', limit: PAGE_SIZE,
    }, key)
    const cards = Array.isArray(page.cards) ? page.cards : []
    // A full page may hide a second match, so it cannot show that one is the only one.
    if (cards.length < PAGE_SIZE) return {
      asOf: page.as_of || null,
      cards: set.name ? cards.filter(row => setNameKey(row.set?.name) === setNameKey(set.name)) : cards,
    }
  }
  return { asOf: null, cards: [] }
}

async function lookUp(card, key) {
  const set = ukSetOf(card)
  if (!set) return { asOf: null, prices: [] }
  for (const number of searchNumbers(card.number)) {
    const { asOf, cards } = await searchCards(card, set, number, key)
    const hit = findUkCard(card, cards)
    if (hit) return { asOf, prices: rawUkPrices(hit) }
  }
  return { asOf: null, prices: [] }
}

/**
 * UK prices for one raw Pokémon card: { asOf, prices: [{ finish, variant, amount, basis }] }.
 * Null when there is no key or the card is not covered. Throws UkPriceError.
 * card: { game, lang, setId, setName, number, name }
 */
export async function fetchUkPrices(card) {
  const key = getUkPriceKey()
  if (!key || !card || (card.game && card.game !== 'pokemon')) return null
  const lang = card.lang || 'en'
  if (!['en', 'ja'].includes(lang) || !card.setId || !card.number || !card.name) return null
  const wanted = { ...card, lang }
  const cacheKey = DB_PREFIX + JSON.stringify([lang, card.setId, normEnNumber(card.number), cardNameKey(card.name)])
  const cached = await readCache(cacheKey)
  if (cached) return cached
  const inFlight = pending.get(cacheKey)
  if (inFlight) return inFlight
  const wait = pausedUntil - Date.now()
  if (wait > 0) throw new UkPriceError('limit_reached', Math.ceil(wait / 1000))
  const job = lookUp(wanted, key).then(result => {
    if (getUkPriceKey() === key) writeCache(cacheKey, result)
    return result
  }).catch(e => {
    if (e.reason === 'limit_reached') pausedUntil = Date.now() + e.retryAfter * 1000
    throw e
  }).finally(() => pending.delete(cacheKey))
  pending.set(cacheKey, job)
  return job
}
