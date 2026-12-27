import { gzip, gunzip, bytesToBase64, base64ToBytes } from './qrTransfer.js'
import { decodeCompact, encodeCompact } from './deckBinary.js'
import { templateCode, templateData } from './deckTemplates.js'
import { DictionaryUnavailable } from './deckDictionary.js'

// The SPA and stateless preview use the same codec and immutable, price-free printing facts.
export const DECK_GAMES = {
  pokemon: 'Pokémon TCG', mtg: 'Magic: The Gathering', lorcana: 'Disney Lorcana',
  'one-piece': 'One Piece', riftbound: 'Riftbound', yugioh: 'Yu-Gi-Oh!',
}
export const SHARE_PATH = '/decks/share'
export const MAX_TOKEN = 7800 // 5850 gzip bytes, leaving room for the origin + path under 8 KiB
const MAX_JSON = 96 * 1024
const MAX_ROWS = 250
const kinds = ['', 'event', 'core', 'example', 'unverified']

function check(ok) {
  if (!ok) throw new Error('Invalid or unsupported deck')
}

function field(value, limit, required = false) {
  check(typeof value === 'string' && value.length <= limit && (!required || value.trim()))
  check(!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufffd\ud800-\udfff]/u.test(value))
  check(!['__proto__', 'prototype', 'constructor'].includes(value))
  return value
}

export function printingFields(card) {
  return {
    _lang: card._lang || card.lang || card._raw?.lang || (card.jp ? 'ja' : 'en'),
    priceVariant: card.priceVariant || card.finish || '',
    rarity: card.rarity || '',
    tcgplayerId: String(card.tcgplayerId ?? card._raw?.tcgplayer_id ?? ''),
  }
}

// Passcodes (Yu-Gi-Oh!) and some language pairs can share a provider ID.
// Keep source entries separate even when a fallback id resembles a real one.
export function printingKey(card) {
  const source = card.identityStatus === 'source-only'
  return JSON.stringify([card.cardId, card.setCode || '', String(card.number ?? ''),
    ...Object.values(printingFields(card)), source ? card.name : '', card.game === 'yugioh' ? card.setName : ''])
}

function pack(deck) {
  check(Array.isArray(deck?.cards) && deck.cards.length <= MAX_ROWS)
  return [1, deck.game, deck.name, deck.format ?? '', deck.listKind ?? '', deck.cards.map(c => {
    check(!c.game || c.game === deck.game)
    const { _lang, priceVariant, rarity, tcgplayerId } = printingFields(c)
    const source = c.identityStatus === 'source-only'
    check(source || c.cardId)
    // Trailing optional fields are elided. No local deck ids, prices, art URLs or shelf data.
    const row = [c.quantity, String(c.cardId ?? ''), c.name, String(c.setCode ?? ''), String(c.number ?? ''), c.setName ?? '',
      _lang === 'en' ? '' : _lang, priceVariant, rarity, tcgplayerId, source ? 1 : '']
    while (row.length > 3 && row.at(-1) === '') row.pop()
    return row
  })]
}

function unpack(data) {
  check(Array.isArray(data) && data.length === 6)
  const [version, game, name, format, listKind, rows] = data
  check(version === 1 && typeof game === 'string' && Object.hasOwn(DECK_GAMES, game))
  field(name, 160, true)
  field(format, 64)
  check(kinds.includes(listKind) && Array.isArray(rows) && rows.length > 0 && rows.length <= MAX_ROWS)
  let total = 0
  const cards = rows.map(row => {
    check(Array.isArray(row) && row.length >= 3 && row.length <= 11)
    const [quantity, id, title, setCode = '', number = '', setName = '', lang = '', finish = '',
      rarity = '', product = '', source = 0] = row
    check(Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 999)
    total += quantity
    check(total <= 2000)
    check(source === 0 || source === 1)
    field(id, source ? 768 : 180, !source)
    field(title, 200, true)
    field(setCode, 160)
    field(number, 64)
    field(setName, 160)
    check(/^(?:[a-z]{2,3}(?:-[a-zA-Z]{2,4})?)?$/.test(field(lang, 8)))
    check(/^\d{0,15}$/.test(field(product, 15)))
    field(finish, 64)
    field(rarity, 80)
    return {
      game, cardId: id || `source:${setCode}:${number}:${title}`, name: title, setCode, number, setName,
      quantity, _lang: lang || 'en', priceVariant: finish, rarity, tcgplayerId: product,
      ...(source ? { identityStatus: 'source-only' } : {}), price: null, image: '',
    }
  })
  return { game, name, format, listKind, cards }
}

const tokenFor = bytes => bytesToBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

export async function deckShareUrl(deck, origin = window.location.origin) {
  return (await portableUrl(pack(deck), origin)).full
}

async function portableUrl(data, origin) {
  unpack(data)
  const json = JSON.stringify(data)
  if (new TextEncoder().encode(json).length > MAX_JSON) throw new RangeError('Deck too large')
  const legacy = await gzip(json)
  let packed
  try { packed = await encodeCompact(data, MAX_JSON) }
  catch (error) { if (!(error instanceof DictionaryUnavailable)) throw error }
  const token = tokenFor(packed && packed.length < legacy.length ? packed : legacy)
  if (token.length > MAX_TOKEN) throw new RangeError('Deck too large')
  return { full: origin + SHARE_PATH + '?d=' + token, indexed: !!packed }
}

export async function deckShareLinks(deck, origin = window.location.origin) {
  const data = pack(deck)
  const { full, indexed } = await portableUrl(data, origin)
  let code
  // Skip the optional optimization if the printing table was unavailable.
  if (indexed) {
    try { code = await templateCode(data, MAX_JSON) }
    catch { /* The validated portable link remains available. */ }
  }
  const short = code && origin + '/d/' + code
  return { full, short: short && short.length < full.length ? short : '' }
}

export async function decodeTemplate(code) {
  const data = await templateData(code, MAX_JSON)
  check(new TextEncoder().encode(JSON.stringify(data)).length <= MAX_JSON)
  return unpack(data)
}

export async function decodeDeck(token) {
  check(typeof token === 'string' && token.length <= MAX_TOKEN && /^[\w-]+$/.test(token))
  const bytes = base64ToBytes(token.replaceAll('-', '+').replaceAll('_', '/'))
  check(tokenFor(bytes) === token)
  if (bytes[0] === 0x78) {
    const data = await decodeCompact(bytes, MAX_JSON)
    check(new TextEncoder().encode(JSON.stringify(data)).length <= MAX_JSON)
    return unpack(data)
  }
  return unpack(JSON.parse(await gunzip(bytes, MAX_JSON)))
}

export function deckPreview(deck) {
  const count = deck.cards.reduce((n, card) => n + card.quantity, 0)
  const kind = { core: 'Core only', example: 'Sample', unverified: 'Unverified list' }[deck.listKind]
  return {
    title: deck.name + ' — Rarebox Deck Builder',
    description: [DECK_GAMES[deck.game], deck.format, kind, `${count} card${count === 1 ? '' : 's'}`,
      'View, price, edit and share this deck on Rarebox.'].filter(Boolean).join(' · '),
  }
}
