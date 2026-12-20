import { buildFrames, bytesToBase64, CHUNK_SIZE, gzip } from './qrTransfer.js'

const MAX_SCANNABLE_FRAMES = 300
export const MAX_CLIPBOARD_BYTES = 8 * 1024 * 1024
// Bound in-memory transfer expansion on phones. Full file backups remain
// available when an unusually large history will not fit.
export const MAX_TRANSFER_BYTES = 128 * 1024 * 1024

/** Keep full holding identity and local journal data; only trim refetchable card images/caches. */
export function makeDeviceTransferBackup(payload, { includeHistory = true } = {}) {
  const { snapshots: topSnapshots, priceCache, portfolios, ...fields } = payload.data
  const snapshots = topSnapshots ?? portfolios?.snapshots
  const scope = Array.isArray(portfolios) ? portfolios : { ...portfolios }
  if (!Array.isArray(scope)) delete scope.snapshots
  // Clone only the selected fields. History may be large: don't copy it
  // twice (or even once in compact mode) before it is compressed.
  const data = JSON.parse(JSON.stringify({
    ...payload,
    data: { ...fields, portfolios: scope, ...(includeHistory && snapshots ? { snapshots } : {}) },
  }))
  const state = data.data.portfolios
  const shelves = Array.isArray(state) ? state : state?.portfolios
  const slim = items => {
    for (const item of Array.isArray(items) ? items : []) {
      if (item.cardData) delete item.cardData.images
    }
  }
  for (const shelf of shelves || []) slim(shelf.items)
  const trade = data.data.trade
  if (trade) {
    slim(trade.sideA?.items)
    slim(trade.sideB?.items)
  }
  return data
}

export async function prepareDeviceTransfer(payload, options) {
  const backup = makeDeviceTransferBackup(payload, options)
  const json = JSON.stringify(backup)
  if (new Blob([json]).size > MAX_TRANSFER_BYTES) throw new Error('Use a file backup')
  const bytes = await gzip(json)
  // At 400 ms/frame a full 300-frame cycle already takes two minutes.
  // Don't show a broken or impractically long QR for large histories.
  const frames = bytes.length <= MAX_SCANNABLE_FRAMES * CHUNK_SIZE ? buildFrames(bytes) : []
  return {
    bytes: bytes.length,
    frames,
    clipboard: bytes.length <= MAX_CLIPBOARD_BYTES ? bytesToBase64(bytes) : '',
  }
}
