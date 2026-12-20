// Production bundle, disposable profile and synthetic local holdings only.
import assert from 'node:assert/strict'
import { preview } from 'vite'
import puppeteer from 'puppeteer-core'

const server = await preview({ preview: { host: '127.0.0.1', port: 4184, strictPort: true } })
const base = 'http://127.0.0.1:4184'
let browser
try {
  browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox'] })
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  await page.setViewport({ width: 430, height: 900, isMobile: true, hasTouch: true })
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.evaluateOnNewDocument(() => {
    // Exercise the delayed iOS install banner on a first visit.
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone) Mobile Safari' })
    localStorage.setItem('rarebox_card_db_ready', '1')
    localStorage.setItem('rarebox_workspace_v1', JSON.stringify({ role: 'collector' }))
    window.store = name => document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia._s.get(name)
    const put = IDBObjectStore.prototype.put
    window.writes = []
    IDBObjectStore.prototype.put = function(row, ...args) {
      if (this.name === 'state') {
        writes.push(row.key)
        if (window.failKey && row.key.startsWith(window.failKey)) {
          this.transaction.abort()
          throw new DOMException('Simulated quota failure', 'QuotaExceededError')
        }
      }
      const request = put.call(this, row, ...args)
      // Interrupt *after* the app_state put succeeds but before the same
      // transaction can commit the cleared overlay.
      if (row.key === 'app_state' && window.interruptAdd) {
        request.addEventListener('success', () => this.transaction.abort())
      }
      return request
    }
  })
  const fixture = Array.from({ length: 161 }, (_, i) => ({
    id: 'smoke-large-' + (i + 1), name: 'Printing ' + (i + 1), number: String(i + 1),
    set: { id: 'smoke-large', name: 'Smoke Large' }, rarity: 'Common', supertype: 'Pokémon',
  }))
  await page.setRequestInterception(true)
  const sets = Array.from({length:335}, (_, i) => ({
    id: i ? 'fixture-'+i : 'smoke-large', name: i ? 'Fixture '+i : 'Smoke Large',
    total:161, releaseDate:'2026/01/01', images:{},
  }))
  page.on('request', req => {
    const url = req.url()
    if (url.endsWith('/catalog/pokemon/sets.json')) {
      return req.respond({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(sets)})
    }
    if (url.endsWith('/catalog/pokemon/sets/smoke-large.json')) {
      return req.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(fixture) })
    }
    if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return req.continue()
    return req.abort()
  })
  const go = async path => {
    await page.goto(base + path, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.store('portfolio')?.initialized)
  }
  await go('/settings')
  const [small, large] = await page.evaluate(async cards => {
    const s = store('portfolio')
    const a = s.createPortfolio('Checklist', '#7c3aed')
    for (const c of cards.slice(0,35)) s.addItem(a.id, { type:'card', cardId:c.id, cardData:c, quantity:1 })
    const b = s.createPortfolio('Large', '#7c3aed')
    for (let i=0; i<2000; i++) s.addItem(b.id, { type:'card', name:'Row '+i, cardData:{name:'Row '+i}, quantity:1 })
    localStorage.setItem('rarebox_booths', JSON.stringify([{id:'smoke',name:'Fixture',binders:[],items:Array.from({length:599}, (_,i)=>({name:'Listing '+i,qty:1,price:1}))}]))
    if (!await s.persistNow()) throw Error('Failed to seed')
    return [a.id,b.id]
  }, fixture)
  const hunt = '/portfolio/'+small+'?hunt=pokemon%3Asmoke-large'
  const grid = '.msg-grid .msg-card'
  const ready = async () => {
    await page.waitForSelector(grid)
    await page.waitForSelector('.portfolio-chart-wrapper')
    await page.waitForFunction(() => !document.querySelector('.refresh-status-banner'))
  }
  const count = selector => page.$$eval(selector, nodes => nodes.length)
  const click = selector => page.$eval(selector, el => el.click())
  const status = text => page.waitForFunction(t => document.querySelector('.msg-save')?.innerText.includes(t), {}, text)
  const ids = () => page.evaluate(id => store('portfolio').portfolios.find(p=>p.id===id).items.map(x=>x.cardId), small)
  await go('/sets/pokemon')
  await page.waitForSelector('.set-card')
  assert.ok(await count('.set-card')<60)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.waitForSelector('.set-card[data-window-index="334"]')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForSelector('.set-card[data-window-index="0"]')
  await click('.set-card[data-window-index="0"]')
  await page.waitForSelector('.set-tracker select')
  await page.select('.set-tracker select', small)
  await click('.set-tracker button')
  await ready()
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(el=>el.innerText.includes('Hide cards')).click())
  await page.waitForFunction(()=>!document.querySelector('.msg-panel'))
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(el=>el.innerText.includes('Show cards')).click())
  await page.waitForSelector(grid)
  await click('.msg-filter-btn')
  await page.$eval('.msg-panel', el=>el.scrollIntoView())
  const cdp = await page.createCDPSession()
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  const mounted = await count(grid)
  assert.ok(mounted > 0 && mounted < 70, 'bounded gallery: '+mounted)
  const scroll = await page.evaluate(async () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const y = scrollY
    const gaps = []
    let last = await frame()
    for (const step of [1,-1]) for (let i=0;i<40;i++) {
      scrollBy(0,step*60)
      const now = await frame()
      gaps.push(now-last)
      last = now
      if (step===1 && i===39 && scrollY-y<2100) throw Error('Document did not scroll')
    }
    return { displacement:scrollY-y, p95:gaps.sort((a,b)=>a-b)[75] }
  })
  assert.ok(Math.abs(scroll.displacement)<8, JSON.stringify(scroll))
  await page.waitForSelector('[data-window-index="0"] .msg-comfort-primary')
  // As in WebKit, click without focusing the trigger first.
  await page.evaluate(() => document.activeElement.blur())
  await click('.msg-enlarge')
  await page.waitForSelector('.msg-preview-close')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement.matches('.msg-enlarge'))
  await click('.msg-enlarge')
  await page.waitForSelector('.msg-preview-close')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement.closest('[data-window-index]')?.dataset.windowIndex === '1')
  assert.ok(await page.evaluate(() => document.activeElement.matches('.msg-enlarge')),
    'paged preview focused the mark action instead of Show bigger')
  await page.evaluate(() => { document.activeElement.blur(); scrollBy(0,1800) })
  await page.waitForFunction(()=>!document.querySelector('.msg-card[data-window-index="3"]'))
  const pin = await page.evaluate(() => {
    const node = [...document.querySelectorAll('.msg-card')].find(e=>e.getBoundingClientRect().top>=80)
    return node.querySelector('.msg-card-num').textContent
  })
  for (const action of ['.msg-density-toggle', '.msg-filter-btn:last-child', '.msg-filter-btn:first-child', '.msg-density-toggle']) {
    await click(action)
    await page.waitForFunction(num => [...document.querySelectorAll('.msg-compact-primary,.msg-comfort-primary')].some(el => {
      const box = el.getBoundingClientRect()
      return box.bottom > 0 && box.top < innerHeight && el.getAttribute('aria-label').includes(num)
    }), {}, pin)
  }
  await page.$eval('.msg-panel', el=>el.scrollIntoView())
  await page.waitForSelector('.msg-card[data-window-index="0"]')
  // Wrap to an unmounted row in compact mode, then reopen via Enter.
  await click('.msg-density-toggle')
  await page.waitForSelector('[data-window-index="0"] .msg-compact-preview')
  await click('[data-window-index="0"] .msg-compact-preview')
  await page.waitForSelector('.msg-preview-close')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement.matches('[data-window-index="125"] .msg-compact-preview'))
  await page.keyboard.press('Enter')
  await page.waitForSelector('.msg-preview-close')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement.matches('.msg-compact-preview'))
  await page.evaluate(() => document.activeElement.blur())
  await page.$eval('.msg-panel', el=>el.scrollIntoView())
  await page.waitForSelector('[data-window-index="0"] .msg-compact-preview')
  await click('.msg-density-toggle')
  await page.waitForSelector('.msg-card[data-window-index="0"]')
  await page.evaluate(() => { writes.length=0; window.failKey='hunt:' })
  const mark = i => click('.msg-card[data-window-index="'+i+'"] .msg-comfort-primary')
  const top = () => page.$eval('.msg-card[data-window-index="0"]', el => el.getBoundingClientRect().top)
  const before = await top()
  await mark(0)
  await status('Retry save')
  await page.waitForFunction(() => performance.now() > 3500)
  assert.equal(await count('.install-prompt'), 0, 'install prompt covered shelf actions')
  assert.ok(await page.$eval('.msg-save button', button => {
    const box = button.getBoundingClientRect()
    return button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
  }), 'Retry save is obscured')
  assert.ok(Math.abs(await top()-before)<2, 'first mark moved grid')
  // If the mark retry also fails during Add, keep the unsaved warning
  // and a way to save the selection without adding any holdings.
  await click('.msg-add-found-btn')
  await page.waitForFunction(() => document.querySelector('.msg-save')?.textContent.includes('Unsaved')
    || document.querySelector('.msg-save')?.textContent.includes('Couldn’t save'))
  assert.match(await page.$eval('.msg-save', el => el.textContent), /Unsaved/)
  assert.equal((await ids()).length,35)
  await page.evaluate(() => { window.failKey=null })
  await click('.msg-save button')
  await status('Saved')
  const taps = await page.evaluate(async () => {
    const times = []
    const frame = () => new Promise(resolve=>requestAnimationFrame(resolve))
    const stalls = []
    const observer = new PerformanceObserver(list=>stalls.push(...list.getEntries().map(e=>e.duration)))
    observer.observe({type:'longtask'})
    for (let i=1;i<7;i++) {
      const start = performance.now()
      document.querySelector('.msg-card[data-window-index="'+i+'"] .msg-comfort-primary').click()
      await frame()
      await frame()
      times.push(performance.now()-start)
    }
    observer.disconnect()
    return { maxMs:Math.max(...times), stalls }
  })
  console.log('4x CPU marking', taps)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await status('Saved')
  assert.equal(await count('.msg-card.got'),7)
  assert.equal(await page.evaluate(() => writes.includes('app_state')),false)
  await go(hunt)
  await ready()
  assert.equal(await count('.msg-card.got'),7)
  await page.evaluate(() => { window.interruptAdd=true })
  await click('.msg-add-found-btn')
  await status('Couldn’t save')
  await go(hunt)
  await ready()
  assert.equal((await ids()).length,35)
  assert.equal(await count('.msg-card.got'),7)
  await page.evaluate(() => { window.failKey='app_state' })
  await click('.msg-add-found-btn')
  await status('Couldn’t save')
  assert.equal((await ids()).length,35)
  assert.equal(await count('.msg-card.got'),7)
  await page.evaluate(() => { window.failKey=null; writes.length=0 })
  await page.setOfflineMode(true)
  await page.evaluate(() => {
    const btn=document.querySelector('.msg-add-found-btn')
    btn.click()
    btn.click()
  })
  await status('Saved')
  assert.equal(await page.evaluate(() => writes.filter(k=>k==='app_state').length),1)
  await page.setOfflineMode(false)
  await go(hunt)
  await ready()
  assert.deepEqual(await ids(), fixture.slice(0,42).map(c=>c.id))
  assert.equal(await count('.msg-card.got'),0)
  console.log('PASS 161 printings, mounted',mounted,'scroll',scroll,'35 + 7, quota failures, retry, offline Add, duplicate click and reload')
  await page.evaluate(()=>scrollBy(0,1800))
  const anchor = await page.evaluate(()=>window.scrollY)
  await page.evaluate(()=>document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/settings'))
  await page.waitForSelector('.settings-view')
  await page.waitForSelector('.install-prompt .btn-primary')
  await click('.install-prompt .btn-primary')
  await page.waitForSelector('.install-prompt .modal')
  await page.goBack()
  await ready()
  await page.waitForFunction(y=>Math.abs(window.scrollY-y)<12, {}, anchor)
  console.log('PASS Sets → Track, reopen, preview focus and Back at', anchor)
  await page.goForward()
  await page.waitForSelector('.settings-view')
  await page.waitForSelector('.install-prompt')
  assert.equal(await count('.install-prompt .modal'), 0, 'install guide reopened after leaving the shelf')
  await go('/portfolio/'+large)
  await page.waitForSelector('.mobile-item-card')
  assert.ok(await count('.mobile-item-card')<60)
  await page.evaluate(() => scrollTo(0,document.body.scrollHeight))
  await page.waitForSelector('.mobile-item-card[data-window-index="1999"]')
  await page.focus('.mobile-item-card[data-window-index="1999"]')
  await page.evaluate(()=>scrollTo(0,0))
  await page.waitForSelector('.mobile-item-card[data-window-index="0"]')
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.windowIndex),'1999')
  await page.setViewport({ width:1280, height:900 })
  await page.waitForSelector('.table-wrap tr[data-window-index]')
  assert.ok(await count('.table-wrap tbody tr')<60)
  await click('.table-wrap thead input')
  await page.waitForFunction(() => document.querySelector('.bulk-count')?.textContent === '2000')
  await go('/booth/smoke')
  await page.waitForSelector('.be-item')
  assert.ok(await count('.be-item')<60)
  await page.evaluate(() => [...document.querySelectorAll('button')].find(b=>b.textContent.includes('From shelf')).click())
  await page.waitForSelector('.picker-list')
  await page.select('.modal-body select',large)
  await page.waitForFunction(()=>document.querySelector('.be-pick-all')?.innerText.includes('2000'))
  assert.ok(await count('.picker-row')<60)
  await page.$eval('.picker-list', el=>{el.scrollTop=el.scrollHeight})
  await page.waitForSelector('.picker-row[data-window-index="1999"]')
  await click('.picker-row[data-window-index="1999"] input')
  await page.waitForFunction(()=>document.querySelector('.modal-footer')?.innerText.includes('Add 1 listing'))
  console.log('PASS 2000 shelf rows, bulk selection, 599 listings and full picker')
  await go('/decks')
  await page.waitForFunction(()=>!!store('decks'))
  const deck = await page.evaluate(() => {
    const d=store('decks'), deck=d.createDeck('Fixture')
    d.addCardRaw(deck.id,{cardId:'smoke-large-36',name:'Printing 36',quantity:3,price:1.25})
    d.updateCardQuantity(deck.id,'smoke-large-36',4)
    return deck.id
  })
  await go('/decks')
  await page.waitForFunction(()=>!!store('decks'))
  const stats = await page.evaluate(id=>store('decks').getDeckStats(id),deck)
  assert.deepEqual([stats.ownedCards,stats.neededCards,stats.totalCost],[1,3,3.75])
  await go('/trade/analyzer')
  await page.waitForFunction(()=>!!store('trade'))
  await page.evaluate(()=>{
    const t=store('trade')
    for(let i=0;i<600;i++) t.addToSide(i%2?'A':'B',{name:'Trade '+i,price:1,quantity:1})
    t.setCash('A',125)
  })
  await page.waitForFunction(()=>document.querySelectorAll('.card-row').length===600)
  assert.equal(await page.evaluate(()=>store('trade').sideA.cashCents),125)
  assert.deepEqual(errors,[])
  console.log('PASS deck edit, ownership and cost after reload, 600 Trade rows and cash')
} finally {
  await browser?.close()
  await server.close()
}
