/**
 * Exact, read-only recovery for old shelf lots without a TCGplayer SKU.
 * Matches only already-published catalogue metadata. It neither reprices nor
 * mutates the lot, and does not send the name, UPC, links or SKU off-device.
 */
import { loadSealedIdentityCatalog } from './sealedIndex.js'

const skuRe = /^[1-9]\d{0,15}$/
const canonical = value => typeof value === 'string'
  ? value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase() : ''
const jpSuffix = /\s*\(jp\)$/i
const exactName = value => canonical(value).replace(jpSuffix, '')
// Only a known catalogue era code preceding the complete set title. Do not
// strip an arbitrary prefix, title punctuation, numbers or edition markers.
const pokemonGroupTag = /^(?:(?:sv|swsh|sm|xy|bw|hgss|dp|pl|ex|me)\d{0,2}[a-z]?)\s*:\s*/
const sameGroup = (wanted, actual, game) => wanted === actual
  || (game === 'pokemon' && !pokemonGroupTag.test(wanted) && actual.replace(pokemonGroupTag, '') === wanted)

function normalizeUpc(value) {
  const code = String(value ?? '').trim()
  return /^(?:\d{8}|\d{12,14})$/.test(code) ? code.padStart(14, '0') : ''
}

// Recognize exact HTTPS provider identity only. A PriceCharting id, page
// slug, untrusted host or a generic cardId is not a TCGplayer product id.
function linkId(value, image = false) {
  try {
    const link = new URL(value)
    if (link.protocol !== 'https:' || link.port || link.username || link.password) return null
    if (image) {
      return link.hostname === 'tcgplayer-cdn.tcgplayer.com'
        ? /^\/product\/([1-9]\d{0,15})(?:_(?:200w|400w|in_200x200))\.jpg$/.exec(link.pathname)?.[1] || null
        : null
    }
    if (!['tcgplayer.com', 'www.tcgplayer.com'].includes(link.hostname)) return null
    return /^\/product\/([1-9]\d{0,15})(?:\/[^/]+)?\/?$/.exec(link.pathname)?.[1] || null
  } catch { return null }
}

function identityFields(item) {
  // Existing explicitly stored IDs never get rematched or replaced.
  if (item?.type !== 'sealed' || String(item.tcgplayerId ?? '').trim()) return null
  const game = item.game === 'magic' ? 'mtg' : item.game || 'pokemon'
  const fullNames = [item.name, item.cardData?.name].map(canonical).filter(Boolean)
  const fullGroups = [item.setName, item.cardData?.set?.name].map(canonical).filter(Boolean)
  const languages = [item._lang, item.cardData?._lang].filter(Boolean)
  if ([...fullNames, ...fullGroups].some(text => jpSuffix.test(text))) languages.push('ja')
  if (new Set(languages).size > 1 || languages.some(lang => lang !== 'en' && lang !== 'ja')) return null
  const lang = languages[0] || null
  // This change is not a new Japanese One Piece catalogue or provider path.
  if (game === 'one-piece' && lang === 'ja') return null
  const groupNames = fullGroups.map(exactName).filter(Boolean)
  const names = fullNames.map(exactName).filter(Boolean)
  const urls = [item.tcgplayerUrl, item.productUrl, item.pcUrl].map(value => linkId(value)).filter(Boolean)
  const pictures = [item.imageUrl, item.cardData?.images?.small].map(value => linkId(value, true)).filter(Boolean)
  const ids = new Set([...urls, ...pictures])
  if (ids.size > 1) return null
  const upc = normalizeUpc(item.upc)
  if (String(item.upc ?? '').trim() && !upc) return null
  return { game, lang, names, groupNames, linkId: [...ids][0] || null, authoritativeLink: urls.length > 0, upc }
}

function match(fields, catalog) {
  if (!fields || !Array.isArray(catalog)) return null
  const { game, lang, names, groupNames, linkId: id, authoritativeLink, upc } = fields
  const rows = catalog.filter(row => row.game === game && skuRe.test(String(row.id)))
  const correctScope = row => (!lang || row.lang === lang) && !(game === 'one-piece' && row.lang === 'ja')
  const metadataAgrees = row => names.every(name => name === exactName(row.name))
    && groupNames.every(group => sameGroup(group, exactName(row.set), game))
    && (!upc || normalizeUpc(row.upc) === upc)
  const exactTuple = names.length > 0 && groupNames.length > 0
  const finish = (candidates, method) => {
    const row = candidates[0]
    return candidates.length === 1 && correctScope(row) && metadataAgrees(row)
      ? { game: row.game, lang: row.lang, sku: String(row.id), method } : null
  }
  if (id) {
    // A CDN thumbnail alone can be the art for the wrong SKU. Require the
    // complete exact catalogue tuple in addition to that thumbnail.
    return authoritativeLink || exactTuple ? finish(rows.filter(row => String(row.id) === id), 'provider-id') : null
  }
  if (upc) {
    const possible = rows.filter(row => (!lang || row.lang === lang) && normalizeUpc(row.upc) === upc)
    // When no language is saved in a bilingual catalogue, require the exact
    // tuple too, in addition to uniqueness across both catalogues.
    if (!lang && (game === 'pokemon' || game === 'one-piece') && !exactTuple) return null
    return finish(possible, 'upc')
  }
  if (!exactTuple) return null
  // Check the full game catalogue before applying any known language, so two
  // variants sharing the same complete title/group never silently auto-link.
  return finish(rows.filter(metadataAgrees), 'exact-name-and-set')
}

export function matchLegacySealedIdentity(item, catalog) {
  return match(identityFields(item), catalog)
}

export async function resolveLegacySealedIdentity(item) {
  const fields = identityFields(item)
  if (!fields || (!fields.linkId && !fields.upc && (!fields.names.length || !fields.groupNames.length))) return null
  return match(fields, await loadSealedIdentityCatalog(fields.game))
}
