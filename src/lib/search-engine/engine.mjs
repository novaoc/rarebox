// Standalone, offline Rarebox retrieval experiment. The index never generates
// product/price rows or mutates the input catalog. Catalog data is the authority.
const MAX_QUERY = 240
const compareText = new Intl.Collator('en', { numeric: true }).compare

function normalize(value) {
  return String(value ?? '').normalize('NFKD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC')
    .toLowerCase().replace(/[’'ʻ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}
const compact = value => normalize(value).replaceAll(' ', '')
const words = value => normalize(value).split(' ').filter(Boolean)
const array = value => Array.isArray(value) ? value : value == null ? [] : [value]
const add = (map, key, value) => {
  if (!key) return
  if (!map.has(key)) map.set(key, new Set())
  map.get(key).add(value)
}
const unique = list => [...new Set(list)]
const intersects = (a, b) => {
  if (!a || !b) return new Set()
  if (a.size > b.size) [a, b] = [b, a]
  return new Set([...a].filter(x => b.has(x)))
}

const GAME_NAMES = {
  pokemon: ['pokemon', 'pkmn', 'pkm'],
  riftbound: ['riftbound', 'rift bound', 'rif'],
  'one-piece': ['one piece', 'onepiece', 'optcg'],
  mtg: ['mtg', 'magic the gathering', 'magicthegathering'],
  yugioh: ['yu gi oh', 'yugioh', 'ygo'],
  lorcana: ['disney lorcana', 'lorcana', 'lrc'],
}
const gameNames = Object.entries(GAME_NAMES).flatMap(([key, values]) => values.map(v => [v, key]))
  .sort(([a], [b]) => b.length - a.length)
const gameKey = value => {
  const name = normalize(value)
  return gameNames.find(([n]) => n === name)?.[1] ||
    (['magic', 'magic the gathering'].includes(name) ? 'mtg' :
      ['pokemon jp', 'pokemon en'].includes(name) ? 'pokemon' : name)
}

const TYPE_NAMES = {
  card: ['single', 'singles', 'card', 'cards', 'raw'],
  sealed: ['sealed', 'sealed products', 'sealed product', 'product', 'products'],
  slab: ['slab', 'slabs', 'graded', 'graded cards', 'graded card'],
}
const typeNames = Object.entries(TYPE_NAMES).flatMap(([key, values]) => values.map(v => [v, key]))
  .sort(([a], [b]) => b.length - a.length)
const typeKey = value => typeNames.find(([n]) => n === normalize(value))?.[1] ?? normalize(value)
const LANG_NAMES = {
  en: ['en', 'eng', 'english'], ja: ['ja', 'jp', 'jpn', 'japanese', 'ja jp', 'japan'],
  ko: ['ko', 'kor', 'korean'], zh: ['zh', 'chn', 'chinese'],
  es: ['es', 'esp', 'spanish'], fr: ['fr', 'fra', 'french'],
  de: ['de', 'ger', 'german'], it: ['it', 'ita', 'italian'],
}
const langNames = Object.entries(LANG_NAMES).flatMap(([key, values]) => values.map(v => [v, key]))
const langKey = value => langNames.find(([n]) => n === normalize(value))?.[1] ?? normalize(value)

const PRINTINGS = [
  ['t1 signature', 't1-signature'], ['red manga', 'red-super-alternate-art'], ['red super alternate art', 'red-super-alternate-art'],
  ['reverse holofoil', 'reverse-holo'], ['reverse holo', 'reverse-holo'],
  ['quarter century secret rare', 'quarter-century-secret-rare'],
  ['prismatic secret rare', 'prismatic-secret-rare'], ['platinum secret rare', 'platinum-secret-rare'],
  ['starlight rare', 'starlight-rare'], ['secret rare', 'secret-rare'], ['ultra rare', 'ultra-rare'],
  ['super rare', 'super-rare'], ['ghost rare', 'ghost-rare'], ['ultimate rare', 'ultimate-rare'],
  ['collector’s rare', 'collectors-rare'], ['etched foil', 'etched'], ['foil etched', 'etched'],
  ['master ball', 'master-ball'], ['poke ball', 'poke-ball'], ['pokeball', 'poke-ball'],
  ['non foil', 'normal'], ['nonfoil', 'normal'], ['non holo', 'normal'], ['nonholo', 'normal'],
  ['super alternate art', 'super-alternate-art'], ['manga alternate art', 'manga'],
  ['overnumbered', 'overnumbered'], ['signature', 'signature'], ['showcase', 'showcase'], ['manga', 'manga'],
  ['holofoil', 'holo'], ['holo', 'holo'], ['etched', 'etched'], ['foil', 'foil'],
].map(([n, key]) => [normalize(n), key]).sort(([a], [b]) => b.length - a.length)

const FORMATS = [
  ['elite trainer box', 'etb'], ['etb', 'etb'], ['half booster box', 'half-display'],
  ['half display', 'half-display'], ['booster display', 'display'], ['booster box', 'display'],
  ['mini booster display', 'mini-display'], ['mini booster box', 'mini-display'],
  ['mini display', 'mini-display'], ['mini box', 'mini-display'],
  ['champion deck display', 'deck-display'], ['starter deck display', 'deck-display'],
  ['structure deck display', 'deck-display'], ['theme deck display', 'deck-display'],
  ['deck display', 'deck-display'], ['champion display', 'deck-display'],
  ['starter display', 'deck-display'], ['structure display', 'deck-display'], ['champion deck', 'deck'],
  ['booster case', 'booster-case'], ['build and battle box display', 'build-battle'], ['build battle box display', 'build-battle'],
  ['starter deck', 'deck'], ['structure deck', 'deck'], ['theme deck', 'deck'],
  ['booster bundle display', 'bundle-display'], ['bundle display', 'bundle-display'],
  ['booster bundle', 'bundle'], ['ultra premium collection', 'upc'], ['upc', 'upc'],
  ['booster pack', 'pack'], ['tin', 'tin'], ['case', 'case'], ['display', 'display'], ['box', 'box'],
].sort(([a], [b]) => b.length - a.length)
const EDITIONS = [
  ['enhanced', 'enhanced'], ['in hands', 'enhanced'], ['standard', 'standard'],
]

function hasPhrase(text, phrase) { return (' ' + text + ' ').includes(' ' + phrase + ' ') }
function stripPhrase(text, phrase) {
  return (' ' + text + ' ').replace(' ' + phrase + ' ', ' ').trim().replace(/ +/g, ' ')
}
const gradeNumber = grade => {
  const n = Number(grade)
  return Number.isFinite(n) && n >= 1 && n <= 10 && n * 2 === Math.floor(n * 2) ? n : null
}
const graderKey = value => compact(value)
const gradeQualifier = value => normalize(value).includes('black label') ? 'black-label' :
  normalize(value).includes('pristine') ? 'pristine' : ''
const gradeCompany = value => graderKey(String(value ?? '').replace(/black\s*label|pristine/gi, ''))

// Number equality never uses typo correction. Numeric padding is formatting,
// but a set/edition prefix or a collector-number suffix is identity.
function numberKey(value) {
  const text = String(value ?? '').trim().toLowerCase().replace(/^#/, '')
  const padded = /^(\d+)([a-z]*\*?)$/.exec(text)
  return padded ? String(Number(padded[1])) + padded[2] : text
}
const fractionKey = frac => String(frac ?? '').split('/').map(numberKey).join('/')
const codeDashes = text => text.replace(/[\u2010-\u2015\u2212]/g, '-')
const literalIdKey = value => codeDashes(String(value ?? '').trim().normalize('NFKC').toLowerCase())
const basicDashId = /^[a-z0-9]{2,12}(?:-[a-z0-9]{1,8}\*?){1,2}$/
function literalIdFamily(code) {
  const dash = code.lastIndexOf('-')
  if (dash < 0) return ''
  const left = code.slice(0, dash), right = code.slice(dash + 1)
  const marker = /^[!?]+$/.test(right) ? '!?'
    : right.includes('_') ? '_' : right.includes('/') ? '/'
      : left.endsWith('+') ? '+' : ''
  return marker ? left + ':' + marker : ''
}
const printedCodeKey = value => codeDashes(String(value ?? '').trim().toLowerCase())
  .replace(/^([a-z][a-z0-9]{1,8}-\d{1,4}[a-z]{0,2}\*?)\/(\d{1,4})$/, '$1-$2')
function identifiers(record) {
  const id = String(record.id ?? '').toLowerCase().trim()
  const num = String(record.number ?? record.collectorNumber ?? '').toLowerCase().trim().replace(/^#/, '')
  const setNames = [...array(record.setId), ...array(record.setCode), ...array(record.setCodes)]
    .flatMap(s => {
      const prefix = String(s ?? '').match(/^([A-Z]{1,5}-?\d{1,4}[A-Z]?)\s*:/i)?.[1]
      return prefix ? [s, prefix] : [s]
    })
  const setAliases = setNames.map(value => ({ code: compact(value), literal: literalIdKey(value) }))
  const setCodes = unique(setAliases.map(({ code }) => code).filter(s => s && s.length < 40))
  const literalSets = unique(setAliases.map(({ literal }) => literal).filter(s => /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(s)))
  const number = num ? numberKey(num.split('/')[0]) : ''
  const printedNumber = numberKey(record.printedNumber)
  const starredNumber = /^\d+[a-z]*\*$/.test(printedNumber) &&
    (printedNumber === number || printedNumber.slice(0, -1) === number) ? printedNumber : ''
  const exact = []
  if (id) exact.push(id)
  const printed = printedCodeKey(record.printedCode)
  if (printed) exact.push(printed)
  const riftVariant = gameKey(record.game) === 'riftbound' &&
    /^([a-z][a-z0-9]{1,8})-(\d{1,4}(?:[a-z]{1,2}\*?|\*))-\d{1,4}$/.exec(printed)
  if (riftVariant && setCodes.includes(riftVariant[1])) {
    exact.push(riftVariant[1] + '-' + riftVariant[2])
    exact.push(riftVariant[1] + '-' + numberKey(riftVariant[2]))
  }
  if (record.sku != null) exact.push(String(record.sku).toLowerCase().trim())
  if (record.tcgplayerId != null) exact.push(String(record.tcgplayerId).toLowerCase().trim())
  for (const gtin of [record.upc, record.ean, record.gtin, record.barcode, ...array(record.upcs), ...array(record.barcodes)]) {
    const barcode = String(gtin ?? '').replace(/[ -]/g, '')
    if (/^\d{8,14}$/.test(barcode)) exact.push(barcode)
  }
  if (num.includes('-')) exact.push(num)
  if (num.includes('/')) exact.push(fractionKey(num))
  const printedTotal = record.printedTotal ?? record.setTotal ?? record.totalPrinted
  if (/^\d+[a-z]*\*?$/.test(number) && /^\d{1,5}$/.test(String(printedTotal ?? ''))) exact.push(fractionKey(number + '/' + printedTotal))
  if (number) exact.push(number)
  if (num) {
    // A plus is part of a Japanese set identity (SM5+ is not SM5).
    // Never create a stripped set-number alias for those printings.
    const exactSetCodes = unique(setAliases.map(({ code, literal }) => /^[a-z0-9]+\+$/.test(literal) ? literal : code)
      .filter(s => s && s.length < 40))
    for (const code of exactSetCodes) {
      exact.push(code + '-' + number)
      exact.push(code + '-' + num)
      if (/^\d+\*$/.test(number)) exact.push(code + '-' + numberKey(number.slice(0, -1)))
    }
  }
  const fullPrinting = /^([a-z][a-z0-9]{1,8})-(\d{1,4}[a-z]{1,2}\*?)-\d{1,4}$/.exec(printed)
  const numberedVariant = fullPrinting && setCodes.includes(fullPrinting[1]) &&
    numberKey(fullPrinting[2].replace(/[a-z]+\*?$/, '')) === number ? numberKey(fullPrinting[2]) : ''
  return { setCodes, literalSets, number, numberedVariant, starredNumber, exact: unique(exact) }
}

function readGrade(raw) {
  const g = /\b(psa|bgs|cgc|sgc|ace|csg|tag|ags)(?:\s*[-:]?\s*(black\s*label|pristine))?(?:\s*[-:]?\s*(\d{1,2}(?:\.\d+)?))?(?![\p{L}\p{N}.])/giu
  let text = raw, grader = '', grade = null, gradeKind = '', issue = ''
  const matches = [...raw.matchAll(g)]
  for (const [matched, company, quality, amount] of matches) {
    const c = graderKey(company), q = gradeQualifier(quality), n = amount == null ? null : gradeNumber(amount)
    const ambiguous = c === 'ace' || c === 'tag'
    const slabWord = /\b(?:slabs?|graded)\b/i.test(raw)
    // These names occur on cards e.g. Portgas D. Ace. Only treat them as
    // graders with a slab keyword or a leading brand plus numeric grade.
    if (ambiguous && !slabWord && (amount == null || !raw.startsWith(matched))) continue
    if ((grader && grader !== c) || (grade && n && n !== grade) || (gradeKind && q && q !== gradeKind) || (amount != null && n == null)) issue = 'Conflicting or invalid grade'
    grader ||= c
    grade ??= n
    gradeKind ||= q
    text = text.replace(matched, ' ')
  }
  return { text, grader, grade, gradeKind, issue }
}

/** Parse explicit identity facets; options accept the same game/type aliases. */
export function parseQuery(raw, options = {}, catalog) {
  const query = String(raw ?? '').trim()
  const rawText = codeDashes(query.slice(0, MAX_QUERY).normalize('NFKC'))
  const graded = readGrade(rawText)
  let issue = query.length > MAX_QUERY ? 'Query is too long' : graded.issue
  let game = gameKey(options.game), type = typeKey(options.type), lang = langKey(options.lang)
  if (['all', 'any'].includes(game)) game = ''
  if (['all', 'any'].includes(type)) type = ''
  if (['all', 'any'].includes(lang)) lang = ''
  if (type && !TYPE_NAMES[type]) issue ||= 'Unknown product type'
  const setCodes = [], codes = [], literalCodes = [], numbers = [], fractions = []
  const competingSetCodes = [], nativeLiterals = []
  // A whole identifier pasted with barcode grouping is still exact. Never
  // squash arbitrary digits mixed with name, grade or collector terms.
  const barcodeText = rawText.replace(/^(?:upc|ean|gtin|barcode)\s*:?\s+/i, '')
  const grouped = barcodeText.replace(/[\s-]/g, '')
  const groupedBarcode = /^[\d\s-]+$/.test(barcodeText) && /^(?:\d{8}|\d{12,14})$/.test(grouped)
  if (groupedBarcode) codes.push(grouped)
  // Keep canonical product/passcode IDs exact if pasted. Prevent punctuation
  // normalization and human-name fuzz from corrupting collector identity.
  let input = (groupedBarcode ? '' : graded.text).replace(/(?:^|\s)([a-z0-9][a-z0-9_*+!?.\/-]*-[a-z0-9_*+!?.\/-]+)(?=\s|$|[,;)])/gi,
    (all, token) => {
      const id = literalIdKey(token)
      if (basicDashId.test(id) ||
        (!catalog?.literalIds.has(id) && !catalog?.literalFamilies.has(literalIdFamily(id)))) return all
      // In a known punctuated ID family, a mistyped suffix is still an
      // identity query, not a request to browse the entire stripped set.
      nativeLiterals.push(id)
      return ' '
    }).replace(/(?:^|\s)(#\d+[a-z]*\*?(?:\/\d+[a-z]*)?|\d+[a-z]*\*?\/\d+[a-z]*|\d+[a-z]*\*|[a-z]{1,6}\d{1,4}\.\d{1,3}[a-z]?|[a-z0-9]{2,12}(?:-[a-z0-9]{1,8}\*?){1,2}(?:\/\d{1,4})?)(?=\s|$|[,;)])/gi,
    (m, token) => {
      const id = printedCodeKey(token.replace(/^#/, ''))
      if (id.includes('.')) { setCodes.push(compact(id)); return ' ' }
      if (id.includes('-') && !/\d/.test(id) && !catalog?.exact.has(id)) return m
      if (id.includes('-') && catalog?.sets.has(compact(id))) { competingSetCodes.push(id); return ' ' }
      if ((token.startsWith('#') && !id.includes('/')) || /^\d+[a-z]*\*$/.test(id)) {
        numbers.push(numberKey(id))
        return ' '
      }
      if (id.includes('/')) { fractions.push(fractionKey(id)); return ' ' }
      codes.push(id)
      return ' '
    })
  let text = normalize(input)
    .replace(/\b(booster|collector|premium|trainer|half) boxes\b/g, '$1 box')
    .replace(/\b(booster|deck) displays\b/g, '$1 display')
    .replace(/\b(champion|starter|structure|theme) decks\b/g, '$1 deck')
    .replace(/\b(booster) packs\b/g, '$1 pack')
    .replace(/\b(cases|displays|boxes|tins|bundles)\b/g, word => ({ cases: 'case', displays: 'display', boxes: 'box', tins: 'tin', bundles: 'bundle' })[word])
  for (const [name, key] of gameNames) {
    if (!hasPhrase(text, name)) continue
    // Pokémon Center is a product qualifier; treating the game as explicit
    // still keeps the qualifier "center" in the query.
    if (game && game !== key) issue ||= 'Conflicting games'
    game ||= key
    text = stripPhrase(text, name)
  }
  for (const [name, key] of typeNames) {
    // Keep real card/product titles such as Card Destruction or
    // Single Strike Urshifu intact. Unambiguous slang may appear anywhere.
    if (TYPE_NAMES.card.includes(name) && (text !== name && !text.endsWith(' ' + name))) continue
    if (['product', 'products'].includes(name) && (text !== name && !text.endsWith(' ' + name))) continue
    if (!hasPhrase(text, name)) continue
    if (type && type !== key) issue ||= 'Conflicting product types'
    type ||= key
    text = stripPhrase(text, name)
  }
  for (const [name, key] of langNames) {
    if (!hasPhrase(text, name)) continue
    if (name.length < 3 && name !== 'jp' && name !== 'ja' && text !== name &&
        !text.startsWith(name + ' ') && !text.endsWith(' ' + name)) continue
    if (lang && lang !== key) issue ||= 'Conflicting languages'
    lang ||= key
    text = stripPhrase(text, name)
  }
  if (graded.grader) {
    if (type && type !== 'slab') issue ||= 'A grader applies to slabs only'
    type ||= 'slab'
  }
  // Some editions are commonly typed with a space instead of the printed
  // dash (BLMM EN008). Only a catalogued printing prefix can establish
  // such an identifier. The suffix still has to match exactly.
  if (type !== 'sealed' && (!game || game === 'yugioh')) {
    text = text.replace(/(?:^| )([a-z0-9]{2,12}) ([a-z]{1,3}\d{1,4})(?= |$)/g, (all, prefix, suffix) => {
      if (!catalog?.prefixedEditions.has(prefix)) return all
      setCodes.push(prefix)
      codes.push(prefix + '-' + suffix)
      return ' '
    }).replace(/ +/g, ' ').trim()
  }
  // Product format is separate from the product name: a sealed case may
  // contain displays, bundles or displays of deck units; never coalesce them.
  let format = '', innerFormat = '', edition = ''
  const etbTin = (hasPhrase(text, 'elite trainer box') || hasPhrase(text, 'etb')) && hasPhrase(text, 'tin')
  const deckDisplay = hasPhrase(text, 'deck') && hasPhrase(text, 'display')
  const miniDisplay = hasPhrase(text, 'mini') && (hasPhrase(text, 'box') || hasPhrase(text, 'display'))
  const mentionsCase = text === 'case' || text.endsWith(' case') || hasPhrase(text, 'case of') ||
    (hasPhrase(text, 'case') && (type === 'sealed' || FORMATS.some(([name]) => name.includes(' ') && hasPhrase(text, name))))
  for (const [name, key] of FORMATS) {
    if (!hasPhrase(text, name) || (['tin', 'box', 'display', 'case'].includes(name) &&
      text !== name && !text.endsWith(' ' + name) && !text.startsWith(name + ' of ') && !mentionsCase)) continue
    if (type === 'card' || type === 'slab') continue
    if (key === 'booster-case') {
      format = 'case'
      innerFormat = 'display'
    } else if (key === 'case') {
      if (format && format !== 'case') innerFormat = format
      format = key
    } else if (!format) format = key
    else if (format === 'case' && !innerFormat) innerFormat = key
    if (key === 'case' && text.startsWith('case of ')) text = text.slice(8)
    else text = stripPhrase(text, name)
  }
  if (format) {
    type ||= 'sealed'
    // Two explicit package nouns describe a bundle, not a single ETB
    // or single tin. A conjunction is not part of its publisher title.
    if (etbTin) {
      if (format === 'case') innerFormat = 'etb-tin'
      else format = 'etb-tin'
      text = stripPhrase(stripPhrase(text, 'and'), 'bundle')
      text = stripPhrase(stripPhrase(text, 'etb'), 'tin')
    }
    // Names can intervene between package words, e.g. Champion Deck
    // (Viktor) Display. Keep the package structural on both sides.
    if (deckDisplay) {
      if (format === 'case') innerFormat = 'deck-display'
      else if (['deck', 'display', 'box'].includes(format)) format = 'deck-display'
      text = stripPhrase(text, 'display')
    } else if (miniDisplay && ['display', 'box'].includes(format)) {
      format = 'mini-display'
      text = stripPhrase(text, 'mini')
    }
  }
  if (type === 'sealed' || !type) for (const [name, key] of EDITIONS) {
    if (!hasPhrase(text, name) || (!type && name !== 'in hands')) continue
    type ||= 'sealed'
    if (name === 'in hands') {
      // Common voice transcription of “enhanced” but also a normal phrase.
      // Show both physical editions; only explicit Enhanced disambiguates.
      format ||= 'display'
    } else {
      if (edition && edition !== key) issue ||= 'Conflicting sealed editions'
      edition ||= key
    }
    text = stripPhrase(text, name)
  }
  function idsFitScope(ids, productType = type) {
    if (!ids) return false
    for (const id of ids) if (
      (!productType || catalog.facets.get('type:' + productType)?.has(id)) &&
      (!game || catalog.facets.get('game:' + game)?.has(id)) &&
      (!lang || catalog.facets.get('lang:' + lang)?.has(id))
    ) return true
    return false
  }
  // Resolve ambiguity only after game/language/category are known. A real
  // app ID like "me5-5" is not set "me55"; the literal set spelling
  // "ST-28" remains a set in its own game. Other printed-code lookups
  // still use the existing index, including alternate releases/finishes.
  for (const id of competingSetCodes) {
    const literal = catalog.literalIds.get(id)
    const literalFits = idsFitScope(literal) ||
      (type === 'slab' && graded.grader && idsFitScope(literal, 'card'))
    if (literalFits && !idsFitScope(catalog.literalSets.get(id))) {
      literalCodes.push(id)
      codes.push(id)
    } else setCodes.push(compact(id))
  }
  for (const id of nativeLiterals) {
    literalCodes.push(id)
    codes.push(id)
  }
  let printing = ''
  // Riftbound's T1 Signature is also a named sealed edition, not every
  // product/card with the word Signature and not the T1 Player Bundle.
  if (hasPhrase(text, 't1 signature')) {
    text = stripPhrase(text, 't1 signature')
    printing = 't1-signature'
  }
  if (!printing && type !== 'sealed') {
    for (const [name, key] of PRINTINGS) {
      if (!hasPhrase(text, name)) continue
      printing = key
      text = stripPhrase(text, name)
      break
    }
    if (!printing && codes.some(code => /-[a-z]{1,3}\d{1,4}$/.test(code))) {
      const shorthand = /\b(starlight|secret|ultra|super|ghost|ultimate)$/.exec(text)
      if (shorthand) { printing = shorthand[1] + '-rare'; text = text.slice(0, -shorthand[1].length).trim() }
    }
    if (!printing && type !== 'sealed' && (codes.length || numbers.length) && text.endsWith(' normal')) {
      printing = 'normal'
      text = text.slice(0, -7).trim()
    }
  }
  const terms = []
  const remaining = words(text)
  const hasLetteredSet = setCodes.length || remaining.some(t => /[a-z]/.test(t) && catalog?.sets.has(t))
  for (const t of remaining) {
    const numeric = /^\d+$/.test(t)
    // Numeric aliases are scoped to compatible card/slab rows. Textual
    // set labels can be different IDs for each product type (e.g. a sealed
    // set slug versus the human title on a card). Only identifier-shaped
    // set codes stay hard even when the requested scope has no such rows.
    const codeShaped = /^[a-z]{2,4}$/.test(t) ||
      (/^[a-z0-9]{2,18}$/.test(t) && /[a-z]/.test(t) && /\d/.test(t))
    const asSet = numeric ? type !== 'sealed' && !hasLetteredSet && idsFitScope(catalog?.sets.get(t)) :
      codeShaped && catalog?.sets.has(t)
    if (asSet) { setCodes.push(t); continue }
    if (/^\d{5,14}$/.test(t)) { codes.push(t); continue }
    if (type === 'sealed' && ['of', 'from', 'for'].includes(t)) continue
    if (/^\d{1,4}[a-z]?$/.test(t) && type !== 'sealed') { numbers.push(numberKey(t)); continue }
    terms.push(t)
  }
  if (numbers.length > 1 && new Set(numbers).size > 1) issue ||= 'Conflicting collector numbers'
  // Offer a published-code suggestion without silently replacing the input.
  // The confirmed dialect mapping is intentionally explicit and narrow.
  const suggestion = terms.length === 1 && terms[0] === 'sb01' && catalog?.sets.has('sv01') ? 'SV01' : null
  return { query, game, type, lang, printing, format, innerFormat, edition, setCodes: unique(setCodes), codes: unique(codes),
    literalCodes: unique(literalCodes),
    numbers: unique(numbers), fractions: unique(fractions), grader: graded.grader, grade: graded.grade,
    gradeKind: graded.gradeKind, clean: terms.join(' '), terms: unique(terms), issue, suggestion }
}

function namesFor(record, label, game) {
  const aliases = [...array(record.aliases), ...array(record.nicknames)]
  // Add only when the exact catalog identity is known; not every Umbreon.
  if (game === 'pokemon' && /^swsh7-215$/i.test(record.id ?? '') && label === 'umbreon vmax') aliases.push('Moonbreon')
  return unique(aliases.map(normalize).filter(Boolean))
}

function recordFormats(record, title, type) {
  if (type !== 'sealed') return { formats: [], inside: [], edition: '' }
  const fmtText = [title, normalize(record.format ?? record.productFormat ?? record.form ?? record.category)].join(' ')
  const hits = unique(FORMATS.filter(([f]) => hasPhrase(fmtText, f)).map(([, k]) => k))
  // Booster Display, Booster Box and aliases all map to a single display;
  // a case still has its own separate identifier and search facet.
  const isCase = hits.includes('case') || hits.includes('booster-case')
  let contained = hits.filter(x => !['case', 'booster-case'].includes(x))
  if (hasPhrase(title, 'build battle') || hasPhrase(title, 'build and battle')) contained = ['build-battle']
  else if (hasPhrase(title, 'deck') && hasPhrase(title, 'display')) contained = ['deck-display']
  else if (contained.includes('deck')) contained = ['deck']
  else if (hasPhrase(title, 'bundle') && hasPhrase(title, 'display')) contained = ['bundle-display']
  else if (contained.includes('etb') && contained.includes('tin')) contained = ['etb-tin']
  else if (contained.includes('tin')) contained = ['tin']
  else if (contained.includes('mini-display')) contained = ['mini-display']
  else if (contained.includes('half-display')) contained = ['half-display']
  else if (contained.includes('etb')) contained = ['etb']
  else if (contained.includes('bundle')) contained = ['bundle']
  else if (contained.includes('display') || hits.includes('booster-case')) contained = ['display', 'box']
  const formats = isCase ? ['case'] : contained
  const key = normalize(record.edition ?? record.variant)
  const edition = EDITIONS.find(([p]) => hasPhrase(key + ' ' + title, p))?.[1] ||
    (formats.includes('display') ? 'standard' : '')
  return { formats, inside: isCase ? contained : [], edition }
}
function recordPrintings(record, title) {
  const values = [...array(record.printing), ...array(record.finish), ...array(record.variant), ...array(record.rarity), ...array(record.priceVariant), ...array(record.printingAliases)]
    .map(normalize).filter(Boolean)
  // Longest phrase wins per field (not “foil” when the record says etched
  // foil; not generic “secret rare” for Quarter Century Secret Rare).
  const tags = values.map(text => PRINTINGS.find(([n]) => hasPhrase(text, n))?.[1] || compact(text))
  const titleTag = PRINTINGS.find(([n]) => title.endsWith(' ' + n))?.[1]
  if (titleTag) tags.push(titleTag)
  if (hasPhrase(title, 't1') && hasPhrase(title, 'signature')) tags.push('t1-signature')
  if (tags.includes('t1-signature')) tags.push('signature')
  if (tags.some(x => ['super-alternate-art', 'red-super-alternate-art'].includes(x)) && /\bmanga\b/.test(values.join(' '))) tags.push('manga')
  return unique(tags)
}

// Optimal string alignment: one insertion/deletion/substitution or adjacent
// transpose is a typo, not a different collector number. Only name tokens use it.
function distance(a, b, cap) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j), before = []
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    let min = i
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] !== b[j - 1]))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1)
      min = Math.min(min, next[j])
    }
    if (min > cap) return cap + 1
    before = previous
    previous = next
  }
  return previous[b.length]
}

