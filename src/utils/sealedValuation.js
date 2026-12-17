import { exactCurrentObservation, finiteMoney, observedAtSource } from './shelfValuation.js'

const stampPattern = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-3]):?[0-5]\d|[+-]14:?00)$/
const plain = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
const gamePrefixes = {
  pokemon: /^pokemon(?: tcg)?\b\s*/, mtg: /^(?:magic(?: the gathering)?|mtg)\b\s*/,
  yugioh: /^(?:yu gi oh|yugioh)\b\s*/, lorcana: /^(?:disney )?lorcana\b\s*/,
  'one-piece': /^one piece(?: card game)?\b\s*/, riftbound: /^riftbound\b\s*/,
}

export function sealedGuideTime(stamp, now = Date.now()) {
  const day = typeof stamp === 'string' ? stampPattern.exec(stamp)?.[1] : null
  if (!day) return null
  const x = Date.parse(stamp)
  const date = Date.parse(day + 'T00:00:00Z')
  return Number.isFinite(x) && x <= now && Number.isFinite(date) &&
    new Date(date).toISOString().slice(0, 10) === day ? x : null
}

export function sealedItemLanguage(item) {
  const values = [item?._lang, item?.cardData?._lang].filter(Boolean)
  if (values.some(value => typeof value !== 'string')) return null
  const allowed = values.map(s => ({ jp: 'ja', jpn: 'ja', ja: 'ja', en: 'en' })[s.toLowerCase()] || null)
  return allowed.includes(null) || new Set(allowed).size > 1 ? null : allowed[0] || 'en'
}

function packageKind(value) {
  const title = plain(value)
  if (/\b(?:case|carton)\b/.test(title)) return 'case'
  if (/\b(?:elite trainer box|etb)\b/.test(title)) return 'etb'
  if (/\bblister\b/.test(title)) return 'blister'
  if (/\b(?:booster|sleeved) pack\b/.test(title)) return 'pack'
  if (/\b(?:booster|vault) bundle\b/.test(title)) return 'bundle'
  if (/\b(?:booster box|booster display|display box)\b/.test(title)) return 'box'
  if (/\btin\b/.test(title)) return 'tin'
  if (/\b(?:starter|theme|structure|trial) deck\b/.test(title)) return 'deck'
  return ''
}

export function sealedPackageAgrees(name, candidate) {
  const expected = packageKind(name)
  const actual = packageKind(candidate)
  if (expected && actual && expected !== actual) return false
  const packSize = value => /\b(?:case|carton|pack|display) (?:of |x )(\d{1,4})(?: |$)/.exec(plain(value))?.[1]
    || /\b(\d{1,4}) (?:booster boxes|boxes|booster packs|packs|displays)(?: |$)/.exec(plain(value))?.[1]
  const want = packSize(name)
  const got = packSize(candidate)
  return !want || !got || Number(want) === Number(got)
}

function setLabel(value, game) {
  const result = plain(value)
  return result.replace(gamePrefixes[game] || /^$/, '')
    .replace(/^(?:sv|swsh|sm|xy|bw|me)\d*[a-z]?\s+/, '')
    .replace(/\b(?:japanese|japan|jp|ja|english|en)\b/g, '').replace(/ +/g, ' ').trim()
}

export function sealedGroupAgrees(game, wanted, candidate) {
  const expected = setLabel(wanted, game)
  const actual = setLabel(candidate, game)
  return !expected || !actual || expected === actual
}

function pinnedPriceChartingId(value) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || !['pricecharting.com', 'www.pricecharting.com'].includes(url.hostname)
      || url.username || url.password || url.port) return null
    return /^\/game\/([1-9]\d{0,19})\/?$/.exec(url.pathname)?.[1] || null
  } catch { return null }
}

