// Optional UK prices: off without a key, exact printing or nothing, display only.
// Offline fixtures. Numbers here are not live quotes.
import assert from 'node:assert/strict'
import { read } from './lib.mjs'

const store = new Map()
globalThis.localStorage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: key => store.delete(key),
}
const {
  default: db,
} = await import('../../src/db.js')
const rows = new Map()
db.state.get = async key => rows.get(key)
db.state.put = async row => { rows.set(row.key, structuredClone(row)) }
db.state.where = () => ({ startsWith: prefix => ({ delete: async () => {
  for (const key of rows.keys()) if (key.startsWith(prefix)) rows.delete(key)
} }) })

const {
  fetchUkPrices, findUkCard, getUkPriceKey, pricesForVariant, rawUkPrices, removeUkPriceKey,
  saveUkPriceKey, UK_KEY_STORAGE, UkPriceError, ukSetOf,
} = await import('../../src/services/ukPrices.js')

const KEY = 'test-test-test'
const price = (finish, pence, extra) => ({ finish, grader: null, grade: null, price: pence, basis: 'uk_sales', ...extra })
const row = (number, name, prices, extra) => ({
  id: `${number}-${name}`, number, name, name_local: null, variant: null, set: { name: 'Silver Tempest' }, prices, ...extra,
})
const lugia = row('138', 'Lugia V', [price('holo', 1269), price('holo', 9000, { grader: 'PSA', grade: '10' })])
const card = { game: 'pokemon', lang: null, setId: 'swsh12', setName: 'Silver Tempest', number: '138', name: 'Lugia V' }

let catalog = [lugia]
let limited = false
let offline = false
const requests = []
globalThis.fetch = async (url, options) => {
  const { pathname, searchParams, origin } = new URL(url)
  assert.equal(origin, 'https://api.whattrack.io')
  requests.push({ path: pathname, q: Object.fromEntries(searchParams), options })
  if (offline) throw new TypeError('offline')
  if (options.headers.Authorization !== `Bearer ${KEY}`) return new Response('{}', { status: 401 })
  if (limited) return new Response('{}', { status: 429, headers: { 'retry-after': '120' } })
  if (pathname === '/v2/usage') return Response.json({})
  assert.equal(pathname, '/v2/cards')
  // Every further word narrows the real search
  const [number, ...words] = searchParams.get('q').split(' ')
  const found = catalog.filter(c => (c.number === number || c.set.name.includes(number)) && words.every(w => `${c.name} ${c.set.name}`.includes(w))).slice(0, Number(searchParams.get('limit')))
  return Response.json({ as_of: '2026-01-02T00:00:00Z', cards: found })
}
const rejects = (promise, reason) => assert.rejects(promise, e => e instanceof UkPriceError && e.reason === reason)

// Off by default: no key, no request
assert.equal(await fetchUkPrices(card), null)
assert.equal(requests.length, 0)

// A key that cannot be one is never sent; a refused key is never stored
await rejects(saveUkPriceKey('has spaces'), 'invalid_key')
assert.equal(requests.length, 0)
await rejects(saveUkPriceKey('wrong-key-1'), 'invalid_key')
assert.equal(getUkPriceKey(), '')
await saveUkPriceKey(` ${KEY} `)
assert.equal(store.get(UK_KEY_STORAGE), KEY)

// One lookup, only the card's identity, then from the cache
requests.length = 0
const [first, second] = await Promise.all([fetchUkPrices(card), fetchUkPrices(card)])
assert.deepEqual(first, second)
assert.deepEqual(first.prices, [{ finish: 'holo', variant: 'holofoil', amount: 12.69, basis: 'uk_sales' }])
assert.deepEqual(requests.map(r => r.path), ['/v2/cards'])
assert.deepEqual(requests[0].q, { q: '138 Silver Tempest', lang: 'en', game: 'pokemon', limit: '50' })
assert.equal(requests[0].options.credentials, 'omit')
await fetchUkPrices(card)
assert.equal(requests.length, 1)

// A number that finds more than a page is narrowed by name: two searches at most
const in151 = { set: { name: '151' } }
catalog = [...Array.from({ length: 160 }, (_, i) => row(String(i + 200), `Card ${i}`, [], in151)),
  row('151', 'Mew ex', [price('holo', 500)], in151), row('151', 'Mew ex', [price('holo', 700)])]
const mew = { ...card, setId: 'sv3pt5', setName: '151', number: '151', name: 'Mew ex' }
requests.length = 0
assert.equal((await fetchUkPrices(mew)).prices[0].amount, 5)
assert.deepEqual(requests.map(r => r.q.q), ['151 151', '151 Mew ex'])

