// Actual built app, synthetic explicitly dated archive responses. Slow
// archive is held until a different lot is visibly plotted. No live holdings.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import puppeteer from 'puppeteer-core'
const port=4180, base='http://127.0.0.1:'+port
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'ignore'})
let browser
try {
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break}catch{};await new Promise(r=>setTimeout(r,200))}
 browser=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 const old=Math.floor(Date.parse('2024-02-08')/86400000), recent=Math.floor(Date.now()/86400000)-1
 for(const width of [390,1280]){
  const ctx=await browser.createBrowserContext(), page=await ctx.newPage()
  await page.setViewport({width,height:900})
  await page.evaluateOnNewDocument(()=>{
   localStorage.setItem('rarebox_card_db_ready','1')
   localStorage.setItem('rarebox_workspace_v1',JSON.stringify({role:'collector'}))
  })
  const held=[]
  let release=false
  await page.setRequestInterception(true)
  const reply=(req,number,values)=>req.respond({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({cards:{[number]:{normal:[[old,values[0]],[recent,values[1]]]}}})})
  page.on('request',req=>{
   const url=req.url()
   if(url.includes('/rarebox-price-history/main/data/pokemon/smokehistorya.json')){
    if(release)return reply(req,'144',[10,20])
    held.push(req);return
   }
   if(url.includes('/rarebox-price-history/main/data/pokemon/smokehistoryb.json'))return reply(req,'128',[15,30])
   if(url.includes('/tcgdex/price-history/'))return req.respond({status:404,headers:{'access-control-allow-origin':'*'},body:''})
   if(url.startsWith(base)||url.startsWith('data:')||url.startsWith('blob:'))return req.continue()
   return req.abort()
  })
  await page.goto(base+'/settings',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia?._s?.get('portfolio')?.initialized)
  const shelf=await page.evaluate(async()=>{
   const app=document.querySelector('#app').__vue_app__, store=app.config.globalProperties.$pinia._s.get('portfolio')
   const p=store.createPortfolio('Smoke history','#7c3aed')
   for(const [sid,number,name] of [['smokehistorya','144','Buddy-Buddy Poffin'],['smokehistoryb','128','Dreepy']]){
    store.addItem(p.id,{type:'card',game:'pokemon',cardId:sid+'-'+number,cardData:{name,number,set:{id:sid,name:sid}},quantity:1,priceVariant:'normal',purchasePrice:0,currentMarketPrice:null})
   }
   const sealed=store.createPortfolio('Smoke undated sealed','#7c3aed')
   const item=store.addItem(sealed.id,{type:'sealed',game:'pokemon',name:'Synthetic',quantity:1,currentValue:100})
   if(item.lastPriceUpdate!==null)throw Error('Undated sealed estimate acquired false date')
   await store.persistNow()
   await app.config.globalProperties.$router.push('/shelf/'+p.id)
   return p.id
  })
  assert.ok(shelf)
  await page.waitForFunction(()=>document.querySelector('.portfolio-chart-wrapper .history-coverage')?.textContent.includes('1 of 2 holdings'),{timeout:4500})
  assert.ok(await page.$eval('.portfolio-chart-wrapper .history-scope',e=>e.textContent.includes('Matched holdings only')))
  await page.waitForFunction(()=>document.querySelector('.portfolio-chart-wrapper .history-coverage')?.textContent.includes('2024'),{timeout:4500})
  assert.ok(held.length>0,'Slow archive must remain pending when fast archive renders')
  release=true
  for(const req of held)await reply(req,'144',[10,20]).catch(()=>{})
  await page.waitForFunction(()=>document.querySelector('.portfolio-chart-wrapper .history-coverage')?.textContent.includes('2 of 2 holdings'),{timeout:10000})
  assert.ok(await page.$eval('.portfolio-chart-wrapper .history-coverage',e=>e.textContent.includes('2 recorded dates')))
  await page.$eval('.portfolio-chart-wrapper .range-btn',e=>e.scrollIntoView({block:'center'}))
  // Synthetic set IDs prevent a real, same-day bundled quote from
  // conflicting with the fixture. Verify the actual SVG input too.
  await page.waitForFunction(() => document.querySelectorAll('.portfolio-chart-wrapper svg.apexcharts-svg .apexcharts-marker').length === 2)
  const endpoints = await page.$eval('.portfolio-chart-wrapper .history-endpoints', el => el.textContent)
  assert.match(endpoints, /2024.*\$25\.00.*\$50\.00/)
  const values = await page.$$eval('.portfolio-chart-wrapper .apexcharts-marker', nodes => nodes.map(node => Number(node.getAttribute('cy'))))
  assert.ok(values[0] > values[1], 'the dated $25 → $50 subtotal must rise')
  // The chart can resize as the deferred renderer mounts. Use a real
  // pointer click after the 7D button has a stable, visible bounding box.
  await page.locator('.portfolio-chart-wrapper .range-btn::-p-text(7D)').click()
  assert.equal(await page.$eval('.portfolio-chart-wrapper .range-btn[aria-pressed="true"]', el => el.textContent.trim()), '7D')
  await page.waitForFunction(()=>document.querySelector('.portfolio-chart-wrapper .single-observation')?.textContent.includes('50.00'),{timeout:10000})
  console.log('PASS history '+width+': progressive partial 1/2, full 2/2, 2024 and 7D exact subtotal; undated sealed estimate')
  await ctx.close()
 }
}finally{await browser?.close();server.kill()}
