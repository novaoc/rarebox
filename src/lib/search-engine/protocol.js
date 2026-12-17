import { createSearchEngine } from './engine.mjs'

// Deliberately no fetch, storage, user data or price resolution. The caller
// builds a public identity corpus and resolves exact priced offers elsewhere.
export function createCatalogWorkerHandler(send) {
  const catalogs = new Map()

  return ({ id, action, key, version, records, query, options, capacity } = {}) => {
    if (!Number.isSafeInteger(id) || typeof key !== 'string' || !key) return
    try {
      if (action === 'initialize') {
        if (!Array.isArray(records)) throw new TypeError('Expected a catalog array')
        const engine = createSearchEngine(records)
        catalogs.delete(key)
        catalogs.set(key, { version, engine })
        const max = Math.floor(Math.min(8, Math.max(1, Number(capacity) || 4)))
        const evicted = []
        while (catalogs.size > max) {
          const oldest = catalogs.keys().next().value
          evicted.push({ key: oldest, version: catalogs.get(oldest).version })
          catalogs.delete(oldest)
        }
        send({ id, ok: true, result: { size: engine.size }, evicted })
      } else if (action === 'search') {
        const catalog = catalogs.get(key)
        if (!catalog || catalog.version !== version) throw new Error('Search catalog not initialized')
        catalogs.delete(key)
        catalogs.set(key, catalog)
        send({ id, ok: true, result: catalog.engine.search(query, options) })
      } else {
        throw new Error('Unsupported search worker action')
      }
    } catch (error) {
      send({ id, ok: false, error: error?.message || 'Catalog search failed' })
    }
  }
}
