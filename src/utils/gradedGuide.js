import { buildGradedPcQuery, pcGradeForItem, normalizeCollectorNumber, detectRiftboundVariant } from './gradedPriceQuery.js'
import { normalizeRiftboundSetKey } from './riftboundVariant.js'
import { verifiedEnglishSlabGuides } from '../data/slabGuideCrosswalk.js'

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

/** Verify the official canonical title includes the same game, language, set,
 * collector number and variant. Unrecognized provider aliases fail closed. */
export function matchGradedGuide(slab, url, { confirmedProduct = false } = {}) {
  const ref = parseGradedGuideRef(url)
  if (!ref?.path) return false
  const [, , setSlug, cardSlug] = ref.path.split('/')
  const game = slab.game || 'pokemon'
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
  const formatSet = text => {
    if (game === 'riftbound') return normalizeRiftboundSetKey(text)
    const label = setKey(stripLocale(normalize(text).replace(gamePrefix, '').replace(/^tcg\b/, '')))
    // Only independently verified full set-title aliases. Do not strip
    // qualifiers such as Commander, branded reprints, language, or finish.
    if (game === 'pokemon' && intendedJP && label === 'card 151') return '151'
    if ((game === 'mtg' || game === 'magic') && label === 'the lord of the rings tales of middle earth') return 'lord of the rings'
    if (game === 'lorcana' && label === 'the first chapter') return 'first chapter'
    return label
  }
  const expectedSet = formatSet(setLabel)
  const actualSet = formatSet(setSlug)
  const expectedName = normalize(intendedJP
    ? String(slab.name || slab.cardData?.name || '').replace(/\s*\((?:JP|JA)\)\s*$/i, '')
    : slab.name || slab.cardData?.name)
  const collectorNumber = String(slab.number ?? slab.cardData?.number ?? '').trim().split('/')[0]
  const expectedNumber = normalize(collectorNumber.replace(/^#/, ''))
  const actualName = normalize(cardSlug)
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
    const variant = String(slab.priceVariant || '').toLowerCase()
    const finish = {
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
    }[variant]
    // JP zero padding isn't a variant: #025 and #25 can be the same
    // catalog number; an entirely different suffix still cannot match.
    const numbers = intendedJP && /^\d+$/.test(expectedNumber)
      ? [...new Set([expectedNumber, ...(actualName.match(/\b\d+\b/g) || []).filter(n => Number(n) === Number(expectedNumber))])]
      : [expectedNumber]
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
  const linked = verifiedEnglishSlabGuides[slab.cardId]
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
