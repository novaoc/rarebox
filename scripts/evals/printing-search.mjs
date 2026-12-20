import assert from 'node:assert/strict'
import { exactYgoRaritySuffix, isMagicCollectorNumber, magicQuote, scopeCardQuery, splitPrintingCode, yugiohPrintings } from '../../src/services/tcg/printingSearch.js'
import { findMagicPrinting, findYgoSetPrintings, quoteYgoMarkets } from '../../src/services/tcg/providers.js'
import { resolveNickname } from '../../src/utils/nicknames.js'

const sets = new Map([['LOB', [{ game: 'yugioh' }]], ['OGN', [{ game: 'riftbound' }]], ['LTR', [{ game: 'mtg' }]]])
assert.equal(scopeCardQuery('Magic Cylinder').game, null)
assert.deepEqual(scopeCardQuery('Pokémon JP Sylveon ex #212'),
  {game:'pokemon', text:'JP Sylveon ex #212'})
assert.deepEqual(scopeCardQuery('Pokémon Catcher JP'),
  {game:null, text:'Pokémon Catcher JP'})
assert.equal(scopeCardQuery('MTG The One Ring').game, 'mtg')
assert.equal(scopeCardQuery('Yu-Gi-Oh! Blue-Eyes').text, 'Blue-Eyes')
assert.deepEqual(scopeCardQuery('the one ring LTR #246 foil mtg'), { game: 'mtg', text: 'the one ring LTR #246 foil' })
assert.deepEqual(scopeCardQuery('Dark Paladin BLMM EN008 Starlight Yu-Gi-Oh!'), {
  game: 'yugioh', text: 'Dark Paladin BLMM EN008 Starlight',
})
assert.deepEqual(scopeCardQuery('Magic Cylinder YGO'), { game: 'yugioh', text: 'Magic Cylinder' })
assert.equal(resolveNickname('bolt').game, 'mtg')
assert.equal(resolveNickname('BEWD').game, 'yugioh')
for (const query of ['Bubble Mew', 'BubbleMew', 'EN Bubble Mew', 'Bubble Mew PAF']) {
  assert.equal(resolveNickname(query)?.printingId, 'sv4pt5-232')
}
for (const query of ['Bubble Mew JP', 'Bubble Mew 151', 'Bubble Mew ex']) {
  assert.equal(resolveNickname(query), null)
}
assert.equal(splitPrintingCode(sets, 'OGN-303').number, '303')
assert.equal(splitPrintingCode(sets, 'ltr-246').number, '246')
assert.equal(splitPrintingCode(sets, 'ltr-0246★').number, '0246★')
assert.equal(isMagicCollectorNumber('MD1-007'), true)
assert.equal(isMagicCollectorNumber('../246'), false)
assert.equal(isMagicCollectorNumber('246?lang=ja'), false)
assert.equal(splitPrintingCode(sets, 'LOB-EN001').code, 'LOB-EN001')
assert.equal(splitPrintingCode(sets, 'LOB-001').code, 'LOB-001')
assert.equal(splitPrintingCode(sets, 'SV8-000'), null)
const expanded = new Map([...sets, ['BLMM', [{ game: 'yugioh' }]]])
assert.deepEqual(splitPrintingCode(expanded, 'BLMM', 'en008'), {
  sets: [{ game: 'yugioh' }], number: '008', code: 'BLMM-EN008', consumeNext: true,
})
assert.equal(splitPrintingCode(expanded, 'BLMM‑EN008').code, 'BLMM-EN008')
assert.equal(splitPrintingCode(expanded, 'BLMM', 'en') ?? null, null)
assert.equal(splitPrintingCode(expanded, 'OGN', 'en008') ?? null, null)
assert.equal(splitPrintingCode(expanded, 'LTR', '246') ?? null, null)
const magic = { id: 'one-ring-printing', set: 'ltr', collector_number: '246', lang: 'en', name: 'The One Ring',
  finishes: ['nonfoil', 'foil'], prices: { usd: '0.00', usd_foil: '125.23', usd_etched: '18.99' } }
assert.deepEqual(magicQuote(magic), { price: 0, priceVariant: 'normal' })
assert.deepEqual(magicQuote(magic, 'foil'), { price: 125.23, priceVariant: 'foil' })
assert.equal(magicQuote(magic, 'etched').price, null)
const ygo = { id: 89631139, name: 'Blue-Eyes White Dragon', card_prices: [{ tcgplayer_price: '0.01' }], card_sets: [
  { set_name: 'Other', set_code: 'CT13-EN008', set_rarity: 'Ultra Rare', set_price: '2' },
  { set_name: 'Legend', set_code: 'LOB-001', set_rarity: 'Ultra Rare', set_price: '3' },
  { set_name: 'Legend', set_code: 'LOB-EN001', set_rarity: 'Ultra Rare', set_price: '17' },
  { set_name: 'Legend', set_code: 'LOB-EN001', set_rarity: 'Rare', set_price: '14' },
] }
assert.equal(yugiohPrintings([ygo]).length, 4)
assert.equal(yugiohPrintings([ygo], 'Legend').length, 3)
assert.deepEqual(exactYgoRaritySuffix('M-Warrior #1 Super Short Print', [
  {name: 'M-Warrior #1', rarity: 'Short Print'}, {name: 'M-Warrior #1', rarity: 'Super Short Print'},
]), {name: 'M-Warrior #1', rarity: 'Super Short Print'})
assert.deepEqual(exactYgoRaritySuffix('Warrior Common', [
  {name:'Warrior Common', rarity:'Common'},
]), {name:'Warrior Common',rarity:null})
const savedFetch = globalThis.fetch
const stamp = new Date().toISOString()
globalThis.fetch = async path => {
  let data
  if (path === '/ygo-prices.json') data = {
    stamp, market: { 'legend|LOB-EN001|ultra-rare': 36, 'legend|LOB-EN001|rare': 0 },
    prices: { 'legend|LOB-001': 750 },
  }
  else if (path.endsWith('cardset=Legend')) data = { data: [ygo] }
  else if (path.includes('/cards/ltr/')) data = magic
  else throw new Error('Unexpected endpoint: ' + path)
  return { ok: true, json: async () => data }
}
try {
  const prints = await findYgoSetPrintings('Legend')
  assert.deepEqual(prints.map(p => [p.number, p.rarity, p.price]), [
    ['LOB-001', 'Ultra Rare', null], ['LOB-EN001', 'Ultra Rare', 36], ['LOB-EN001', 'Rare', 0],
  ])
  assert.equal(prints[1].priceStamp, stamp)
  const twoOwners = [prints[1], {...prints[1], id:'ygo-conflict', name:'A distinct card'}]
  assert.deepEqual((await quoteYgoMarkets(twoOwners)).map(row => [row.id,row.price,row.priceSource]), [
    [prints[1].id,null,null], ['ygo-conflict',null,null],
  ])
  assert.equal((await findMagicPrinting('LTR', '246', 'foil'))[0].price, 125.23)
  assert.equal((await findMagicPrinting('LTR', '246', 'normal'))[0].price, 0)
  assert.deepEqual(await findMagicPrinting('LTR', '246', 'etched'), [])
  assert.deepEqual(await findMagicPrinting('LTR', '247'), [])
} finally { globalThis.fetch = savedFetch }
console.log('PASS scoped nicknames, compound codes, exact Magic finishes and Yu-Gi-Oh printing markets')
