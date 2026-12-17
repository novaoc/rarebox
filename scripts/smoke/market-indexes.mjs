import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'
import snapshot from '../../src/features/marketIndexes/market-index-data.js'
import segmentData from '../../src/features/marketIndexes/pokemon-segments.js'
import { chartFor, marketIndexes, rangeFor } from '../../src/features/marketIndexes/mountMarketIndex.js'

const market = marketIndexes()
assert.equal(snapshot.games.find(g => g.id === 'pokemon').observationRanges['2024-02-05'][0], '2024-02-08')
const jp = segmentData.games.find(g => g.id === 'pokemon-japanese')
assert.equal(jp.observationRanges[jp.points[0][0]][0], '2024-12-12')
assert.equal(segmentData.games.find(g=>g.id==='pokemon-sealed').points[0][0], '2024-02-08')
assert.equal(segmentData.games.find(g=>g.id==='yugioh-sealed').points[0][0], '2024-02-08')
assert.equal(jp.points.find(([date]) => date === '2026-01-19')[1], 100)
assert.ok(!jp.points.some(([date]) => date === '2024-12-23'))
const sealed = market.series.filter(g => g.sealed && !g.unavailableReason)
assert.deepEqual(sealed.map(g => g.id), ['pokemon-sealed','pokemon-japanese-sealed','mtg-sealed','yugioh-sealed','lorcana-sealed','one-piece-sealed','riftbound-sealed'])
for (const series of sealed) {
  const selected = rangeFor(series, '30')
  const expectedDays = Array.from({length:31}, (_,i)=>new Date(Date.UTC(2026,10,16+i)).toISOString().slice(0,10))
  assert.deepEqual(selected.map(o => o.date), expectedDays, series.id)
  assert.ok(selected.every(o=>o.value>0 && o.covered>=Math.ceil(series.basketCount*.65)), series.id)
  assert.notEqual(selected.at(-1).value, selected[0].value, series.id)
  assert.equal(new Set(series.basket.map(x=>x.productId)).size,series.basketCount,series.id)
}
const jpOnePiece=segmentData.games.find(g=>g.id==='one-piece-japanese-sealed')
assert.equal(jpOnePiece.basket.length,3)
assert.deepEqual(jpOnePiece.points,[])
assert.ok(jpOnePiece.basket.every(x=>x.latestObservedDate==='2026-12-16' && x.latestUsd>0))
const gap=chartFor([{date:'2026-01-01',value:100},{date:'2026-01-02',value:100},{date:'2026-01-11',value:104}],1,{width:100,height:30,padX:0,padY:0})
assert.equal(gap.points[1].x,10)
assert.deepEqual(gap.gaps,[{x:10,end:100}])

const server=await preview({preview:{host:'127.0.0.1',port:0},logLevel:'error'})
const origin='http://127.0.0.1:'+server.httpServer.address().port
let browser
try {
  browser=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  for (const [width,theme] of [[280,'light'],[390,'dark'],[1440,'light']]) {
    const page=await browser.newPage(), errors=[]
    page.setDefaultTimeout(12000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.setViewport({width,height:1000,isMobile:width<500,hasTouch:width<500})
    await page.evaluateOnNewDocument(theme=>{
      localStorage.setItem('rarebox_card_db_ready','1')
      localStorage.setItem('rarebox_theme',theme)
    },theme)
    await page.goto(origin+'/')
    await page.locator('.workspace-trigger').click()
    await page.locator('dialog a[href="/market-indexes"]').click()
    await page.waitForSelector('#market-games a[data-index="pokemon"]')
    assert.deepEqual(await page.$$eval('.market-group-heading h2',els=>els.map(e=>e.textContent)),['Singles','Sealed'])
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    const click=async selector=>{
      await page.$eval(selector,e=>e.scrollIntoView({block:'center'}))
      await page.locator(selector).click()
    }
    await click('a[data-index="pokemon"]')
    await page.waitForSelector('#index-card:has(#pokemon) #index-level')
    await click('#index-card:has(#pokemon) [data-period="all"]')
    await page.waitForSelector('#index-card:has(#pokemon) [data-period="all"][aria-pressed="true"]')
    assert.ok(await page.$$eval('#index-card:has(#pokemon) #index-observations tr',els=>els.length>=148))
    await page.$eval('#index-basket-detail', e => { e.open=true })
    await page.$eval('#basket-find', e => { e.value='Nidorino'; e.dispatchEvent(new Event('input', {bubbles:true})) })
    await page.waitForFunction(()=>document.querySelector('#index-basket li strong')?.textContent.includes('Nidorino'))
    await page.goBack()
    await page.waitForSelector('#market-games a[data-index="pokemon"]')
    await page.goto(origin+'/market-indexes#pokemon-japanese')
    await page.waitForSelector('#pokemon-japanese .market-detail-title')
    assert.match(await page.$eval('#pokemon-japanese .market-detail-title',e=>e.textContent),/Japanese/)
    await page.goto(origin+'/market-indexes#riftbound-sealed')
    await page.waitForSelector('#index-card:has(#riftbound-sealed) #index-level')
    await click('#index-card:has(#riftbound-sealed) [data-period="30"]')
    await page.waitForSelector('#index-card:has(#riftbound-sealed) [data-period="30"][aria-pressed="true"]')
    assert.equal(await page.$$eval('#index-card:has(#riftbound-sealed) #index-observations tr',rows=>rows.length),31)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    assert.deepEqual(errors,[])
    await page.close()
  }
  console.log('PASS actual 2024 raw/Japanese observations, exact 31 sealed dates, named JP sample, and desktop/mobile gallery, ranges, basket and shareable details')
} finally {
  await browser?.close()
  if (server.httpServer.listening) await new Promise(resolve=>{server.httpServer.close(resolve);server.httpServer.closeAllConnections()})
}
