export function selection(sel) {
  const n = sel.option.length,
    min = sel.minCount ?? 1,
    max = sel.maxCount ?? 1
  if (!n) return { forced: [] }
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || min > max || min > n)
    throw Error('selection bounds')
  const k = Math.min(n, max)
  if (k === n || !k) return { forced: Array.from({ length: k }, (_, i) => i) }
  return { k }
}
export function greedy(sel, logits) {
  const { forced, k } = selection(sel)
  if (forced) return forced
  if (sel.option.length !== logits.length || !logits.every(Number.isFinite)) throw Error('bad logits')
  const rank = Array.from(logits.keys()).sort((a, b) => logits[b] - logits[a])
  // torch.argmax chooses the first tie. torch.topk tie order is unspecified.
  if (k > 1 && rank.slice(0, k).some((a, i) => logits[a] === logits[rank[i + 1]]))
    throw Error('top-k tie requires adjudication')
  return rank.slice(0, k)
}
// v1 guard intentionally uses the older card resolver, distinct from v5's encoder.
function resolve(o, { current: c, select: s }) {
  const me = c.players[c.yourIndex],
    p = c.players[o.playerIndex] ?? me,
    i = o.index
  const zones = { 0: s.deck, 1: p.discard, 2: p.hand, 4: p.active, 5: p.bench }
  const zone = o.area == null && o.type === 7 ? me.hand : zones[o.area]
  return zone?.[o.area === 4 ? 0 : i]?.id ?? 0
}
export class Guard {
  constructor(drawIds) {
    this.draw = new Set(drawIds)
    this.reset()
  }
  reset() {
    this.turn = null
    this.uses = new Map()
  }
  async run(obs, base) {
    const { current: c, select: s } = obs,
      opts = s.option,
      pi = c.yourIndex
    if (this.turn !== c.turn) {
      this.reset()
      this.turn = c.turn
    }
    let act = await base(obs)
    if (s.type !== 0 || !act.length || opts.length <= 1 || (s.maxCount ?? 1) !== 1) return act
    const key = (o) => [pi, o.area, o.index, resolve(o, obs)].join('/')
    const keep = opts
      .map((_, i) => i)
      .filter((i) => {
        const o = opts[i]
        if (o.type === 10 && ((this.uses.get(key(o)) ?? 0) >= 2 || c.turnActionCount >= 60)) return false
        return !(c.players[pi].deckCount <= 10 && [7, 10].includes(o.type) && this.draw.has(resolve(o, obs)))
      })
    if (keep.length && !keep.includes(act[0])) {
      const a = await base({ ...obs, select: { ...s, option: keep.map((i) => opts[i]) } })
      if (!Number.isInteger(keep[a[0]])) throw Error('Invalid guard choice')
      act = [keep[a[0]]]
    }
    const o = opts[act[0]]
    if (o.type === 10) this.uses.set(key(o), (this.uses.get(key(o)) ?? 0) + 1)
    return act
  }
}
