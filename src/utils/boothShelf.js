/**
 * A listing references one physical lot, never a name, product ID or
 * printing. Two boxes of the same SKU can have different cost bases;
 * even identical grade labels can refer to completely different slabs.
 * No migration: old missing/ambiguous references must be reviewed.
 */
import { usePortfolioStore } from '../stores/portfolio.js'
import { listingToShelfItem } from './boothInventory.js'

export function syncOn(booth) {
  return booth?.syncShelf === true
}

function shelf(id) {
  return usePortfolioStore().portfolios.find(p => p.id === id)
}

export function ensureBoothShelf(booth) {
  if (!shelf(booth.shelfId)) {
    booth.shelfId = usePortfolioStore().createPortfolio('Booth: ' + (booth.name || 'My booth'), '#f59e0b').id
  }
  return booth.shelfId
}

export function linkedLot(booth, listing) {
  if (!syncOn(booth) || !listing.shelfItemId) return null
  return shelf(booth.shelfId)?.items.find(item => item.id === listing.shelfItemId) || null
}

// Reject stale, missing or formerly collapsed references instead of
// silently removing a different copy. Always check before logging cash.
export function canMoveListing(booth, listing) {
  if (!syncOn(booth)) return true
  const lot = linkedLot(booth, listing)
  return !!lot && (lot.quantity || 1) === (listing.qty || 1)
    && (lot.type || 'card') === (listing.type || 'card')
    && booth.items.filter(i => i.shelfItemId === listing.shelfItemId).length === 1
}

export function shelfAdd(booth, listing, { qty = null, purchasePrice = 0 } = {}) {
  if (!syncOn(booth)) return
  const id = ensureBoothShelf(booth)
  const created = usePortfolioStore().addItem(id, listingToShelfItem(listing, { purchasePrice, qty }))
  if (created) listing.shelfItemId = created.id
}

// The undo record lives only in memory, not in a QR, journal or public
// listing. Preserve original id, dates, cost, notes, certificate and finish.
export function shelfRemove(booth, listing, qty = 1) {
  const lot = linkedLot(booth, listing)
  if (!lot || (lot.quantity || 1) < qty) return null
  const snapshot = JSON.parse(JSON.stringify(lot))
  const left = (lot.quantity || 1) - qty
  const store = usePortfolioStore()
  if (left) store.updateItem(booth.shelfId, lot.id, { quantity: left })
  else store.removeItem(booth.shelfId, lot.id)
  return snapshot
}

export function restoreLot(booth, snapshot) {
  if (!snapshot) return !syncOn(booth)
  const dst = shelf(booth.shelfId)
  if (!dst) return false
  const store = usePortfolioStore()
  const hit = dst.items.find(i => i.id === snapshot.id)
  if (hit) {
    if (hit.quantity !== snapshot.quantity - 1) return false
    store.updateItem(dst.id, hit.id, { quantity: snapshot.quantity })
  } else {
    if (store.portfolios.some(p => p.items.some(i => i.id === snapshot.id))) return false
    store.updatePortfolio(dst.id, { items: [...dst.items, snapshot] })
  }
  return true
}

export function shelfSetQty(booth, listing) {
  const lot = linkedLot(booth, listing)
  if (!lot) return
  usePortfolioStore().updateItem(booth.shelfId, lot.id, { quantity: listing.qty })
}

// Current picker selects whole lots. Move the actual object so every
// field and any link to the original lot survives a round trip.
export function moveFromCurated(booth, srcShelfId, srcItem) {
  if (!syncOn(booth)) return
  const dstId = ensureBoothShelf(booth)
  if (srcShelfId === dstId) return { shelfItemId: srcItem.id }
  if (usePortfolioStore().moveItem(srcShelfId, srcItem.id, dstId)) {
    return { shelfItemId: srcItem.id, srcShelfId }
  }
}

// Delisting is not a sale. Purchases without a previous home stay on
// the booth shelf as unlisted inventory available to list again.
export function returnToSource(booth, listing) {
  if (!syncOn(booth) || !listing.srcShelfId) return true
  return usePortfolioStore().moveItem(booth.shelfId, listing.shelfItemId, listing.srcShelfId)
}

export function reclaimFromSource(booth, listing) {
  if (!syncOn(booth) || !listing.srcShelfId) return true
  return usePortfolioStore().moveItem(listing.srcShelfId, listing.shelfItemId, booth.shelfId)
}

export function syncAll(booth) {
  if (!syncOn(booth)) return
  for (const listing of booth.items || []) {
    if (!listing.shelfItemId) shelfAdd(booth, listing)
  }
}
