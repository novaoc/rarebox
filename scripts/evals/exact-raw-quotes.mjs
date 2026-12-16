// Offline printing-level regression fixtures. Numbers here are not live quotes.
import assert from 'node:assert/strict'
import { read } from './lib.mjs'
import { createRawCardRefresh } from '../../src/services/rawCardQuotes.js'

const stamp = new Date(Date.now() - 60000).toISOString()
const fixture = (game, cardId, number, name, set, extra) => ({
  type: 'card', game, cardId,
  currentMarketPrice: 42, lastPriceUpdate: '2025-11-30T12:34:56Z',
  cardData: { name, number, set, ...extra },
})
const op = fixture('one-piece', 'OP13-118#super-alternate-art', 'OP13-118', 'Monkey.D.Luffy (Super Alternate Art)', { id: 'OP-13' })
const ygo = fixture('yugioh', '89631139', 'LOB-001', 'Blue-Eyes White Dragon', { name: 'Legend of Blue Eyes White Dragon' }, { rarity: 'Ultra Rare' })
const rift = fixture('riftbound', '69bc5bd7d308c64675ca8801', '303', 'Ahri - Nine-Tailed Fox (Signature)', { name: 'Origins' })
const mtg = fixture('mtg', '44ca5e17-827c-482a-8cd7-2a7be30ec3db', '201', 'Lightning Bolt', { id: '2xm' })
const lor = fixture('lorcana', 'crd_e74ef94562b9440e8dd95ada098728d6', '115', 'Mickey Mouse', { id: '1' })
const opMarket = { 'OP13-118|': 6.11, 'OP13-118|super-alternate-art': 2280.05, 'OP13-118|sp': 0 }
const routes = {
  '/op-prices.json': { stamp, market: opMarket, prices: { 'OP13-118|red-super-alternate-art': 9000 } },
  '/ygo-prices.json': { stamp, market: { 'legend-of-blue-eyes-white-dragon|LOB-001|ultra-rare': 150 }, prices: { 'legend-of-blue-eyes-white-dragon|LOB-001': 0.15 } },
  '/riftbound-prices.json': { stamp, market: { 653101: { foil: 201.12 }, 653102: { foil: 4330.77 } } },
  '/catalog/riftbound/sets.json': [{ id: 'OGN', name: 'Origins' }],
  '/raw/riftcodex/cards-OGN.json': [
    { id: '69bc5bd7d308c64675ca8800', collector_number: 303, name: 'Ahri (Overnumbered)', set: { set_id: 'OGN' }, tcgplayer_id: '653101' },
    { id: rift.cardId, collector_number: 303, name: rift.cardData.name, set: { set_id: 'OGN' }, tcgplayer_id: '653102' },
  ],
  ['https://api.scryfall.com/cards/' + mtg.cardId]: { id: mtg.cardId, lang: 'en', collector_number: '201', set: '2xm', finishes: ['nonfoil', 'foil'], prices: { usd: '0.00', usd_foil: '32.00' } },
  ['https://api.lorcast.com/v0/cards/' + lor.cardId]: { id: lor.cardId, lang: 'en', collector_number: '115', set: { code: '1' }, prices: { usd: '10.52', usd_foil: '77.23' } },
}
const requests = []
const realFetch = globalThis.fetch
globalThis.fetch = async url => {
  requests.push(url)
  const data = routes[url.replace('https://raw.githubusercontent.com/novaoc/rarebox-data/main', '')]
  if (!data) throw new Error('offline')
  return { ok: true, json: async () => data }
}

try {
  const refresh = createRawCardRefresh()
  const changed = (item, patch) => ({ ...item, cardData: { ...item.cardData, ...patch } })
  const expect = async (item, price) => {
    const before = structuredClone(item)
    const result = await refresh(item)
    assert.deepEqual(item, before)
    if (price == null) return assert.equal(result, null)
    assert.equal(result.currentMarketPrice, price)
    if (!['mtg', 'magic', 'lorcana'].includes(item.game)) assert.equal(result.lastPriceUpdate, stamp)
  }
  await Promise.all([expect(op, 2280.05), expect(changed({ ...op, cardId: 'OP13-118#118' }, { name: 'Monkey.D.Luffy (118)' }), 6.11)])
  await expect(changed({ ...op, cardId: 'OP13-118#spr' }, { name: 'Monkey.D.Luffy (SP)' }), 0)
  await expect(changed({ ...op, cardId: 'OP13-118#red-super-alternate-art' }, { name: 'Monkey.D.Luffy (Red Super Alternate Art)' }), null)
  await expect({ ...op, cardId: 'OP13-118' }, null)
  await expect({ ...op, _lang: 'ja' }, null)
  await expect(changed(op, { _lang: 'ja' }), null)
  await expect(changed(op, { number: 'OP05-119' }), null)
  await expect({ ...op, lastPriceUpdate: new Date().toISOString() }, null)
  await expect({ ...op, type: 'graded' }, null)
  await expect({ ...op, type: 'sealed' }, null)
  assert.equal(requests.filter(u => u === '/op-prices.json').length, 1)

  await expect(ygo, 150)
  await expect(changed(ygo, { rarity: '' }), null)
  await expect(changed(ygo, { rarity: 'Secret Rare' }), null)
  await expect(changed(ygo, { set: { name: 'Starter Deck: Kaiba' } }), null)
  await expect({ ...ygo, cardId: null }, null)
  await expect(rift, 4330.77)
  await expect({ ...rift, cardId: '69bc5bd7d308c64675ca8800' }, null)
  await expect({ ...rift, priceVariant: 'normal' }, null)
  await expect(changed(rift, { number: '001' }), null)
  await expect(mtg, null)
  await expect({ ...mtg, game: 'magic', priceVariant: 'normal' }, 0)
  await expect({ ...mtg, priceVariant: 'foil' }, 32)
  await expect({ ...mtg, priceVariant: 'etched' }, null)
  await expect({ ...lor, priceVariant: 'normal' }, 10.52)
  await expect({ ...lor, priceVariant: 'foil' }, 77.23)
  await expect(changed({ ...lor, priceVariant: 'foil' }, { set: { id: '2' } }), null)
  await expect({ ...lor, cardId: 'Mickey Mouse' }, null)
  assert.ok(!requests.some(u => u.includes('search') || u.includes('pricecharting')))
  assert.equal(requests.filter(u => u.includes('scryfall.com')).length, 1)

  for (const bad of [null, { stamp, prices: opMarket }, { stamp, market: { 'OP13-118|super-alternate-art': -1 } },
    ...[null, 'not a date', new Date(Date.now() - 37 * 3600000).toISOString(), new Date(Date.now() + 60000).toISOString()]
      .map(stamp => ({ stamp, market: opMarket }))]) {
    routes['/op-prices.json'] = bad
    assert.equal(await createRawCardRefresh()(op), null)
  }
  for (const view of ['DashboardView', 'PortfolioView']) {
    assert.match(read('src/views/' + view + '.vue'), /await rawCardRefresh\(item\)/)
  }
  console.log('✓ Five games: exact printings, shared requests, zero USD and no stale/legacy/name fallbacks')
} finally {
  globalThis.fetch = realFetch
}
