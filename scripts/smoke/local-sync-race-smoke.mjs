import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

assert(process.env.PUPPETEER_EXECUTABLE_PATH, 'PUPPETEER_EXECUTABLE_PATH must point to Chrome')
const payload = gzipSync(JSON.stringify({
  app: 'rarebox',
  version: '1.1.0',
  exportedAt: '2026-12-19T00:00:00Z',
  data: {
    portfolios: [{ id: 'sync-shelf', name: 'Sync shelf', color: '#fff', items: [] }],
    activePortfolioId: 'sync-shelf',
    settings: { currency: 'USD' },
  },
})).toString('base64')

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
  const page = await browser.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', req => req.url().startsWith(base) || req.url().startsWith('data:') ? req.continue() : req.abort())
  await page.evaluateOnNewDocument(() => {
    const NativeDecompressionStream = window.DecompressionStream
    window.__decompressGate = new Promise(resolve => { window.__releaseDecompress = resolve })
    window.DecompressionStream = class {
      constructor(format) {
        const stream = new NativeDecompressionStream(format)
        this.writable = stream.writable
        this.readable = stream.readable.pipeThrough(new TransformStream({
          transform: async (chunk, controller) => {
            window.__decompressStarted = true
            await window.__decompressGate
            controller.enqueue(chunk)
          },
        }))
      }
    }
  })

  await page.goto(base + 'settings', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#backup button')
  const openTransfer = async () => {
    await page.$$eval('#backup button', buttons => {
      const button = buttons.find(item => item.textContent.includes('Transfer'))
      if (!button) throw new Error('Transfer button missing')
      button.click()
    })
    await page.waitForSelector('.modal .sync-tab')
    await page.$$eval('.modal .sync-tab', buttons => buttons[1].click())
    await page.waitForSelector('textarea[placeholder^="Paste sync data"]')
  }
  const setInput = async value => {
    await page.$eval('textarea[placeholder^="Paste sync data"]', (element, text) => {
      element.value = text
      element.dispatchEvent(new Event('input', { bubbles: true }))
    }, value)
  }

  await openTransfer()
  await setInput(payload)
  await page.waitForFunction(() => window.__decompressStarted === true)
  await setInput('')
  await page.evaluate(() => window.__releaseDecompress())
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 50)))
  assert.equal(await page.$('.sync-preview'), null, 'A cleared input must not show the old import preview')
  assert.equal(await page.$('.sync-error'), null, 'A cleared input must not show an old parse error')
  assert.equal(await page.$eval('.modal-footer .btn-primary', button => button.disabled), true)

  // Pasting while the permission prompt is outstanding must cancel the
  // old camera request, even if the permission is granted later.
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
      window.finishCamera = () => resolve({
        getTracks: () => [{ stop: () => { window.trackStopped = true } }],
      })
    })
  })
  await page.click('.sync-scan-btn')
  await page.waitForFunction(() => !!window.finishCamera)
  await setInput(payload)
  await page.waitForSelector('.sync-preview')
  await page.evaluate(() => window.finishCamera())
  await page.evaluate(() => new Promise(requestAnimationFrame))
  assert.equal(await page.evaluate(() => window.trackStopped), true, 'late camera stream was not released')
  assert.equal(await page.$('.sync-error'), null, 'late camera result replaced the pasted payload')
  assert.match(await page.$eval('.sync-preview', element => element.innerText), /1 shelf/)
  await page.$eval('.modal-footer .btn-secondary', element => element.click())
  await page.waitForSelector('.modal', { hidden: true })

  await openTransfer()
  assert.equal(await page.$('.sync-preview'), null, 'Reopening must not restore a cleared preview')
  assert.equal(await page.$('.sync-error'), null, 'Reopening must not restore an old parse error')
  assert.deepEqual(errors, [])
  console.log('PASS local sync cancels stale decompression after clear, keeps valid input, and reopens clean')
} finally {
  await browser?.close()
  await server.close()
}
