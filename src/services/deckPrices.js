import { getCachedCardById, getGameCards } from './tcg/cardCache.js'
import { attachExactEnPrices, getEnPriceAsset } from './tcg/enPrices.js'
import { deckPokemonCard } from './deckPokemon.js'
import { englishCardById } from './englishPokemonCatalog.js'
import { extraCardById, isExtraCardId } from './enExtras.js'
import { getJapaneseCatalogCard, getRefreshMarketPrice } from './pokemonApi.js'
import { findYgoPasscode, getProvider, quoteOpMarkets, quoteYgoMarkets } from './tcg/providers.js'
import { resolveCard } from './tcg/multiSearch.js'
import { magicQuote } from './tcg/printingSearch.js'
import { lorcastQuote } from './tcg/printedCatalog.js'

const lower = value => String(value ?? '').trim().toLowerCase()
const title = value => lower(value).replace(/ \(jp\)$/, '').replace(/[’‘]/g, "'")
const fresh = (stamp, hours = 36) => {
  const age = Date.now() - (typeof stamp === 'number' ? stamp : Date.parse(stamp))
  return age >= 0 && age < hours * 3600000
}

// A shared row is a claim about a printing, never authority to price one.
// In particular the YGO passcode alone covers many different products.
export function matchesPrinting(card, hit) {
  if (!hit || card.identityStatus === 'source-only' || card.cardId !== hit.id ||
      (hit.game && hit.game !== card.game) || (card._lang || 'en') !== (hit._lang || 'en') ||
      title(card.name) !== title(hit.name)) return false
  if (card.number && lower(card.number) !== lower(hit.number)) return false
  if (card.setCode && lower(card.setCode) !== lower(hit.setId ?? hit.set?.id ?? hit.set)) return false
  if (card.tcgplayerId && String(hit.tcgplayerId) !== card.tcgplayerId) return false
  if (card.game === 'yugioh') {
    return !!(card.number && card.rarity && card.setName) &&
      lower(card.setName) === lower(hit.set) && lower(card.rarity) === lower(hit.rarity)
  }
  return true
}

async function pokemon(card, cached) {
  let hit
  if (card._lang === 'ja') hit = await getJapaneseCatalogCard(card.cardId)
  else if (isExtraCardId(card.cardId)) {
    hit = await extraCardById(card.cardId, card.tcgplayerId)
    if (!matchesPrinting(card, hit)) return null
    const priced = card.tcgplayerId && fresh(hit._priceStamp) && (!card.priceVariant || card.priceVariant === 'normal')
    return { image: hit.images.small, price: priced ? hit.tcgplayer?.prices?.normal?.market : null }
  } else if (cached) {
    const set = { id: card.cardId.slice(0, card.cardId.lastIndexOf('-')) }
    hit = attachExactEnPrices({ ...cached, set }, await getEnPriceAsset())
  } else {
    if (!/^[a-z0-9-]{1,40}-[\w★-]{1,32}$/i.test(card.cardId)) return null
    hit = await englishCardById(card.cardId)
  }
  if (!matchesPrinting(card, hit)) return null
  const price = hit._exactEnPrices || hit._exactJpPrices
    ? getRefreshMarketPrice(hit, card.priceVariant || null) : null
  return { price, image: hit.image || hit.images?.small }
}

async function lookup(game, card, once, shared) {
  const { cardId: id, priceVariant: finish } = card
  if (card.identityStatus === 'source-only' || card.game !== game || !id) return null
  let hit = getCachedCardById(game, id)
  if (game === 'pokemon') {
    if (shared && !hit && card._lang === 'en' && !isExtraCardId(id)) {
      hit = await deckPokemonCard(id).catch(() => null)
    }
    return pokemon(card, hit)
  }
  if (game === 'mtg' || game === 'lorcana') {
    if (matchesPrinting(card, hit) && fresh(hit.cachedAt, 24) && (!finish || hit.priceVariant === finish)) return hit
    const valid = game === 'mtg' ? /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i : /^crd_[a-f\d]{32}$/i
    if (!valid.test(id) || !navigator.onLine) return null
    hit = await once(id, () => resolveCard(id, game))
    if (!hit?._raw) return null
    const raw = hit._raw
    const verified = { ...hit, setId: hit.setId || raw.set?.code, _lang: raw.lang,
      tcgplayerId: hit.tcgplayerId ?? raw.tcgplayer_id }
    if (!matchesPrinting(card, verified)) return null
    const quote = game === 'mtg' ? magicQuote(raw, finish) : lorcastQuote(raw, finish)
    return { image: hit.image, price: quote.price }
  }
  if (game === 'yugioh') {
    const passcode = String(id).replace(/^ygo-/, '')
    const printed = row => ({ ...row, id })
    const first = getCachedCardById(game, passcode)
    if (first && matchesPrinting(card, printed(first))) {
      hit = (await quoteYgoMarkets([first]))[0]
    } else {
      const rows = await once(passcode, () => findYgoPasscode(passcode))
      const exact = rows.filter(row => matchesPrinting(card, printed(row)))
      hit = exact.length === 1 ? exact[0] : null
    }
  } else if (game === 'one-piece') {
    if (card._lang === 'ja' && /^[a-z0-9_-]{1,32}$/i.test(card.setCode)) {
      const rows = await once(card.setCode, () => getProvider(game).getSetCards(card.setCode, { lang: 'ja' }))
      hit = rows.find(row => matchesPrinting(card, { ...row, setId: card.setCode }))
    } else {
      // One Piece reprints can share the number and variant across sets.
      // Reuse the game cache once per pass, never trust an arbitrary last hit.
      const rows = await once('en:releases', () => getGameCards(game))
      const releases = rows.filter(row => row.id === id)
      hit = releases.find(row => matchesPrinting(card, row))
      if (!hit) return null
      if (releases.length !== 1) return { image: hit.image, price: null }
      hit = (await quoteOpMarkets([hit]))[0]
    }
  } else if (game === 'riftbound') {
    if (!hit && /^[a-z0-9_-]{1,24}$/i.test(card.setCode)) {
      const rows = await once(card.setCode, () => getProvider(game).getSetCards(card.setCode))
      hit = rows.find(row => matchesPrinting(card, { ...row, setId: card.setCode }))
    } else if (!matchesPrinting(card, hit)) return null
  } else return null
  if (!hit) return null
  // Never trust preloader inventory fallbacks, fuzzy guides or expired snapshots.
  const priced = hit.priceSource === 'market' && fresh(hit.priceStamp) && (!finish || finish === hit.priceVariant)
  return { price: priced ? hit.price : null, image: hit.image }
}

// Bound detail reads, including repeated printings and missing matches. The
// caller can stop a pass when a draft is superseded or a route changes.
export async function priceDeck(game, cards, apply, shared = false) {
  const pending = new Map()
  let nextRequest = 0
  function once(key, load) {
    if (!pending.has(key)) pending.set(key, (async () => {
      if (game === 'mtg' || game === 'yugioh') {
        const start = Math.max(nextRequest, Date.now())
        nextRequest = start + 120
        if (start > Date.now()) await new Promise(resolve => setTimeout(resolve, start - Date.now()))
      }
      return load()
    })())
    return pending.get(key)
  }
  const queue = [...cards].values()
  async function worker() {
    for (const card of queue) {
      const result = await lookup(game, card, once, shared).catch(() => null)
      if (apply(card, result) === false) break
    }
  }
  await Promise.all([worker(), worker(), worker()])
}
