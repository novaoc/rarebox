// Limitless public tournament API. Fetch only public event standings and keep
// the user's cache on this device. Never send collection, account or deck data.
const BASE = 'https://play.limitlesstcg.com/api'
const BUDGET_KEY = 'rarebox_limitless_budget_v1'
const ATTEMPT_KEY = 'rarebox_limitless_attempt_v1_'
const WINDOW = 5 * 60 * 1000
const MAX_REQUESTS = 20
const MAX_EVENTS = 4
const RECENT = 30 * 24 * 60 * 60 * 1000
const RETRY_DELAY = 60 * 60 * 1000
const MAX_BODY = 5_000_000

// Verified game IDs and formats from the official /games endpoint.
// OP and Riftbound probes returned no submitted decklists; defer those
// adapters until there is a verified payload. Unknown shapes fail closed.
export const LIMITLESS_GAMES = {
  pokemon: { game: 'PTCG', format: 'STANDARD', groups: ['pokemon', 'trainer', 'energy'] },
  lorcana: { game: 'LORCANA', format: 'CONSTRUCTED', groups: ['character', 'action', 'item', 'location'] },
}

const SET_CODES = {
  SVI:'sv1', PAL:'sv2', OBF:'sv3', MEW:'sv3pt5', PAR:'sv4', PAF:'sv4pt5',
  TEF:'sv5', TWM:'sv6', SFA:'sv6pt5', SCR:'sv7', SSP:'sv8', PRE:'sv8pt5',
  JTG:'sv9', DRI:'sv10', BLK:'zsv10pt5', WHT:'rsv10pt5', MEG:'me1',
  PFL:'me2', ASC:'me2pt5', POR:'me3', CRI:'me4', PBL:'me5', DLR:'me6',
  SVE:'sve', 'PR-SV':'svp',
}
const fold = v => String(v).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const numberKey = v => String(v).toLowerCase().replace(/^(\D*)0+(?=\d)/, '$1')
const boundedText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max
const code = v => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9-]{0,31}$/.test(v)
const id = v => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v)
const sourceId = (game, set, number, name) => ['limitless', game, set, number, fold(name)].map(encodeURIComponent).join(':')

// Exact name + set + collector-number, no fuzzy price/ownership joins.
export function pokemonIdentityIndex(rows) {
  const exact = new Map()
  for (const row of rows || []) {
    if (!Array.isArray(row) || row[0] !== 'pokemon' || !code(row[1]) || !boundedText(row[2], 32) || !boundedText(row[3], 200) || !boundedText(row[4], 80)) continue
    if (row[4] !== row[1] + '-' + row[2]) continue
    const key = [row[1], numberKey(row[2]), fold(row[3])].join('|')
    if (exact.has(key) && exact.get(key)?.id !== row[4]) exact.set(key, null)
    else if (!exact.has(key)) exact.set(key, { id: row[4], name: row[3], number: row[2], set: row[1] })
  }
  return exact
}

export function normalizeLimitlessDeck(game, row, event, index = new Map()) {
  const config = LIMITLESS_GAMES[game]
  if (!config || !id(event?.id) || !boundedText(event.name, 200) ||
      !Number.isFinite(Date.parse(event.date)) || !Number.isSafeInteger(row?.placing) || row.placing < 1 ||
      !boundedText(row.deck?.name, 100) || !row.record ||
      !['wins','losses','ties'].every(k => Number.isSafeInteger(row.record[k]) && row.record[k] >= 0) ||
      row.record.wins + row.record.losses + row.record.ties < 1 || !row.decklist || Array.isArray(row.decklist)) return null
  const groups = Object.keys(row.decklist)
  if (groups.some(k => !config.groups.includes(k)) || groups.length !== config.groups.length) return null
  const cards = new Map()
  let total = 0
  for (const group of config.groups) {
    const entries = row.decklist[group]
    if (!Array.isArray(entries) || entries.length > 100) return null
    for (const raw of entries) {
      if (!boundedText(raw?.name, 200) || !code(raw.set) || !boundedText(raw.number, 32) ||
          !/^[a-z0-9][a-z0-9*★-]{0,31}$/i.test(raw.number) ||
          !Number.isSafeInteger(raw.count) || raw.count < 1 || raw.count > 60) return null
      total += raw.count
      if (total > 100) return null
      const set = SET_CODES[raw.set.toUpperCase()]
      const match = game === 'pokemon' && set && index.get([set, numberKey(raw.number), fold(raw.name)].join('|'))
      const card = match ? {
        cardId: match.id, name: match.name, setCode: match.set,
        setName: raw.set, number: match.number, quantity: raw.count, price: null,
      } : {
        cardId: sourceId(game, raw.set, raw.number, raw.name), name: raw.name,
        setCode: raw.set, setName: raw.set, number: raw.number,
        quantity: raw.count, price: null, identityStatus: 'source-only',
      }
      const previous = cards.get(card.cardId)
      if (previous) previous.quantity += card.quantity
      else cards.set(card.cardId, card)
    }
  }
  if (game === 'pokemon' ? total !== 60 : total < 60) return null
  const eventDate = new Date(event.date).toISOString().slice(0, 10)
  return {
    name: row.deck.name + ' · #' + row.placing + ' · ' + eventDate,
    archetype: row.deck.name, game, format: config.format, listKind: 'event',
    eventDate, sourceUrl: 'https://play.limitlesstcg.com/tournament/' + event.id + '/standings',
    description: 'Placed #' + row.placing + ' · ' + event.name + ' · ' + eventDate + ' (UTC)',
    meta: { rank: row.placing, eventPlayers: event.players },
    cards: [...cards.values()],
  }
}

