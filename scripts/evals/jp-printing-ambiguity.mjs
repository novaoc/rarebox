import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { getJapaneseCatalogCard } from '../../src/services/pokemonApi.js'
import { searchJapanese } from '../../src/services/jpSearch.js'

const data = new Map()
for (const name of ['jp-index.json', 'jp-prices.json']) {
  data.set('/' + name, await readFile(new URL('../../public/' + name, import.meta.url), 'utf8'))
}
globalThis.fetch = async path => {
  assert.ok(data.has(path), 'Expected a checked-in Japanese snapshot: ' + path)
  return new Response(data.get(path), {headers:{'Content-Type':'application/json'}})
}
const catchers = await searchJapanese('Pokemon Catcher',{setIds:['SC'],number:'015'})
assert.deepEqual(catchers.map(row=>row.tcgplayerId).sort(), ['595393','595422'])
assert.equal((await searchJapanese('Teddiursa',{setIds:['SC'],number:'015'}))[0].tcgplayerId,'602862')
assert.equal(await getJapaneseCatalogCard('SC-015'), null, 'No same-number detail or quote substitution')
const noNumericCollector = await getJapaneseCatalogCard('SV-P-SV-P')
assert.equal(noNumericCollector.set.id, 'SV-P')
assert.equal(noNumericCollector.number, 'SV-P')
assert.equal(noNumericCollector.tcgplayerId, '587926')
assert.equal(noNumericCollector.tcgplayer?.prices?.normal?.market ?? null, null)
assert.equal(await getJapaneseCatalogCard('SV-P-INVALID'),null)
console.log('PASS native hyphenated Japanese promo ID and no coordinate-only detail under catalog ambiguity')
