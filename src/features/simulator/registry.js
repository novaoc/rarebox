// One-based Blood slots. These are Rarebox printing identities, independent of the policy vocabulary.
const prints = [
  ['TWM-128', 'sv6-128', 'Dreepy', 'sv6', 'Twilight Masquerade'],
  ['TWM-129', 'sv6-129', 'Drakloak', 'sv6', 'Twilight Masquerade'],
  ['TWM-130', 'sv6-130', 'Dragapult ex', 'sv6', 'Twilight Masquerade'],
  ['ASC-16', 'me2pt5-16', 'Budew', 'me2pt5', 'Ascended Heroes'],
  ['TWM-95', 'sv6-95', 'Munkidori', 'sv6', 'Twilight Masquerade'],
  ['TEF-128', 'sv5-128', 'Dunsparce', 'sv5', 'Temporal Forces'],
  ['TEF-129', 'sv5-129', 'Dudunsparce', 'sv5', 'Temporal Forces'],
  ['JTG-121', 'sv9-121', 'Dudunsparce ex', 'sv9', 'Journey Together'],
  ['POR-62', 'me3-62', 'Meowth ex', 'me3', 'Perfect Order'],
  ['ASC-142', 'me2pt5-142', 'Fezandipiti ex', 'me2pt5', 'Ascended Heroes'],
  ['MEG-119', 'me1-119', "Lillie's Determination", 'me1', 'Mega Evolution'],
  ['MEG-114', 'me1-114', "Boss's Orders", 'me1', 'Mega Evolution'],
  ['SCR-133', 'sv7-133', 'Crispin', 'sv7', 'Stellar Crown'],
  ['POR-84', 'me3-84', "Rosa's Encouragement", 'me3', 'Perfect Order'],
  ['POR-76', 'me3-76', 'Judge', 'me3', 'Perfect Order'],
  ['TEF-144', 'sv5-144', 'Buddy-Buddy Poffin', 'sv5', 'Temporal Forces'],
  ['POR-81', 'me3-81', 'Poké Pad', 'me3', 'Perfect Order'],
  ['POR-71', 'me3-71', 'Crushing Hammer', 'me3', 'Perfect Order'],
  ['MEG-131', 'me1-131', 'Ultra Ball', 'me1', 'Mega Evolution'],
  ['ASC-196', 'me2pt5-196', 'Night Stretcher', 'me2pt5', 'Ascended Heroes'],
  ['TWM-165', 'sv6-165', 'Unfair Stamp', 'sv6', 'Twilight Masquerade'],
  ['MEG-127', 'me1-127', 'Risky Ruins', 'me1', 'Mega Evolution'],
  ['MEE-13', 'limitless-mee-13', 'Psychic Energy', 'MEE', 'MEE'],
  ['MEE-10', 'limitless-mee-10', 'Fire Energy', 'MEE', 'MEE'],
  ['MEE-15', 'limitless-mee-15', 'Darkness Energy', 'MEE', 'MEE'],
  ['TWM-39', 'sv6-39', 'Chi-Yu', 'sv6', 'Twilight Masquerade'],
  ['PFL-14', 'me2-14', 'Moltres', 'me2', 'Phantasmal Flames'],
  ['DRI-10', 'sv10-10', 'Shaymin', 'sv10', 'Destined Rivals'],
  ['TWM-158', 'sv6-158', 'Lucky Helmet', 'sv6', 'Twilight Masquerade'],
]
export const keys = ['', ...prints.map(([key]) => key)]
export const cards = Object.fromEntries(
  prints.map(([key, cardId, name, setCode, setName]) => {
    const [short, number] = key.split('-')
    return [
      key,
      {
        cardId,
        name,
        setCode,
        setName,
        short,
        number,
        identityStatus: short === 'MEE' ? 'source-only' : 'resolved',
      },
    ]
  }),
)

