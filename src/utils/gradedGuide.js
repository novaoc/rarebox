import { buildGradedPcQuery, pcGradeForItem, normalizeCollectorNumber, detectRiftboundVariant } from './gradedPriceQuery.js'
import { normalizeRiftboundSetKey } from './riftboundVariant.js'
import { neoGenesisLugiaGuides, verifiedEnglishSlabGuides } from '../data/slabGuideCrosswalk.js'

const PC_HOST = 'www.pricecharting.com'
const PATH = /^\/game\/[a-z\d_.&!'+()-]{1,160}\/[a-z\d_.&!'+()-]{1,200}$/i
const ID = /^\d{1,20}$/
const normalize = text => String(text || '').normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** No user-defined host, ports, URL parameters, fragments or relative routes. */
export function parseGradedGuideRef(input) {
  const src = String(input || '').trim()
  if (ID.test(src)) return { id: src }
  try {
    const url = new URL(src)
    if (url.protocol !== 'https:' || ![PC_HOST, 'pricecharting.com'].includes(url.hostname)
      || url.username || url.password || url.port) return null
    const path = decodeURIComponent(url.pathname)
    if (/^\/game\/\d{1,20}$/.test(path)) return { id: path.slice(6) }
    if (!PATH.test(path) || path.split('/').some(part => part === '.' || part === '..')) return null
    return { path }
  } catch {
    return null
  }
}

export function trackedSlabRef(slab) {
  const id = String(slab?.pcProductId || '')
  const path = String(slab?.pcGuidePath || '')
  const validPath = PATH.test(path) && !path.split('/').some(part => part === '.' || part === '..')
  if (ID.test(id)) return validPath ? { id, path } : { id }
  return validPath ? { path } : null
}

const GAME_PREFIX = {
  pokemon: /^(?:pokemon)(?: |$)/,
  riftbound: /^(?:riftbound)(?: |$)/,
  'one-piece': /^(?:one piece)(?: |$)/,
  yugioh: /^(?:yu gi oh|yugioh)(?: |$)/,
  mtg: /^(?:magic the gathering|magic)(?: |$)/,
  magic: /^(?:magic the gathering|magic)(?: |$)/,
  lorcana: /^(?:disney lorcana|lorcana)(?: |$)/,
}
const stripLocale = text => text.replace(/\b(?:japanese|english|japan|jp|ja|en)\b/g, ' ').replace(/ +/g, ' ').trim()
const setKey = text => normalize(text).replace(/^scarlet (?:and )?violet (?:sv )?151$/, '151')

const FINISH_LABELS = {
  reverseholofoil: ['reverse holo', 'reverse holofoil'],
  '1steditionholofoil': ['1st edition', '1st edition holo'],
  '1steditionnormal': ['1st edition', '1st edition non holo'],
  unlimitedholofoil: ['unlimited', 'unlimited holo'],
  unlimitednormal: ['unlimited', 'unlimited non holo'],
  shadowlessholofoil: ['shadowless', 'shadowless holo'],
  shadowlessnormal: ['shadowless', 'shadowless non holo'],
  masterball: ['master ball', 'master ball reverse holo', 'master ball reverse holofoil', 'master ball mirror'],
  pokeball: ['poke ball', 'poke ball reverse holo', 'poke ball reverse holofoil', 'poke ball mirror'],
  quickball: ['quick ball', 'quick ball reverse holo'],
  loveball: ['love ball', 'love ball reverse holo'],
  friendball: ['friend ball', 'friend ball reverse holo'],
  duskball: ['dusk ball', 'dusk ball reverse holo'],
  mirror: ['mirror holo', 'mirror holographic'],
  energysymbol: ['energy symbol', 'energy symbol reverse holo'],
  foil: ['foil'],
  etched: ['etched', 'foil etched', 'etched foil'],
}

