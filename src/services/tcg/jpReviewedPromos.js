import reviewed from '../../data/jp-reviewed-promos.json' with { type: 'json' }

// Stable lookup of the exact pre-reviewed Japanese promo records. Their
// collector-coordinate price/variant maps are not product-SKU evidence.
const normalize = value => String(value ?? '').trim().toLowerCase()
const collector = value => normalize(value).split('/')[0].replace(/^0+(?=\d)/, '')
const coordinates = new Map(), native = new Map(), sets = new Map()
for (const [setId, number, name, productId] of reviewed.rows) {
  const item = Object.freeze({ setId, number, name, sku: String(productId) })
  coordinates.set(normalize(setId) + ':' + collector(number), item)
  native.set(normalize(setId + '-' + number), item)
  const set = normalize(setId)
  if (!sets.has(set)) sets.set(set, [])
  sets.get(set).push(item)
}

export const reviewedJpPromoAt = (setId, number) => coordinates.get(normalize(setId) + ':' + collector(number))
export function reviewedJpPromoById(id) {
  const key = normalize(id)
  const exact = native.get(key)
  if (exact) return exact
  const padded = /^(m-p|sv-p)-(\d{1,3})$/.exec(key)
  return padded ? reviewedJpPromoAt(padded[1], padded[2]) : undefined
}
export const reviewedJpPromosInSet = setId => sets.get(normalize(setId)) || []
