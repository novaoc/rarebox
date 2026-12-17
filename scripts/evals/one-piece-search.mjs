import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { findNamedOpPrintings, opIntent, searchOpPrintings } from '../../src/services/tcg/onePieceSearch.js'

const previous = globalThis.fetch
const stamp = new Date(Date.now() - 1000).toISOString()
const market = { 'OP05-119|': 20.55, 'OP13-118|': 6.11, 'OP13-118|super-alternate-art': 2280.05 }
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
  const native = await search('JP ルフィ OP05')
  assert.ok(native.length && native.every(c => c.name.endsWith('・ルフィ')))
  assert.deepEqual(await search('One Piece OP05-119 JP manga'), [])
  console.log('PASS One Piece local EN/JP queries: code, alternate printings, manga, language and price isolation')
} finally {
  globalThis.fetch = previous
}
