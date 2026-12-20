import { assert, ok, runEval } from './lib.mjs'
import { createMultiSearch } from '../../src/services/tcg/multiSearch.js'

const liveCard = { id: 'live-1', name: 'Fresh New Card', number: '001', set: 'New Set', image: '', price: 4.2, rarity: 'Rare', game: 'pokemon' }
const cachedPriced = { id: 'cache-priced', name: 'Cached Priced Card', number: '002', set: 'Cached Set', image: '', price: 1.5, rarity: 'Common', game: 'pokemon' }
const cachedUnpriced = { id: 'cache-unpriced', name: 'Cached Unpriced Card', number: '003', set: 'Cached Set', image: '', price: null, rarity: 'Common', game: 'pokemon' }

function makeSearch({ cachedCards = [], liveImpl, online = true }) {
  let liveCalls = 0
  const search = createMultiSearch({
    providerFns: {
      pokemon: async (q, page, pageSize) => {
        liveCalls++
        return liveImpl ? liveImpl(q, page, pageSize) : { cards: [liveCard], total: 1, serverPaged: true }
      },
    },
    isGameCachedFn: game => game === 'pokemon',
    searchCacheFn: () => ({ cards: cachedCards, totalCount: cachedCards.length }),
    getOnline: () => online,
  })
  return { search, liveCalls: () => liveCalls }
}

await runEval('search fallback behavior', async () => {
  {
    const { search, liveCalls } = makeSearch({ cachedCards: [] })
    const result = await search('fresh', { providers: ['pokemon'] })
    assert(liveCalls() === 1, 'Cached miss should fall through to live provider')
    assert(result.cards.some(c => c.id === 'live-1'), 'Live result should be returned after cached miss')
  }

  {
    const { search, liveCalls } = makeSearch({ cachedCards: [cachedPriced] })
    const result = await search('cached', { providers: ['pokemon'] })
    assert(liveCalls() === 0, 'Priced cache hit should not call live provider')
    assert(result.cards[0].id === 'cache-priced', 'Priced cache hit should be returned immediately')
  }

  {
    const { search, liveCalls } = makeSearch({ cachedCards: [cachedUnpriced], online: false })
    const result = await search('cached', { providers: ['pokemon'] })
    assert(liveCalls() === 0, 'Offline local hit should not call live provider')
    assert(result.cards[0].id === 'cache-unpriced', 'Offline local hit should beat an empty result')
  }

  {
    const { search, liveCalls } = makeSearch({
      cachedCards: [cachedUnpriced],
      liveImpl: async () => { throw new Error('live_down') },
    })
    const result = await search('cached', { providers: ['pokemon'] })
    assert(liveCalls() === 1, 'Unpriced online cache hit should try live provider for prices')
    assert(result.cards[0].id === 'cache-unpriced', 'Live failure should fall back to local cache hit')
  }

  ok('cached misses fall through, priced hits short-circuit, and offline/live-fail paths keep local results')
})

await runEval('One Piece search and resolve: match the exact available market only', async () => {
  const fetchBefore = globalThis.fetch
  const rows = ['(118)', '(Super Alternate Art)', '(Red Super Alternate Art)', '(SPR)', '(Parallel)']
    .map(label => ({ set_id: 'OP-13', card_set_id: 'OP13-118',
      card_name: 'Monkey.D.Luffy ' + label, market_price: 998, inventory_price: 997 }))
  const stamp = new Date(Date.now() - 60_000).toISOString()
  const market = { 'OP13-118|': 6.11, 'OP13-118|super-alternate-art': 2280.05,
    'OP13-118|sp': 0, 'OP13-118|parallel': 38.35 }
  const prices = { ...market, 'OP13-118|red-super-alternate-art': 4500 }
  try {
    globalThis.fetch = async url => {
      if (url === '/op-prices.json') return { ok: true, json: async () => ({ stamp, market, prices }) }
      if (url === 'https://optcgapi.com/api/allSetCards/') return { ok: true, json: async () => rows }
      throw new Error('Unexpected URL: ' + url)
    }
    const { resolveCard, multiSearch } = await import('../../src/services/tcg/multiSearch.js')
    const resolve = suffix => resolveCard('OP13-118#' + suffix, 'one-piece')
    assert(await resolve('missing') === null, 'absent printing must not resolve to the first card')
    assert((await resolve('118'))?.price === 6.11, 'collector number is not a different printing')
    assert((await resolve('spr'))?.price === 0, 'SPR alias and real zero must survive')
    assert((await resolve('red-super-alternate-art'))?.price === null, 'no inventory or guide price')
    const manga = await resolve('super-alternate-art')
    assert(manga?.price === 2280.05 && manga.priceStamp === stamp && manga.setId === 'OP-13', 'exact manga quote')
    const live = await multiSearch('Luffy', { providers: ['one-piece'] })
    assert(live.cards.find(c => c.id === manga.id)?.price === 2280.05, 'live search matches resolver')
    const cache = createMultiSearch({
      isGameCachedFn: () => true,
      searchCacheFn: () => ({ cards: [{ ...manga, price: 998 }], totalCount: 1 }),
    })
    const cached = await cache('Luffy', { providers: ['one-piece'] })
    assert(cached.cards[0].price === 2280.05, 'do not trust a pre-upgrade cached inventory value')
    rows.push({ ...rows[1], set_id: 'PRB-02' })
    assert(await resolve('super-alternate-art') === null, 'ambiguous printing cannot be resolved by id alone')
    ok('cache, live results, aliases, missing prices and duplicate card IDs')
  } finally {
    globalThis.fetch = fetchBefore
  }
})


await runEval('Yu-Gi-Oh resolve keeps a real zero TCGplayer quote', async () => {
  const fetchBefore = globalThis.fetch
  try {
    globalThis.fetch = async url => {
      assert(url === 'https://db.ygoprodeck.com/api/v7/cardinfo.php?id=89631139', 'exact card API lookup')
      return { ok: true, json: async () => ({ data: [{
        id: 89631139, name: 'Blue-Eyes White Dragon',
        card_sets: [{ set_code: 'LOB-001', set_name: 'Legend of Blue Eyes White Dragon', set_rarity: 'Ultra Rare' }],
        card_prices: [{ tcgplayer_price: '0.00', cardmarket_price: '9.99' }],
        card_images: [{ image_url_small: '' }],
      }] }) }
    }
    const { resolveCard } = await import('../../src/services/tcg/multiSearch.js')
    assert((await resolveCard('ygo-89631139', 'yugioh'))?.price === 0, 'real zero survives')
    ok('zero USD is not replaced by a Cardmarket fallback')
  } finally {
    globalThis.fetch = fetchBefore
  }
})
