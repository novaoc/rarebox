// Japanese Pokémon search by ENGLISH name.
//
// tcgdex (the JP card source) names cards in Japanese, so a query like
// "mega charizard ex" can't match it. public/jp-index.json (built daily in
// CI from TCGplayer's Pokemon Japan catalog, which uses English names)
// bridges that: [tcgdexSetId, localId, englishName, price] per card.
// Images come from the tcgdex CDN; set display names from JP_EN_NAMES.

import { jpSetToSeries, JP_EN_NAMES, jpProductImage } from './pokemonApi.js'
import { tokenMatch } from '../utils/search.js'
import { reviewedJpPromoAt } from './tcg/jpReviewedPromos.js'

let _index = null
let _sets = {}
let _stamp = null
let _loading = null

export async function loadJapaneseIndex() {
  if (_index) return _index
  if (_loading) return _loading
  _loading = (async () => {
    try {
      const res = await fetch('/jp-index.json', { signal: AbortSignal.timeout(10000) })
      if (!res.ok) throw new Error(`http_${res.status}`)
      const d = await res.json()
      _index = d.cards || []
      _sets = d.sets || {}
      _stamp = typeof d.stamp === 'string' ? d.stamp : null
    } catch {
      _loading = null // allow a retry on the next search
    }
    return _index || []
  })()
  return _loading
}

// The same name index used for card lookups also identifies its own sets
// when a cold device cannot reach the separate set-list service.
export async function indexedJapaneseSets() {
  const counts = new Map()
  for (const [id] of await loadJapaneseIndex()) counts.set(id, (counts.get(id) || 0) + 1)
  return [...counts].map(([id, total]) => ({
    id, name: JP_EN_NAMES[id] || _sets[id.toLowerCase()]?.en || id, total,
  }))
}

function stripZeros(s) {
  return s.replace(/^0+(?=\d)/, '')
}

function jpImage(setId, localId, pid) {
  // tcgdex scans when the set has them; TCGplayer product photo otherwise
  // (the Mega era has NO tcgdex scans — blind URLs there 404)
  const meta = _sets[String(setId).toLowerCase()]
  if (meta && meta.scans === false) return jpProductImage(pid) || ''
  const series = jpSetToSeries(setId)
  // CDN paths need 3-digit zero-padding: /SV8/006 works, /SV8/6 is a 404
  if (series) return `https://assets.tcgdex.net/ja/${series}/${setId}/${String(localId).padStart(3, '0')}/low.webp`
  return jpProductImage(pid) || ''
}

/** Set display: "Inferno X (M2a)" when we know the EN community name. */
function jpSetLabel(setId) {
  const en = JP_EN_NAMES[setId] || _sets[setId.toLowerCase()]?.en
  return en ? `${en} (${setId})` : setId
}

/**
 * Search JP cards by English name. Optional setIds restricts to specific
 * tcgdex sets (case-insensitive); optional number matches the localId with
 * zero-padding tolerance ("110" hits "110", "012" hits "12").
 * Returns booth-search-shaped results.
 */
export async function searchJapanese(query, { limit = 24, setIds = null, number = null, sku = null } = {}) {
  const idx = await loadJapaneseIndex()
  const q = (query || '').trim()
  const wantSets = setIds ? new Set(setIds.map(s => String(s).toLowerCase())) : null
  const wantNum = number != null && number !== '' ? stripZeros(String(number)) : null
  const out = []
  for (const [setId, localId, name, price, pid] of idx) {
    if (sku != null && String(pid) !== String(sku)) continue
    if (wantSets && !wantSets.has(setId.toLowerCase())) continue
    if (wantNum && stripZeros(String(localId)) !== wantNum) continue
    const reviewed = reviewedJpPromoAt(setId, localId)
    if (reviewed && (String(pid) !== reviewed.sku || name !== reviewed.name)) continue
    if (q && !tokenMatch(q, name)) continue
    out.push({
      id: `${setId}-${localId}`,
      name,
      number: localId,
      set: jpSetLabel(setId),
      setId,
      tcgplayerId: pid == null ? null : String(pid),
      image: reviewed ? jpProductImage(reviewed.sku) : jpImage(setId, localId, pid),
      // The generated name index writes 0 for unpriced rows. A true zero
      // can still come from the explicit price map on exact detail lookup.
      price: !reviewed && Number.isFinite(price) && price > 0 ? price : null,
      priceStamp: !reviewed && price > 0 ? _stamp : null,
      game: 'pokemon',
      _lang: 'ja',
      jp: true,
    })
    if (out.length >= limit * 3) break // rank below, keep the scan bounded
  }
  const ql = q.toLowerCase()
  out.sort((a, b) => {
    const ax = a.name.toLowerCase() === ql ? 0 : a.name.toLowerCase().startsWith(ql) ? 1 : 2
    const bx = b.name.toLowerCase() === ql ? 0 : b.name.toLowerCase().startsWith(ql) ? 1 : 2
    if (ax !== bx) return ax - bx
    return (b.price || 0) - (a.price || 0) // pricier printings first — usually the wanted ones
  })
  return out.slice(0, limit)
}


