/** Mulberry32 seeded PRNG. Same seed always yields the same sequence. */

export function normalizeSeed(seed) {
  const n = Number(seed)
  if (!Number.isFinite(n)) {
    throw new Error(`Seed must be a finite number, got ${JSON.stringify(seed)}`)
  }
  return n >>> 0
}

export function createRng(seed) {
  let t = normalizeSeed(seed)
  return function rng() {
    t += 0x6D2B79F5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffleInPlace(items, rng) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = items[i]
    items[i] = items[j]
    items[j] = tmp
  }
  return items
}

export function pickIndex(length, rng) {
  if (length <= 0) throw new Error('Cannot pick from an empty list')
  return Math.floor(rng() * length)
}
