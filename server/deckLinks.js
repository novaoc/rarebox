import { createHash } from 'node:crypto'
import { decodeDeck, encodeDeckBytes, MAX_TOKEN } from '../src/utils/deckShare.js'
import { DictionaryUnavailable } from '../src/utils/deckDictionary.js'

export const MAX_BYTES = MAX_TOKEN * 3 / 4
export const validCode = code => typeof code === 'string' && /^[\w-]{12}$/.test(code)
const attempts = 8

export class LinkError extends Error {
  constructor(status) {
    super('Deck link unavailable')
    this.status = status
  }
}

function candidate(bytes, attempt) {
  return createHash('sha256').update('rarebox/deck/1/' + attempt + '/')
    .update(bytes).digest('base64url').slice(0, 12)
}

async function canonicalize(input) {
  if (!input.length || input.length > MAX_BYTES) throw new LinkError(input.length ? 413 : 400)
  try {
    const deck = await decodeDeck(input.toString('base64url'))
    // Portable links can contain arbitrary labels. Do not host URLs, markup
    // destinations or extra metadata. Re-encode only the public deck schema.
    if (/(?:[a-z][a-z0-9+.-]{0,20}:\/\/|www\.|(?:^|["\s])\/\/|(?:javascript|mailto|data):)/i.test(JSON.stringify(deck))) {
      throw new LinkError(400)
    }
    return Buffer.from(await encodeDeckBytes(deck, { requireDictionary: true }))
  } catch (error) {
    throw new LinkError(error instanceof DictionaryUnavailable ? 503 : 400)
  }
}

// putIfAbsent must atomically create or return the existing bytes. No overwrite,
// deletion, enumeration or mutable redirect target is part of this interface.
export function deckLinks(store, { hash = candidate, clock = Date.now } = {}) {
  const cache = new Map()
  return {
    async create(input) {
      const bytes = await canonicalize(input)
      for (let i = 0; i < attempts; i++) {
        const code = hash(bytes, i)
        const existing = await store.putIfAbsent(code, bytes)
        if (existing === null || bytes.equals(existing)) return code
      }
      throw new LinkError(503)
    },

    async lookup(code) {
      if (!validCode(code)) throw new LinkError(400)
      const hit = cache.get(code)
      if (hit && hit.until > clock()) return hit.value
      const bytes = await store.get(code)
      if (bytes === null) throw new LinkError(404)
      if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES) throw new LinkError(503)
      let matches = false
      for (let i = 0; i < attempts; i++) {
        if (hash(bytes, i) === code) { matches = true; break }
      }
      if (!matches) throw new LinkError(503)
      const token = bytes.toString('base64url')
      const snapshot = await decodeDeck(token)
      const value = { token, snapshot }
      // Cache successful immutable reads only. Misses must become visible
      // immediately after a create. Never cache a specific build's HTML.
      if (cache.size >= 64) cache.delete(cache.keys().next().value)
      cache.set(code, { value, until: clock() + 300_000 })
      return value
    },
  }
}