const loadBudget = storage => {
  const raw = storage.getItem(BUDGET_KEY)
  if (!raw) return { requests: [], blockedUntil: 0 }
  try {
    const b = JSON.parse(raw)
    if (Array.isArray(b.requests) && b.requests.length <= 100 && b.requests.every(Number.isFinite) && Number.isFinite(b.blockedUntil)) return b
  } catch {}
  // A corrupt local budget must not enable a burst.
  return { requests: [], blockedUntil: Date.now() + WINDOW }
}

async function boundedJson(res) {
  const size = Number(res.headers?.get('content-length'))
  if (size > MAX_BODY) throw Error('limitless_large')
  if (!res.body?.getReader) throw Error('limitless_body_unavailable')
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0, body = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_BODY) throw Error('limitless_large')
      body += decoder.decode(value, { stream: true })
    }
    return JSON.parse(body + decoder.decode())
  } finally {
    await reader.cancel().catch(() => {})
  }
}

const pending = new Map()
let serial = Promise.resolve()

export function fetchLimitlessMeta(game, options = {}) {
  if (!LIMITLESS_GAMES[game]) return Promise.resolve(null)
  if (pending.has(game)) return pending.get(game)
  const task = async () => {
    const now = options.now || Date.now
    const online = options.online || (() => globalThis.navigator?.onLine !== false)
    const fetchFn = options.fetchFn || globalThis.fetch
    const config = LIMITLESS_GAMES[game]
    if (!online()) return null
    try {
      const storage = options.storage || globalThis.localStorage
      // Persist attempt even on empty/error; no refresh loop on tab changes.
      const key = ATTEMPT_KEY + game
      const last = Number(storage.getItem(key))
      if (last > 0 && now() - last < RETRY_DELAY) return null
      storage.setItem(key, String(now()))
      async function request(path) {
        if (!online()) throw Error('offline')
        const b = loadBudget(storage)
        const t = now()
        b.requests = b.requests.filter(x => x > t - WINDOW)
        if (b.blockedUntil > t || b.requests.length >= MAX_REQUESTS) throw Error('limitless_budget')
        b.requests.push(t)
        storage.setItem(BUDGET_KEY, JSON.stringify(b))
        const res = await fetchFn(BASE + path, {
          credentials: 'omit', referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout(10000),
        })
        if (res.status === 429) {
          const delay = Number(res.headers.get('retry-after'))
          const date = Date.parse(res.headers.get('retry-after'))
          b.blockedUntil = t + Math.max(WINDOW, Number.isFinite(delay) ? delay * 1000 : 0, Number.isFinite(date) ? date - t : 0)
          storage.setItem(BUDGET_KEY, JSON.stringify(b))
          throw Error('limitless_rate_limited')
        }
        if (!res.ok) throw Error('limitless_http_' + res.status)
        const rows = await boundedJson(res)
        if (!Array.isArray(rows)) throw Error('limitless_shape')
        return rows
      }
      const query = new URLSearchParams({ game: config.game, format: config.format, limit: '20' })
      const events = (await request('/tournaments?' + query)).filter(t =>
        id(t?.id) && t.game === config.game && t.format === config.format &&
        boundedText(t.name, 200) && Number.isSafeInteger(t.players) && t.players >= 8 &&
        Date.parse(t.date) <= now() && Date.parse(t.date) >= now() - RECENT)
        .sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, MAX_EVENTS)
      if (!events.length) return null
      // Compact same-origin index provides exact known Pokémon IDs without
      // individual price/name calls. Missing rows are retained as unmatched.
      let index = new Map()
      if (game === 'pokemon') {
        try {
          const res = await fetchFn('/name-index.json', { signal: AbortSignal.timeout(10000) })
          if (res.ok) index = pokemonIdentityIndex((await res.json()).cards)
        } catch {}
      }
      const decks = []
      const archetypes = new Set()
      let latestDate = null
      let sampledEvents = 0
      for (const event of events) {
        let rows
        try { rows = await request('/tournaments/' + event.id + '/standings') }
        catch { break } // no immediate retries or alternate endpoints
        let found = false
        for (const row of rows.slice(0, 500).sort((a, b) => a.placing - b.placing)) {
          const deck = normalizeLimitlessDeck(game, row, event, index)
          if (!deck) continue
          found = true
          const theme = fold(deck.archetype)
          if (archetypes.has(theme)) continue
          archetypes.add(theme)
          decks.push(deck)
          if (decks.length >= 10) break
        }
        if (found) {
          sampledEvents++
          if (!latestDate || Date.parse(event.date) > Date.parse(latestDate)) latestDate = event.date
        }
        if (decks.length >= 10) break
      }
      return decks.length ? { source: 'limitless', generatedAt: latestDate, decks, sampledEvents } : null
    } catch { return null }
  }
  // Web Locks coordinate tabs; the serial fallback also deduplicates in-tab
  // requests. Without persistent storage we fail closed rather than spam.
  const run = () => globalThis.navigator?.locks?.request
    ? navigator.locks.request('rarebox-limitless-meta', task)
    : task()
  const promise = serial.then(run, run).catch(() => null)
  serial = promise.then(() => undefined)
  pending.set(game, promise)
  promise.finally(() => { if (pending.get(game) === promise) pending.delete(game) })
  return promise
}
