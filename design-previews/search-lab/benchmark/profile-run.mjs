// Usage: node --expose-gc profile-run.mjs [cold samples per lane, default 10].
// One actual generated file and three isomorphic quality scorers measured in
// fresh Node processes. OS file cache IS warm; no network, Worker or DOM.
import { readFileSync, writeFileSync, statSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import { strict as assert } from 'node:assert'
import { performance } from 'node:perf_hooks'
import { cpus, platform, arch } from 'node:os'
import {createHash} from 'node:crypto'
import { makeScan, makeIndexed, packIndex, encodePacked, decodePacked } from './profile-engine.mjs'

const cat = new URL('../catalog.json', import.meta.url)
const cases = [
  ['Riftbound Origins', { kind: 'sealed' }], ['riftbound', { kind: 'sealed' }],
  ['Riftbound Origins booster box', { kind: 'sealed' }], ['Terastal Festival JP booster box', { kind: 'sealed' }],
  ['jp terastal fest', {kind:'sealed'}], ['Mega Evolution box in hands', { kind:'sealed' }],
  ['mega evolution booster box', { kind:'sealed'}], ['Phantasmal Flames Elite Trainer Box Case',{ kind:'sealed' }],
  ['Magic: the Gathering final fantasy collector booster display', { kind:'sealed' }],
  ['yu-gi-oh legend blue eyes booster box', { kind:'sealed' }],
  ['pokemon booster box', {kind:'sealed'}], ['booster', {kind:'sealed'}],
  ['Moonbreon', {kind:'card'}], ['Moonbreon PSA 10', {kind:'slab'}], ['pikachu JP', {}],
  ['The One Ring LTR #246', { kind:'card'}], ['The One Ring foil', { game:'mtg', kind:'card'}],
  ['Lorcana Elsa #207', { game:'lorcana', kind:'card'}], ['Riftbound OGN #303*', { game:'riftbound', kind:'card'}],
  ['Riftbound OGN #303', { game:'riftbound', kind:'card'}], ['Riftbound Ahri Inquisitive',( { kind:'card'})],
  ['Luffy OP05-119 manga', {game:'one-piece', kind:'card'}], ['LOB-EN001',{kind:'card',game:'yugioh'}],
  ['Jap pikachu CGC', {kind:'slab'}], ['Magikarp PSA 10', {kind:'slab'}],
  ['invented-nonexistent-zz5', {}], ['char', {}], ['dr', {}], ['a', {}], ['pikachu', {}],
]
const shortBre = v => v.map(n=>n.toFixed(3)).join('/')
const stat = list => {
  const sorted = [...list].sort((a,b)=>a-b)
  return [0.5, 0.95].map(q=>sorted[Math.min(sorted.length-1, Math.ceil(sorted.length*q)-1)])
}
const gc = () => { if (!globalThis.gc) throw new Error('requires --expose-gc'); globalThis.gc(); globalThis.gc() }
const memory = () => {
  const m = process.memoryUsage()
  return { heap: m.heapUsed, rss: m.rss, typed: m.arrayBuffers, maxrss: process.resourceUsage().maxRSS*1024 }
}
function cold(mode, file, sample) {
  gc()
  const base = memory()
  const start = performance.now()
  const rows = JSON.parse(readFileSync(cat, 'utf8'))
  const hydrated = performance.now()
  let packed
  if (mode === 'packed') {
    const bytes = readFileSync(file)
    packed = decodePacked(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  } else if (mode === 'runtime') packed = packIndex(rows)
  const engine = mode === 'scan' ? makeScan(rows) : makeIndexed(rows, packed)
  const built = performance.now()
  let result = engine.search(...cases[(sample * 7) % cases.length])
  const first = performance.now()
  // Heap taken after dropping temporary build structures and completing
  // the first request, before repeatedly exercising query code.
  gc()
  const m = memory()
  const warm = []
  for (let n = 0; n < 9; n++) for (const [i, item] of cases.entries()) {
    const t = performance.now()
    result = engine.search(...item)
    if (n >= 2) warm.push([i, performance.now() - t])
  }
  return { readParse:hydrated-start, init:built-hydrated, firstQuery:first-built, coldFirst:first-start,
    postGCRss:(m.rss-base.rss)/2**20, postGCHeap:(m.heap-base.heap)/2**20,
    postGCTyped:(m.typed-base.typed)/2**20, peakRss:(m.maxrss-base.rss)/2**20, warm,
    resultCount:result.total }
}
if (process.argv[2] === '--child') {
  console.log(JSON.stringify(cold(process.argv[3], process.argv[4], +process.argv[5])))
} else {
  const n = Math.min(50, Math.max(2, +(process.argv[2] || 10)))
  const dir = mkdtempSync(join(tmpdir(), 'rarebox-profile-'))
  const file = join(dir, 'packed.bin')
  try {
    const source = readFileSync(cat)
    const rows = JSON.parse(source)
    const t = performance.now()
    const pack = packIndex(rows)
    const build = performance.now() - t
    const bytes = encodePacked(pack)
    writeFileSync(file, bytes)
    const comp = x => [gzipSync(x).length,brotliCompressSync(x,{params:{[constants.BROTLI_PARAM_QUALITY]:5}}).length]
    const baseline = makeScan(rows)
    const indexed = makeIndexed(rows,decodePacked(bytes.buffer))
    const parity = cases.map(([q,c])=>{
      const s = baseline.search(q,c), p = indexed.search(q,c)
      assert.deepEqual(p,s,q)
      return [q,s.total,s.hits[0]?.name]
    })
    console.log(JSON.stringify({node:process.version,cpu:cpus()[0]?.model,platform:platform()+'/'+arch(),
      datasetHash:createHash('sha256').update(source).digest('hex'), records:rows.length, queryCases:cases.length, coldRuns:n, dictionary:pack.dictionary.length, postings:pack.hits.length,
      catalogBytes:statSync(cat).size, catalogGzipBrotli:comp(source), packedBytes:bytes.byteLength, packedGzipBrotli:comp(bytes),
      offlineGenerateMs:build, parity}, null, 2))
    // Rotate modes within each trial to avoid testing one at a consistently
    // different temperature. Asset file cache is warm for all lanes.
    const modes = ['scan','runtime','packed']
    const observations = Object.fromEntries(modes.map(k=>[k,[]]))
    for(let i=0;i<n;i++) for(let j=0;j<modes.length;j++){
      const mode=modes[(i+j)%modes.length]
      const z = spawnSync(process.execPath, ['--expose-gc', new URL(import.meta.url).pathname, '--child',mode,file,String(i)],
        { encoding:'utf8', maxBuffer:2**20 })
      if (z.error || z.status !== 0) throw z.error || new Error(`${z.stderr} ${z.status}`)
      observations[mode].push(JSON.parse(z.stdout))
    }
    console.log('Numbers are p50/p95. Cold timings and warm query timings in ms; memory deltas in MiB.')
    console.table(Object.fromEntries(modes.map(k=>{
      const list=observations[k]
      const cols=Object.fromEntries(['readParse','init','firstQuery','coldFirst','postGCHeap','postGCTyped','postGCRss','peakRss']
        .map(key=>[key,shortBre(stat(list.map(v=>v[key])))]))
      const warm = list.flatMap(v=>v.warm)
      return [k,{ ...cols, warmAll:shortBre(stat(warm.map(v=>v[1]))),
        warmOrdinary:shortBre(stat(warm.filter(v=>v[0]<26 || v[0]>28).map(v=>v[1]))),
        broadOneLetter:shortBre(stat(warm.filter(v=>v[0]===28).map(v=>v[1])))}]
    })))
    console.log('Cold first result includes same catalogue read/parse, lane-specific init, and one query; excludes process start, network and UI.')
  } finally { rmSync(dir, {recursive:true}) }
}
