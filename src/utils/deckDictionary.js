import { gunzip } from './qrTransfer.js'

// Immutable v2 printing tables, never array positions in the live catalog.
// SHA-256 pins the uncompressed UTF-8 bytes. A new order needs a new version.
const tables = {
  pokemon: [1508760, '50c0c724c0a5b5d7fdf78e261222812aaa3351f62c7f904df1ed0f6adeb0c4bf'],
  mtg: [12113777, '5e7225110eaee6dd83bf33fe8b3c90fdbadd2361a5d6f595b76eb8edd3545ce4'],
  lorcana: [355984, '7adebb628993a331ae47f472f2296c3ee6c52af9acb715ad9a847e52b954fd4e'],
  'one-piece': [369200, '22a1588abf7506c7bec60ad99c69a5800bc262731f1c4b6c49d03dbcaac5c2c9'],
  riftbound: [140538, '6b207b5e3ece5c8e809005ee9ede8fb28c1aab4cf4a1734b2cced738a24465b9'],
  yugioh: [5589743, 'd86bc395b844e25d5d8937911250acb09018e9eec5bcdca6291374eaaa17ac6d'],
}

export class DictionaryUnavailable extends Error {}

async function parse(game, bytes) {
  const [limit, hash] = tables[game]
  // Static hosts may already have decoded a .gz response via Content-Encoding.
  const data = new Uint8Array(bytes)
  const input = data[0] === 0x1f ? new TextEncoder().encode(await gunzip(data, limit)) : data
  if (input.length !== limit) throw new DictionaryUnavailable()
  const digest = await crypto.subtle.digest('SHA-256', input)
  const actual = Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, '0')).join('')
  if (actual !== hash) throw new DictionaryUnavailable()
  return JSON.parse(new TextDecoder().decode(input))
}

async function load(game) {
  if (!Object.hasOwn(tables, game)) throw new Error('Unknown game')
  const path = '/deck-v2/' + game + '.gz'
  if (typeof window === 'undefined') {
    // Node 22 preview function and evals. No network or provider calls on the server.
    return parse(game, await process.getBuiltinModule('fs/promises').readFile('public' + path))
  }
  // Cache only the selected game's public dictionary. The first navigation
  // may not have a controlling worker yet. A bad cache never becomes a deck.
  // The service worker removes unrecognized caches during first activation.
  let cache
  try { cache = await window.caches?.open('rarebox-runtime-v1') } catch { /* storage unavailable */ }
  const saved = await cache?.match(path).catch(() => null)
  if (saved) {
    try { return await parse(game, await saved.arrayBuffer()) } catch { /* replace corrupt copy */ }
  }
  const response = await fetch(path, { signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new DictionaryUnavailable()
  const bytes = await response.arrayBuffer()
  const rows = await parse(game, bytes)
  await cache?.put(path, new Response(bytes)).catch(() => {})
  return rows
}

// Share concurrent reads without retaining six large catalogs in memory.
let current
export function deckDictionary(game) {
  if (current?.game === game) return current.promise
  const promise = load(game).catch(() => {
    if (current?.promise === promise) current = null
    throw new DictionaryUnavailable('Printing dictionary unavailable')
  })
  current = { game, promise }
  return promise
}
