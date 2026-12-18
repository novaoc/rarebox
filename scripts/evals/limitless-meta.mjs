import assert from 'node:assert/strict'
import { fetchLimitlessMeta, normalizeLimitlessDeck, pokemonIdentityIndex } from '../../src/services/limitlessMeta.js'
const t = Date.parse('2026-12-18T15:00:00Z')
const event = { id:'1234567890abcdef12345678', game:'PTCG', format:'STANDARD', name:'Synthetic tournament', date:'2026-12-17T12:00:00Z', players:64 }
const old = { ...event, id:'111111111111111111111111', date:'2026-06-01T00:00:00Z' }
const deck = { placing:1, name:'PRIVATE NAME', player:'PRIVATE ID', record:{wins:7,losses:1,ties:0}, deck:{name:'Synthetic archetype'}, decklist:{
  pokemon:[{name:'Dreepy',set:'TWM',number:'128',count:4}],
  trainer:[{name:'Buddy-Buddy Poffin',set:'TEF',number:'144',count:4}],
  energy:[{name:'Basic Energy',set:'MEE',number:'999',count:52}],
}}
const idx = [['pokemon','sv6','128','Dreepy','sv6-128'], ['pokemon','sv5','144','Buddy-Buddy Poffin','sv5-144']]
const index = pokemonIdentityIndex(idx)
let parsed = normalizeLimitlessDeck('pokemon', deck, event, index)
assert.equal(parsed.cards.reduce((n,c)=>n+c.quantity,0),60)
assert.equal(parsed.cards[0].cardId,'sv6-128')
assert.equal(parsed.cards[2].identityStatus,'source-only')
assert.equal(parsed.cards[2].price,null)
assert.ok(!JSON.stringify(parsed).includes('PRIVATE'))
assert.equal(normalizeLimitlessDeck('pokemon',{...deck,decklist:{...deck.decklist,energy:[]}},event,index),null)
assert.equal(normalizeLimitlessDeck('pokemon',{...deck,decklist:{...deck.decklist,extra:[]}},event,index),null)
assert.equal(normalizeLimitlessDeck('pokemon',{...deck,record:{wins:0,losses:0,ties:0}},event,index),null)
const wrongName = structuredClone(deck)
wrongName.decklist.pokemon[0].name = 'Wrong'
assert.equal(normalizeLimitlessDeck('pokemon',wrongName,event,index).cards[0].identityStatus,'source-only')
const st = ()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),m}}
const store = st(), calls=[]
const response = data => new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}})
const fetchFn = async (url,opts) => { calls.push(url)
 if (url==='/name-index.json') return response({cards:idx})
 assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer')
 if(url.includes('/tournaments?')) return response([old,event])
 return response([deck])
}
const options={storage:store,now:()=>t,online:()=>true,fetchFn}
const [a,b]=await Promise.all([fetchLimitlessMeta('pokemon',options),fetchLimitlessMeta('pokemon',options)])
assert.deepEqual(a,b);assert.equal(a.decks.length,1);assert.equal(a.generatedAt,event.date);assert.equal(calls.length,3)
assert.ok(!calls.some(x=>x.includes(old.id)))
assert.equal(await fetchLimitlessMeta('pokemon',options),null);assert.equal(calls.length,3)
assert.equal(await fetchLimitlessMeta('lorcana',{...options,online:()=>false}),null)
assert.equal(await fetchLimitlessMeta('one-piece',options),null)
const throttled=st(), blockedCalls=[]
const blocked={...options,storage:throttled,fetchFn:async url=>{blockedCalls.push(url);return new Response('',{status:429,headers:{'retry-after':'600'}})}}
assert.equal(await fetchLimitlessMeta('pokemon',blocked),null)
assert.equal(await fetchLimitlessMeta('lorcana',blocked),null);assert.equal(blockedCalls.length,1)
assert.ok(JSON.parse(throttled.getItem('rarebox_limitless_budget_v1')).blockedUntil>=t+600000)
const budget=st();budget.setItem('rarebox_limitless_budget_v1',JSON.stringify({requests:Array(20).fill(t),blockedUntil:0}))
assert.equal(await fetchLimitlessMeta('pokemon',{...options,storage:budget,fetchFn:()=>{throw Error('should not call')}}),null)
const malformed = st()
assert.equal(await fetchLimitlessMeta('pokemon',{...options,storage:malformed,fetchFn:async()=>response({})}),null)
console.log('Limitless local API: exact identity, source-only, full list, recency, dedupe, offline, throttle, malformed data passed')
