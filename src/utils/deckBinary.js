import { deckDictionary } from './deckDictionary.js'

// Append-only wire constants. A compact record always reconstructs a v1 row,
// which then passes the same schema, string and quantity checks as a legacy URL.
const games = ['pokemon', 'mtg', 'lorcana', 'one-piece', 'riftbound', 'yugioh']
const kinds = ['', 'event', 'core', 'example', 'unverified']
const finishes = ['', 'normal', 'foil', 'holofoil', 'reverseHolofoil', 'etched']
// Frozen printed abbreviations used in tournament lists. Other labels are literal.
const pokemonLabels = {
  sv1: 'SVI', sv2: 'PAL', sv3: 'OBF', sv3pt5: 'MEW', sv4: 'PAR', sv4pt5: 'PAF',
  sv5: 'TEF', sv6: 'TWM', sv6pt5: 'SFA', sv7: 'SCR', sv8: 'SSP', sv8pt5: 'PRE',
  sv9: 'JTG', sv10: 'DRI', zsv10pt5: 'BLK', rsv10pt5: 'WHT', me1: 'MEG',
  me2: 'PFL', me2pt5: 'ASC', me3: 'POR', me4: 'CRI', me5: 'PBL', me6: 'DLR',
  sve: 'SVE', svp: 'PR-SV',
}
const utf8 = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function check(condition) {
  if (!condition) throw new Error('Invalid compact deck')
}

function reference(game, row, options) {
  const [, , name, code, number, label, lang, finish = '', rarity, product, source] = row
  if (source || lang || !options || !finishes.includes(finish)) return null
  // The lookup bucket is not a printing identity. Require the name, release,
  // collector number and any recorded rarity/product to agree as well.
  const matches = options.filter(({ entry: e }) => e[1] === name && e[2] === code && e[3] === number &&
    (!rarity || e[5] === rarity) && (!product || !e[6] || e[6] === product))
  if (matches.length !== 1) return null
  const { index, entry } = matches[0]
  const alias = game === 'pokemon' && label && label === pokemonLabels[code]
  const flags = (label === entry[4] ? 0 : alias ? 3 : label ? 2 : 1) |
    (rarity ? 4 : 0) | (product ? (entry[6] ? 8 : 128) : 0) | (finishes.indexOf(finish) << 4)
  return { index, flags }
}

export async function printingReferences(game, rows) {
  const wanted = new Map(rows.filter(r => !r[10] && !r[6]).map(r => [r[1], []]))
  if (!wanted.size) return null
  const table = await deckDictionary(game)
  table.forEach((entry, index) => wanted.get(entry[0])?.push({ entry, index }))
  return rows.map(row => reference(game, row, wanted.get(row[1])))
}

// The template delta and the v2 decoder must resolve flags identically.
export function printingRow(game, entry, qty, flags, string) {
  const finish = finishes[(flags >>> 4) & 7]
  check(finish != null && (flags & 136) !== 136)
  check(entry && (!(flags & 4) || entry[5]) && (!(flags & 8) || entry[6]))
  const [id, title, code, number, label, rarity, product] = entry
  const mode = flags & 3
  if (mode === 3) check(game === 'pokemon' && Object.hasOwn(pokemonLabels, code))
  const setName = mode === 0 ? label : mode === 1 ? '' : mode === 2 ? string() : pokemonLabels[code]
  const sku = flags & 128 ? string() : flags & 8 ? product : ''
  const row = [qty, id, title, code, number, setName, '', finish, flags & 4 ? rarity : '', sku]
  while (row.length > 3 && row.at(-1) === '') row.pop()
  return row
}

export async function encodeCompact([, game, name, format, kind, rows], limit) {
  const records = await printingReferences(game, rows)
  if (!records?.some(Boolean)) return null
  const out = [2, games.indexOf(game), kinds.indexOf(kind)]
  function uint(n) {
    while (n >= 128) {
      out.push((n & 127) | 128)
      n >>>= 7
    }
    out.push(n)
  }
  function string(value) {
    const bytes = utf8.encode(value)
    uint(bytes.length)
    out.push(...bytes)
  }
  string(name)
  string(format)
  uint(rows.length)
  let last = 0
  for (const [i, row] of rows.entries()) {
    const ref = records[i]
    if (!ref) {
      // Unknown, ambiguous and source-only rows travel intact, in order.
      uint(0)
      string(JSON.stringify(row))
      continue
    }
    const delta = ref.index - last
    last = ref.index
    const zigzag = delta < 0 ? -2 * delta - 1 : 2 * delta
    uint((zigzag + 1) * 8 + Math.min(7, row[0] - 1))
    if (row[0] >= 8) uint(row[0])
    out.push(ref.flags)
    if ((ref.flags & 3) === 2) string(row[5])
    if (ref.flags & 128) string(row[9])
  }
  if (out.length > limit) return null
  const stream = new Blob([Uint8Array.from(out)]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function decodeCompact(bytes, limit) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
  let size = 0
  const bounded = stream.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      size += chunk.length
      check(size <= limit)
      controller.enqueue(chunk)
    },
  }))
  const data = new Uint8Array(await new Response(bounded).arrayBuffer())
  let at = 0
  function byte() {
    check(at < data.length)
    return data[at++]
  }
  function uint() {
    let n = 0
    for (let shift = 0; shift <= 21; shift += 7) {
      const b = byte()
      n |= (b & 127) << shift
      if (b < 128) {
        check(!shift || b !== 0)
        return n
      }
    }
    check(false)
  }
  function string() {
    const length = uint()
    check(at + length <= data.length)
    const value = decoder.decode(data.subarray(at, at + length))
    at += length
    return value
  }
  check(byte() === 2)
  const game = games[byte()]
  const kind = kinds[byte()]
  const name = string()
  const format = string()
  const count = uint()
  check(game && kind != null && count > 0 && count <= 250)
  const rows = []
  let index = 0
  let table
  for (let i = 0; i < count; i++) {
    const tag = uint()
    if (!tag) {
      rows.push(JSON.parse(string()))
      continue
    }
    check(tag >= 8)
    const delta = (tag >>> 3) - 1
    index += (delta >>> 1) ^ -(delta & 1)
    const qty = (tag & 7) === 7 ? uint() : (tag & 7) + 1
    const flags = byte()
    table ??= await deckDictionary(game)
    rows.push(printingRow(game, table[index], qty, flags, string))
  }
  check(at === data.length && table)
  return [1, game, name, format, kind, rows]
}
