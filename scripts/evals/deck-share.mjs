import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gzipSync, gunzipSync, deflateSync, inflateSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { DECK_GAMES, MAX_TOKEN, deckShareUrl, deckShareLinks, decodeDeck, printingKey } from '../../src/utils/deckShare.js'
import { matchesPrinting } from '../../src/services/deckPrices.js'
import { TCGS } from '../../src/services/tcg/providers.js'
import { renderDeckPage } from '../../api/deck-share.js'
import played from '../../src/data/pokemonPlayedDeck.json' with { type: 'json' }

const origin = 'https://rarebox.io'
const urlFor = deck => deckShareUrl(deck, origin)
const token = url => new URL(url).searchParams.get('d')
const encode = value => gzipSync(JSON.stringify(value)).toString('base64url')
const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const shell = read('index.html')
assert.deepEqual(Object.keys(DECK_GAMES).sort(), TCGS.filter(g => g.available).map(g => g.id).sort())
const link = await urlFor(played)
assert.equal(link, await urlFor(played))
assert.ok(link.length < 2000)
const original = await decodeDeck(token(link))
assert.equal(original.cards.length, 25)
assert.equal(original.cards.reduce((n, card) => n + card.quantity, 0), 60)
assert.equal(original.cards.filter(c => c.identityStatus === 'source-only').length, 3)
assert.equal(await urlFor(original), link)
const wire = inflateSync(Buffer.from(token(link), 'base64url'))
assert.equal(wire[0], 2)
const compact = value => deflateSync(value).toString('base64url')
for (const bad of [
  [3, ...wire.slice(1)], [2, 6, ...wire.slice(2)], [2, 0, 5, ...wire.slice(3)],
  [...wire, 0], wire.slice(0, -1), Buffer.alloc(100000),
  // Version, game, kind, title, empty format, one record, then bad data.
  ...[[0, 1, 123], [7], [8, 3], [8, 112], [127, 0], [128, 0], [255, 255, 255, 255, 255]]
    .map(tail => [2, 0, 0, 1, 65, 0, 1, ...tail]),
]) await assert.rejects(decodeDeck(compact(Buffer.from(bad))))

// Sharing must preserve each exceptional row even when it shares an ID
// with a common indexed printing. Include a large quantity and a repeated row.
const first = original.cards[0]
const mixed = { ...original, cards: [...original.cards, first, { ...first, _lang: 'ja' },
  { ...first, priceVariant: 'reverseHolofoil', quantity: 999, tcgplayerId: '01234' },
  { ...first, number: '0128', rarity: 'promo' }, { ...first, identityStatus: 'source-only' }] }
const mixedToken = token(await urlFor(mixed))
assert.equal(Buffer.from(mixedToken, 'base64url')[0], 0x78)
assert.deepEqual(await decodeDeck(mixedToken), mixed)

for (const game of Object.keys(DECK_GAMES)) {
  const card = { cardId: 'exact-1', name: 'Mew & みゅう', setName: 'Test', setCode: 'set',
    number: '01', quantity: 3, tcgplayerId: '4455', rarity: 'Rare', priceVariant: 'foil', _lang: 'en' }
  const rows = [card, { ...card, _lang: 'ja' }, { ...card, priceVariant: 'normal' }, { ...card, number: '2' }]
  const secret = 'forbidden-local-value'
  const input = { game, id: secret, name: '⚡ Trainer’s "Best" / 100%', format: 'Custom',
    cards: rows.map(c => ({ ...c, image: 'https://evil.invalid', price: 9999, wallet: secret, localId: secret })) }
  const encoded = token(await urlFor(input))
  const json = gunzipSync(Buffer.from(encoded, 'base64url')).toString()
  assert.doesNotMatch(json, /forbidden-local-value|evil\.invalid|9999/)
  const decoded = await decodeDeck(encoded)
  assert.deepEqual(decoded.cards, rows.map(c => ({ ...c, game, price: null, image: '' })))
  assert.equal(decoded.name, input.name)
  assert.equal(decoded.format, input.format)
  assert.equal(new Set(decoded.cards.map(printingKey)).size, 4)
}

