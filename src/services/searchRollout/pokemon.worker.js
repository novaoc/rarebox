// Build and retain both sides of the public identity index here. Only
// matching native references cross the worker boundary, never the catalog.
import { createSearchEngine } from '../../lib/search-engine/engine.mjs'
import { loadPokemonSearchCatalog } from './pokemon.js'

let catalog
self.onmessage = async ({ data: { id, action, version, query, options } }) => {
  try {
    if (action === 'initialize') {
      const { records, byId } = await loadPokemonSearchCatalog()
      if (!records.length) throw new Error('Empty Pokémon catalog')
      const blocked = new Map()
      for (const row of byId.values()) {
        if (!row.identityBlocked || !row.appId) continue
        const name = row.appId.toLowerCase()
        blocked.set(name, (blocked.get(name) || 0) + 1)
      }
      const engine = createSearchEngine(records.filter(row => !row.identityBlocked))
      catalog = { version, engine, byId, blocked }
      self.postMessage({ id, ok: true, result: { size: engine.size } })
      return
    }
    if (action !== 'search' || catalog?.version !== version) throw new Error('Catalog expired')
    const { literal, ...criteria } = options
    const blocked = catalog.blocked.get(literal)
    const result = blocked ? { blocked } : catalog.engine.search(query, criteria)
    if (!blocked) result.sources = result.results.map(row => catalog.byId.get(row.id))
    self.postMessage({ id, ok: true, result })
  } catch (error) {
    self.postMessage({ id, ok: false, error: error.message })
  }
}
