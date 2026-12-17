import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {searchJapanese} from '../../src/services/jpSearch.js'
import {getJapaneseCatalogCard} from '../../src/services/pokemonApi.js'

const raw = new Map()
for (const p of ['jp-index.json', 'jp-prices.json']) {
  raw.set('/' + p, await readFile(new URL('../../public/' + p, import.meta.url), 'utf8'))
}
globalThis.fetch = async path => {
  assert.ok(raw.has(path), 'Exact Japanese lookup should use verified public snapshots only: ' + path)
  return new Response(raw.get(path), { headers: {'Content-Type': 'application/json'} })
}
const hit = await searchJapanese('Gengar VMAX')
assert.deepEqual(hit.map(c => c.id).sort(), ['sGG-002','sGG-020'])
assert.deepEqual(hit.map(c => c.tcgplayerId).sort(), ['593913','593931'])
assert.ok(hit.every(c => c._lang === 'ja' && c.setId === 'sGG' && c.game === 'pokemon'))
const [alt] = await searchJapanese('Gengar VMAX', {setIds:['SGG'], number:'020'})
assert.equal(alt.tcgplayerId, '593931')
assert.equal(alt.price, null)
assert.match(alt.image, /\/593931_200w\.jpg$/)
const exact = await getJapaneseCatalogCard('sGG-020')
assert.equal(exact.tcgplayerId, '593931')
assert.match(exact.images.large, /\/593931_400w\.jpg$/)
assert.equal(exact.tcgplayer?.prices?.normal?.market ?? null, null)
assert.equal((await searchJapanese('Gengar VMAX',{setIds:['sGG'],number:'03'})).length,0)
console.log('PASS sGG exact Japanese Gengar VMAX card variants, images and absent quote')