// Full Las Vegas lists, expressed as count changes against #30015. No archetype cores.
const base = {
  'TWM-128': 4,
  'TWM-129': 4,
  'TWM-130': 3,
  'ASC-16': 2,
  'TWM-95': 2,
  'TEF-128': 1,
  'TEF-129': 1,
  'JTG-121': 1,
  'POR-62': 1,
  'ASC-142': 1,
  'MEG-119': 4,
  'MEG-114': 3,
  'SCR-133': 2,
  'POR-84': 1,
  'POR-76': 1,
  'TEF-144': 4,
  'POR-81': 4,
  'POR-71': 4,
  'MEG-131': 3,
  'ASC-196': 2,
  'TWM-165': 1,
  'MEG-127': 2,
  'MEE-13': 3,
  'MEE-10': 3,
  'MEE-15': 3,
}
const variants = [
  ['30015', {}],
  ['29678', { 'JTG-121': -1, 'ASC-196': 1 }],
  ['30163', { 'ASC-16': -1, 'JTG-121': -1, 'ASC-196': 1, 'TWM-39': 1 }],
  ['30006', { 'JTG-121': -1, 'ASC-196': 1, 'MEE-15': -1, 'PFL-14': 1 }],
  ['30911', { 'ASC-16': -1, 'JTG-121': -1, 'ASC-196': 1, 'PFL-14': 1 }],
  ['29519', { 'ASC-196': 1, 'MEE-15': -1 }],
  ['30795', { 'POR-71': -1, 'DRI-10': 1 }],
  ['31361', { 'JTG-121': -1, 'SCR-133': 1, 'POR-84': -1, 'MEG-131': 1 }],
  ['32050', { 'TEF-128': -1, 'TEF-129': -1, 'JTG-121': -1, 'ASC-196': 1, 'TWM-158': 2 }],
  ['plus-psychic', { 'POR-71': -1, 'MEE-13': 1 }],
  ['plus-fire', { 'POR-71': -1, 'MEE-10': 1 }],
]
export const lists = Object.fromEntries(
  variants.map(([id, delta]) => {
    const counts = { ...base }
    for (const [key, n] of Object.entries(delta)) {
      counts[key] = (counts[key] || 0) + n
      if (!counts[key]) delete counts[key]
    }
    return [id, counts]
  }),
)
export const slots = Object.fromEntries(
  Object.entries(lists).map(([id, counts]) => [
    id,
    Object.keys(counts)
      .sort()
      .flatMap((key) => Array(counts[key]).fill(keys.indexOf(key))),
  ]),
)

// Report missing mechanics even when only one unsupported card is present.
const gaps = {
  'me1-104': 'MEG-104 · rules unavailable',
  'me6-84': 'DLR-84 · rules and policy identity unavailable',
  'me6-88': 'DLR-88 · rules and policy identity unavailable',
  'sv10-39': 'DRI-39 · rules unavailable',
  'sv8-76': 'SSP-76 · rules unavailable',
  'sv6-77': 'TWM-77 · rules unavailable',
  'sv8-170': 'SSP-170 · rules unavailable',
  'me1-115': 'MEG-115 · rules unavailable',
  'me6-90': 'DLR-90 · rules and policy identity unavailable',
  'me2-86': 'PFL-86 · rules unavailable',
  'me4-82': 'CRI-82 · unverified policy identity',
  'me1-130': 'MEG-130 · rules unavailable',
  'sv5-152': 'TEF-152 · rules unavailable',
  'me6-94': 'DLR-94 · rules and policy identity unavailable',
  'me6-95': 'DLR-95 · rules and policy identity unavailable',
  'limitless-mee-12': 'MEE-12 · rules unavailable',
}
const ray = [
  ['MEG-104', 4, 'Mega Kangaskhan ex', 'me1-104', 'me1'],
  ['DLR-84', 2, 'Mega Rayquaza ex', 'me6-84', 'me6'],
  ['DLR-88', 2, 'Talonflame ex', 'me6-88', 'me6'],
  ['DRI-39', 2, "Ethan's Ho-Oh ex", 'sv10-39', 'sv10'],
  ['SSP-76', 2, 'Latias ex', 'sv8-76', 'sv8'],
  ['POR-62', 2, 'Meowth ex', 'me3-62', 'me3'],
  ['ASC-142', 1, 'Fezandipiti ex', 'me2pt5-142', 'me2pt5'],
  ['TWM-77', 1, 'Iron Thorns ex', 'sv6-77', 'sv6'],
  ['MEG-114', 3, "Boss's Orders", 'me1-114', 'me1'],
  ['SSP-170', 3, 'Cyrano', 'sv8-170', 'sv8'],
  ['SCR-133', 2, 'Crispin', 'sv7-133', 'sv7'],
  ['MEG-119', 2, "Lillie's Determination", 'me1-119', 'me1'],
  ['POR-76', 2, 'Judge', 'me3-76', 'me3'],
  ['MEG-115', 4, 'Energy Switch', 'me1-115', 'me1'],
  ['MEG-131', 4, 'Ultra Ball', 'me1-131', 'me1'],
  ['DLR-90', 1, 'Adventure Lantern', 'me6-90', 'me6'],
  ['PFL-86', 1, 'Blowtorch', 'me2-86', 'me2'],
  ['CRI-82', 1, 'Special Red Card', 'me4-82', 'me4'],
  ['MEG-130', 1, 'Switch', 'me1-130', 'me1'],
  ['TEF-152', 1, "Hero's Cape", 'sv5-152', 'sv5'],
  ['DLR-94', 2, 'Legendary Pyroduct', 'me6-94', 'me6'],
  ['DLR-95', 2, 'Legendary Pyroduct', 'me6-95', 'me6'],
  ['MEE-10', 10, 'Fire Energy', 'limitless-mee-10', 'MEE'],
  ['MEE-12', 5, 'Lightning Energy', 'limitless-mee-12', 'MEE'],
]
export function registered(id) {
  const rows =
    id === '32032'
      ? ray.map(([key, quantity, name, cardId, setCode]) => {
          const [setName, number] = key.split('-')
          return { ...cards[key], cardId, name, setCode, setName, number, quantity }
        })
      : Object.entries(lists[id]).map(([key, quantity]) => ({ ...cards[key], quantity }))
  return { game: 'pokemon', format: 'STANDARD', listKind: 'event', cards: rows }
}
export const opponents = [...variants.map(([id]) => id).filter((id) => !id.startsWith('plus-')), '32032'].map(
  (id) => ({
    id,
    label: (id === '32032' ? 'Mega Rayquaza ex' : 'Dragapult ex') + ' · #' + id,
    source: 'https://limitlesstcg.com/decks/list/' + id,
    deck: registered(id),
  }),
)
// Project only printing facts. No references to reactive objects, draft IDs, prices or artwork.
const text = (value) => (typeof value === 'string' ? value : '')
export function snapshot(deck) {
  const cards = Array.isArray(deck?.cards)
    ? deck.cards.map((row) => {
        const c = row || {}
        return Object.freeze({
          game: text(c.game ?? deck.game),
          cardId: text(c.cardId),
          setCode: text(c.setCode),
          setName: text(c.setName),
          number: Number.isSafeInteger(c.number) ? String(c.number) : text(c.number),
          name: text(c.name),
          language: c.jp ? 'ja' : text(c._lang ?? c.lang ?? c.language ?? 'en'),
          quantity: Number.isSafeInteger(c.quantity) ? c.quantity : 0,
          identityStatus: text(c.identityStatus ?? 'resolved'),
        })
      })
    : []
  return Object.freeze({
    game: text(deck?.game),
    listKind: text(deck?.listKind),
    format: text(deck?.format),
    cards: Object.freeze(cards),
  })
}

