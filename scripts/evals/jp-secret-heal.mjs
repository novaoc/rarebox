import { assert, ok, read, runEval } from './lib.mjs'
import { refreshUpdates } from '../../src/utils/refreshHeal.js'

// Root causes captured 2026-08-08 (Pikachu ex SV8 136/106 JP + Charmander
// svp-44): tcgdex's JP API stops at each set's official count (SV8-136 is
// a 404) even though its CDN serves the secret scan — but ONLY at 3-digit
// zero-padded paths (/SV8/006 → 200, /SV8/6 → 404). And refresh fetched
// full cards yet persisted only the price, so faceless items never healed.

await runEval('JP secret rares + faceless-item healing', async () => {
  // ── refreshUpdates: price + backfill, never overwrite ──
  const fetched = {
    name: 'Charmander', number: '44',
    images: { small: 'https://images.pokemontcg.io/svp/44.png', large: 'https://images.pokemontcg.io/svp/44_hires.png' },
    set: { id: 'svp', name: 'Scarlet & Violet Black Star Promos' },
  }
  const faceless = { cardData: { name: 'Charmander', number: '44' } }
  let u = refreshUpdates(faceless, fetched, 61.78)
  assert(u.currentMarketPrice === 61.78, 'valid price persists')
  assert(u.cardData.images.small === fetched.images.small, 'missing images backfill from the fetched card')
  assert(u.cardData.set.name === fetched.set.name, 'missing set backfills')
  ok('faceless item heals images + set alongside the price')

  const pictured = { cardData: { name: 'X', number: '9', images: { small: 'stored.png' }, set: { name: 'Stored Set' } } }
  u = refreshUpdates(pictured, fetched, 5)
  assert(u.cardData === undefined, 'fully-populated cardData produces no cardData write')
  assert(u.currentMarketPrice === 5, 'price still updates for pictured items')
  const partial = { cardData: { images: { small: 'stored.png' }, set: { name: 'Stored Set' } } }
  u = refreshUpdates(partial, fetched, 5)
  assert(u.cardData.images.small === 'stored.png' && u.cardData.set.name === 'Stored Set',
    'stored images/set are never overwritten while other gaps backfill')
  assert(u.cardData.name === 'Charmander', 'missing name backfills without touching media')
  ok('existing media never clobbered')

  u = refreshUpdates(faceless, fetched, null)
  assert(u.currentMarketPrice === undefined && u.cardData.images.small === fetched.images.small,
    'no price still heals images (tcgdex miss must not block healing)')
  u = refreshUpdates(faceless, fetched, 0)
  assert(u.currentMarketPrice === 0, '$0 is a valid refreshed price')
  assert(refreshUpdates(pictured, { images: null }, null) === null, 'nothing to persist → null')
  ok('price-less heal, $0 policy, and no-op all correct')

  // ── source invariants for the JP pipeline fixes ──
  const jpSearch = read('src/services/jpSearch.js')
  assert(/padStart\(3, '0'\)\/low\.webp|String\(localId\)\.padStart\(3, '0'\)\}\/low\.webp/.test(jpSearch),
    'jpSearch scan URLs must zero-pad to 3 digits (CDN 404s unpadded paths)')
  ok('jpSearch pads CDN scan paths')

  const api = read('src/services/pokemonApi.js')
  assert(api.includes("padStart(3, '0')") && api.includes('jpScanUrl'), 'pokemonApi scan URLs zero-pad via jpScanUrl')
  assert(api.includes('jpDetailFromIndex'), 'getJapaneseCardDetail must fall back to the jp-index on tcgdex 404 (secret rares)')
  assert(/prefix.*have\.has\(key\)/s.test(api) || api.includes('Append every index card the API left out'),
    'getJapaneseCardsBySet must append index-known secret rares beyond the official count')
  ok('secret rares synthesized from the jp-index for browse + detail')

  const modal = read('src/components/AddItemModal.vue')
  assert(modal.includes('const cardNorm = computed'), 'AddItemModal must normalize flat search card shapes')
  assert(modal.includes('num(props.card.price)'), 'flat top-level price must seed currentPrice')
  ok('AddItemModal tolerates flat JP search shapes')

  // ── JP ball-pattern variants + EN full-art tails (2026-08-08) ──
  // TCGplayer parenthesized product names cover TWO different things:
  // same-number variants (Umbreon (Master Ball Pattern) 092/187) and
  // uniquely-numbered cards (Unown V (Full Art) 177/195). Skipping all of
  // them made JP ball patterns untrackable AND left every EN full-art/
  // secret tail unpriced.
  assert(api.includes('getJpVariantMap') && api.includes('jpTcgPrices'),
    'JP cards must merge variant prices into tcgplayer.prices')
  assert(api.includes("masterball: 'Master Ball'") && api.includes("pokeball: 'Poké Ball'"),
    'variant slugs must have human labels')
  const jpAsset = JSON.parse(read('public/jp-prices.json'))
  const umbreonMB = jpAsset.variants?.['sv8a-92']?.masterball
  const flareonMB = jpAsset.variants?.['sv8a-21']?.masterball
  assert(typeof umbreonMB === 'number' && umbreonMB > 0, `Umbreon SV8a 092 Master Ball priced (got ${umbreonMB})`)
  assert(typeof flareonMB === 'number' && flareonMB > 0, `Flareon SV8a 021 Master Ball priced (got ${flareonMB})`)
  ok(`JP ball patterns priced: Umbreon MB $${umbreonMB}, Flareon MB $${flareonMB}`)

  const enAsset = JSON.parse(read('public/en-prices.json'))
  assert(typeof enAsset.prices['swsh12-177'] === 'number',
    'Unown V (Alternate Full Art) swsh12-177 must be priced — full-art tails no longer skipped')
  ok(`EN full-art tail priced: swsh12-177 $${enAsset.prices['swsh12-177']}`)
})

