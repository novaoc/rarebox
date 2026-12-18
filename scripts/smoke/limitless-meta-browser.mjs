import puppeteer from 'puppeteer-core'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
const port = 4178, base = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port),'--strictPort'], {stdio:'ignore'})
const event = {id:'1234567890abcdef12345678',game:'PTCG',format:'STANDARD',date:new Date(Date.now()-86400000).toISOString(),name:'Synthetic local test event',players:16}
const row = {placing:1,record:{wins:4,losses:1,ties:0},name:'Must not persist',player:'Must not persist',deck:{name:'Synthetic Played Deck'},decklist:{
 pokemon:[{name:'Dreepy',set:'TWM',number:'128',count:4}],
 trainer:[{name:'Buddy-Buddy Poffin',set:'TEF',number:'144',count:4}],
 energy:[{name:'Unmatched Energy',set:'MEE',number:'999',count:52}]
}}
let browser
try {
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break}catch{};await new Promise(r=>setTimeout(r,200))}
 browser=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 for (const width of [390,1280]) {
  const ctx=await browser.createBrowserContext(),page=await ctx.newPage(),calls=[]
  await page.setViewport({width,height:800,isMobile:width===390})
  await page.evaluateOnNewDocument(() => {
   localStorage.setItem('rarebox_card_db_ready', '1')
   localStorage.setItem('rarebox_workspace_v1', JSON.stringify({ role: 'collector' }))
   localStorage.setItem('rarebox_deck_tour_seen', '1')
  })
  await page.setBypassServiceWorker(true)
  await page.setRequestInterception(true)
  page.on('request',req=>{
   const url=req.url()
   if(url.startsWith('https://play.limitlesstcg.com/api/')){
    calls.push(url)
    const payload=url.includes('/tournaments?')?[event]:[row]
    return req.respond({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(payload)})
   }
   if(url.startsWith(base)||url.startsWith('data:')||url.startsWith('blob:'))return req.continue()
   return req.abort()
  })
  await page.goto(base+'/decks/meta',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>document.body.textContent.includes('Synthetic Played Deck') && document.body.textContent.includes('Recent played tournament lists'),{timeout:30000})
  assert.equal(calls.length,2)
  await page.reload({waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>document.body.textContent.includes('Synthetic Played Deck') && document.body.textContent.includes('Saved copy.'),{timeout:30000})
  assert.equal(calls.length,2)
  const cache=await page.evaluate(()=>localStorage.getItem('rarebox_meta_decks_cache_pokemon'))
  assert.ok(!cache.includes('Must not persist'))
  const card=await page.$$('.meta-card')
  const idx=await page.$$eval('.meta-card',els=>els.findIndex(el=>el.innerText.includes('Synthetic Played Deck')))
  assert.ok(idx>=0)
  const buttons=await card[idx].$$('button')
  await buttons[1].evaluate(el => el.scrollIntoView({block:'center', inline:'center'}))
  await buttons[1].click()
  try {
   await page.waitForFunction(()=>document.body.textContent.includes('Unmatched printing'),{timeout:8000})
  } catch(error) {
   console.error('Expanded deck diagnostic',await card[idx].evaluate(el=>({text:el.innerText,buttons:[...el.querySelectorAll('button')].map(b=>({text:b.innerText,top:document.elementFromPoint(b.getBoundingClientRect().x+b.getBoundingClientRect().width/2,b.getBoundingClientRect().y+b.getBoundingClientRect().height/2)?.outerHTML.slice(0,180)}))})))
   throw error
  }
  await buttons[0].evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}))
  await buttons[0].click()
  await page.waitForFunction(()=>document.querySelector('.deck-builder')?.textContent.includes('60 total'),{timeout:30000})
  const deck=JSON.parse(await page.evaluate(()=>localStorage.getItem('rarebox_decks'))).find(d=>d.name.includes('Synthetic Played Deck'))
  assert.equal(deck.cards.reduce((n,c)=>n+c.quantity,0),60)
  assert.equal(deck.cards.find(c=>c.name==='Unmatched Energy').identityStatus,'source-only')
  assert.equal(deck.cards.find(c=>c.name==='Dreepy').cardId,'sv6-128')
  console.log('PASS browser '+width+': direct API, cached reload, source-only, 60-card import')
  await ctx.close()
 }
} finally {await browser?.close();server.kill()}
