export function expect(ok, message) {
  if (!ok) throw new Error(message)
}
export async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}
// The engine owns both zones and the ordered legal menu. Never trust a model index.
const base = (y) => 32 + y * 480
const unit = (p, j) => p + 210 + 40 * j
const range = (n) => Array.from({ length: n }, (_, i) => i)
export function kernel(bytes, cfg) {
  const m = new WebAssembly.Module(bytes)
  expect(WebAssembly.Module.imports(m).length === 0, 'imports')
  const e = new WebAssembly.Instance(m).exports
  e.__wasm_call_ctors?.()
  return (pair, seed, chooser) => {
    const lists = pair.map((n) => cfg.lists[n])
    expect(
      lists.length === 2 && lists.every((l) => l?.length === 60) && [0, 1].includes(chooser),
      'unregistered pair',
    )
    const ptr = e.blood_alloc(1536 * 4, 16) >>> 0
    expect(ptr, 'allocation')
    const state = () => new Uint32Array(e.memory.buffer, ptr, 1536)
    state().fill(0)
    lists.forEach((l, y) => state().set([60, ...l], base(y)))
    expect(e.rb_create(ptr, 1536, seed, chooser) === 1, 'deal')
    return {
      state,
      close: () => e.blood_free(ptr, 6144),
      memory: () => e.memory.buffer.byteLength,
      step(ix) {
        const s = state()
        expect(
          Array.isArray(ix) &&
            s[4] !== 15 &&
            ix.length >= s[22] &&
            ix.length <= s[23] &&
            new Set(ix).size === ix.length &&
            ix.every((i) => Number.isInteger(i) && i >= 0 && i < s[1000]),
          'illegal choice',
        )
        s.set(ix, 1500)
        expect(e.rb_step(ptr, 1536, ix.length) === 1, 'rule exception')
      },
      validate() {
        const s = state()
        expect(
          s[1] < 2 && s[4] < 30 && s[4] !== 16 && s[1000] < 500 && !s[1000] === (s[4] === 15),
          'bad phase',
        )
        for (const y of [0, 1]) {
          const p = base(y),
            b = new Int32Array(cfg.keys.length)
          for (const c of lists[y]) b[c]++
          const take = (i) => expect(i > 0 && i < b.length && --b[i] >= 0, 'lost card ' + i)
          for (const z of [p, p + 61, p + 122]) {
            expect(s[z] <= 60, 'zone overflow')
            for (let j = 1; j <= s[z]; j++) take(s[z + j])
          }
          for (let j = 183; j < 189; j++) if (s[p + j]) take(s[p + j])
          if (s[5] && s[6] === y) take(s[5])
          if (s[11] && s[1] === y) take(s[11])
          expect(s[p + 189] <= 5, 'bench overflow')
          for (let j = 0; j <= s[p + 189]; j++) {
            const u = unit(p, j)
            if (!s[u]) continue
            take(s[u])
            if (s[u] !== s[u + 8]) take(s[u + 8])
            if (s[u + 9]) take(s[u + 9])
            if (s[u + 10]) take(s[u + 10])
            for (let i = 0; i < s[u + 2]; i++) take(s[u + 11 + i] & 255)
          }
          expect(
            b.every((n) => !n),
            'missing card',
          )
        }
      },
    }
  }
}
export function observe(s, cfg) {
  const turn = s[3],
    pi = s[1],
    f = s[4],
    p = base(pi),
    a = base(f === 7 || f === 6 ? s[13] : pi)
  const card = (x) => ({ id: cfg.ids[x] }),
    zone = (z) => Array.from(s.subarray(z + 1, z + 1 + s[z]), card)
  const players = [0, 1].map((y) => {
    const b = base(y),
      own = y === pi
    const mon = (j) => {
      const u = unit(b, j)
      if (!s[u] || !turn) return null
      const id = cfg.ids[s[u]],
        maxHp = cfg.db[id].hp
      return {
        id,
        maxHp,
        hp: Math.max(0, maxHp - s[u + 3]),
        energies: range(s[u + 2]).map((i) => cfg.ids[s[u + 11 + i] & 255]),
        tools: s[u + 10] ? [card(s[u + 10])] : [],
        preEvolution: s[u] === s[u + 8] ? [] : [s[u + 8], s[u + 9]].filter(Boolean).map(card),
        appearThisTurn: turn === 1 || s[u + 4] === turn || s[u + 5] === turn,
      }
    }
    return {
      handCount: f === 0 ? 0 : s[b + 61] + (!turn && !own ? s[b + 189] : 0),
      hand: own ? (f === 0 ? [] : zone(b + 61)) : null,
      deckCount: f === 0 ? 60 : s[b],
      prize: Array(s.slice(b + 183, b + 189).filter(Boolean).length).fill(null),
      discard: zone(b + 122),
      confused: !!s[b + 198],
      active: s[unit(b, 0)] ? [mon(0)] : [],
      bench: turn ? range(s[b + 189]).map((i) => mon(i + 1)) : [],
    }
  })
  const current = {
    players,
    turn,
    yourIndex: pi,
    turnActionCount: s[18] + 1,
    firstPlayer: s[2] === 2 ? -1 : s[2],
    energyAttached: !!s[a + 191],
    retreated: !!s[a + 192],
    stadiumPlayed: !!s[a + 193],
    supporterPlayed: !!s[a + 194],
    stadium: s[5] ? [{ ...card(s[5]), playerIndex: s[6] }] : [],
  }
  if (f === 17) {
    current.looking = zone(p).slice(0, 2)
    players[pi].deckCount -= current.looking.length
  }
  const slot = (j) => ({ area: j ? 5 : 4, index: j ? j - 1 : 0 })
  const option = range(s[1000]).map((i) => {
    const v = s[1001 + i],
      type = v & 255,
      x = (v >>> 8) & 255,
      y = (v >>> 16) & 255,
      playerIndex = v >>> 24
    switch (type) {
      case 0:
        return { type, number: x }
      case 3:
        return { type, area: x, index: y, playerIndex }
      case 6:
        return { type, ...slot(x), playerIndex, energyIndex: y, count: 1 }
      case 7:
        return { type, index: x }
      case 8:
      case 9:
        return { type, area: 2, index: x, inPlayArea: slot(y).area, inPlayIndex: slot(y).index }
      case 10:
        return { type, ...slot(x) }
      case 13:
        return { type, attackId: cfg.db[cfg.ids[s[unit(p, 0)]]].attacks[x] }
      case 15:
        return { type, cardId: cfg.ids[x] }
      case 1:
      case 2:
      case 12:
      case 14:
        return { type }
      default:
        throw Error('unknown option')
    }
  })
  const select = {
    type: s[20],
    context: s[21],
    minCount: s[22],
    maxCount: s[23],
    remainEnergyCost: s[25],
    remainDamageCounter: s[26],
    option,
  }
  if (s[24]) select.contextCard = card(s[24])
  if ([10, 23, 24, 29].includes(f)) select.deck = zone(p)
  return { current, select }
}
export async function play(start, cfg, pair, seed, chooser, choose, audit = null) {
  const m = start(pair, seed, chooser),
    decisions = [],
    events = []
  try {
    m.validate()
    audit?.state?.(m.state())
    while (m.state()[4] !== 15 && decisions.length < 1200) {
      const s = m.state(),
        o = observe(s, cfg),
        ix = await choose(o)
      const move = o.select.option[ix[0]],
        pi = s[1],
        t = s[3],
        p = base(pi),
        f = s[4]
      const k = move?.type,
        actor = k === 13 ? s[unit(p, 0)] : [7, 8, 9].includes(k) ? s[p + 62 + move.index] : 0
      const kind =
        k === 13
          ? 'attack'
          : k === 9
            ? 'evolve'
            : k === 8
              ? 'attach'
              : actor === 22
                ? 'stadium'
                : cfg.db[cfg.ids[actor]]?.is_basic
                  ? 'bench'
                  : 'trainer'
      m.step(ix)
      m.validate()
      if (f === 5 && actor)
        events.push([t, pi, kind, cfg.keys[actor], k === 13 && actor !== 10 ? s[17] : null])
      if (f === 22) events.push([t, pi, 'cruel_arrow', cfg.keys[10], s[17]])
      decisions.push(ix)
      audit?.state?.(m.state())
    }
    const s = m.state(),
      fingerprint = await digest(s)
    const replay = start(pair, seed, chooser)
    try {
      for (const ix of decisions) replay.step(ix)
      expect(
        replay.state().every((v, i) => s[i] === v),
        'replay mismatch',
      )
    } finally {
      replay.close()
    }
    const reason =
      s[4] !== 15
        ? 'cap'
        : ['', 'deckout', 'last_prize', 'opponent_no_pokemon', 'last_prize|opponent_no_pokemon', 'draw'][s[9]]
    return {
      decisions,
      events,
      chooser,
      first: s[2],
      winner: s[8] ? s[8] - 1 : null,
      reason,
      turn: s[3],
      fingerprint,
      ruleBytes: m.memory(),
    }
  } finally {
    m.close()
  }
}
