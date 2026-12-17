import { discoverSlabGuide } from '../services/priceServer.js'
import { canFindAutomaticSlabGuide, guidePriceUpdate, slabIdentityKey } from './gradedGuide.js'

/** Used by both new adds and ordinary shelf refresh, not a periodic crawler.
 * Re-read the item after waiting; never overwrite a manual edit, changed
 * grade, explicit guide selection, deleted item, or card moved elsewhere. */
export async function connectAutomaticSlabGuide(store, shelfId, slab) {
  if (!canFindAutomaticSlabGuide(slab)) return false
  const findCurrent = () => store.portfolios.find(p => p.id === shelfId)?.items.find(i => i.id === slab.id)
  const key = slabIdentityKey(slab)
  const isSameUnlinked = current => canFindAutomaticSlabGuide(current) && slabIdentityKey(current) === key
  if (!isSameUnlinked(findCurrent())) return false

  const quote = await discoverSlabGuide(slab)
  if (!quote || !isSameUnlinked(findCurrent())) return false
  store.updateItem(shelfId, slab.id, guidePriceUpdate(quote))
  return true
}
