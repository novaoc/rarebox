import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { findNamedOpPrintings, opIntent, searchOpPrintings } from '../../src/services/tcg/onePieceSearch.js'

const previous = globalThis.fetch
const stamp = new Date(Date.now() - 1000).toISOString()
const market = { 'OP05-119|': 20.55, 'OP13-118|': 6.11, 'OP13-118|super-alternate-art': 2280.05,
  'OP03-081|dash-pack': 1.07, 'OP03-081|': 0.10, 'OP09-093|gold': 1804.99,
  'OP09-093|silver': 1135.62, 'OP02-013|alternate-art': 54.56 }
globalThis.fetch = async url => {
  if (url === '/op-prices.json') return Response.json({ stamp, market, prices: market })
  if (['/op-jp-index.json', '/name-index.json'].includes(url))
    return new Response(await readFile(new URL('../../public' + url, import.meta.url)))
  throw new Error('External provider unavailable')
}
try {
  for (const text of ['OP05', 'Luffy', 'Magic Luffy', 'One Piece OP-05 booster box', 'dragon', 'YGO OP05 119'])
    assert.equal(opIntent(text), null, text)
  const bare = await findNamedOpPrintings('Luffy', 150)
  assert.ok(bare.some(c => c.id === 'OP05-119'))
  assert.ok(bare.every(c => /\bLuffy\b/i.test(c.name)))
  assert.deepEqual(await findNamedOpPrintings('Fluffy Berry'), [])
  const search = text => searchOpPrintings(opIntent(text))
  const en = await search('One Piece Monkey D Luffy OP-05 119')
  assert.equal(en[0].id, 'OP05-119')
  assert.equal(en[0].price, 20.55)
  assert.ok(en.every(c => c.number === 'OP05-119' && c.setId === 'OP-05'))
  assert.equal(opIntent('P-014'), null, 'promo parser does not steal shared identifiers from other games')
  assert.equal(opIntent('One Piece P-014 booster box', true), null)
  const promo = await search('One Piece EN P-014')
  assert.deepEqual(new Set(promo.map(c => c.id)), new Set(['P-014#full-art', 'P-014#jolly-roger-foil', 'P-014#reprint']))
  const japanesePromo = await search('One Piece JP サボ P-044')
  assert.deepEqual(new Set(japanesePromo.map(c => c.id)), new Set(['jp:P-044_p1', 'jp:P-044_r1']))
  assert.ok(japanesePromo.every(c => c._lang === 'ja' && c.price === null))
  assert.deepEqual(await search('One Piece EN JP OP05-119'), [])
  const topper = await search('One Piece EN Perona (Box Topper) OP01-077')
  assert.deepEqual(topper.map(c => c.id), ['OP01-077#box-topper'])
  const manga = await search('luffy op13 manga')
  assert.equal(manga.find(c => c.id === 'OP13-118#super-alternate-art')?.price, 2280.05)
  assert.ok(manga.every(c => /Super Alternate Art/.test(c.name)))
  assert.equal((await search('OP13-118 red manga'))[0].price, null)
  assert.deepEqual(await search('Luffy OP-13 999'), [])
  const manga5 = await search('Luffy OP05 manga')
  assert.equal(manga5.length, 1)
  assert.equal(manga5[0].id, 'OP05-119#manga')
  assert.equal(manga5[0].price, null)
  const jp = await search('Luffy JP OP-05 119')
  assert.ok(jp.some(c => c.id === 'jp:OP05-119_p1' && c.printingLabel === 'Parallel 1'))
  assert.ok(jp.every(c => c._lang === 'ja' && c.price === null && c.setId === 'OP-05'))
  const ids = cards => cards.map(c => c.id)
  const redundant = [
    'Japanese One Piece OP-13 OP13-075',
    'Japanese One Piece OP13-075 OP-13',
    'Japanese One Piece いっちょやるか生きててこその“殺し合い”!!! OP-13 OP13-075',
  ]
  for (const query of redundant) assert.deepEqual(ids(await search(query)), ['jp:OP13-075'], query)
  assert.deepEqual(ids(await search('Japanese One Piece OP-15 OP15-088')), ['jp:OP15-088'])
  assert.deepEqual(ids(await search('Japanese One Piece OP-09 OP05-119')), ['jp:OP05-119_p5'])
  assert.deepEqual(new Set(ids(await search('Japanese One Piece PRB-01 OP05-119'))),
    new Set(['jp:OP05-119_p3', 'jp:OP05-119_r1', 'jp:OP05-119_r2']))
  for (const query of ['JP One Piece PRB-02 OP05-119', 'JP One Piece OP-15 OP13-075',
    'JP One Piece OP-13 OP-15 OP13-075', 'JP One Piece OP13-075 OP13-076'])
    assert.deepEqual(await search(query), [], query)
  const [dash] = await search('One Piece EN Kalifa (Dash Pack) OP-04 OP03-081')
  assert.equal(dash.id, 'OP03-081#dash-pack')
  assert.equal(dash.setId, 'OP-04')
  assert.equal(dash.price, 1.07)
  assert.deepEqual(await search('One Piece EN Kalifa (Dash Pack) OP-03 OP03-081'), [])
  assert.deepEqual(await search('One Piece EN Fake Kalifa (Dash Pack) OP03-081'), [])
  assert.equal(opIntent('One Piece EN Kalifa Dash Pack OP03-081'), null)
  assert.equal(opIntent('One Piece EN Kalifa (Dash Pack) OP03-081 booster box'), null)
  for (const [metal, value] of [['Gold', 1804.99], ['Silver', 1135.62]]) {
    const rows = await search('One Piece EN Marshall.D.Teach (SP) (' + metal + ') OP09-093')
    assert.deepEqual(ids(rows), ['OP09-093#' + metal.toLowerCase()])
    assert.equal(rows[0].price, value)
    assert.equal(rows[0].setId, 'OP-12')
  }
  assert.deepEqual(ids(await search('One Piece EN Gol.D.Roger - OP09-118 (SP) (Wanted Poster) OP09-118')),
    ['OP09-118#wanted-poster'])
  for (const query of [
    'One Piece EN Shanks (Parallel) (Manga) (Alternate Art) OP01-120',
    'One Piece EN Trafalgar Law (Alternate Art) (069) OP05-069',
    'One Piece EN Portgas.D.Ace (Parallel) (Manga) (Alternate Art) OP02-013',
  ]) assert.deepEqual(await search(query), [], query)
  const native = await search('JP ルフィ OP05')
  assert.ok(native.length && native.every(c => c.name.endsWith('・ルフィ')))
  assert.deepEqual(await search('One Piece OP05-119 JP manga'), [])
  console.log('PASS One Piece local EN/JP queries: code, alternate printings, manga, language and price isolation')
} finally {
  globalThis.fetch = previous
}
