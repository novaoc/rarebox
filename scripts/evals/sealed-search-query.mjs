import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { searchSealed } from '../../src/services/sealedIndex.js'

const previous = globalThis.fetch
const calls = []
globalThis.fetch = async route => {
  calls.push(route)
  assert.match(route, /^\/sealed-index\/[a-z-]+\.json$/)
  return new Response(await readFile(new URL('../../public' + route, import.meta.url)))
}
try {
  const ids = a => a.map(x=>x.id)
  for (const text of ['riftbound origins sealed boxes','origins booster box','RIFTBOUND Origins Booster Displays']) {
    const entries = await searchSealed(text, { games: ['riftbound'], limit: 12 })
    assert.equal(entries[0].id, '635368', text)
    assert.equal(entries[0].name, 'Origins - Booster Display')
    assert.ok(ids(entries).includes('635369'), text)
    assert.ok(!ids(entries).includes('635460') || text.includes('sealed boxes'), text)
    assert.ok(entries.every(x=>x.game==='riftbound'))
  }
  const explicit = await searchSealed('Riftbound Origins sealed boxes')
  assert.equal(explicit[0].id, '635368')
  assert.deepEqual([...new Set(calls)], ['/sealed-index/riftbound.json'], 'explicit game constrains the catalogue fetch')
  assert.deepEqual(ids(await searchSealed('riftbound origins booster display case')), ['635369'])
  assert.ok(!(await searchSealed('riftbound origins booster pack')).some(x=>x.id==='635368'))
  assert.deepEqual(await searchSealed('riftbound origins sealed boxes',{games:['pokemon']}),[])
  globalThis.fetch = async () => new Response('', { status: 503 })
  await assert.rejects(searchSealed('Lorcana booster box', { throwIfUnavailable: true }), /sealed_catalog_unavailable/)
  globalThis.fetch = async route => new Response(await readFile(new URL('../../public' + route, import.meta.url)))
  const found = async (query, mustHave, game, options) => {
    const results = await searchSealed(query, options)
    for (const id of mustHave) assert.ok(ids(results).includes(id), `${query} must contain ${id}: ${ids(results)}`)
    if (game) assert.ok(results.every(item => item.game === game))
    return results
  }
  const riftboundBrowse = await found('Riftbound', ['635368'], 'riftbound', { limit: Infinity })
  assert.ok(riftboundBrowse.length > 30)
  assert.equal((await found('Origins booster box', ['635368']))[0].id, '635368')
  assert.equal((await found('Riftbound OGN booster box', ['635368'], 'riftbound'))[0].id, '635368')
  assert.equal((await found('Riftbound Origins', ['635368', '635369'], 'riftbound'))[0].id, '635368')
  assert.equal((await found('Terastal Festival of Japanese Pokemon', ['603428', '603429'], 'pokemon'))[0]._lang, 'ja')
  for (const query of ['Mega Evolution booster box', 'Mega Evolution booster box in hands', 'ME01 booster box']) {
    const results = await found(query, ['644298', '644300'])
    assert.deepEqual(new Set(ids(results).slice(0, 2)), new Set(['644298', '644300']))
  }
  assert.deepEqual(ids(await searchSealed('OGN booster box')), ['635368', '635369'])
  assert.deepEqual(ids(await searchSealed('Riftbound worlds signed bundle')), ['716008'])
  assert.deepEqual(ids(await searchSealed('World Champion Signature Edition bundles')), ['716008'])
  assert.deepEqual(ids(await searchSealed('T1 signature')), ['716008'])
  assert.ok(ids(await searchSealed('T1 Worlds')).includes('716008'))
  await found('Magic Spider Man collector booster box', ['621110'], 'mtg')
  await found('Yu-Gi-Oh Quarter Century Stampede booster box', ['605103'], 'yugioh')
  await found('Yu-Gi-Oh! Quarter Century Stampede booster box', ['605103'], 'yugioh')
  const mini = await found('Blazing Dominion mini booster box', ['694069'], 'yugioh')
  assert.ok(!ids(mini).includes('678156'))
  const pokemon = await searchSealed('Phantasmal Flames Elite Trainer Box Case',{games:['pokemon']})
  assert.ok(ids(pokemon).includes('654170'))
  assert.ok(!ids(pokemon).includes('654136'))
} finally {
  globalThis.fetch=previous
}
console.log('PASS exact Riftbound sealed search wording, display/case ranking, and game scope')
