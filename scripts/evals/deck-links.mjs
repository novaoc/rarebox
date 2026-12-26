import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { encodeDeckBytes } from '../../src/utils/deckShare.js'
import { deckLinks, MAX_BYTES } from '../../server/deckLinks.js'
import { memoryDeckStore } from '../../server/memoryDeckStore.js'
import disabled, { createHandler } from '../../api/deck-links.js'
import played from '../../src/data/pokemonPlayedDeck.json' with { type: 'json' }

const deck = Buffer.from(await encodeDeckBytes(played))
const edit = Buffer.from(await encodeDeckBytes({ ...played, name: '</title><script>& "test"' }))
const store = memoryDeckStore({ maxEntries: 2 })
let now = 0
let reads = 0
const links = deckLinks({ ...store, get(code) { reads++; return store.get(code) } },
  { clock: () => now, hash: (_, i) => i ? 'BBBBBBBBBBBB' : 'AAAAAAAAAAAA' })
const first = await Promise.all([links.create(deck), links.create(deck), links.create(deck)])
assert.deepEqual(first, Array(3).fill('AAAAAAAAAAAA'))
await assert.rejects(links.lookup('BBBBBBBBBBBB'), { status: 404 })
const second = await links.create(edit)
assert.equal(second, 'BBBBBBBBBBBB')
assert.equal(await links.create(edit), second)
assert.deepEqual(await store.get(first[0]), deck)
assert.deepEqual(await store.get(second), edit)
await assert.rejects(deckLinks(store, { hash: () => first[0] }).create(edit), { status: 503 })
const copy = await store.get(first[0])
copy.fill(0)
assert.equal((await links.lookup(first[0])).token, deck.toString('base64url'))
await links.lookup(first[0])
assert.equal(reads, 2)
now += 300_001
await links.lookup(first[0])
assert.equal(reads, 3)
assert.equal((await links.lookup(second)).token, edit.toString('base64url'))
await assert.rejects(deckLinks(store).lookup(second), { status: 503 }) // wrong content address
await assert.rejects(deckLinks(store).create(deck), /full/)
await assert.rejects(deckLinks(memoryDeckStore({ maxBytes: 1 })).create(deck), /full/)

let handle = disabled
const server = createServer((req, res) => handle(req, res))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const options = { origin, shellPath: 'index.html', clock: () => now }
const api = origin + '/api/deck-links'
const get = (path, method = 'GET') => fetch(origin + path, { method, redirect: 'error', headers: { 'User-Agent': 'Discordbot/2.0' } })
const post = (body, headers = {}) => fetch(api, { method: 'POST', body, duplex: 'half', redirect: 'error',
  headers: { 'Content-Type': 'application/octet-stream', origin, ...headers } })
try {
  assert.deepEqual(await (await fetch(api)).json(), { enabled: false })
  assert.equal((await post(deck)).status, 503)
  handle = createHandler(memoryDeckStore(), options)
  assert.deepEqual(await (await fetch(api)).json(), { enabled: true })
  assert.equal((await post(deck, { origin: 'https://elsewhere.invalid' })).status, 403)
  assert.equal((await post(deck, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await post(deck, { 'Content-Encoding': 'gzip' })).status, 415)
  assert.equal((await post(Buffer.alloc(MAX_BYTES + 1))).status, 413)
  assert.equal((await post(Readable.from([Buffer.alloc(MAX_BYTES), Buffer.alloc(1)]))).status, 413)
  const json = data => gzipSync(JSON.stringify(data))
  for (const input of [Buffer.alloc(0), Buffer.from('https://example.org'), json({ url: 'https://example.org' }),
    json([1, 'mtg', 'https://example.org', '', '', [[1, 'x', 'y']]]),
    json([1, 'other', 'Deck', '', '', [[1, 'x', 'y']]]), json([1, 'mtg', 'Deck', '', '', [[-1, 'x', 'y']]]),
    gzipSync('x'.repeat(100_000)), deck.subarray(0, 50)]) {
    assert.equal((await post(input)).status, 400)
  }
  const { code } = await (await post(deck)).json()
  assert.match(code, /^[\w-]{12}$/)
  assert.deepEqual(await (await post(deck)).json(), { code })
  const path = '/d/' + code
  for (const [bad, status] of [['/d', 400], ['/d/', 400], ['/d/too-long-invalid', 400], ['/d/abcdefghij!z', 400],
    [path + '?code=BBBBBBBBBBBB', 400], [path + '?code=' + code + '&code=' + code, 400], ['/api/deck-links?code=' + code + '&code=' + code, 400],
    ['/d/AAAAAAAAAAAA', 404]]) {
    const response = await get(bad)
    assert.equal(response.status, status)
    assert.match(response.headers.get('cache-control'), /no-store/)
    assert.ok(!(await response.text()).includes(played.name))
  }
  assert.equal((await get(path, 'DELETE')).status, 405)
  assert.equal((await get(path, 'HEAD')).status, 200)
  assert.equal(await (await get(path, 'HEAD')).text(), '')
  assert.deepEqual(await (await get('/api/deck-links?lookup=' + code)).json(), { token: deck.toString('base64url') })
  for (const route of [path, path + '?code=' + code, '/api/deck-links?code=' + code]) {
    const res = await get(route)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('cache-control'), /no-store/)
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(res.headers.get('set-cookie'), null)
    const html = await res.text()
    for (const text of ['property="og:url" content="https://rarebox.io' + path + '"', played.name,
      '60 cards', 'data-code="' + code + '" content="' + deck.toString('base64url') + '"']) assert.ok(html.includes(text))
  }
  const hostile = await (await post(edit)).json()
  const escaped = await (await get('/d/' + hostile.code)).text()
  assert.ok(escaped.includes('&lt;/title&gt;&lt;script&gt;&amp; &quot;test&quot;'))
  assert.ok(!escaped.includes('</title><script>&'))
  handle = createHandler(memoryDeckStore({ maxEntries: 0 }), { ...options, reads: 1, writes: 1 })
  assert.equal((await post(deck)).status, 503)
  assert.equal((await post(deck)).status, 429)
  assert.equal((await get(path)).status, 404)
  const limited = await get(path)
  assert.equal(limited.status, 429)
  assert.equal(limited.headers.get('retry-after'), '60')
  now += 60_000
  assert.equal((await get(path)).status, 404)
  handle = createHandler({ get() { throw new Error('private provider detail') } }, options)
  const outage = await get(path)
  assert.equal(outage.status, 503)
  assert.ok(!(await outage.text()).includes('private provider detail'))
  assert.deepEqual(JSON.parse(readFileSync('vercel.json')).rewrites.slice(1, 3), [
    { source: '/d/:code(.*)', destination: '/api/deck-links?code=:code' },
    { source: '/d', destination: '/api/deck-links?code=invalid' },
  ])
  console.log('PASS deck codes, collisions, immutable deduplication, validation, errors, rate limits, cache, Discord and disabled binding')
} finally {
  server.close()
}
