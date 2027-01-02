// Run after npm run build. Starts with a clean browser and no installed simulator.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'
import { deckShareUrl, DECK_GAMES } from '../../src/utils/deckShare.js'
import played from '../../src/data/pokemonPlayedDeck.json' with { type: 'json' }

const folder = await mkdtemp(join(tmpdir(), 'deck-smoke-'))
const server = await preview({ preview: { host: '127.0.0.1', port: 0, cors: false } })
const base = new URL(server.resolvedUrls.local[0]).origin
const downloads = []
server.httpServer.prependListener('request', (req) => {
  if (req.url.startsWith('/simulation/')) downloads.push(req.url)
})
const browser = await puppeteer.launch({
  executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
  headless: true,
  args: ['--no-sandbox', '--disable-background-networking'],
})
const page = await browser.newPage()
const cdp = await page.createCDPSession()
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
// During the mobile route fade the fixed navigation may still cover the sheet.
// Wait for a real hit target before sending a pointer event.
async function clickVisible(selector) {
  await page.waitForFunction(
    (selector) => {
      const el = document.querySelector(selector)
      if (!el || el.disabled) return false
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    },
    {},
    selector,
  )
  await page.click(selector)
}
const open = async () => {
  await page.waitForSelector('[data-battle]:enabled')
  await page.$eval('[data-battle]', (el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await clickVisible('[data-battle]')
  await page.waitForSelector('.sim[open]')
  assert.ok(await page.$eval('.sim', (el) => el.scrollWidth <= el.clientWidth + 1))
}
const close = () => page.click('[aria-label="Close simulator"]')
const errors = []
let holdGraph = false,
  held
page.on('pageerror', (e) => errors.push(e.name))
await page.setRequestInterception(true)
page.on('request', (req) => {
  if (holdGraph && req.url().endsWith('.onnx')) {
    held = req
    return
  }
  if (req.method() !== 'GET') errors.push(req.method())
  if (req.url().startsWith(base + '/') || req.url().startsWith('data:') || req.url().startsWith('blob:'))
    return req.continue()
  return req.abort()
})
async function run(name, seed) {
  const before = await page.evaluate(() => localStorage.getItem('rarebox_decks'))
  assert.equal(await page.$('.sim input[type=file]'), null)
  await page.waitForSelector('[data-run]:enabled')
  await page.$eval(
    '[aria-label=Seed]',
    (el, n) => {
      el.value = n
      el.dispatchEvent(new Event('input'))
    },
    seed,
  )
  await page.click('[data-run]')
  await page.waitForSelector('[data-export]', { timeout: 150000 })
  assert.match(await page.$eval('[data-status]', (el) => el.textContent), /Finished/)
  await page.click('[data-export]')
  const replay = join(folder, 'rarebox-replay-' + seed + '.json')
  let data
  for (let i = 0; i < 100 && !data; i++) {
    await sleep(100)
    data = await readFile(replay, 'utf8').catch(() => null)
  }
  const { rows, pair, manifest } = JSON.parse(data)
  assert.equal(pair[0], '30015')
  assert.equal(rows.length, 4)
  assert.ok(rows.every((g) => g.scored.every((n) => n > 0) && !['cap', 'error'].includes(g.reason)))
  assert.equal(await page.evaluate(() => localStorage.getItem('rarebox_decks')), before)
  execFileSync(process.execPath, ['scripts/simulator/replay.mjs', replay])
  console.log(
    'PASS',
    name,
    pair,
    rows.map((g) => g.reason),
  )
  return manifest.modelSha256
}
try {
  await page.setViewport({ width: 390, height: 844 })
  await page.goto(base + '/favicon.svg')
  await page.evaluate(() => {
    for (const [k, v] of Object.entries({
      workspace_v1: { role: 'collector' },
      tcg_prefs: ['pokemon'],
      card_db_ready: 1,
      decks: [],
      booths: [],
    })) {
      localStorage.setItem('rarebox_' + k, JSON.stringify(v))
    }
  })
  for (const game of Object.keys(DECK_GAMES).filter((k) => k !== 'pokemon')) {
    const other = {
      id: game,
      game,
      name: 'Other game',
      cards: [{ name: 'Card', cardId: 'example', quantity: 1 }],
    }
    await page.evaluate((deck) => localStorage.setItem('rarebox_decks', JSON.stringify([deck])), other)
    for (const url of [base + '/decks/' + game, await deckShareUrl(other, base)]) {
      await page.goto(url)
      await page.waitForSelector('.deck-builder-actions')
      assert.equal(await page.$('[data-battle]'), null)
    }
  }
  await page.evaluate(() => localStorage.setItem('rarebox_decks', '[]'))
  await page.goto(base + '/decks')
  await page.waitForSelector('.deck-header-actions button')
  await page.click('.deck-header-actions button')
  await page.waitForSelector('.modal-body input')
  await page.type('.modal-body input', 'Example')
  await clickVisible('.modal-footer .btn-primary')
  await open()
  await page.waitForSelector('[data-gate-blocked]')
  assert.equal(await page.$('[data-run]'), null)
  await page.click('.sim section button')
  await page.select('[aria-label=Opponent]', '32032')
  const gaps = await page.$eval('[data-gate-blocked]', (el) => el.textContent)
  for (const k of ['DLR-94', 'DLR-95', 'CRI-82']) assert.ok(gaps.includes(k))
  assert.equal(await page.$('[data-run]'), null)
  await page.select('[aria-label=Opponent]', '30163')
  await page.waitForSelector('[data-download]')
  await page.click('[data-decline]')
  await page.waitForSelector('.sim', { hidden: true })
  assert.deepEqual(downloads, [])
  await open()
  await page.waitForSelector('[data-download]')
  assert.deepEqual(downloads, [])
  // Stop a real transfer after the manifest but before the graph arrives.
  holdGraph = true
  await page.click('[data-download]')
  await page.waitForFunction(() => document.querySelector('progress')?.value > 0)
  await page.click('[data-stop-download]')
  await page.waitForSelector('.sim [role=alert]')
  holdGraph = false
  await held?.abort().catch(() => {})
  assert.equal(
    await page.evaluate(async () => (await (await caches.open('rarebox-simulator-v1')).keys()).length),
    0,
  )
  downloads.length = 0
  await page.click('[data-download]')
  await page.waitForSelector('[data-ready]')
  assert.equal(downloads.length, 5)
  const hash = await run('new', 424301)
  assert.ok(
    downloads.includes(
      '/simulation/policy-' +
        (await page.$eval('[data-ready]', (el) => el.textContent.split('·')[1].trim())) +
        '-' +
        hash +
        '.onnx',
    ),
  )
  await close()
  await page.reload()
  await open()
  await page.waitForSelector('[data-ready]')
  await run('saved', 424303)
  await close()
  await page.click('[aria-label="Decrease Dreepy"]')
  await open()
  assert.ok(await page.$('[data-gate-blocked]'))
  await close()
  for (const [i, link] of [await deckShareUrl(played, base), base + '/d/a1'].entries()) {
    await page.goto(link)
    await page.waitForSelector('.shared .deck-card-row')
    await open()
    await page.waitForSelector('[data-ready]')
    await run('share', 424304 + i)
    await close()
  }
  assert.equal(downloads.length, 5, 'warm runs must not refetch bytes')
  // A damaged current entry and an old-version entry must both require consent.
  for (const change of ['corrupt', 'outdated']) {
    const before = downloads.length
    await page.evaluate(async (change) => {
      const cache = await caches.open('rarebox-simulator-v1')
      const graph = (await cache.keys()).find((r) => r.url.endsWith('.onnx'))
      if (change === 'corrupt') await cache.put(graph, new Response('damaged'))
      else {
        await cache.put('/simulation/policy-previous.onnx', await cache.match(graph))
        await cache.delete(graph)
      }
    }, change)
    await open()
    await page.waitForSelector('[data-download]')
    assert.equal(downloads.length, before)
    await page.click('[data-download]')
    await page.waitForSelector('[data-ready]')
    assert.equal(downloads.length, before + 1)
    assert.ok(downloads.at(-1).endsWith(hash + '.onnx'))
    await close()
  }
  {
    await open()
    await page.waitForSelector('[data-ready]')
    await page.select('[aria-label=Games]', '100')
    await page.click('[data-run]')
    await page.waitForFunction(() => document.querySelector('[data-status]').textContent.includes('Playing'))
    await page.click('[data-cancel]')
    assert.match(await page.$eval('[data-status]', (el) => el.textContent), /Cancelled/)
    await close()
    await server.close()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('.shared .deck-card-row')
    await open()
    await run('offline', 424306)
  }
  assert.deepEqual(errors, [])
  console.log('PASS opt-in, cached simulation, repair, shares, cancellation and offline replay')
} finally {
  await browser.close()
  if (server.httpServer.listening) await server.close()
  await rm(folder, { recursive: true, force: true })
}
