// A shelf write needs stronger evidence than a browse estimate. Neither a
// product-name search nor a legacy display map identifies an exact Market.
import { opVariantSlug, ygoSlug } from './tcg/providers.js'
import { resolveCard } from './tcg/multiSearch.js'
import { observedAtSource } from '../utils/shelfValuation.js'
import { detectRiftboundVariant, normalizeCollectorNumber } from '../utils/riftboundVariant.js'

const DATA = 'https://raw.githubusercontent.com/novaoc/rarebox-data/main'
const MAX_AGE = 36 * 60 * 60 * 1000
const text = v => String(v ?? '').trim()
const lower = v => text(v).toLowerCase()

function update(item, price, observed) {
  if (!Number.isFinite(price) || price < 0 || !Number.isFinite(observed)) return null
  const age = Date.now() - observed
  if (age < 0 || age > MAX_AGE || observed < Date.parse(item.lastPriceUpdate)) return null
  const stamp = new Date(observed).toISOString()
  return { currentMarketPrice: price, lastPriceUpdate: stamp,
    marketObservation: observedAtSource(item, price, stamp) }
}

function finishPrice(prices, selected) {
  if (!prices) return null
  const finish = lower(selected)
  if (!finish) {
    const keys = Object.keys(prices)
    return keys.length === 1 ? prices[keys[0]] : null
  }
  if (finish === 'foil' || finish === 'holofoil') return prices.foil
  if (finish === 'normal' || finish === 'nonfoil') return prices.normal
  if (finish === 'etched') return prices.etched
  return null
}

function opKey(id, card) {
  const match = id.match(/^([A-Z0-9]+-\d+)(?:#([^#]+))?$/i)
  if (!match) return null
  const number = match[1].toUpperCase()
  if (card.number && text(card.number).toUpperCase() !== number) return null
  const suffix = match[2] || ''
  // Older browse IDs suffixed plain cards with their collector number.
  const plain = /^\d+$/.test(suffix) && suffix === number.split('-')[1]
  const variant = opVariantSlug('(' + suffix + ')')
  if (suffix && !plain && !variant) return null
  const named = opVariantSlug(card.name)
  if (named && named !== variant) return null
  return number + '|' + variant
}

function ygoKey(card) {
  const set = ygoSlug(card.set?.name)
  const code = text(card.number).toUpperCase()
  const rarity = ygoSlug(card.rarity)
  if (set === 'unknown' || rarity === 'unknown' || !/^[A-Z0-9]+-[A-Z0-9]+$/.test(code)) return null
  return [set, code, rarity].join('|')
}

async function riftProduct(id, card, json) {
  // Older holdings store the Riftcodex id, not the TCGplayer product id.
  // A Signature and an Overnumbered can share both a name and a number.
  const key = lower(card.set?.id || card.set?.name)
  if (!key || !card.number) return null
  const sets = await json(DATA + '/catalog/riftbound/sets.json')
  const set = sets.find(s => lower(s.id) === key || lower(s.name) === key)
  if (!set || !/^[A-Z0-9_-]{1,16}$/.test(set.id)) return null
  const rows = await json(DATA + '/raw/riftcodex/cards-' + set.id + '.json')
  const matches = rows.filter(c => c.id === id || c.riftbound_id === id)
  if (matches.length !== 1) return null
  const c = matches[0]
  if (c.set?.set_id !== set.id || !/^\d+$/.test(c.tcgplayer_id)) return null
  if (normalizeCollectorNumber(c.collector_number) !== normalizeCollectorNumber(card.number)) return null
  if (card.name && detectRiftboundVariant(card.name) !== detectRiftboundVariant(c.name)) return null
  return c.tcgplayer_id
}

function livePrice(item, data) {
  const card = item.cardData
  if (!data || data.id !== item.cardId || data.lang !== 'en') return null
  if (card.number && lower(data.collector_number) !== lower(card.number)) return null
  const set = lower(card.set?.id || card.set?.name)
  const identifiers = item.game === 'lorcana'
    ? [data.set?.code, data.set?.id, data.set?.name]
    : [data.set, data.set_name]
  if (set && !identifiers.map(lower).includes(set)) return null
  const prices = {}
  for (const [finish, field] of [['nonfoil', 'usd'], ['foil', 'usd_foil'], ['etched', 'usd_etched']]) {
    const value = data.prices?.[field]
    // Scryfall explicitly lists the finishes. Never infer that a missing
    // dollar quote means a different finish is the only one in existence.
    if (data.finishes ? !data.finishes.includes(finish) : !Object.hasOwn(data.prices || {}, field)) continue
    prices[finish === 'nonfoil' ? 'normal' : finish] = /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : null
  }
  return finishPrice(prices, item.priceVariant)
}

// One cache per refresh pass: concurrent items share requests (including
// failed ones), but a later refresh retries and checks the source stamp anew.
export function createRawCardRefresh() {
  const pending = new Map()
  function once(key, load) {
    if (!pending.has(key)) pending.set(key, load())
    return pending.get(key)
  }
  function json(url) {
    return once(url, async () => {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000), cache: 'no-cache' })
      if (!res.ok) throw new Error('http_' + res.status)
      return res.json()
    })
  }
  let nextScryfall = 0

  return async function rawCardRefresh(item) {
    const id = text(item.cardId)
    const card = item.cardData
    if (item.type !== 'card' || !id || !card) return null
    if ([item._lang, card._lang, item.lang, card.lang].some(l => l && lower(l) !== 'en')) return null
    try {
      const game = item.game === 'magic' ? 'mtg' : item.game
      if (game === 'mtg' || game === 'lorcana') {
        const valid = game === 'mtg' ? /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i : /^crd_[a-f\d]{32}$/i
        if (!valid.test(id)) return null
        const result = await once(game + ':' + id, async () => {
          if (game === 'mtg') {
            const start = Math.max(nextScryfall, Date.now())
            nextScryfall = start + 110
            if (start > Date.now()) await new Promise(resolve => setTimeout(resolve, start - Date.now()))
          }
          const response = await resolveCard(id, game)
          return { data: response?._raw, observed: Date.now() }
        })
        return update(item, livePrice(item, result.data), result.observed)
      }

      if (game === 'riftbound') {
        const { market, stamp } = await json('/riftbound-prices.json')
        if (!market) return null
        const pid = await riftProduct(id, card, json)
        if (!pid) return null
        return update(item, finishPrice(market[pid], item.priceVariant), Date.parse(stamp))
      }

      const key = game === 'one-piece' ? opKey(id, card) : game === 'yugioh' ? ygoKey(card) : null
      if (!key) return null
      const { market, stamp } = await json(game === 'one-piece' ? '/op-prices.json' : '/ygo-prices.json')
      return update(item, market?.[key], Date.parse(stamp))
    } catch {
      return null // Offline, malformed or unavailable: retain the saved value AND date.
    }
  }
}
