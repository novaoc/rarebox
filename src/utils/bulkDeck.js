import { getMarketPrice, getRefreshMarketPrice, getSets } from '../services/pokemonApi.js'
import { searchEnglishCatalog } from '../services/englishPokemonCatalog.js'
import { normEnNumber } from '../services/tcg/enPrices.js'

// ── Deck list parser ──────────────────────────────────────────────────────────
// Handles PTCGL format: "4 Charizard ex OBF 125"
// Also handles lines like "Pokémon: 12", "Trainer: 28", etc. (section headers — skip)
// Energy lines like "4 Basic {R} Energy SVE 2" are parsed the same way
export function parseDeckList(text) {
  const entries = []
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)

  for (const line of lines) {
    // Skip section headers (e.g. "Pokémon: 12", "Trainer:", "Energy:")
    if (/^(Pokémon|Pokemon|Trainer|Energy|Total\s*Cards?)[\s:]/i.test(line)) continue
    if (/^\*/.test(line)) continue // skip comment lines

    // Match: QTY NAME SETCODE NUMBER
    // Include digit-leading codes such as 30C as well as OBF and PR-SW.
    const m = line.match(/^(\d+)\s+(.+?)\s+((?=[A-Z0-9-]*[A-Z])[A-Z0-9]+(?:-[A-Z0-9]+)?)\s+(\d+[A-Z]?)$/)
    if (m) {
      entries.push({
        qty: parseInt(m[1], 10),
        name: m[2].trim(),
        setCode: m[3].trim(),
        number: m[4].trim(),
        raw: line
      })
    }
    // Try fallback: "QTY NAME" with no set info (just add by name)
    else {
      const m2 = line.match(/^(\d+)\s+(.+)$/)
      if (m2) {
        entries.push({
          qty: parseInt(m2[1], 10),
          name: m2[2].trim(),
          setCode: null,
          number: null,
          raw: line
        })
      }
    }
  }
  return entries
}

const fold = name => String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// A printed code and collector number can be shared by multiple sets.
export function deckEntryKey(entry) {
  return JSON.stringify([entry.name.toLowerCase(), entry.setCode, entry.number])
}

export async function lookupCard(entry) {
  try {
    let setIds = null
    if (entry.setCode) {
      const code = entry.setCode.toLowerCase()
      const sets = await getSets()
      setIds = sets.filter(s => s.id.toLowerCase() === code || s.ptcgoCode?.toLowerCase() === code)
        .map(s => s.id)
      if (!setIds.length) return null
    }
    let result
    try {
      result = await searchEnglishCatalog(entry.name, {
        pageSize: 2, exactName: true, setIds, number: entry.number,
      })
    } catch {
      // Only on catalog failure. Never retry a mismatch using fewer fields.
      const name = entry.name.replace(/[^\p{L}\p{N} .'-]/gu, ' ')
      const q = [`name:"${name}"`]
      if (setIds) q.push('(' + setIds.map(s => `set.id:${s}`).join(' OR ') + ')')
      if (entry.number) q.push(`number:${entry.number}`)
      const response = await fetch('https://api.pokemontcg.io/v2/cards?pageSize=2&q=' + encodeURIComponent(q.join(' ')),
        { signal: AbortSignal.timeout(15000) })
      if (!response.ok) return null
      result = await response.json()
    }
    if (result.totalCount !== 1 || result.data?.length !== 1) return null
    const card = result.data[0]
    if (!card?.id || !fold(entry.name) || fold(card.name) !== fold(entry.name)) return null
    if (setIds && !setIds.includes(card.set?.id)) return null
    if (entry.number && normEnNumber(card.number) !== normEnNumber(entry.number)) return null
    return card
  } catch {
    return null
  }
}

// The display helper can return a stale price or listing median. Neither is
// a current market quote, and neither should become a collector's cost basis.
export function importQuote(card) {
  if (!card?._exactEnPrices) return null
  const variant = getMarketPrice(card)?.variant
  if (!variant) return null
  const price = getRefreshMarketPrice(card, variant)
  return { variant, price: Number.isFinite(price) && price >= 0 ? price : null }
}
