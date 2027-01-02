const flags = (m, keys) => keys.split(' ').map((k) => +!!m['is_' + k])
const arr = (x) => x ?? []
const id = (x) => x?.id ?? x ?? 0
const bit = (x) => +!!x
const sum = (a, f) => a.reduce((v, x) => v + f(x), 0)
export const names = 'gf gids bf bids hf hids my_disc opp_disc of oids opt_mask'.split(' ')
export function encode(obs, db) {
  const { current: c, select: s } = obs,
    pi = c.yourIndex,
    players = c.players
  const me = players[pi],
    them = players[1 - pi],
    hand = arr(me.hand),
    options = s.option,
    n = options.length
  if (!n || n > 1024 || ![0, 1].includes(pi) || them.hand != null) throw Error('unsupported observation')
  const card = (x) => {
    const v = id(x)
    if (!Number.isInteger(v) || v < 0 || v >= db.length || (v && !db[v])) throw Error('unknown card')
    return v
  }
  const meta = (x) => db[card(x)] ?? {}
  const gf = new Float32Array(80),
    bf = new Float32Array(18 * 34),
    hf = new Float32Array(16 * 10),
    of = new Float32Array(n * 68)
  const bids = new BigInt64Array(36),
    hids = new BigInt64Array(16),
    oids = new BigInt64Array(n * 4)
  const stadium = Array.isArray(c.stadium) ? c.stadium[0] : c.stadium
  const gids = BigInt64Array.of(BigInt(card(s.contextCard)), BigInt(card(stadium)))
  const [a, d] = [me, them].map((p) => p.active?.[0])
  const [r, t] = [me, them].map((p) => arr(p.prize).length)
  const [x, y] = [me.deckCount ?? 0, them.deckCount ?? 0]
  const facts = (p) => [p.poisoned, p.burned, p.asleep, p.paralyzed, p.confused].map(bit)
  gf.set([
    Math.min((c.turn ?? 0) / 40, 2),
    +(c.firstPlayer === pi),
    bit(c.supporterPlayed),
    bit(c.stadiumPlayed),
    bit(c.energyAttached),
    bit(c.retreated),
    bit(stadium),
    +(stadium?.playerIndex === pi),
    Math.min((c.turnActionCount ?? 0) / 20, 2.5),
    r / 6,
    t / 6,
    (t - r) / 6,
    x / 60,
    y / 60,
    +(x <= 10),
    +(x <= 5),
    (me.handCount ?? 0) / 15,
    (them.handCount ?? 0) / 15,
    arr(me.discard).length / 60,
    arr(them.discard).length / 60,
    arr(me.bench).length / 8,
    arr(them.bench).length / 8,
    ...facts(me),
    ...facts(them),
  ])
  const st = s.type ?? 0
  if (st >= 0 && st < 16) gf[32 + st] = 1
  gf.set(
    [
      (s.minCount ?? 1) / 6,
      (s.maxCount ?? 1) / 6,
      n / 20,
      (s.remainDamageCounter ?? 0) / 6,
      (s.remainEnergyCost ?? 0) / 4,
      (s.context ?? 0) / 20,
    ].map((v) => Math.min(v, 2)),
    48,
  )
  gf[54] = bit(s.deck?.length)
  gf[55] = bit(c.looking?.length)
  for (const [j, h] of hand.entries()) {
    const m = meta(h)
    const k = [
      m.is_basic,
      m.is_stage1 || m.is_stage2,
      m.is_energy,
      m.is_supporter,
      m.is_item,
      m.is_tool,
      m.is_stadium,
    ].findIndex(Boolean)
    if (k >= 0) gf[56 + k] += Math.fround(0.1)
    if (m.is_ex) gf[63] += Math.fround(0.1)
    if (j < 16 && card(h)) {
      hids[j] = BigInt(card(h))
      hf.set([1, ...flags(m, 'basic stage1 stage2 ex energy supporter item tool stadium')], 10 * j)
    }
  }
  const energy = (u) => arr(u?.energies).length
  for (const [j, p] of [me, them].entries()) {
    const b = arr(p.bench),
      foe = j ? a : d,
      fm = meta(foe)
    gf[64 + j * 2] = sum(b, (u) => u?.hp ?? 0) / 1000
    gf[65 + j * 2] = sum(b, energy) / 12
    gf[68 + j] = (p.active?.[0]?.hp ?? 0) / 350
    gf[70 + j] = energy(p.active?.[0]) / 6
    for (const [i, u] of [p.active?.[0], ...b.slice(0, 8)].entries()) {
      if (!u) continue
      const slot = 9 * j + i,
        o = slot * 34,
        m = meta(u),
        hp = u.hp ?? 0,
        max = u.maxHp || 1,
        e = energy(u)
      bids.set([BigInt(card(u)), BigInt(card(u.tools?.[0]))], slot * 2)
      bf.set(
        [
          1,
          1 - j,
          +(i === 0),
          hp / max,
          hp / 350,
          max / 350,
          Math.max(0, max - hp) / 350,
          Math.min(e / 6, 2),
        ],
        o,
      )
      for (const z of arr(u.energies)) {
        const channel = meta(z).channel
        if (!Number.isInteger(channel) || channel < 0 || channel >= 12) throw Error('Unknown energy channel')
        bf[o + 8 + channel] += Math.fround(1 / 3)
      }
      const cost = m.retreat ?? 0,
        w = +(!!m.ptype && m.ptype === fm.weak),
        res = +(!!m.ptype && m.ptype === fm.res)
      const damage = (m.max_dmg ?? 0) * (1 + w) - 30 * res
      bf.set(
        [
          Math.min(arr(u.tools).length / 2, 1.5),
          Math.min(arr(u.preEvolution).length / 3, 1.5),
          bit(u.appearThisTurn),
          ...flags(m, 'ex mega'),
          m.is_stage2 ? 1 : m.is_stage1 ? 0.5 : 0,
          +(e >= cost),
          Math.min(cost / 4, 1.5),
          (m.prize_risk ?? 1) / 3,
          w,
          res,
          Math.min(Math.max(0, damage) / 300, 2),
          +(foe?.hp > 0 && damage >= foe.hp && e >= 1),
          +(!!fm.ptype && fm.ptype === m.weak),
        ],
        o + 20,
      )
    }
  }
  function discard(p) {
    const ids = [...new Set([...arr(p.discard)].reverse().map(card).filter(Boolean))].slice(0, 24)
    const out = new BigInt64Array(24)
    out.set(ids.map(BigInt))
    return out
  }
  for (const [i, opt] of options.entries()) {
    const { type: ot = 0, area, index: z, playerIndex: owner, inPlayArea: ipa, inPlayIndex: ipi } = opt
    const p = players[owner] ?? me,
      base = p === me ? 0 : 9,
      o = 68 * i
    const f = [13, 10, 7, 8, 9, 12, 14, 1].indexOf(ot === 2 ? 1 : ot)
    if (f >= 0) gf[72 + f] = 1
    if (ot >= 0 && ot < 17) of[o + ot] = 1
    if (area != null && area >= 0 && area < 13) of[o + 17 + area] = 1
    const zones = {
      1: s.deck,
      2: p.hand,
      3: p.discard,
      4: p.active,
      5: p.bench,
      6: p.prize,
      7: c.stadium,
      12: c.looking,
    }
    const cid = card(opt.cardId) || card(ot === 7 ? hand[z] : ot === 13 ? a : zones[area]?.[z])
    let target,
      slot = -1
    for (const [zone, k] of [
      [ipa, ipi],
      [area, z],
    ]) {
      if (zone === 4 && p.active?.[0]) {
        target = p.active[0]
        slot = base
        break
      }
      if (zone === 5 && p.bench?.[k]) {
        target = p.bench[k]
        slot = base + 1 + Math.min(k, 7)
        break
      }
    }
    if (!target && (ot === 12 || ot === 13) && a) {
      target = a
      slot = 0
    }
    const m = meta(cid),
      atk = opt.attackId ?? 0
    if (!Number.isInteger(atk) || atk < 0 || ((ot === 13 || atk !== 0) && !db[a?.id]?.attacks?.includes(atk)))
      throw Error('unsupported attack')
    oids.set([cid, card(target), atk, card(target?.tools?.[0])].map(BigInt), 4 * i)
    of.set(
      [
        +(owner === pi),
        +(owner === 1 - pi),
        ...flags(m, 'basic stage1 stage2 ex mega energy basic_energy item supporter stadium tool'),
        (m.hp ?? 0) / 350,
        (m.retreat ?? 0) / 4,
        (m.max_dmg ?? 0) / 300,
      ],
      o + 30,
    )
    if (target) {
      const h = target.hp ?? 0,
        mh = target.maxHp || 1,
        tm = meta(target)
      of.set(
        [
          1,
          +(slot < 9),
          +(slot === 0 || slot === 9),
          h / 350,
          mh / 350,
          Math.max(0, (mh - h) / mh),
          Math.min(energy(target) / 6, 2),
          bit(target.appearThisTurn),
          bit(target.tools?.length),
          Math.min(arr(target.preEvolution).length / 3, 1.5),
          bit(tm.is_ex),
          (tm.prize_risk ?? 1) / 3,
        ],
        o + 46,
      )
    }
    of.set(
      [
        +(ipa === 4),
        +(ipa === 5),
        Math.min((opt.count ?? 0) / 6, 2),
        Math.min((opt.energyIndex ?? 0) / 6, 2),
        Math.min((opt.number ?? 0) / 10, 2),
        i / n,
        +(ot === 13 && d?.hp > 0 && (m.max_dmg ?? 0) >= d.hp),
        +(cid > 0 && BigInt(cid) === gids[0]),
        +(slot >= 0),
        (slot + 1) / 18,
      ],
      o + 58,
    )
  }
  return [gf, gids, bf, bids, hf, hids, discard(me), discard(them), of, oids, new Uint8Array(n).fill(1)]
}
export function batch(ort, rows) {
  const B = rows.length,
    M = Math.max(...rows.map((r) => r[10].length))
  const dims = [[80], [2], [18, 34], [18, 2], [16, 10], [16], [24], [24], [M, 68], [M, 4], [M]]
  return Object.fromEntries(
    names.map((name, i) => {
      const shape = dims[i],
        size = shape.reduce((x, y) => x * y)
      const t = new rows[0][i].constructor(B * size)
      rows.forEach((r, j) => t.set(r[i], j * size))
      return [
        name,
        new ort.Tensor(t instanceof Float32Array ? 'float32' : i === 10 ? 'bool' : 'int64', t, [B, ...shape]),
      ]
    }),
  )
}