function guideSet(game, intendedJP, text) {
  if (game === 'riftbound') return normalizeRiftboundSetKey(text)
  const label = setKey(stripLocale(normalize(text).replace(GAME_PREFIX[game], '').replace(/^tcg\b/, '')))
  // Only independently verified full set-title aliases. Do not strip
  // qualifiers such as Commander, branded reprints, language, or finish.
  if (game === 'pokemon' && intendedJP && label === 'card 151') return '151'
  if (game === 'pokemon' && intendedJP && label === 'gengar vmax high class deck') return 'gengar vmax high class'
  if (game === 'pokemon' && intendedJP && label === 'terastal festival ex') return 'terastal festival'
  if (game === 'one-piece' && /^(?:op ?01|romance dawn op ?01|op ?01 romance dawn)$/.test(label)) return 'romance dawn'
  if ((game === 'mtg' || game === 'magic') && label === 'the lord of the rings tales of middle earth') return 'lord of the rings'
  if (game === 'lorcana' && label === 'the first chapter') return 'first chapter'
  return label
}

function guideName(slab, jp) {
  const title = String(slab.name || slab.cardData?.name || '')
  const name = normalize(jp ? title.replace(/\s*\((?:JP|JA)\)\s*$/i, '') : title)
  if (slab.game === 'one-piece' && !jp && guideSet(slab.game, jp, slab.setName || slab.cardData?.set?.name) === 'romance dawn') {
    const number = String(slab.number ?? slab.cardData?.number ?? '').toUpperCase()
    if (number === 'OP01-001' && name === 'roronoa zoro 001') return 'roronoa zoro'
    if (number === 'OP01-001' && name === 'roronoa zoro 001 parallel') return 'roronoa zoro alternate art'
    if (number === 'OP01-120' && name === 'shanks parallel manga alternate art') return 'shanks manga alternate art'
  }
  return name
}

// PriceCharting catalogs these four English Black Star Promos under
// Celebrations. This is not a set-wide alias: the jumbo, lot, Japanese
// releases and other promos must never inherit one of these guides.
function isCelebrationsPikachuComponent(game, jp, set, name, number, variant) {
  return game === 'pokemon' && !jp && set === 'swsh black star promos'
    && name === 'pikachu v union' && /^swsh(?:139|140|141|142)$/.test(number)
    && ['', 'holofoil'].includes(variant)
}

const GUIDE_PREFIX = { pokemon: 'pokemon', 'one-piece': 'one-piece', mtg: 'magic',
  magic: 'magic', lorcana: 'lorcana', yugioh: 'yugioh', riftbound: 'riftbound' }

// These enchanted First Chapter numbers have no nonfoil counterpart.
function implicitFoil(game, set, name, number) {
  return game === 'lorcana' && set === 'first chapter'
    && ((name === 'elsa spirit of winter' && number === '207')
      || (name === 'mickey mouse wayward sorcerer' && number === '208'))
}

/** Propose one path, never a price. The endpoint rejects redirects away
 * from this path and verifiedSlabQuote rechecks the returned identity. */
export function directSlabGuideRef(slab) {
  const game = slab.game || 'pokemon'
  if (!Object.hasOwn(GUIDE_PREFIX, game)) return null
  const jp = ['ja', 'jp', 'jpn', 'japanese'].includes(normalize(slab._lang || slab.cardData?._lang))
  let set = guideSet(game, jp, slab.setName || slab.cardData?.set?.name)
  let name = guideName(slab, jp)
  let number = normalize(String(slab.number ?? slab.cardData?.number ?? '').split('/')[0])
  if (!set || !name || !number) return null
  if (jp) {
    number = number.replace(/^0+(?=\d+$)/, '')
  }
  if (game === 'pokemon' && set === '151') set = 'scarlet & violet 151'
  if (game === 'riftbound') {
    if (set === 'origin') set = 'origins'
    name = name.replace(/ overnumbered$/, '')
  }
  const variant = String(slab.priceVariant || '').toLowerCase()
  if (isCelebrationsPikachuComponent(game, jp, set, name, number, variant)) set = 'celebrations'
  let finish = ''
  if (Object.hasOwn(FINISH_LABELS, variant)) finish = FINISH_LABELS[variant][0]
  else if (!['', 'normal', 'holofoil'].includes(variant)) return null
  // Origins overnumbered cards are foil-only and listed by collector number.
  if (game === 'riftbound' && set === 'origins' && variant === 'foil'
    && / (?:overnumbered|signature)$/.test(guideName(slab, jp))) finish = ''
  if (game === 'pokemon' && !jp && set === 'neo genesis' && name === 'lugia' && number === '9'
    && variant === 'unlimitedholofoil') finish = ''
  if (variant === 'foil' && implicitFoil(game, set, name, number)) finish = ''
  const slug = parts => parts.filter(Boolean).join(' ').replace(/ +/g, '-')
  const path = '/game/' + slug([GUIDE_PREFIX[game], jp && 'japanese', set]) + '/' + slug([name, finish, number])
  return matchGradedGuide(slab, 'https://' + PC_HOST + path) ? { path } : null
}