// Name, set and package must agree for an unlinked result. A legacy numeric
// link must point to that same result, because the old picker could save a
// fuzzy case/box or wrong-set result.
export function matchSealedPriceCharting(item, products, { discover = false } = {}) {
  const game = item.game === 'magic' ? 'mtg' : item.game || 'pokemon'
  const pin = item.pcUrl ? pinnedPriceChartingId(item.pcUrl) : null
  if ((item.pcUrl && !pin) || (!pin && !discover) || !gamePrefixes[game]) return null
  const lang = sealedItemLanguage(item)
  const itemName = item.name || item.cardData?.name
  const wantedSet = setLabel(item.setName || item.cardData?.set?.name, game)
  if (!lang || !wantedSet || !itemName) return null
  const localName = n => {
    const label = setLabel(n, game)
    if (label.startsWith(wantedSet + ' ')) return label.slice(wantedSet.length + 1)
    if (label.endsWith(' ' + wantedSet)) return label.slice(0, -wantedSet.length - 1)
    return label
  }
  const wantedName = localName(itemName)
  if (!wantedName) return null
  const candidates = []
  for (const p of products || []) {
    const id = String(p.id || '')
    if (!/^[1-9]\d{0,19}$/.test(id) || (pin && pin !== id)) continue
    const consoleName = plain(p.consoleName)
    if (!gamePrefixes[game].test(consoleName) || setLabel(consoleName, game) !== wantedSet) continue
    const sourceLang = /\b(?:japanese|japan|jp|ja)\b/.test(consoleName + ' ' + plain(p.productName)) ? 'ja' : 'en'
    if (sourceLang !== lang || !sealedPackageAgrees(itemName, p.productName) || localName(p.productName) !== wantedName) continue
    const amount = typeof p.price1 === 'number' ? p.price1
      : /^\$?\s*(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(String(p.price1 || '').trim())
        ? Number(String(p.price1).replace(/[$,\s]/g, '')) : null
    if (finiteMoney(amount) == null) continue
    candidates.push({ price: amount, source: 'pricecharting', product_name: p.productName,
      product_url: 'https://www.pricecharting.com/game/' + id })
  }
  return candidates.length === 1 ? candidates[0] : null
}

const followsGuide = item => ['catalog', 'imported-market', 'pricecharting'].includes(item.sealedPriceMode)

export function sealedPriceUpdate(item, quote, { explicit = false, now = Date.now() } = {}) {
  const old = finiteMoney(item.currentValue)
  const price = finiteMoney(quote?.price)
  if (item?.type !== 'sealed' || price == null) return null
  if (!explicit && item.sealedPriceMode === 'manual') return null
  const trusted = exactCurrentObservation(item)
  // Old rows did not encode who supplied the saved number. Do not overwrite
  // a possible manual override until the user confirms the exact guide.
  if (!explicit && old != null && !trusted && !followsGuide(item) && old !== price) return null
  if (quote.source === 'pricecharting') {
    if (trusted || item.tcgplayerId) return null
    return { currentValue: price, sealedPriceMode: 'pricecharting', pcUrl: quote.product_url,
      lastPriceUpdate: null, marketObservation: null }
  }
  if (quote.source !== 'tcgplayer' || price <= 0 || sealedGuideTime(quote.priceStamp, now) == null) return null
  const sku = quote.sku
  if (!/^[1-9]\d{0,15}$/.test(String(sku)) || (item.tcgplayerId && String(item.tcgplayerId) !== String(sku))) return null
  const linked = { tcgplayerId: String(sku), _lang: quote.lang }
  const observation = observedAtSource({ ...item, ...linked }, price, quote.priceStamp)
  if (!observation || (trusted && (observation.x < trusted.x || (observation.x === trusted.x && trusted.y !== observation.y)))) return null
  return { ...linked, currentValue: price, sealedPriceMode: 'catalog',
    lastPriceUpdate: quote.priceStamp, marketObservation: observation,
    ...(quote.image && !item.imageUrl ? { imageUrl: quote.image } : {}) }
}

export function manualSealedValue(currentValue) {
  return { currentValue, sealedPriceMode: 'manual', lastPriceUpdate: null, marketObservation: null }
}

export function sealedPriceSource(item, now = Date.now()) {
  if (finiteMoney(item.currentValue) == null) return 'No guide price'
  if (item.sealedPriceMode === 'manual') return 'Manual estimate'
  const quote = exactCurrentObservation(item)
  if (quote) return (now - quote.x > 36 * 3600000 ? 'Last known ' : '') + 'TCGplayer guide (market or listed median)'
  if (item.sealedPriceMode === 'pricecharting') return 'PriceCharting guide (source date unavailable)'
  if (item.sealedPriceMode === 'imported-market') return 'Imported estimate (not verified against current guide)'
  return 'Saved estimate (source unverified)'
}
