// Price-free projection of published sealed catalog snapshots. Product
// language is a discovery facet; the historical archive partition is not.
const productLocales = Object.freeze({
  japanese: 'ja', jp: 'ja', english: 'en', en: 'en', chinese: 'zh',
  korean: 'ko', french: 'fr', german: 'de', italian: 'it', spanish: 'es', portuguese: 'pt',
})
const titleLocale = /\((Japanese|JP|English|EN|Chinese|Korean|French|German|Italian|Spanish|Portuguese)\)(?=\s*(?:\([^()]*\)\s*)*$)/gi

export function catalogProductLanguage(file, name, archiveLang) {
  if (file === 'pokemon-jp') return 'ja'
  const found = [...new Set([...String(name || '').matchAll(titleLocale)]
    .map(match => productLocales[match[1].toLowerCase()]))]
  return found.length === 1 ? found[0] : found.length ? '' : archiveLang
}

// These are established sealed product labels, not inferred card codes.
// Proving Grounds keeps its supplement code and an Origins discovery alias.
const riftboundSetCodes = Object.freeze({
  origins: ['OGN'], 'origins: proving grounds': ['OGS', 'OGN'],
  spiritforged: ['SFD'], unleashed: ['UNL'], vendetta: ['VEN'],
})
const productSetCodes = {
  mtg: { 'final fantasy': ['FIN'] },
}

function setCodes(game, group) {
  const label = String(group || '').trim()
  const code = /^(?:\[([a-z]{1,6}-?\d{1,3}[a-z]?)\]|([a-z]{1,6}-?\d{1,3}[a-z]?)\s*:)/i.exec(label)
  if (code) return [code[1] || code[2]]
  const lower = label.toLowerCase()
  if (game === 'riftbound') return Object.hasOwn(riftboundSetCodes, lower) ? riftboundSetCodes[lower] : []
  const map = productSetCodes[game]
  return map && Object.hasOwn(map, lower) ? map[lower] : []
}

export function sealedIdentityKey(row) {
  return [row.game, row.id, row.lang].join(':')
}

export function projectSealedSearchRecord({ game, file, raw, archiveLang }) {
  if (!Array.isArray(raw)) return null
  const [sku, name, set, upc] = raw
  if (!/^[1-9]\d{0,15}$/.test(String(sku)) || typeof name !== 'string' || !name.trim() || typeof set !== 'string') return null
  const lang = catalogProductLanguage(file, name, archiveLang)
  const aliases = /\bTerastal Fest ex\b/i.test(name) ? [name.replace(/\bTerastal Fest ex\b/gi, 'Terastal Festival')] : undefined
  return { id: String(sku), game, type: 'sealed', name, set, setId: set,
    setCodes: setCodes(game, set), lang, upc: String(upc || ''), aliases }
}