export function createSearchEngine(records = []) {
  const index = { words: new Map(), names: new Map(), sets: new Map(), numbers: new Map(), exact: new Map(),
    literalSets: new Map(), literalIds: new Map(), literalFamilies: new Set(), prefixedEditions: new Set(), facets: new Map(), vocab: new Map() }
  const documents = []
  const facet = (field, value, id) => { if (value) add(index.facets, field + ':' + value, id) }
  for (const record of records) {
    const title = normalize(record?.name)
    if (!title) continue
    const id = documents.length
    const game = gameKey(record.game)
    const type = typeKey(record.type ?? record.kind) || (record.grade != null && (record.grader ?? record.company) ? 'slab' : 'card')
    if (!TYPE_NAMES[type]) continue
    const lang = langKey(record.lang ?? record.language ?? record._lang ?? (normalize(record.game).endsWith(' jp') ? 'ja' : ''))
    const grader = gradeCompany(record.grader ?? record.company ?? record.gradingCompany)
    const grade = gradeNumber(record.grade)
    // A vague “graded” label doesn't create a grade or qualify a raw quote.
    if (type === 'slab' && (!grader || grade === null)) continue
    const label = namesFor(record, title, game)
    const termSet = new Set([...words(title), ...label.flatMap(words)])
    const metadata = [...array(record.set), ...array(record.setName), ...array(record.setId), ...array(record.setAliases), ...array(record.keywords), ...array(record.productLine)]
    const { setCodes, literalSets, number, numberedVariant, starredNumber, exact } = identifiers(record)
    const printings = recordPrintings(record, title)
    const { formats, inside, edition } = recordFormats(record, title, type)
    const doc = { record, title, label, nameWords: termSet, id, lang, grade, grader, type,
      wordCount: words(title).length, sortId: String(record.id ?? '') }
    documents.push(doc)
    for (const token of termSet) { add(index.words, token, id); add(index.names, token, id); add(index.vocab, token.length, token) }
    for (const token of metadata.flatMap(words)) add(index.words, token, id)
    for (const token of setCodes) add(index.sets, token, id)
    for (const token of literalSets) add(index.literalSets, token, id)
    if (numberedVariant) add(index.numbers, numberedVariant, id)
    if (starredNumber) add(index.numbers, starredNumber, id)
    if (number) {
      if (game === 'yugioh') {
        const editionPrefix = /^([a-z0-9]{2,12})-[a-z]{1,3}\d{1,4}$/i.exec(number)?.[1]
        if (editionPrefix) index.prefixedEditions.add(editionPrefix)
      }
      add(index.numbers, number, id)
      const shortNumber = /^[a-z0-9]{1,10}-[a-z]{0,3}(\d{1,4})$/i.exec(number)?.[1]
      if (shortNumber) add(index.numbers, numberKey(shortNumber), id)
      if (/^\d+\*$/.test(number)) add(index.numbers, numberKey(number.slice(0, -1)), id)
    }
    for (const token of exact) add(index.exact, token, id)
    facet('game', game, id)
    facet('type', type, id)
    facet('lang', lang, id)
    facet('grader', grader, id)
    facet('grade', grade, id)
    if (type === 'slab') facet('gradeKind', gradeQualifier(record.gradeKind ?? record.gradeLabel ?? record.grader ?? record.company) || 'standard', id)
    for (const v of printings) facet('printing', v, id)
    for (const v of formats) facet('format', v, id)
    for (const v of inside) facet('innerFormat', v, id)
    facet('edition', edition, id)
  }
  // No duplicated full exact index: retain only native IDs that either
  // collide with a compacted set code or need literal punctuation.
  for (const { id, sortId } of documents) {
    const code = literalIdKey(sortId)
    if (code.includes('-') && (!basicDashId.test(code) || index.sets.has(compact(code)))) {
      add(index.literalIds, code, id)
      const family = literalIdFamily(code)
      if (family) index.literalFamilies.add(family)
    }
  }

  const fuzzyCache = new Map()
  const fuzzy = (token, nameAnchored = false) => {
    if (!/^[a-z]{4,32}$/.test(token)) return []
    const cap = token.length >= (nameAnchored ? 7 : 8) ? 2 : 1
    const key = token + ':' + cap
    if (fuzzyCache.has(key)) return fuzzyCache.get(key)
    const hits = []
    for (let n = token.length - cap; n <= token.length + cap; n++) {
      for (const word of index.vocab.get(n) || []) {
        const d = distance(token, word, cap)
        if (d && d <= cap) hits.push([word, d])
      }
    }
    hits.sort(([a, da], [b, db]) => da - db || a.localeCompare(b))
    // Bounded cache and fuzzy fan-out; no query can trigger I/O.
    const top = hits.slice(0, 32)
    if (fuzzyCache.size >= 128) fuzzyCache.delete(fuzzyCache.keys().next().value)
    fuzzyCache.set(key, top)
    return top
  }
  const allIds = new Set(documents.map(d => d.id))

  function search(raw, options = {}) {
    const intent = parseQuery(raw, options, index)
    const outcome = (status, results = [], total = results.length, corrected = [], destinations = []) =>
      ({ results, intent, status, total, corrected, destinations })
    if (intent.issue) return outcome('invalid')
    const exactTerms = intent.terms.map(t => index.words.get(t) || new Set()).sort((a, b) => a.size - b.size)
    function universe(criteria) {
      const strict = []
      for (const name of ['game', 'type', 'lang', 'printing', 'format', 'innerFormat', 'edition', 'grader', 'grade', 'gradeKind']) {
        if (criteria[name]) strict.push(index.facets.get(name + ':' + criteria[name]) || new Set())
      }
      // Bare CGC/BGS grades are distinct from explicitly marked Pristine
      // or Black Label grades. Never show a labeled specialty as the quote.
      if (criteria.grader && criteria.grade && !criteria.gradeKind) strict.push(index.facets.get('gradeKind:standard') || new Set())
      for (const code of criteria.setCodes) strict.push(index.sets.get(code) || new Set())
      for (const code of criteria.codes) {
        const refs = criteria.literalCodes.includes(code) ? index.literalIds : index.exact
        strict.push(refs.get(code) || new Set())
      }
      for (const code of criteria.fractions) strict.push(index.exact.get(code) || new Set())
      for (const number of criteria.numbers) strict.push(index.numbers.get(number) || new Set())
      strict.sort((a, b) => a.size - b.size)
      return strict.length ? strict.slice(1).reduce(intersects, strict[0]) : allIds
    }
    const pool = universe(intent)
    if (!intent.query && pool === allIds) return outcome('empty')
    const exactIds = exactTerms.reduce(intersects, pool)
    let ids = exactIds, alternatives = new Map()
    const joined = new Map()
    // Separating a human word (V STAR, Spirit Forged) should not turn it
    // into two independent requirements when the catalog spells it as one.
    // Join only adjacent alphabetic tokens, only on exact-term miss, and
    // still require a whole matching word inside the strict identity pool.
    if (!ids.size && pool.size && intent.terms.length >= 2) {
      const terms = intent.clean.split(' ')
      for (let i = 0; i + 1 < terms.length; i++) {
        if (!/^[a-z]+$/.test(terms[i]) || !/^[a-z]+$/.test(terms[i + 1])) continue
        const combined = terms[i] + terms[i + 1]
        if (combined.length < 4 || combined.length > 24 || !index.words.has(combined)) continue
        const attempt = unique([...terms.slice(0, i), combined, ...terms.slice(i + 2)])
        const matches = attempt.map(term => index.words.get(term) || new Set()).sort((a, b) => a.size - b.size).reduce(intersects, pool)
        for (const id of matches) if (!joined.has(id)) joined.set(id, attempt)
      }
      if (joined.size) ids = new Set(joined.keys())
    }
    const limit = options.limit == null ? 30 : Math.floor(Math.max(0, Math.min(200, Number(options.limit) || 0)))
    // Exact candidates take priority. Only retry human-name terms with typos
    // if the exact code/grade/language universe has no complete exact match.
    if (!ids.size && pool.size && intent.terms.length) {
      const options = intent.terms.map(t => {
        const keys = new Map([...index.words.get(t) || []].map(id => [id, 0]))
        // Under an exact set + package and an independent literal name
        // token, allow two edits on a seven-letter human word. Codes,
        // including grade, collector number and barcode, remain exact.
        const anchor = intent.type === 'sealed' && intent.setCodes.length && intent.format &&
          intent.terms.some(other => other !== t && intersects(index.names.get(other), pool).size)
        for (const [word, steps] of fuzzy(t, anchor)) {
          for (const id of index.names.get(word) || []) {
            if (!pool.has(id) || (keys.has(id) && keys.get(id) <= steps)) continue
            keys.set(id, steps)
          }
        }
        alternatives.set(t, keys)
        return new Set(keys.keys())
      })
      ids = options.sort((a, b) => a.size - b.size).reduce(intersects, pool)
    }
    const scored = []
    const compare = (a, b) => b.score - a.score || compareText(a.d.title, b.d.title) ||
      compareText(a.d.sortId, b.d.sortId) || a.d.id - b.d.id
    // Keep only the sorted top K and count the full set independently.
    // A game-wide search can match tens of thousands of rows; it should not
    // allocate and sort an object for every result just to show the first 80.
    for (const id of limit ? ids : []) {
      const d = documents[id]
      const typoCount = alternatives.size
        ? intent.terms.reduce((sum, t) => sum + (alternatives.get(t)?.get(id) || 0), 0) : 0
      const terms = joined.get(id) || intent.terms
      const clean = joined.has(id) ? terms.join(' ') : intent.clean
      const matchedNames = terms.filter(t => d.nameWords.has(t)).length
      const exactTitle = clean && (d.title === clean || d.label.includes(clean))
      const prefix = clean && d.title.startsWith(clean + ' ')
      const cardBias = !intent.type && d.type === 'card' ? 4 : 0
      const titleTightness = terms.length ? Math.min(12, Math.abs(d.wordCount - terms.length)) : 0
      const row = { d, score: (exactTitle ? 200 : prefix ? 80 : 0) + matchedNames * 9 + cardBias - typoCount * 100 - titleTightness }
      if (scored.length >= limit && compare(row, scored[limit - 1]) >= 0) continue
      let lo = 0, hi = scored.length
      while (lo < hi) {
        const middle = (lo + hi) >>> 1
        if (compare(row, scored[middle]) < 0) hi = middle
        else lo = middle + 1
      }
      scored.splice(lo, 0, row)
      if (scored.length > limit) scored.pop()
    }
    const corrected = scored.length ? intent.terms.filter(t => alternatives.get(t)?.get(scored[0].d.id) > 0) : []
    let destinations = []
    // Typed grade with no matching catalog row is not an item or quote.
    // Only an exact, independently resolved card can be a lookup destination.
    // Do not show these as results or surface the raw card's price.
    const pinnedPrinting = !!(intent.codes.length || intent.fractions.length || (intent.numbers.length && intent.setCodes.length))
    if (!ids.size && intent.type === 'slab' && intent.grader && intent.grade && (intent.clean || pinnedPrinting)) {
      const ungraded = universe({ ...intent, type: 'card', grader: '', grade: null, gradeKind: '' })
      const exact = exactTerms.reduce(intersects, ungraded)
      destinations = [...exact].map(id => documents[id]).filter(d =>
        pinnedPrinting || d.title === intent.clean || d.label.includes(intent.clean))
        .sort((a, b) => compareText(a.title, b.title) || compareText(a.sortId, b.sortId))
        .slice(0, Math.min(8, limit)).map(({ record }) => ({
          kind: 'grade-lookup', cardId: record.id, name: record.name, game: record.game,
          set: record.set, setId: record.setId, number: record.number, lang: record.lang ?? record.language ?? record._lang,
          printing: record.printing ?? record.finish ?? record.variant ?? record.rarity ?? null,
          grader: intent.grader.toUpperCase(), grade: intent.grade, gradeKind: intent.gradeKind,
        }))
    }
    return outcome(ids.size ? 'ok' : 'empty', scored.map(({ d }) => d.record), ids.size, corrected, destinations)
  }
  return { search, size: documents.length, parse: (query, options) => parseQuery(query, options, index) }
}
