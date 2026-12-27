import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import release from '../../src/data/deckTemplatesA.json' with { type: 'json' }
import { deckDictionary } from '../../src/utils/deckDictionary.js'
import { deckShareLinks, decodeTemplate, decodeDeck, deckPreview } from '../../src/utils/deckShare.js'
import { renderShareRequest } from '../../api/deck-share.js'

const shell = readFileSync('index.html', 'utf8')
const origin = 'https://rarebox.io'
const frozen = JSON.stringify(release)
assert.equal(createHash('sha256').update(frozen).digest('hex'),
  'dbc01d0bae856ea829ddfcc674389f7e90e0fd35a98132202b4a797c6478d85c', 'Never reassign release A. Add a new version.')
console.log('Release A JSON bytes / gzip:', Buffer.byteLength(frozen), gzipSync(frozen).length)

// Replacement numbers in the same printed set as the second row. The changes
// exercise the wire format, not recommendations or assertions of legality.
const swaps = {
  a1: ['1', '2'], a2: ['11', '29'], a3: ['2', '4'], a4: ['OP17-109', 'OP17-112'],
  a5: ['4', '5'], a6: ['SDY-006', 'SDY-023'],
}
async function roundtrip(deck, expectShort = true) {
  const { full, short } = await deckShareLinks(deck, origin)
  const canonical = await decodeDeck(new URL(full).searchParams.get('d'))
  assert.equal(!!short, expectShort, deck.name)
  if (short) {
    assert.ok(short.length < full.length)
    assert.deepEqual(await decodeTemplate(short.slice(origin.length + 3)), canonical)
    assert.deepEqual((await deckShareLinks(canonical, origin)).short, short)
    const page = await renderShareRequest(shell, short)
    assert.equal(page.status, 200)
    assert.ok(page.html.includes('property="og:url" content="' + short + '"'))
    assert.ok(page.html.includes(deckPreview(canonical).description))
    assert.ok(page.html.includes(deck.name))
  }
  return [full.length, (short || full).length - origin.length, (short || full).length]
}

console.log('id | template | copies | dictionary bytes | full/path/total | 1 swap | 2 swaps | heavy | single copy split')
for (const [id, [game, name, token]] of Object.entries(release)) {
  const deck = await decodeDeck(token)
  assert.deepEqual(await decodeTemplate(id), deck)
  assert.equal((await deckShareLinks(deck, origin)).short, origin + '/d/' + id)
  const sizes = [await roundtrip(deck)]
  if (swaps[id]) {
    const table = await deckDictionary(game)
    const edited = structuredClone(deck)
    for (const [i, num] of swaps[id].entries()) {
      const matches = table.filter(r => r[2] === deck.cards[1].setCode && r[3] === num && (game !== 'one-piece' || r[0] === num))
      assert.equal(matches.length, 1)
      const [cardId, name, setCode, number, setName, rarity, product] = matches[0]
      edited.cards[i + 1] = { game, cardId, name, setCode, number, setName, quantity: deck.cards[i + 1].quantity,
        rarity: game === 'pokemon' ? '' : rarity, priceVariant: ['mtg', 'lorcana', 'riftbound'].includes(game) ? 'normal' : '',
        tcgplayerId: game === 'riftbound' ? product : '' }
      const size = await roundtrip(edited)
      assert.ok(size[1] <= 15, id)
      sizes.push(size)
    }
    sizes.push(await roundtrip({ ...deck, cards: deck.cards.toReversed() }, false))
    // Split one copy from a multi-copy row, then add a distinct single at the end.
    const split = structuredClone(deck)
    if (split.cards[1].quantity === 1) split.cards.splice(1, 1)
    else split.cards[1].quantity--
    split.cards.push({ ...edited.cards[1], quantity: 1 })
    sizes.push(await roundtrip(split))
  }
  const total = deck.cards.reduce((sum, c) => sum + c.quantity, 0)
  console.log([id, name, total, statSync('public/deck-v2/' + game + '.gz').size, ...sizes.map(s => s.join('/'))].join(' | '))
}
const original = await decodeTemplate('a1')
const changed = (base, card) => ({ ...base, cards: [card, ...base.cards.slice(1)] })
const first = original.cards[0]
const yugi = await decodeTemplate('a6')
for (const [label, deck, compact] of [
  ['quantity', changed(original, { ...first, quantity: 3 }), true],
  ['reorder', { ...original, cards: [original.cards[1], first, ...original.cards.slice(2)] }, true],
  ['duplicate', { ...original, cards: [...original.cards, first] }, true],
  ['language', changed(original, { ...first, _lang: 'ja' }), true],
  ['finish', changed(original, { ...first, priceVariant: 'reverseHolofoil' }), true],
  ['unresolved', changed(original, { ...first, identityStatus: 'source-only' }), true],
  ['unknown', changed(original, { game: 'pokemon', cardId: 'custom', name: 'Unknown', quantity: 1 }), true],
  ['same YGO passcode', changed(yugi, { ...yugi.cards[0], rarity: 'Secret Rare', number: 'LOB-EN062' }), true],
  ['long literal', changed(original, { ...first, name: 'x'.repeat(180) }), false],
  ['custom title', { ...original, name: 'Friday club' }, false],
  ['format', { ...original, format: 'Expanded' }, false],
  ['list kind', { ...original, listKind: 'example' }, false],
]) console.log(label, (await roundtrip(deck, compact)).join('/'))

// A release is independent of a mutable list, including changes to a decoded copy.
original.cards[0].quantity = 42
assert.equal((await decodeTemplate('a1')).cards[0].quantity, 4)
for (const path of ['/d/a1', '/d/a1?code=a1', '/d/a1?code=a2', '/d/a1?code=a1&code=a2', '/d/a1?d=other', '/api/deck-share?code=a1']) {
  const page = await renderShareRequest(shell, path)
  assert.equal(page.status, 200)
  assert.ok(page.html.includes('https://rarebox.io/d/a1"'))
}
for (const path of ['/d', '/d/', '/d/a', '/d/z1', '/d/a1/', '/api/deck-share?code=a1&code=a2',
  '/d/no-such-id?code=a1', '/d/a1%22', '/d/a1<script>', '/d/a1' + 'a'.repeat(161), '/d/a1A', '/d/a1AAAAA',
  '/d/a1AAAB', '/d/a1____', '/d/a1_____-', '/d/a1000000']) {
  const page = await renderShareRequest(shell, path)
  assert.equal(page.status, 400, path)
  assert.ok(!page.html.includes(original.name))
}
assert.deepEqual(JSON.parse(readFileSync('vercel.json')).rewrites[1],
  { source: '/d/:code(.*)', destination: '/api/deck-share?code=:code' })
console.log('PASS frozen templates, order, exact deltas, portable fallback, malformed paths and preview rewrites')