await runEval('JP products: exact dated guide, zero sentinel and refresh', async () => {
  const { getJapaneseCatalogCard, getMarketPrice, getRefreshMarketPrice } = await import('../../src/services/pokemonApi.js')
  const { searchJapanese } = await import('../../src/services/jpSearch.js')
  const { buildRecordedChartSeries, resolveHistoryKey } = await import('../../src/services/priceHistory.js')
  const stamp = '2026-12-16T20:06:25Z'
  const now = Date.parse('2026-12-16T23:00:00Z')
  const fetchBefore = globalThis.fetch
  globalThis.fetch = async url => {
    if (url === '/jp-index.json') return Response.json({ stamp, cards: [
      ['S6a', '048', 'Umbreon VMAX', 7.74, 570511],
      ['S6a', '095', 'Umbreon VMAX', 0, 570557],
      ['SV2a', '025', 'Pikachu', .20, 566370],
      ['SV2a', '199', 'Test variant only', 0, 3],
      ['SV2a', '200', 'Test exact zero', 0, 4],
    ] })
    if (url === '/jp-prices.json') return Response.json({
      stamp, prices: { 's6a-48': 7.74, 'sv2a-25': .20, 'sv2a-199': 8, 'sv2a-200': 0 },
      variants: { 'sv2a-25': { pokeball: 2.61, masterball: 243.89 }, 'sv2a-199': { masterball: 8 } }
    })
    throw new Error('Unexpected provider for local Japanese catalog details: ' + url)
  }
  try {
    const [unpriced] = await searchJapanese('Umbreon VMAX', { setIds: ['S6a'], number: '095' })
    assert(unpriced.price === null && unpriced._lang === 'ja' && unpriced.tcgplayerId === '570557', 'JP legacy unpriced zero sentinel is not USD $0')
    const [normal] = await searchJapanese('Umbreon VMAX', { setIds: ['S6a'], number: '048' })
    assert(normal.price === 7.74 && normal.priceStamp === stamp, 'Verified JP guide price and stamp')
    const detail = await getJapaneseCatalogCard(unpriced.id)
    assert(getMarketPrice(detail, 'normal') === null && getRefreshMarketPrice(detail, '', now) === null,
      'No guide for #095 is not an archive-derived or neighboring price')
    assert(resolveHistoryKey({ game: 'pokemon', cardId: unpriced.id, lang: unpriced._lang }).game === 'pokemon-ja', 'Archive routes to Japan')
    const archive = buildRecordedChartSeries({ variants: { holofoil: [{ date: '2025-09-04', price: 1500 }] } })
    assert(archive.series[0]?.y === 1500 && archive.series[0]?.x === Date.parse('2025-09-04'), 'Keep the dated archive separate')
    const pika = await getJapaneseCatalogCard('SV2a-025')
    assert(getRefreshMarketPrice(pika, 'normal', now) === .20 &&
      getRefreshMarketPrice(pika, 'pokeball', now) === 2.61 && getRefreshMarketPrice(pika, 'masterball', now) === 243.89, 'Same-number finishes stay distinct')
    const withoutMb = { ...pika, tcgplayer: { prices: { normal: { market: .20 } } } }
    assert(getMarketPrice(withoutMb, 'masterball') === null && getRefreshMarketPrice(withoutMb, 'masterball', now) === null, 'Never replace a missing Master Ball with base')
    assert(getRefreshMarketPrice(pika, 'masterball', now + 2 * 86400000) === null, 'Old snapshots are not fresh quotes')
    const variantOnly = await getJapaneseCatalogCard('SV2a-199')
    assert(getMarketPrice(variantOnly, 'normal') === null && getMarketPrice(variantOnly, 'masterball') === 8,
      'A legacy variant promoted to base is not a base quote')
    const zero = await getJapaneseCatalogCard('SV2a-200')
    assert(getRefreshMarketPrice(zero, 'normal', now) === 0, 'An explicit zero in the dedicated price asset is valid')
    assert(/JP cards — tcgdex[\s\S]*?getCard\(item\.cardId, 'ja'\)/.test(read('src/views/PortfolioView.vue')), 'Legacy nested JP markers do not route to English on shelf refresh')
    ok('JP arc-only Umbreon, Pikachu exact finish refresh, dedicated quote stamp, missing and real zero pass')
  } finally { globalThis.fetch = fetchBefore }
})