export function inspect(input) {
  const deck = snapshot(input)
  const issues = [],
    counts = new Map()
  let total = 0,
    known = 0
  if (deck.game !== 'pokemon') issues.push('Choose a Pokémon deck.')
  if (!['', 'STANDARD'].includes(deck.format.toUpperCase()))
    issues.push('Only verified Standard lists are available.')
  if (deck.listKind && deck.listKind !== 'event')
    issues.push('Choose a full event list or an exact custom deck.')
  for (const c of deck.cards) {
    if (!Number.isSafeInteger(c.quantity) || c.quantity < 1 || c.quantity > 60) {
      issues.push('Invalid quantity for ' + (c.name || 'unnamed card'))
      continue
    }
    total += c.quantity
    const hits = Object.entries(cards).filter(
      ([, p]) =>
        c.game === 'pokemon' &&
        c.identityStatus === (p.identityStatus || 'resolved') &&
        c.language === 'en' &&
        p.cardId === c.cardId &&
        p.setCode === c.setCode &&
        p.number === c.number &&
        p.name === c.name &&
        (!c.setName || [p.setName, p.short].includes(c.setName)),
    )
    if (hits.length !== 1) {
      issues.push(
        [
          c.quantity + '×',
          c.name,
          c.setName || c.setCode,
          c.number,
          c.language,
          hits.length
            ? '· ambiguous'
            : Object.hasOwn(gaps, c.cardId)
              ? gaps[c.cardId]
              : '· unsupported or conflicting printing',
        ].join(' '),
      )
      continue
    }
    const [[id]] = hits
    known += c.quantity
    counts.set(id, (counts.get(id) || 0) + c.quantity)
    if (!id.startsWith('MEE-') && counts.get(id) > 4) issues.push('Over four copies of ' + c.name)
  }
  if (total !== 60) issues.unshift('Exactly 60 cards required.')
  // Exact registered compositions are the legality boundary. Never infer an alias or a closest list.
  const matches = Object.keys(lists).filter((name) => {
    const expected = Object.entries(lists[name])
    return expected.length === counts.size && expected.every(([id, n]) => counts.get(id) === n)
  })
  if (!issues.length && matches.length !== 1) {
    const diffs = Object.entries(lists).map(([id, list]) => {
      const delta = keys
        .slice(1)
        .map((key) => [key, (counts.get(key) || 0) - (list[key] || 0)])
        .filter(([, n]) => n)
      return { id, delta, distance: delta.reduce((sum, [, n]) => sum + Math.abs(n), 0) }
    })
    const nearest = diffs.sort((a, b) => a.distance - b.distance)[0]
    issues.push(
      'Unverified combination. Differences from ' +
        nearest.id +
        ' · ' +
        nearest.delta.map(([k, n]) => (n > 0 ? '+' : '') + n + ' ' + cards[k].name + ' ' + k).join(', '),
    )
  }
  const name = issues.length ? null : matches[0]
  return { total, known, issues, id: name, counts: Object.fromEntries(counts) }
}

export function outcome(g) {
  if (['cap', 'error'].includes(g.reason)) return g.reason
  if (g.winner === null) return g.reason === 'draw' ? 'draw' : 'error'
  if (![0, 1].includes(g.winner) || ![0, 1].includes(g.seat)) return 'error'
  return g.seat === g.winner ? 'win' : 'loss'
}

export function score(rows) {
  const counts = { win: 0, loss: 0, draw: 0, cap: 0, error: 0 }
  for (const g of rows) counts[outcome(g)]++
  return counts
}
