// A small exact-name lane for games whose live search can stall or miss
// printings. The shipped index carries names even before card DB preload.
// Never use a display name as evidence for attaching a price.
import { tokenMatch } from '../../utils/search.js'

// Static print identifiers from the Rarebox set catalogs. Only seeds
// search when a set-list provider is unavailable; never carries prices.
export const printedSets = {
  riftbound: {
    "VEN": "Vendetta",
    "UNL": "Unleashed",
    "SFD": "Spiritforged",
    "PR": "Riftbound Promotional Cards",
    "OPP": "Riftbound Organized Play Promotional Cards",
    "OGS": "Origins: Proving Grounds",
    "OGN": "Origins",
    "JDG": "Riftbound Judge Promotional Cards",
  },
  lorcana: {
    "RPH": "RPH",
    "14": "Hyperia City",
    "Q3": "Hunny Rescue – Illumineer's Quest",
    "PD1": "PD1",
    "Coconut": "Format Coconut",
    "P4": "Promo Set 4",
    "CC1": "Curator's Collection: Heroines Edition",
    "13": "Attack of the Vine!",
    "12": "Wilds Unknown",
    "11": "Winterspell",
    "DIS": "EPCOT Festival of the Arts",
    "C2": "Lorcana Challenge Year 3",
    "10": "Whispers in the Well",
    "9": "Fabled",
    "P3": "Promo Set 3",
    "8": "Reign of Jafar",
    "7": "Archazia's Island",
    "6": "Azurite Sea",
    "P2": "Promo Set 2",
    "D23": "D23 Collection",
    "5": "Shimmering Skies",
    "cp": "Challenge Promo",
    "4": "Ursula's Return",
    "3": "Into the Inklands",
    "2": "Rise of the Floodborn",
    "P1": "Promo Set 1",
    "1": "The First Chapter",
  },
}

const literal = value => String(value || '').normalize('NFKD').toLowerCase()
  .replace(/[\u0300-\u036f'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

export function lorcastQuote(card, finish = null) {
  for (const [field, priceVariant] of [['usd', 'normal'], ['usd_foil', 'foil']]) {
    if (finish && finish !== priceVariant) continue
    const raw = card?.prices?.[field]
    if (/^\d+(?:\.\d+)?$/.test(String(raw)) && Number.isFinite(Number(raw))) {
      return { price: Number(raw), priceVariant }
    }
  }
  return { price: null, priceVariant: null }
}

export function riftQuote(asset, id) {
  const prices = /^\d+$/.test(String(id)) && asset?.market?.[id]
  for (const priceVariant of ['normal', 'foil']) {
    const value = prices?.[priceVariant]
    if (Number.isFinite(value) && value >= 0) return {
      price: value, priceVariant, priceStamp: asset.stamp, priceSource: 'market',
    }
  }
  return { price: null, priceVariant: null }
}

export function printedKey(card) {
  const set = card.setId || card._raw?.set?.set_id || card._raw?.set?.code
  return [card.game, set, card.number, literal(card.name)].join(':')
}

// Old name-index snapshots have no provider id. Keep clearly non-canonical
// hits distinct by full printing name, never assign a price by number.
export function localPrintings(index, query, { providers, sets, number, limit }) {
  const key = literal(query)
  if (!sets.length && key.length < 3) return []
  const rows = []
  for (const [game, setId, num, name, id, tcgplayerId] of index) {
    if (game !== 'riftbound' && game !== 'lorcana') continue
    if (providers && !providers.has(game)) continue
    const set = sets.find(s => s.game === game && String(s.setId) === setId)
    if (sets.length && !set) continue
    if (number && String(num).replace(/^0+(?=\d)/, '') !== String(number).replace(/^0+(?=\d)/, '')) continue
    const setName = set?.name || printedSets[game][setId] || setId
    const normalized = literal(name)
    const fields = [normalized, literal(setName), literal(setId), game]
    if (key && !tokenMatch(key, ...fields)) continue
    const exact = !key || key.split(' ').every(t => fields.some(field => field.includes(t)))
    if (!exact && !sets.length && !providers) continue
    const card = { game, setId, set: setName, number: num, name, image: '', price: null,
      id: id || [game, setId, num, normalized].join(':'), rarity: '', rescued: true }
    if (game === 'riftbound' && id && /^\d+$/.test(String(tcgplayerId))) card.tcgplayerId = String(tcgplayerId)
    rows.push(card)
  }
  rows.sort((a, b) => Number(literal(b.name).startsWith(key)) - Number(literal(a.name).startsWith(key)))
  return rows.slice(0, limit)
}
