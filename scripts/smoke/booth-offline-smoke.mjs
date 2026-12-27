
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import puppeteer from 'puppeteer-core'
import { boothFromLocation, boothToUrl, decodeBoothBytes, decodeDirectoryBytes, directoryFromLocation, directoryToUrl } from '../../src/utils/booth.js'
import { FrameCollector } from '../../src/utils/qrTransfer.js'

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
assert(executablePath, 'Set PUPPETEER_EXECUTABLE_PATH to a Chrome executable')
assert(existsSync('dist/sw.js'), 'Run npm run build before this smoke')
const dir = await mkdtemp(join(tmpdir(), 'rarebox-booth-offline-'))
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  const file = resolve('dist', '.' + path)
  const type = ({ js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml' })[path.split('.').pop()]
  if (path !== '/' && existsSync(file) && type) {
    res.setHeader('Content-Type', type)
    return createReadStream(file).pipe(res)
  }
  if (path.includes('.') && path !== '/index.html') { res.writeHead(404); return res.end() }
  res.setHeader('Content-Type', 'text/html')
  return createReadStream('dist/index.html').pipe(res)
})
await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
const base = 'http://127.0.0.1:' + server.address().port
const browser = await puppeteer.launch({
  executablePath, headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 390, height: 844 })
  page.setDefaultTimeout(12000)
  const shortRequests = []
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.setRequestInterception(true)
  let legacyDestination
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.origin === base || url.protocol === 'blob:') return void req.continue()
    if (url.hostname === 'tinyurl.com' || url.hostname === 'da.gd') {
      shortRequests.push(url.pathname)
      const body = url.hostname === 'tinyurl.com' ? 'https://tinyurl.com/test-qr'
        : url.pathname.startsWith('/coshorten/') ? legacyDestination : 'https://da.gd/test-qr'
      return void req.respond({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body })
    }
    void req.abort()
  })
  const items = Array.from({ length: 85 }, (_, i) => {
    const hash = createHash('sha256').update(String(i)).digest('hex')
    return { type: 'card', game: 'pokemon', cardId: hash, name: 'Synthetic ' + i + ' ' + hash.slice(0, 20), setName: 'Test Set', number: String(i), price: i + 1, qty: 1 }
  })
  const small = { id: 'qr-small', name: 'Small QR Test', items: items.slice(0, 1) }
  const large = { id: 'qr-large', name: 'Large QR Test', items, binders: [{ id: 'test-binder', name: 'One card', rule: { pmax: 1 } }] }
  const { id: _drop, ...savedBooth } = large
  legacyDestination = await boothToUrl(small, base)
  await page.evaluateOnNewDocument((fixtures, saved) => {
    if (!localStorage.getItem('qr-test-seeded')) {
      localStorage.setItem('rarebox_booths', JSON.stringify(fixtures))
      localStorage.setItem('rarebox_saved_shops', JSON.stringify(saved))
      localStorage.setItem('qr-test-seeded', '1')
    }
  }, [small, large], [{ id: 'saved-qr', savedAt: '2026-12-01', booth: savedBooth }])
  const goto = path => page.goto(base + path, { waitUntil: 'domcontentloaded' })
  const waitBooths = () => page.waitForSelector('.booth-card-actions')
  const openShare = index => page.evaluate(i => {
    const card = document.querySelectorAll('.booth-card-actions')[i]
    ;[...card.querySelectorAll('button')].find(b => b.textContent.trim() === 'Share').click()
  }, index)
  const button = (str) => '::-p-text(' + str + ')'
  const click = str => page.locator(button(str)).click()
  const visible = sel => page.waitForSelector(sel, { visible: true })
  const jsqr = createRequire(import.meta.url)('jsqr')
  const readQR = async (sel) => {
    const [data, width, height] = await page.evaluate(sel => {
      const c = document.querySelector(sel)
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
      let binary = ''
      for (let i = 0; i < data.length; i += 16384) binary += String.fromCharCode(...data.subarray(i, i + 16384))
      return [btoa(binary), c.width, c.height]
    }, sel)
    const qr = jsqr(Uint8ClampedArray.from(Buffer.from(data, 'base64')), width, height, { inversionAttempts: 'dontInvert' })
    return qr ? { text: qr.data, bytes: qr.binaryData } : null
  }
  async function frames(sel) {
    const collector = new FrameCollector()
    const deadline = Date.now() + 10000
    while (!collector.done && Date.now() < deadline) {
      const code = await readQR(sel)
      if (code?.bytes) collector.feed(Uint8Array.from(code.bytes))
      if (!collector.done) await new Promise(r => setTimeout(r, 95))
    }
    assert(collector.done && collector.total > 1, 'Decode every animated QR frame from the canvas')
    return collector.assemble()
  }

  await goto('/booth')
  await waitBooths()
  await page.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 20000 })
  await openShare(1)
  await visible('.share-frame-info')
  assert.equal((await decodeBoothBytes(await frames('.qr-canvas'))).items.length, 85)
  assert.deepEqual(shortRequests, [])
  await click('Shorten for socials')
  await visible('.share-link-short')
  assert.deepEqual(shortRequests, ['/api-create.php'])
  await click('Show online short-link QR')
  await page.waitForFunction(() => document.querySelector('.share-hint')?.innerText.includes('TinyURL'))
  assert.equal((await readQR('.qr-canvas')).text, 'https://tinyurl.com/test-qr')
  await page.setOfflineMode(true)
  await visible('.share-frame-info')
  assert.equal((await decodeBoothBytes(await frames('.qr-canvas'))).items.length, 85)
  await page.setOfflineMode(false)
  assert(await page.$eval('.share-frame-info', el => el.getBoundingClientRect().height > 0))
  assert.deepEqual(shortRequests, ['/api-create.php'])
  await page.select('.share-scope select', 'test-binder')
  await page.waitForFunction(() => document.querySelector('.share-hint')?.innerText.includes('Single QR'))
  assert.equal((await boothFromLocation((await readQR('.qr-canvas')).text)).items.length, 1)
  await click('Done')
  console.log('PASS large QR and binder decode, explicit static shortening, offline fallback and no auto-upload on reconnect')

  await page.setOfflineMode(true)
  await goto('/booth')
  await waitBooths()
  await openShare(0)
  await page.waitForFunction(() => document.querySelector('.share-hint')?.innerText.includes('Single QR'))
  assert.equal((await boothFromLocation((await readQR('.qr-canvas')).text)).name, small.name)
  const cd = await page.createCDPSession()
  await cd.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dir })
  await click('Download as picture')
  let image
  for (let i = 0; i < 40 && !image; i++) {
    image = (await readdir(dir)).find(f => f.endsWith('.png'))
    if (!image) await new Promise(r => setTimeout(r, 100))
  }
  assert(image, 'Small-booth offline poster must download as a PNG')
  assert.equal((await readFile(join(dir, image))).subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  await click('Done')
  console.log('PASS cached production shell reload and native-camera QR + PNG export while fully offline')

  await click('Share list')
  await click('Build directory')
  await visible('.share-frame-info')
  const directoryUrl = await page.$eval('.share-link-input', el => el.value)
  const directory = await decodeDirectoryBytes(await frames('.qr-canvas'))
  assert.equal(directory.entries[0].ref, (await directoryFromLocation(directoryUrl)).entries[0].ref)
  assert.equal((await boothFromLocation(directory.entries[0].ref)).items.length, 85)
  await page.setOfflineMode(false)
  await click('Make compact online directory')
  await click('Show self-contained directory')
  assert.deepEqual(shortRequests, ['/api-create.php', '/shorten'])
  assert.equal(await page.$eval('.share-link-input', el => el.value), directoryUrl)
  await click('Done')
  const oldRef = await directoryToUrl('Legacy directory', [{ name: small.name, ref: 'dgd:test-qr', count: 1 }], base)
  await page.setOfflineMode(true)
  await goto('/booth' + new URL(oldRef).hash)
  await visible('::-p-text(Internet needed)')
  assert(await page.$eval('.shop-actions button', el => el.disabled))
  assert.deepEqual(shortRequests, ['/api-create.php', '/shorten'])
  await page.setOfflineMode(false)
  await page.waitForFunction(() => !document.querySelector('.shop-actions button')?.disabled)
  await click('Add all to saved shops')
  await visible('::-p-text(Saved)')
  await page.setOfflineMode(true)
  await goto('/booth' + new URL(directoryUrl).hash)
  // A hash-only navigation can leave the previous, already saved directory
  // visible during the route transition. Wait for its replacement to be ready.
  await page.waitForFunction(() => {
    const actions = document.querySelectorAll('.shop-actions button:first-child')
    return actions.length === 1 && !actions[0].disabled && document.body.innerText.includes('Large QR Test')
  })
  await click('Add all to saved shops')
  await visible('::-p-text(Saved)')
  assert.deepEqual(shortRequests, ['/api-create.php', '/shorten', '/coshorten/test-qr'])
  console.log('PASS animated offline directory export/import, opt-in compact directory, legacy pending until reconnect')

  await goto('/booth/qr-large/table')
  await click('Live QR')
  await visible('.blq-frames')
  assert.equal((await decodeBoothBytes(await frames('.blq-qr'))).items.length, 85)
  await click('Only have a phone camera? Start here')
  await visible('.blq-guide')
  assert.equal((await readQR('.blq-qr')).text, base + '/booth?scan=1')
  await page.setOfflineMode(false)
  await click('Ready')
  await visible('.blq-frames')
  assert.equal((await decodeBoothBytes(await frames('.blq-qr'))).items.length, 85)
  assert.deepEqual(shortRequests, ['/api-create.php', '/shorten', '/coshorten/test-qr'])
  assert.deepEqual(errors, [])
  console.log('PASS kiosk frame decode, camera entry guide, and no upload or animation loss across reconnect')
} finally {
  await browser.close()
  await new Promise(resolve => server.close(resolve))
  await rm(dir, { recursive: true, force: true })
}
