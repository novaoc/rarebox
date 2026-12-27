// Public list sources, printing choices and limitations are in the implementation plan.
// Every benchmark starts from literal legacy rows, independent of dictionary positions.
import assert from 'node:assert/strict'
import { deflateSync, gzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { deckShareUrl, deckShareLinks, decodeTemplate, decodeDeck, deckPreview } from '../../src/utils/deckShare.js'
import { renderDeckPage } from '../../api/deck-share.js'
import played from '../../src/data/pokemonPlayedDeck.json' with { type: 'json' }
import examples from './fixtures/deck-urls.json' with { type: 'json' }

const origin = 'https://rarebox.io'
const base = origin + '/decks/share?d='
const size = bytes => base.length + bytes.toString('base64url').length
const json = obj => gzipSync(JSON.stringify(obj))
const playing = [1, 'pokemon', played.name, '', 'event', played.cards.map(c => {
  const row = [c.quantity, c.cardId, c.name, c.setCode, c.number, c.setName]
  return c.identityStatus === 'source-only' ? [...row, '', '', '', '', 1] : row
})]

// Comparator: binary records without an index. Use raw UUID, Lorcast and
// Riftbound bytes when possible. Retain names, labels and optional fields.
function binary(fields, rows) {
  const output = []
  function uint(n) {
    while (n > 127) { output.push((n & 127) | 128); n >>>= 7 }
    output.push(n)
  }
  function string(s) {
    const b = Buffer.from(s)
    uint(b.length)
    output.push(...b)
  }
  string(JSON.stringify(fields))
  for (const [quantity, id, ...rest] of rows) {
    uint(quantity)
    const hex = id.replace(/^crd_/, '').replaceAll('-', '')
    if (/^(?:[a-f0-9]{24}|[a-f0-9]{32})$/.test(hex)) {
      output.push(hex.length / 2, ...Buffer.from(hex, 'hex'))
    } else { output.push(0); string(id) }
    uint(rest.length)
    for (const value of rest) string(String(value))
  }
  return size(deflateSync(Buffer.from(output)))
}

const shell = readFileSync('index.html', 'utf8')
console.log('game | rows | copies | v1 | stripped ID estimate | inline binary | v2 | reduction | template | path')
for (const data of [playing, ...examples]) {
  const [, game, , , , rows] = data
  const v1 = json(data)
  const old = await decodeDeck(v1.toString('base64url'))
  const url = await deckShareUrl(old, origin)
  const token = url.slice(base.length)
  const copies = old.cards.reduce((n, card) => n + card.quantity, 0)
  assert.equal(copies, { pokemon: 60, mtg: 100, lorcana: 60, 'one-piece': 51, riftbound: 56, yugioh: 50 }[game])
  assert.equal(Buffer.from(token, 'base64url')[0], 0x78)
  const restored = await decodeDeck(token)
  assert.deepEqual(restored, old, game)
  assert.equal(await deckShareUrl(restored, origin), url)
  assert.ok(url.length < size(v1) * 0.6, game)
  const { short, full } = await deckShareLinks(old, origin)
  assert.equal(full, url)
  const path = new URL(short).pathname
  assert.equal(path, '/d/a' + (['pokemon', 'mtg', 'lorcana', 'one-piece', 'riftbound', 'yugioh'].indexOf(game) + 1))
  assert.deepEqual(await decodeTemplate(path.slice(3)), old)
  const preview = await renderDeckPage(shell, [token])
  assert.equal(preview.status, 200)
  assert.ok(preview.html.includes(deckPreview(old).description))
  assert.ok(preview.html.includes('rel="canonical" href="' + url + '"'))
  // A lower-information estimate, not a decoder. Missing names/set labels
  // would lose offline display and disambiguation on some games.
  const fields = data.slice(0, 5)
  const lean = rows.map(row => row[10] ? row : [row[0], row[1], row[3], row[4], ...row.slice(6)])
  console.log([game, rows.length, copies, size(v1), size(json([...fields, lean])),
    binary(fields, rows), url.length, Math.round(100 * (1 - url.length / size(v1))) + '%', short.length, path.length].join(' | '))
}
