import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { appendLatestSealedGuide, fetchSealedHistory } from '../../src/services/sealedHistory.js'

const fs = async path => JSON.parse(await readFile(new URL('../../public' + path, import.meta.url), 'utf8'))
const day = ymd => Date.parse(ymd + 'T00:00:00Z')
const fixedNow = day('2026-12-19')
const archive = [{ x: day('2026-12-16'), y: 100 }]
const quote = (priceStamp, price = 110) => ({ price, priceStamp })
assert.deepEqual(appendLatestSealedGuide(archive, quote('2026-12-16T23:48:00-0200'), fixedNow),
  [...archive, { x: day('2026-12-17'), y: 110 }])
for (const unsafe of [
  quote('2026-12-15T20:06:25+0000'),
  quote('2026-12-16T21:06:25+0000', 101),
  quote('2026-12-19T00:00:00.001Z'),
  quote('2026-02-30T00:00:00Z'),
  quote('2026-12-18'),
  quote('2026-12-18T20:06:25'),
  quote('2026-12-18T24:06:25Z'),
  quote('2026-12-18T20:06:25Z', 0),
  quote('2026-12-18T20:06:25Z', -10),
  quote('2026-12-18T20:06:25Z', '80'),
  quote('2026-12-18T20:06:25Z', 80.123),
  quote('2026-12-18T20:06:25Z', Number.MAX_VALUE),
  null,
]) {
  assert.strictEqual(appendLatestSealedGuide(archive, unsafe, fixedNow), archive)
}

const base = {}
for (const game of ['pokemon', 'pokemon-jp', 'one-piece']) base[game] = await fs('/sealed-index/' + game + '.json')
const update = (docs, game, sku, price) => {
  docs[game].rows.find(row => String(row[0]) === String(sku))[4] = price
}
const mock = structuredClone(base)
for (const doc of Object.values(mock)) doc.stamp = '2026-12-18T20:06:25+0000'
update(mock, 'pokemon', 565606, 320.88)
update(mock, 'pokemon', 580708, 1930.45)
update(mock, 'pokemon', 739090, 30.09)
update(mock, 'pokemon-jp', 565243, 233.75)
update(mock, 'one-piece', 680488, 1311)
const box = Object.freeze({
  type: 'sealed', game: 'pokemon', name: 'Surging Sparks Booster Box', setName: 'Surging Sparks',
  currentValue: 888888, lastPriceUpdate: '2026-12-18T20:06:25+0000', purchasePrice: 1111,
})
const item = (tcgplayerId, more) => ({ type: 'sealed', game: 'pokemon', tcgplayerId, ...more })
const snapshot = {...box}
let now = fixedNow
const calls = []
const clock = Date.now
const fetch_ = globalThis.fetch
Date.now = () => now
globalThis.fetch = async path => {
  calls.push(path)
  if (path === '/sealed-history-recovered/manifest.json') return new Response(null, { status: 404 })
  const [, kind, game] = /^\/sealed-(index|history)\/(pokemon|pokemon-jp|one-piece|one-piece-jp)\.json$/.exec(path) || []
  assert(kind, 'public same-origin game files only; no names, SKU, prices, URLs or user data sent')
  if (kind === 'index') return Response.json(mock[game])
  return Response.json(await fs(path))
}
try {
  const [boxHistory, caseHistory, jpHistory] = await Promise.all([
    fetchSealedHistory(box), fetchSealedHistory(item(580708)), fetchSealedHistory(item(565243, { _lang: 'ja' })),
  ])
  assert.equal(boxHistory.at(-2).y, 305)
  assert.deepEqual(boxHistory.at(-1), { x: day('2026-12-18'), y: 320.88 })
  assert.deepEqual(caseHistory.at(-1), { x: day('2026-12-18'), y: 1930.45 })
  assert.deepEqual(jpHistory.at(-1), { x: day('2026-12-18'), y: 233.75 })
  assert(!boxHistory.some(row => row.y === 888888 || row.y === 1111 || row.x === day('2026-12-17')))
  assert.deepEqual(box, snapshot)
  assert.deepEqual(await fetchSealedHistory(item(565243)), [])
  assert.deepEqual(await fetchSealedHistory(item(565606, { _lang: 'ja' })), [])
  assert.deepEqual(await fetchSealedHistory(item(739090)), [{ x: day('2026-12-18'), y: 30.09 }])
  assert.deepEqual(await fetchSealedHistory(item(680488, { game: 'one-piece' })), [])
  assert.equal((await fetchSealedHistory(item(680488, { game: 'one-piece', _lang: 'ja' }))).at(-1).y, 1311)
  for (const file of ['/sealed-history/pokemon.json', '/sealed-index/pokemon.json', '/sealed-index/pokemon-jp.json', '/sealed-index/one-piece.json']) {
    assert.equal(calls.filter(x => x === file).length, 1)
  }

  now += 6 * 60000
  update(mock, 'pokemon', 565606, 335.42)
  delete mock.pokemon.stamp
  assert.equal((await fetchSealedHistory(box)).at(-1).y, 305, 'missing new stamp cannot borrow the cached previous stamp')

  now += 6 * 60000
  mock.pokemon.stamp = '2026-12-18T20:06:25+0000'
  mock.pokemon.rows.push(mock.pokemon.rows.find(row => row[0] === 565606))
  assert.equal((await fetchSealedHistory(item(565606))).at(-1).y, 305, 'conflicting / duplicate product identity cannot overlay')
} finally {
  Date.now = clock
  globalThis.fetch = fetch_
}
console.log('Latest sealed guide: exact box/case / EN vs JP, source UTC day, missing value, no fill, same-date archive preserved, cache provenance and no item mutation.')