// The sGG deck is absent from TCGdex. Its own TCGCSV group 85/23826
// verifies 002/019 and 020/019; the last is a secret printing, not an
// alternate denominator. Never infer a printed total from row count.
const verifiedTotals = { sgg: 19 }
const locale = /^(?:jp|ja|jpn|jap|japanese)$/i
const otherLocale = /^(?:en|eng|english|es|esp|spanish|ko|kr|korean|zh|chinese|fr|french|de|german|it|italian)$/i
const nameWords = value => String(value).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []

/** Exact local set/collector path. Unlike the cross-game set registry,
 * the same shipped JP snapshot contains the set id, name, SKU and image.
 * An unrecognized set or an ambiguous coordinate is not a verified hit. */
export async function searchJapanesePrinting(query, { limit = 24, signal } = {}) {
  const tokens = String(query || '').trim().split(/\s+/)
  // Finish and rarity selectors require the exact quote-aware worker;
  // do not mistake a finish for a token in the card's title.
  if (/\b(?:holo(?:foil)?|non[ -]?foil|reverse|master[ -]?ball|poke[ -]?ball|foil|mirror|sar|sr|ar|ir|ur|ssr|sec|chr)\b/i.test(query)) return null
  const numbered = tokens.map((token, at) => ({ at, match: /^#?(\d{1,3})(?:\/(\d{1,3}))?$/.exec(token) })).filter(x => x.match)
  if (numbered.length !== 1 || !tokens.some(t => locale.test(t) || /^sgg$/i.test(t))) return null
  const { at, match } = numbered[0]
  // A number alone is a normal broad Japanese search. A set-code token
  // (not a set's natural-language title) can be certified independently.
  const index = await loadJapaneseIndex()
  signal?.throwIfAborted()
  const sets = new Map(index.map(row => [String(row[0]).toLowerCase(), row[0]]))
  const codes = tokens.map((token, i) => ({ i, key: token.toLowerCase() }))
    .filter(x => x.i !== at && !locale.test(x.key) && !otherLocale.test(x.key) && sets.has(x.key) && (x.key === 'sgg' || /\d/.test(x.key)))
  if (codes.length !== 1) return null
  const { i, key } = codes[0]
  // Short card-name tokens also occur as JP codes. Require the code next
  // to the collector number (or the known sGG deck) when its native code has a numeric component.
  if (key !== 'sgg' && Math.abs(i - at) !== 1) return null
  if (match[2] && !Object.hasOwn(verifiedTotals, key)) return null
  const understood = ['Japanese only', `Set: ${jpSetLabel(sets.get(key))}`, 'No. ' + match[1]]
  const empty = { cards: [], sealed: [], total: 0, unified: true, understood }
  if (tokens.some(t => otherLocale.test(t)) || (match[2] && Number(match[2]) !== verifiedTotals[key])) return empty
  const name = tokens.filter((t, j) => j !== at && j !== i && !locale.test(t)).join(' ')
  const terms = nameWords(name)
  const matches = await searchJapanese('', { limit: Math.max(limit, 96), setIds: [sets.get(key)], number: match[1] })
  const cards = matches.filter(card => card.tcgplayerId && terms.every(word => nameWords(card.name).includes(word)))
  // Same set-number can represent distinct TCGplayer products. Keep them
  // separate, but don't claim a unique match or inherit a neighbor's quote.
  return { ...empty, cards: cards.slice(0, limit), total: cards.length }
}
