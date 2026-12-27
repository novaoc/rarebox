import releaseA from '../data/deckTemplatesA.json' with { type: 'json' }
import { decodeCompact, printingReferences, printingRow } from './deckBinary.js'
import { deckDictionary } from './deckDictionary.js'
import { base64ToBytes } from './qrTransfer.js'

// Release A is frozen. Its two-character keys never follow live rankings.
// The embedded values are public v2 tokens, not user-created links.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const maxDelta = 160
const maxEdits = 8
const flags = { pokemon: 0, mtg: 20, lorcana: 20, 'one-piece': 4, riftbound: 28, yugioh: 4 }
const width = count => Math.ceil(Math.log2(count))
const key = row => JSON.stringify(row)

function check(condition) {
  if (!condition) throw new Error('Invalid template link')
}

async function template(id, limit) {
  check(Object.hasOwn(releaseA, id))
  const [game, name, token] = releaseA[id]
  const data = await decodeCompact(base64ToBytes(token.replaceAll('-', '+').replaceAll('_', '/')), limit)
  check(data[1] === game && data[2] === name)
  return data
}

// Align the two ordered lists. Positions always refer to the original list.
// A one-row lookahead handles a removal or insertion without rewriting the tail.
// More complex rearrangements can always use the full portable representation.
function differences(before, after) {
  const a = before.map(key)
  const b = after.map(key)
  const edits = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue }
    if (edits.length === maxEdits) return null
    if (i === a.length || (j + 1 < b.length && a[i] === b[j + 1])) {
      edits.push({ pos: i, row: after[j++], insert: true })
    } else if (j === b.length || (i + 1 < a.length && a[i + 1] === b[j])) {
      edits.push({ pos: i++, row: null })
    } else {
      edits.push({ pos: i++, row: after[j++] })
    }
  }
  return edits
}

// Pack directly into URL-safe sextets. Three bits for the edit count and
// two per opcode. A common swap inherits the previous quantity and uses
// only the exact printing index and the release's fixed v2 flag defaults.
async function encodeDelta(game, before, edits) {
  const table = await deckDictionary(game)
  const refs = await printingReferences(game, edits.map(e => e.row || []))
  let bits = ''
  function write(value, size) {
    check(value >= 0 && value < 2 ** size)
    bits += value.toString(2).padStart(size, '0')
  }
  write(edits.length - 1, 3)
  for (const [i, { pos, row, insert }] of edits.entries()) {
    write(pos, width(before.length + 1))
    const old = before[pos]
    const ref = refs?.[i]
    if (!row || (!insert && key(row.slice(1)) === key(old.slice(1)))) {
      write(0, 2)
      write(row ? row[0] : 0, 10)
    } else if (ref && ref.flags === flags[game] && row[0] === (insert ? 1 : old[0])) {
      write(insert ? 2 : 1, 2)
      write(ref.index, width(table.length))
    } else {
      write(3, 2)
      write(insert ? 1 : 0, 1)
      const source = before.findIndex(other => key(other) === key(row))
      if (source !== -1) {
        write(0, 2)
        write(source, width(before.length))
      } else if (ref && (ref.flags & 3) !== 2 && !(ref.flags & 128)) {
        write(1, 2)
        write(ref.index, width(table.length))
        write(ref.flags, 8)
        write(row[0], 10)
      } else {
        const bytes = new TextEncoder().encode(key(row))
        if (bytes.length > 110) return null
        write(2, 2)
        write(bytes.length, 7)
        for (const byte of bytes) write(byte, 8)
      }
    }
    if (bits.length > maxDelta * 6) return null
  }
  return bits.match(/.{1,6}/g).map(group => alphabet[parseInt(group.padEnd(6, '0'), 2)]).join('')
}

async function applyDelta(game, before, delta) {
  const bits = Array.from(delta, c => alphabet.indexOf(c).toString(2).padStart(6, '0')).join('')
  let at = 0
  function read(size) {
    check(at + size <= bits.length)
    const value = parseInt(bits.slice(at, at + size), 2)
    at += size
    return value
  }
  const table = await deckDictionary(game)
  function printing(extended, quantity) {
    const entry = table[read(width(table.length))]
    const mode = extended ? read(8) : flags[game]
    check((mode & 3) !== 2 && !(mode & 128))
    return printingRow(game, entry, extended ? read(10) : quantity, mode)
  }
  const rows = []
  const count = read(3) + 1
  let cursor = 0
  for (let i = 0; i < count; i++) {
    const pos = read(width(before.length + 1))
    const op = read(2)
    const insert = op === 2 || (op === 3 && read(1))
    check(pos >= cursor && (insert ? pos <= before.length : pos < before.length))
    rows.push(...before.slice(cursor, pos))
    cursor = insert ? pos : pos + 1
    if (op === 0) {
      const qty = read(10)
      if (qty) rows.push([qty, ...before[pos].slice(1)])
    } else if (op < 3) {
      rows.push(printing(false, insert ? 1 : before[pos][0]))
    } else {
      const type = read(2)
      if (type === 0) {
        const source = read(width(before.length))
        check(source < before.length)
        rows.push(before[source])
      } else if (type === 1) {
        rows.push(printing(true))
      } else {
        check(type === 2)
        const length = read(7)
        check(length <= 110)
        const bytes = Uint8Array.from({ length }, () => read(8))
        rows.push(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
      }
    }
  }
  check(bits.length - at < 6 && !bits.slice(at).includes('1'))
  return rows.concat(before.slice(cursor))
}

export async function templateData(code, limit) {
  check(typeof code === 'string' && code.length >= 2 && code.length <= 2 + maxDelta && /^[\w-]+$/.test(code))
  const data = await template(code.slice(0, 2), limit)
  if (code.length > 2) data[5] = await applyDelta(data[1], data[5], code.slice(2))
  return data
}

export async function templateCode(data, limit) {
  const [, game, name, , , rows] = data
  for (const [id, [tcg, title]] of Object.entries(releaseA)) {
    if (game !== tcg || name !== title) continue
    const base = await template(id, limit)
    if (key(data.slice(0, 5)) !== key(base.slice(0, 5))) continue
    const edits = differences(base[5], rows)
    if (!edits) continue
    if (!edits.length) return id
    const delta = await encodeDelta(game, base[5], edits)
    // Compare the complete ordered wire records, including source-only,
    // language, labels, variants and quantities, before offering a short URL.
    if (delta && key(await applyDelta(game, base[5], delta)) === key(rows)) return id + delta
  }
  return null
}
