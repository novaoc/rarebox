import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

assert(process.env.PUPPETEER_EXECUTABLE_PATH, 'PUPPETEER_EXECUTABLE_PATH must point to Chrome')

const optionalKeys = ['rarebox_booths', 'rarebox_saved_shops', 'rarebox_wantlist', 'rarebox_booth_journal']
const oldSideData = {
  rarebox_booths: [{ id: 'old-booth', name: 'Old booth' }],
  rarebox_saved_shops: [{ id: 'old-shop', name: 'Old shop' }],
  rarebox_wantlist: [{ id: 'old-want', name: 'Old wish' }],
  rarebox_booth_journal: [{ id: 'old-journal', name: 'Old journal' }],
}
const oldCollection = {
  portfolios: [{ id: 'old-shelf', name: 'Old shelf', color: '#123456', items: [] }],
  activePortfolioId: 'old-shelf',
  settings: { currency: 'USD' },
}
const backup = {
  app: 'rarebox',
  version: 2,
  exportedAt: '2026-12-20T00:00:00Z',
  data: {
    portfolios: {
      portfolios: [{ id: 'new-shelf', name: 'New shelf', color: '#abcdef', items: [] }],
      activePortfolioId: 'new-shelf',
      settings: { currency: 'USD' },
    },
    decks: [{ id: 'new-deck', name: 'New deck', cards: [] }],
    booths: [{ id: 'new-booth', name: 'New booth' }],
    savedShops: [{ id: 'new-shop', name: 'New shop' }],
    wantlist: [{ id: 'new-want', name: 'New wish' }],
    journal: [{ id: 'new-journal', name: 'New journal' }],
  },
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0, watch: null } })
await server.listen()
let browser
try {
  const base = server.resolvedUrls.local[0]
  browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking'],
  })

  // Restore the same shelf/set identity. Otherwise stale per-checklist
  // rows can go unnoticed until the original shelf is imported again.
  const isolated = await browser.createBrowserContext()
  try {
    const page = await isolated.newPage()
    await page.goto(base + 'settings', { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia._s.get('portfolio')?.initialized)
    const result = await page.evaluate(async () => {
      const { default: db, saveState, saveHuntMarks, saveBackupState, loadState } = await import('/src/db.js')
      const shelf = hunt => ({ portfolios: [{ id: 's', items: [], masterSets: { set: { hunt } } }] })
      const marks = async () => (await loadState()).portfolios[0].masterSets.set.hunt
      await saveState(shelf({}))
      await saveHuntMarks('s', 'set', { old: 1 })
      const put = db.state.put
      db.state.put = function (row) {
        if (row.key === 'trade_state') throw new DOMException('Full', 'QuotaExceededError')
        return put.call(this, row)
      }
      const failed = await saveBackupState(shelf({ restored: 2 }), {})
      db.state.put = put
      const afterAbort = await marks()
      const saved = await saveBackupState(shelf({ restored: 2 }), {})
      return { failed, afterAbort, saved, afterRestore: await marks() }
    })
    assert.deepEqual(result, { failed: false, afterAbort: { old: 1 }, saved: true, afterRestore: { restored: 2 } })
    console.log('PASS backup replaces marks atomically and preserves prior marks on abort')
  } finally {
    await isolated.close()
  }

  async function runCase(flow, failure) {
    const context = await browser.createBrowserContext()
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setRequestInterception(true)
    page.on('request', req => req.url().startsWith(base) || req.url().startsWith('data:') ? req.continue() : req.abort())
    await page.evaluateOnNewDocument(({ oldCollection, oldSideData }) => {
      const nativeSetItem = Storage.prototype.setItem
      if (!sessionStorage.getItem('restoreFixtureSeeded')) {
        localStorage.setItem('rarebox_portfolios', JSON.stringify(oldCollection))
        localStorage.setItem('rarebox_settings', JSON.stringify(oldCollection.settings))
        localStorage.setItem('rarebox_decks', JSON.stringify([{ id: 'old-deck', name: 'Old deck', cards: [] }]))
        for (const [key, value] of Object.entries(oldSideData)) localStorage.setItem(key, JSON.stringify(value))
        sessionStorage.setItem('restoreFixtureSeeded', '1')
      }
      window.__restoreQuotaKeys = []
      Storage.prototype.setItem = function (key, value) {
        if (window.__restoreQuotaKeys.includes(key)) {
          throw new DOMException('Synthetic restore quota failure: ' + key, 'QuotaExceededError')
        }
        return nativeSetItem.call(this, key, value)
      }
    }, { oldCollection, oldSideData })
    page.on('dialog', dialog => dialog.accept())

    try {
      await page.goto(base + 'settings', { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('#backup input[type="file"]')
      await page.waitForFunction(() => {
        const app = document.querySelector('#app')?.__vue_app__
        const store = app?.config?.globalProperties?.$pinia?._s?.get?.('portfolio')
        return store?.initialized && store?.activePortfolioId === 'old-shelf'
      })

      if (failure === 'decks') await page.evaluate(() => { window.__restoreQuotaKeys = ['rarebox_decks'] })
      else await page.evaluate(keys => { window.__restoreQuotaKeys = keys }, optionalKeys)

      async function settingsImport() {
        await page.evaluate(payload => {
          const input = document.querySelector('#backup input[type="file"]')
          const transfer = new DataTransfer()
          transfer.items.add(new File([JSON.stringify(payload)], 'valid-backup.json', { type: 'application/json' }))
          input.files = transfer.files
          input.dispatchEvent(new Event('change', { bubbles: true }))
        }, backup)
      }
      async function transferImport() {
        await page.$$eval('#backup button', buttons => {
          const button = buttons.find(item => item.textContent.includes('Transfer'))
          if (!button) throw new Error('Transfer button missing')
          button.click()
        })
        await page.waitForSelector('.modal .sync-tab')
        await page.$$eval('.modal .sync-tab', buttons => buttons[1].click())
        await page.waitForSelector('textarea[placeholder^="Paste sync data"]')
        await page.$eval('textarea[placeholder^="Paste sync data"]', (element, payload) => {
          element.value = JSON.stringify(payload)
          element.dispatchEvent(new Event('input', { bubbles: true }))
        }, backup)
        await page.waitForSelector('.sync-preview')
        await page.$eval('.modal-footer .btn-primary', button => button.click())
      }

      if (failure === 'decks') {
        if (flow === 'settings') await settingsImport()
        else await transferImport()
        const selector = flow === 'settings' ? '.import-result.error' : '.sync-error'
        await page.waitForSelector(selector, { visible: true })
        const text = await page.$eval(selector, element => element.textContent)
        assert.match(text, /storage error/i)
        assert.match(text, /free up space/i)
        assert.match(text, /try again/i)
        assert.doesNotMatch(text, /invalid json/i)
        const preserved = await page.evaluate(async () => {
          const { loadState } = await import('/src/db.js')
          const state = await loadState()
          return {
            shelf: state?.portfolios?.[0]?.id,
            decks: JSON.parse(localStorage.getItem('rarebox_decks') || '[]').map(deck => deck.id),
          }
        })
        assert.equal(preserved.shelf, 'old-shelf')
        assert.deepEqual(preserved.decks, ['old-deck'])
      } else {
        const navigation = page.waitForNavigation({ waitUntil: 'domcontentloaded' })
        if (flow === 'settings') await settingsImport()
        else await transferImport()
        await navigation
        await page.waitForSelector('#backup .import-result.warning', { visible: true })
        for (const reload of [false, true]) {
          if (reload) {
            await page.reload({ waitUntil: 'domcontentloaded' })
            await page.waitForSelector('#backup .import-result.warning', { visible: true })
          }
          const text = await page.$eval('#backup .import-result.warning', element => element.textContent)
          for (const section of ['Booths', 'Saved shops', 'Wishlist', 'Journal']) {
            assert.match(text, new RegExp(section, 'i'))
          }
          assert.match(text, /skipped|could not save/i)
        }
        const state = await page.evaluate(async optionalKeys => {
          const { loadState } = await import('/src/db.js')
          const current = await loadState()
          return {
            shelf: current?.portfolios?.[0]?.id,
            decks: JSON.parse(localStorage.getItem('rarebox_decks') || '[]').map(deck => deck.id),
            optional: optionalKeys.map(key => JSON.parse(localStorage.getItem(key) || '[]')[0]?.id),
          }
        }, optionalKeys)
        assert.equal(state.shelf, 'new-shelf')
        assert.deepEqual(state.decks, ['new-deck'])
        assert.deepEqual(state.optional, ['old-booth', 'old-shop', 'old-want', 'old-journal'])
      }
      assert.deepEqual(errors, [])
      console.log('PASS', flow, failure)
    } finally {
      await context.close()
    }
  }

  for (const flow of ['settings', 'transfer']) {
    for (const failure of ['decks', 'skipped']) await runCase(flow, failure)
  }
} finally {
  await browser?.close()
  await server.close()
}