const single = [1, 'pokemon', 'Title', '', '', [[1, 'sv6-128', 'Dreepy']]]
for (const bad of [null, {}, [], single.slice(0, 4), [2, ...single.slice(1)], ...['unknown', '__proto__', 'constructor', ['mtg']].map(g => [1, g, ...single.slice(2)]),
  ...[[], [null], [[1, {}, 'Bad']], [Array(12).fill('extra')], [[1, 'x', 'x', 'set', '', '', 'unsupported']],
    [[1, 'x', 'a'.repeat(201)]], [[1, 'x', '\n']], Array(251).fill([1, 'x', 'x']), Array(3).fill([999, 'x', 'x']),
    ...[0, -1, 1.5, '1', null, 1000].map(q => [[q, 'x', 'x']])].map(rows => [...single.slice(0, 5), rows])]) {
  await assert.rejects(decodeDeck(encode(bad)))
}
for (const bad of [null, [token(link)], '', 'not-a-deck', token(link) + '=', 'a'.repeat(MAX_TOKEN + 1),
  gzipSync(' '.repeat(100000) + JSON.stringify(single)).toString('base64url')]) {
  await assert.rejects(decodeDeck(bad))
}
for (let i = 0; i < 40; i++) {
  const bytes = Buffer.from(token(link), 'base64url')
  bytes[15 + i] ^= 1
  await assert.rejects(decodeDeck(bytes.toString('base64url')))
}

// Different printings of a passcode cannot share a quote.
const row = { game: 'yugioh', _lang: 'en', cardId: 'ygo-12345', name: 'Test',
  number: 'LOB-EN001', setName: 'LOB', rarity: 'Ultra Rare' }
const hit = { ...row, id: row.cardId, set: row.setName }
assert.ok(matchesPrinting(row, hit))
for (const diff of [{ _lang: 'ja' }, { rarity: 'Rare' }, { number: 'LOB-EN002' }, { name: 'Other' },
  { set: 'Other' }, { game: 'mtg' }, { id: 'ygo-99999' }]) assert.ok(!matchesPrinting(row, { ...hit, ...diff }))
assert.ok(!matchesPrinting({ ...row, identityStatus: 'source-only' }, hit))

const long = { name: 'Commander', game: 'mtg', format: 'Commander', cards: Array.from({ length: 100 }, (_, i) => {
  const hex = createHash('sha256').update(String(i)).digest('hex')
  return { cardId: hex.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'),
    name: 'The ' + hex.slice(32, 45) + ' Enchanter', setName: 'Set ' + hex.slice(45, 50),
    quantity: 1, number: String(i), priceVariant: 'normal' }
}) }
const largeLink = await urlFor(long)
assert.ok(largeLink.length < 8192)
assert.deepEqual(await deckShareLinks(long, origin), { full: largeLink, short: '' })
assert.equal((await decodeDeck(token(largeLink))).cards.length, 100)
await assert.rejects(urlFor({ ...long, cards: long.cards.map(c => ({ ...c, name: c.cardId.repeat(5) + c.name.slice(0, 15),
  setName: createHash('sha512').update(c.name).digest('hex') })) }), RangeError)

const hostile = await urlFor({ ...long, name: '</title><script>alert(1)</script> " & $&', cards: long.cards.slice(0, 1) })
for (const [url, expected] of [[link, 'Pokémon TCG · 60 cards'], [hostile, 'Magic: The Gathering · Commander · 1 card']]) {
  const { html, status } = await renderDeckPage(shell, [token(url)])
  assert.equal(status, 200)
  for (const part of ['<meta property="og:title"', 'name="twitter:title"', 'name="referrer" content="no-referrer"',
    'property="og:description" content="' + expected, 'noindex', 'rel="canonical" href="' + url + '"',
    'property="og:url" content="' + url + '"', 'property="og:image" content="https://rarebox.io/icon-512.png"']) assert.ok(html.includes(part), part)
  assert.ok(!html.includes('<script>alert'))
  assert.ok(html.includes(url === hostile ? '&lt;/title&gt;' : played.name))
}
for (const tokens of [[], ['"><script>'], [token(link), token(hostile)]]) {
  const { html, status } = await renderDeckPage(shell, tokens)
  assert.equal(status, 400)
  assert.ok(!html.includes(played.name))
}
assert.deepEqual(JSON.parse(read('vercel.json')).rewrites[0], { source: '/decks/share', destination: '/api/deck-share' })
console.log(`PASS deck shares: six games, identity, hostile input, OG, ${link.length}-char played list and ${largeLink.length}-char synthetic inline fallback`)