// Two full pages prove nothing: no price
catalog = Array.from({ length: 60 }, () => row('152', 'Mew ex', [price('holo', 500)], in151))
assert.deepEqual((await fetchUkPrices({ ...mew, number: '152' })).prices, [])

// Japanese cards are searched by set code
catalog = [row('205', 'Mew ex', [price('holo', 900)])]
requests.length = 0
assert.equal((await fetchUkPrices({ ...card, lang: 'ja', setId: 'SV2a', setName: '', number: '205', name: 'Mew ex' })).prices[0].amount, 9)
assert.deepEqual(requests[0].q, { q: '205', set: 'SV2a', lang: 'ja', game: 'pokemon', limit: '50' })

// Other games, languages and incomplete cards ask nothing
requests.length = 0
for (const patch of [{ game: 'mtg' }, { lang: 'de' }, { number: null }, { setId: null }, { name: '' }]) {
  assert.equal(await fetchUkPrices({ ...card, ...patch }), null)
}
assert.equal(requests.length, 0)

// Exactly one printing, or no price
assert.equal(findUkCard(card, [lugia]).id, lugia.id)
assert.equal(findUkCard({ number: '0138', name: 'LUGIA-V' }, [lugia]).id, lugia.id)
assert.equal(findUkCard({ ...card, name: 'Lugia' }, [lugia]), null)
assert.ok(findUkCard({ number: '001', name: 'Pikachu - 001/SV-P' }, [row('001/SV-P', 'Pikachu', [])]))
assert.equal(findUkCard({ ...card, number: '138a' }, [lugia]), null)
assert.equal(findUkCard(card, [lugia, { ...lugia }]), null)
assert.equal(findUkCard(card, [{ ...lugia, variant: 'Prerelease' }]), null)
assert.deepEqual(ukSetOf({ lang: 'en', setId: 'base1', setName: 'Base' }), { name: 'Base Set' })
assert.deepEqual(ukSetOf({ lang: 'ja', setId: 'SM5p' }), { code: 'SM5+' })
assert.deepEqual(ukSetOf({ lang: 'ja', setId: 'SM5S' }), { code: 'SM5S' })
assert.equal(ukSetOf({ lang: 'en', setId: 'x', setName: '' }), null)

// Ungraded, known finish, positive number, no conflict
assert.deepEqual(rawUkPrices({ prices: [
  price('normal', 0), price('normal', '5'), price('cosmos', 5), price('holo', 5, { basis: 'guess' }),
  price('reverse_holo', 100), price('reverse_holo', 200),
] }), [])

// A shelf copy never gets another printing's price
const both = [{ finish: 'holo' }, { finish: 'first_edition_holo' }]
assert.deepEqual(pricesForVariant(both, null, null), both)
assert.deepEqual(pricesForVariant(both, '1stEditionHolofoil', null), [both[1]])
assert.deepEqual(pricesForVariant(both, 'shadowlessHolofoil', null), [])
assert.deepEqual(pricesForVariant(both, 'masterball', 'ja'), [])
assert.deepEqual(pricesForVariant([both[0]], 'normal', 'ja'), [both[0]])
assert.deepEqual(pricesForVariant([both[0]], 'normal', null), [])

// A reached limit pauses further requests; a failure is never cached as "no price"
limited = true
requests.length = 0
await rejects(fetchUkPrices({ ...card, number: '1', name: 'Venonat' }), 'limit_reached')
await rejects(fetchUkPrices({ ...card, number: '2', name: 'Venomoth' }), 'limit_reached')
assert.equal(requests.length, 1)
limited = false
await saveUkPriceKey(KEY)
offline = true
await rejects(fetchUkPrices({ ...card, number: '1', name: 'Venonat' }), 'unavailable')
offline = false

// Removing the key switches it off and drops the saved prices
await removeUkPriceKey()
assert.equal(rows.size, 0)
requests.length = 0
assert.equal(await fetchUkPrices(card), null)
assert.equal(requests.length, 0)

// Display only: neither the key nor a UK price reaches values, history, alerts or backups
for (const file of ['src/stores/portfolio.js', 'src/utils/backup.js', 'src/utils/deviceTransfer.js',
  'src/utils/alerts.js', 'src/services/priceHistory.js', 'src/services/rawCardQuotes.js']) {
  assert.doesNotMatch(read(file), /ukPrices|whattrack/i, file)
}

console.log('PASS optional UK prices: off by default, exact printing only, cached, paused at the limit, display only')