/** Verify the official canonical title includes the same game, language, set,
 * collector number and variant. Unrecognized provider aliases fail closed. */
export function matchGradedGuide(slab, url, { confirmedProduct = false } = {}) {
  const ref = parseGradedGuideRef(url)
  if (!ref?.path) return false
  const [, , setSlug, cardSlug] = ref.path.split('/')
  const game = slab.game || 'pokemon'
  if (!Object.hasOwn(GAME_PREFIX, game)) return false
  const variant = String(slab.priceVariant || '').toLowerCase()
  if (!Object.hasOwn(FINISH_LABELS, variant) && !['', 'normal', 'holofoil'].includes(variant)) return false
  const gamePrefix = GAME_PREFIX[game]
  if (!gamePrefix || !gamePrefix.test(normalize(setSlug))) return false
  const language = value => {
    const key = String(value ?? '').trim().toLowerCase()
    if (!key) return ''
    return ['ja', 'jp', 'jpn', 'japanese'].includes(key) ? 'ja' : ['en', 'eng', 'english'].includes(key) ? 'en' : null
  }
  const direct = language(slab._lang)
  const nested = language(slab.cardData?._lang)
  if (direct === null || nested === null || (direct && nested && direct !== nested)) return false
  const intendedJP = (direct || nested) === 'ja'
  const actualJP = /\b(?:japanese|japan|jp)\b/.test(normalize(setSlug))
  if (actualJP !== intendedJP) return false
  const setLabel = slab.setName || slab.cardData?.set?.name
  if (!intendedJP && /\b(?:japanese|japan|jp)\b/.test(normalize(setLabel))) return false
  const expectedSet = guideSet(game, intendedJP, setLabel)
  const actualSet = guideSet(game, intendedJP, setSlug)
  const expectedName = guideName(slab, intendedJP)
  const collectorNumber = String(slab.number ?? slab.cardData?.number ?? '').trim().split('/')[0]
  const expectedNumber = normalize(collectorNumber.replace(/^#/, ''))
  const actualName = normalize(cardSlug)
  if (game === 'pokemon' && !intendedJP && expectedSet === 'neo genesis' && expectedName === 'lugia' && expectedNumber === '9') {
    const guide = neoGenesisLugiaGuides[slab.priceVariant]
    if (Array.isArray(guide)) return ref.path === guide[1]
    // Old listings may have a pinned product but no finish label. Continue
    // to honor that exact guide without assigning a default to a new row.
    const pinned = trackedSlabRef(slab)
    return !variant && Object.values(neoGenesisLugiaGuides).some(([id, path]) => ref.path === path
      && (pinned?.id || pinned?.path) && (!pinned.id || pinned.id === id) && (!pinned.path || pinned.path === path))
  }
  if (isCelebrationsPikachuComponent(game, intendedJP, expectedSet, expectedName, expectedNumber, variant)) {
    return actualSet === 'celebrations' && actualName === expectedName + ' ' + expectedNumber
  }
  if (game === 'riftbound' && expectedSet && expectedSet === actualSet && expectedName && expectedNumber) {
    // Slugs drop brackets; preserve exact variant in both forms, and keep the
    // existing set and zero-padding semantics from the shared Riftbound helpers.
    const match = actualName.match(/^(.*) (\d+)$/)
    const canonicalName = value => value.replace(/\bovernumbered\b/g, '')
      .replace(/\b(?:alt art|alternative art|alt)\b/g, 'alternate art')
      .replace(/\blaunch exclusive\b/g, 'launch promo').replace(/\bsig\b/g, 'signature')
      .replace(/ +/g, ' ').trim()
    if (match && normalizeCollectorNumber(match[2]) === normalizeCollectorNumber(collectorNumber)
      && detectRiftboundVariant(match[1]) === detectRiftboundVariant(expectedName)
      && canonicalName(match[1]) === canonicalName(expectedName)) return true
  }
  if (expectedSet && expectedSet === actualSet && expectedName && expectedNumber) {
    const finish = Object.hasOwn(FINISH_LABELS, variant) ? FINISH_LABELS[variant] : null
    // JP zero padding isn't a variant: #025 and #25 can be the same
    // catalog number; an entirely different suffix still cannot match.
    const numbers = intendedJP && /^\d+$/.test(expectedNumber)
      ? [...new Set([expectedNumber, ...(actualName.match(/\b\d+\b/g) || []).filter(n => Number(n) === Number(expectedNumber))])]
      : [expectedNumber]
    if (variant === 'foil' && !intendedJP && implicitFoil(game, expectedSet, expectedName, expectedNumber)
      && actualName === expectedName + ' ' + expectedNumber) return true
    if (finish) return numbers.some(n => finish.some(f => actualName === expectedName + ' ' + f + ' ' + n
      || actualName === expectedName + ' ' + n + ' ' + f))
    if (numbers.some(n => actualName === expectedName + ' ' + n)) return true
  }
  // A vendor may have selected a canonical PriceCharting printing directly
  // from the provider list rather than a Rarebox card catalog. Its stored title
  // already contains the collector number and variant; compare the entire title.
  return confirmedProduct && Boolean(expectedSet && expectedSet === actualSet
    && expectedName && actualName === expectedName && /\d/.test(actualName))
}

/** Only recover genuinely unpriced slabs. Historical manual/imported values
 * may not carry a mode yet; protect them too. Explicit $0 is a value. */
export function canFindAutomaticSlabGuide(slab) {
  if (!slab || slab.type !== 'graded' || !slab.grade || !slab.gradingCompany
    || pcGradeForItem(slab) === 'unsupported10'
    || slab.slabPriceMode === 'manual' || trackedSlabRef(slab)
    || Number.isFinite(slab.currentValue)) return false
  return Boolean((slab.name || slab.cardData?.name)
    && (slab.setName || slab.cardData?.set?.name)
    && (slab.number || slab.cardData?.number))
}

export function verifiedSlabGuideRef(slab) {
  const language = String(slab?._lang || slab?.cardData?._lang || 'en').toLowerCase()
  if ((slab?.game || 'pokemon') !== 'pokemon' || !['en', 'eng', 'english'].includes(language)) return null
  const linked = slab.cardId === 'neo1-9' ? neoGenesisLugiaGuides[slab.priceVariant] : verifiedEnglishSlabGuides[slab.cardId]
  if (!Array.isArray(linked)) return null
  const [id, path] = linked
  return matchGradedGuide(slab, `https://${PC_HOST}${path}`) ? { id, path } : null
}

export function findSlabGuideQuery(slab) {
  return buildGradedPcQuery(slab)
}

export function guideIsStored(item) {
  return Boolean(trackedSlabRef(item))
}

export function guidePriceUpdate(result, now = new Date().toISOString()) {
  return {
    slabPriceMode: 'guide',
    pcProductId: result.product_id || null,
    pcGuidePath: result.product_path || null,
    currentValue: result.price,
    lastPriceUpdate: result.observedAt || now,
  }
}

export function manualSlabValue(value) {
  return { slabPriceMode: 'manual', pcProductId: null, pcGuidePath: null, currentValue: value, lastPriceUpdate: null }
}

export function slabIdentityKey(slab) {
  return JSON.stringify([slab.type, slab.game, slab._lang || slab.cardData?._lang,
    slab.cardId, slab.name || slab.cardData?.name, slab.setName || slab.cardData?.set?.name,
    slab.number || slab.cardData?.number, slab.priceVariant, slab.gradingCompany, pcGradeForItem(slab)])
}
