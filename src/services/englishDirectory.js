import { normEnNumber } from './tcg/enPriceKey.js'

export const fold = value => String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Shared with the no-Worker fallback. These are public identities only.
export async function buildEnglishDirectory() {
  const res = await fetch('/name-index.json', { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error('pokemon_index_unavailable')
  const { cards } = await res.json()
  const rows = (cards || []).filter(row => row[0] === 'pokemon')
    .map(([, sid, number, name, id]) => ({ sid, number, name, id, key: fold(name) }))
  if (!rows.length) throw new Error('pokemon_index_empty')
  const buckets = new Map()
  for (const row of rows) {
    const key = normEnNumber(row.number)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(row)
  }
  return { rows, buckets }
}
