// Standalone experiment, not a dependency of the simulator or existing engine.
// Shared semantics for reference scan and sorted, packed inverted postings.
const terms = s => String(s ?? '').normalize('NFKD').toLowerCase()
  .replace(/\p{Mark}/gu, '').match(/[\p{Letter}\p{Number}]+/gu) || []
const compact = s => terms(s).join('')
const GAME_WORDS = {
  pokemon: 'pokemon', mtg: 'magic mtg', yugioh: 'yugioh', riftbound: 'riftbound',
  lorcana: 'lorcana disney', 'one-piece': 'one piece onepiece'
}
const DISPLAY = /\b(?:display|booster box)\b/i
const WORDSET = /\p{Number}/u
const splitQuery = raw => {
  const s = raw.replace(/\bterastal fest\b/gi, 'terastal festival')
    .replace(/\byu[ -]?gi[ -]?oh!?\b/gi, 'yugioh')
    .replace(/\bmagic\s*:?\s*the\s+gathering\b/gi, 'mtg')
    .replace(/\bmega\s+evolution\s+(?:booster\s+)?box\s+in\s+hands?\b/gi, 'mega evolution booster box enhanced')
    .replace(/\b(?:pokemon|pkmn)\s+(?=jp\b)/gi, 'pokemon ')
  const tokens = new Set(terms(s))
  const number = /(?:^|\s)#(\d+)[★*]?(?:\/\d+)?(?=\s|$)/.exec(s)?.[1] || null
  if (number) tokens.delete(number)
  if (number && /[#]\d+[★*]/.test(s)) tokens.add('signature')
  const lang = /(?:^|\s)(?:japanese|jpn?|ja)(?=\s|$)/i.test(s) ? 'ja'
    : /(?:^|\s)(?:english|eng|en)(?=\s|$)/i.test(s) ? 'en' : null
  if (lang) for (const k of lang === 'ja' ? ['japanese','jp','jpn','ja'] : ['english','eng','en']) tokens.delete(k)
  return { tokens: [...tokens], lang, number }
}
const queries = s => splitQuery(s)
const uniq = arr => [...new Set(arr.filter(Boolean))]
function tokensFor(row) {
  const compound = [compact(row.number), compact(row.setId)]
  const format = row.type === 'sealed' && DISPLAY.test(row.name) ? ['box', 'display'] : []
  const grading = row.type === 'slab' ? ['slab', 'graded'] : []
  const tags = terms([row.name, row.set, row.setId, row.number, row.upc, row.finish,
    row.rarity, row.grader, row.grade, (row.aliases || []).join(' '), GAME_WORDS[row.game], row.type].join(' '))
  // Do not duplicate rows or derive prices from query similarity.
  const setAliases = row.game === 'pokemon' && /\bterastal fest(?:ival)?\b/i.test(row.set) ? ['terastal','fest','festival'] : []
  return uniq([...tags, ...compound, ...format, ...grading, ...setAliases])
}
function allows(row, context, parsed) {
  return (!context.kind || context.kind === row.type)
    && (!context.game || context.game === row.game)
    && (!(context.lang || parsed.lang) || (context.lang || parsed.lang) === row.lang)
    && (!parsed.number || row.number.replace(/^0+(?=\d)/, '') === parsed.number.replace(/^0+(?=\d)/, ''))
}
function match(token, word) {
  return WORDSET.test(token) ? word === token : word.startsWith(token)
}
function rank(row, tokens) {
  const name = terms(row.name)
  const alias = (row.aliases || []).map(a => terms(a))
  const clean = tokens.join(' ')
  const full = name.join(' ') === clean || alias.some(a => a.join(' ') === clean)
  const unintendedCase = Number(row.type === 'sealed' && /\bcase\b/i.test(row.name)
    && !tokens.includes('case') && (tokens.includes('box') || tokens.includes('display')))
  return Number(full) * 300 - 24 * unintendedCase + tokens.reduce((score, t) => score
    + (name.includes(t) ? 12 : name.some(v => match(t, v)) ? 4 : 0)
    + (t === compact(row.number) ? 20 : 0) + (t === compact(row.setId) ? 12 : 0), 0)
}
function topRows(rows, ids, query, context, K = 24) {
  const scored = []
  let total = 0
  for (const rid of ids) {
    const row = rows[rid]
    if (!allows(row, context, query)) continue
    total++
    const score = rank(row, query.tokens)
    if (scored.length >= K && score <= scored[K - 1].score) continue
    // Candidate iterators are sorted by id, so ties keep catalogue order.
    let i = scored.length
    while (i > 0 && scored[i - 1].score < score) i--
    scored.splice(i, 0, { score, rid })
    if (scored.length > K) scored.pop()
  }
  return { total, hits: scored.map(v => rows[v.rid]) }
}
export function makeScan(rows) {
  const words = rows.map(tokensFor)
  const search = (q, context = {}) => {
    const query = queries(q)
    if (!query.tokens.length) return { total: 0, hits: [] }
    function* candidates() {
      for (let rid = 0; rid < words.length; rid++) {
        if (!allows(rows[rid], context, query)) continue
        if (query.tokens.every(t => words[rid].some(w => match(t, w)))) yield rid
      }
    }
    return topRows(rows, candidates(), query, context)
  }
  return { search }
}
// Two typed arrays preserve sorted, deduplicated IDs without JS objects per hit.
export function packIndex(rows) {
  const map = new Map()
  for (let rid = 0; rid < rows.length; rid++) {
    for (const t of tokensFor(rows[rid])) {
      const ids = map.get(t)
      if (ids) ids.push(rid); else map.set(t, [rid])
    }
  }
  const dictionary = [...map.keys()].sort()
  const offsets = new Uint32Array(dictionary.length + 1)
  for (let j = 0; j < dictionary.length; j++) offsets[j + 1] = offsets[j] + map.get(dictionary[j]).length
  const hits = new Uint32Array(offsets[offsets.length - 1])
  for (let j = 0; j < dictionary.length; j++) hits.set(map.get(dictionary[j]), offsets[j])
  return { dictionary, offsets, hits }
}
function lowerBound(a, key) {
  let lo = 0, hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (a[mid] < key) lo = mid + 1; else hi = mid
  }
  return lo
}
function member(a, key) {
  let lo = 0, hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (a[mid] < key) lo = mid + 1; else hi = mid
  }
  return a[lo] === key
}
export function makeIndexed(rows, packed) {
  const { dictionary, offsets, hits } = packed
  const forToken = word => {
    const i = lowerBound(dictionary, word)
    if (WORDSET.test(word)) return dictionary[i] === word ? hits.subarray(offsets[i], offsets[i + 1]) : new Uint32Array()
    let end = i
    while (dictionary[end]?.startsWith(word)) end++
    if (end === i) return new Uint32Array()
    if (end === i + 1) return hits.subarray(offsets[i], offsets[end])
    const list = hits.slice(offsets[i], offsets[end]).sort()
    let cursor = 1
    for (let j = 1; j < list.length; j++) if (list[j] !== list[cursor - 1]) list[cursor++] = list[j]
    return list.subarray(0, cursor)
  }
  const search = (q, context = {}) => {
    const query = queries(q)
    if (!query.tokens.length) return { total: 0, hits: [] }
    const lists = query.tokens.map(forToken).sort((a, b) => a.length - b.length)
    const rest = lists.slice(1)
    function* intersect() {
      for (const rid of lists[0]) {
        if (rest.every(ids => member(ids, rid))) yield rid
      }
    }
    return topRows(rows, intersect(), query, context)
  }
  return { search }
}
// Binary interchange for a generated, immutable snapshot; no Node imports
// in the engine so the decoder + query can run in a browser Worker.
export function encodePacked({ dictionary, offsets, hits }) {
  const text = new TextEncoder().encode(JSON.stringify(dictionary))
  const wordsAt = (8 + text.length + 3) & ~3
  const result = new Uint8Array(wordsAt + offsets.byteLength + hits.byteLength)
  const header = new DataView(result.buffer)
  header.setUint32(0, text.length, true); header.setUint32(4, offsets.length, true)
  result.set(text, 8)
  for (let i = 0; i < offsets.length; i++) header.setUint32(wordsAt + 4 * i, offsets[i], true)
  for (let i = 0; i < hits.length; i++) header.setUint32(wordsAt + offsets.byteLength + 4 * i, hits[i], true)
  return result
}
export function decodePacked(arrayBuffer) {
  const header = new DataView(arrayBuffer)
  const textLength = header.getUint32(0, true)
  const offsetsCount = header.getUint32(4, true)
  const wordsAt = (8 + textLength + 3) & ~3
  const dictionary = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, 8, textLength)))
  // Browser and benchmark target little-endian platforms.
  const offsets = new Uint32Array(arrayBuffer, wordsAt, offsetsCount)
  const hits = new Uint32Array(arrayBuffer, wordsAt + offsetsCount * 4)
  return { dictionary, offsets, hits }
}
