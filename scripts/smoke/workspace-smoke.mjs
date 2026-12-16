import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'

const fixtureBooth = {
  id: 'fixture-booth',
  name: 'Fixture Show',
  venue: 'Fixture Hall',
  table: 'B12',
  items: [{ id: 'fixture-listing', type: 'card', game: 'pokemon', name: 'Fixture chase card', qty: 2, price: 25 }],
}
const pack = value => gzipSync(JSON.stringify(value)).toString('base64url')
const chooser = '[data-workspace-picker]'
const switcher = '[data-workspace-switch]'
const CHOICE_KEY = 'rarebox_workspace'
const settings = {
  // Remove unrelated introductory prompts in these tests, not the TCG picker.
  rarebox_booth_tour_seen: '1',
  rarebox_x_follow_clicked: '1',
  rarebox_install_dismissed: '1',
}

export async function assertWorkspaceSmoke(browser, base) {
  async function run(width, fixture, test) {
    const context = await browser.createBrowserContext()
    const page = await context.newPage()
    try {
      await page.setViewport({ width, height: width < 500 ? 760 : 900, isMobile: width < 500 })
      await page.evaluateOnNewDocument(entries => {
        if (sessionStorage.getItem('workspace-fixture-booted')) return
        sessionStorage.setItem('workspace-fixture-booted', '1')
        for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value)
      }, { ...settings, ...fixture })
      await page.setRequestInterception(true)
      page.on('request', request => {
        const url = request.url()
        if (url.startsWith(base + '/') || url.startsWith('data:') || url.startsWith('blob:')) request.continue()
        else request.abort()
      })
      await test(page)
    } finally { await context.close() }
  }

  const open = (page, path = '/') => page.goto(base + path, { waitUntil: 'domcontentloaded' })
  const text = (page, selector, value) => page.waitForFunction(
    (sel, needle) => Array.from(document.querySelectorAll(sel)).some(x => x.textContent.includes(needle)),
    { timeout: 9000 }, selector, value,
  )
  const choose = async (page, role) => {
    const target = `[data-workspace-choice="${role}"]`
    await page.waitForSelector(target, { visible: true, timeout: 9000 })
    await page.click(target)
    await page.waitForFunction((key, choice) => localStorage.getItem(key) === choice, { timeout: 9000 }, CHOICE_KEY, role)
  }
  const pref = page => page.evaluate(key => localStorage.getItem(key), CHOICE_KEY)
  const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
  const show = (page, selector) => page.waitForSelector(selector, { visible: true, timeout: 9000 })

  await run(280, {}, async page => {
    await open(page)
    await show(page, chooser)
    assert.equal(await pref(page), 'pending')
    assert.equal(await page.$('.loader-overlay'), null, 'role chooser first')
    assert.ok(await noOverflow(page), '280px chooser scrolls horizontally')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await show(page, chooser)
    await choose(page, 'collector')
    await show(page, '.loader-overlay')
    await page.click('.loader-start')
    await page.waitForSelector('.loader-overlay', { hidden: true, timeout: 9000 })
    await show(page, switcher)
    assert.ok(await noOverflow(page), '280px Collector shell scrolls horizontally')
    await page.click(switcher)
    await choose(page, 'vendor')
    await text(page, 'h1', 'The Booth')
    assert.equal(new URL(page.url()).pathname, '/booth')
    assert.equal(await page.$('.loader-overlay'), null)
    await open(page)
    await text(page, 'h1', 'The Booth')
    assert.equal(await pref(page), 'vendor')
    assert.ok(await noOverflow(page), '280px Vendor shell scrolls horizontally')
    await show(page, '.vendor-tabbar a[href="/tools"]')
    await page.click('.vendor-tabbar a[href="/tools"]')
    await text(page, 'h1', 'All tools')
    assert.equal(await page.$$eval('.tool-row', rows => rows.length), 16)
    await page.click('.tool-row[href="/booth#wantlist"]')
    await show(page, '#wantlist')
    assert.equal(new URL(page.url()).hash, '#wantlist')
    assert.equal(await pref(page), 'vendor', 'tools must not switch roles')
  })
  console.log('✓ workspace first use, pending reload, TCG onboarding, switch, mobile All Tools and wantlist')

  await run(1024, { rarebox_booths: JSON.stringify([fixtureBooth]), rarebox_tcg_prefs: '[]' }, async page => {
    await open(page)
    await show(page, '.dashboard')
    assert.equal(await pref(page), null, 'established visitor stays on the old Collector default')
    assert.equal(await page.$(chooser), null)
    assert.ok(await noOverflow(page), '1024px Collector nav scrolls horizontally')
    await page.click(switcher)
    await choose(page, 'vendor')
    await text(page, '#booth-desk-heading', 'The Booth')
    await text(page, '.booth-desk-event', 'Fixture Show')
    await text(page, '.booth-desk-event', '$50')
    assert.equal(await page.$eval('.booth-desk-actions a', node => node.getAttribute('href')), '/booth/fixture-booth/table')
    await page.click('.booth-desk-actions a[href="/booth/fixture-booth"]')
    await page.waitForFunction(() => location.pathname === '/booth/fixture-booth')
    await show(page, switcher)
    await page.click(switcher)
    await choose(page, 'collector')
    await show(page, '.dashboard')
    assert.equal(await page.evaluate(() => localStorage.getItem('rarebox_booths')), JSON.stringify([fixtureBooth]))
    await open(page, '/booth/fixture-booth/table')
    await text(page, 'body', 'Fixture chase card')
    assert.equal(await page.$(switcher), null, 'Table Mode should remain bare')
    assert.equal(await pref(page), 'collector')
    const shelfId = await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('portfolio').portfolios[0].id)
    await open(page, '/shelf/' + encodeURIComponent(shelfId) + '?add=sealed&from=fixture')
    await text(page, '.modal h3', 'Add to Shelf')
    await page.waitForFunction(() => !new URLSearchParams(location.search).has('add'))
    assert.equal(new URLSearchParams(new URL(page.url()).search).get('from'), 'fixture')
    await text(page, '.modal label', 'Search by Set Name')
    assert.equal(await page.$('.modal .type-tabs'), null, 'sealed shortcut opens a fixed-type flow')

  })
  console.log('✓ owned legacy booth, native inventory and bare table survive role switches')

  await run(390, {}, async page => {
    const fragment = pack({
      v: 1,
      n: 'Incoming fixture booth',
      items: [['card', 'pokemon', 'fixture-1', 'Incoming fixture card', 'Fixture Set', '1', 2, 25, '']],
    })
    await open(page, '/booth#b=' + fragment)
    await text(page, 'body', 'Incoming fixture card')
    assert.equal(await page.$(chooser), null)
    assert.equal(await page.$('.loader-overlay'), null)
    assert.equal(await pref(page), null)
    const directory = pack({
      dv: 1,
      t: 'Incoming fixture directory',
      e: [['Incoming fixture booth', 'Fixture Hall', 1, 50, base + '/booth#b=' + fragment]],
    })
    await open(page, '/booth#d=' + directory)
    await text(page, 'body', 'Incoming fixture directory')
    assert.equal(await pref(page), null, 'share payload did not choose a role')
    assert.equal(await page.$(chooser), null)
  })
  console.log('✓ old direct buyer and directory links remain role-neutral')
}
