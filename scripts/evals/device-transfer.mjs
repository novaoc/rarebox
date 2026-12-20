import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { makeDeviceTransferBackup, prepareDeviceTransfer } from '../../src/utils/deviceTransfer.js'
import { base64ToBytes, FrameCollector, gunzip } from '../../src/utils/qrTransfer.js'
import { validateBackup } from '../../src/utils/backup.js'

const source = JSON.parse(readFileSync(new URL('./fixtures/backup-roundtrip.json', import.meta.url), 'utf8'))
const shelf = source.data.portfolios.portfolios[0]
shelf.items[0].cardData._lang = 'ja'
shelf.items[0].priceVariant = 'masterBall'
shelf.items[0].purchasePriceRecorded = true
shelf.items[0].cardData.images = { small: 'https://example.invalid/thumb.png' }
source.data.snapshots = source.data.portfolios.snapshots
source.data.booths = [{ id: 'synthetic-booth', name: 'Example booth', items: [] }]
source.data.journal = [{ id: 'synthetic-journal', deals: [] }]
source.data.trade = { sideA: { items: [structuredClone(shelf.items[0])] }, sideB: { items: [] } }

const complete = makeDeviceTransferBackup(source)
assert.deepEqual(complete.data.snapshots, source.data.snapshots)
assert.equal(complete.data.portfolios.snapshots, undefined, 'history is encoded once')
assert.equal(complete.data.priceCache, undefined)
assert.deepEqual(complete.data.booths, source.data.booths)
assert.deepEqual(complete.data.journal, source.data.journal)
assert.equal(complete.data.portfolios.portfolios[0].items[0].cardData._lang, 'ja')
assert.equal(complete.data.portfolios.portfolios[0].items[0].priceVariant, 'masterBall')
assert.equal(complete.data.portfolios.portfolios[0].items[0].purchasePriceRecorded, true)
assert.equal(complete.data.trade.sideA.items[0].cardData.images, undefined)
assert.ok(source.data.portfolios.snapshots && shelf.items[0].cardData.images, 'do not mutate full backup input')

const smaller = makeDeviceTransferBackup(source, { includeHistory: false })
assert.equal(smaller.data.snapshots, undefined)
assert.equal(smaller.data.portfolios.snapshots, undefined)
assert.equal(validateBackup(smaller), null)
const transfer = await prepareDeviceTransfer(source)
const collector = new FrameCollector()
for (const frame of transfer.frames.slice().reverse()) collector.feed(frame)
assert.equal(collector.done, true)
await assert.rejects(gunzip(collector.assemble(), 32), /Transfer too large/)
assert.deepEqual(JSON.parse(await gunzip(collector.assemble())), complete)
assert.deepEqual(JSON.parse(await gunzip(base64ToBytes(transfer.clipboard))), complete)
console.log('PASS offline QR frames, clipboard, exact local identity, and optional single-copy history')
