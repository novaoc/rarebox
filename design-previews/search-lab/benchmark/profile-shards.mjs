// Compare package payloads, not backend correctness. Single group shards
// preserve exact keys and can load on demand (scoped/offline UX caveat).
import { readFileSync } from 'node:fs'
import { brotliCompressSync, constants } from 'node:zlib'
import { packIndex, encodePacked } from './profile-engine.mjs'
const br = x => brotliCompressSync(x, {params:{[constants.BROTLI_PARAM_QUALITY]:5}}).byteLength
const json = r => Buffer.from(JSON.stringify(r))
const rows = JSON.parse(readFileSync(new URL('../catalog.json', import.meta.url)))
const laneGroups = Object.create(null)
const slim = ({ id,name,game,type,set,setId,number,lang,aliases,finish,rarity,grader,grade }) =>
  [id,name,game,type,set,setId,number,lang,aliases || 0,finish || 0,rarity || 0,grader || 0, grade || 0]
for (const row of rows) (laneGroups[row.game+'-'+row.type] ??= []).push(row)
console.table(Object.fromEntries(Object.entries({...laneGroups, all:rows}).map(([lane, list])=>{
  const full = json(list), summary = json(list.map(slim)), packed = encodePacked(packIndex(list))
  return [lane,{ count:list.length, JSON:full.byteLength, JSON_br:br(full),
    projection_br:br(summary), index_br:br(packed), search_br:br(summary)+br(packed) }]
})))
