/** Number normalizer — MUST mirror scripts/build_en_prices.py and
 *  priceHistory.js's normNumber (the history repo scripts mirror it too). */
export function normEnNumber(num) {
  let n = String(num ?? '').split('/')[0].trim().toLowerCase()
  n = n.replace(/^0+(?=[a-z0-9])/, '')
  const m = n.match(/^([a-z]+)0*(\d.*)$/)
  if (m) n = m[1] + m[2]
  return n
}

export function enPriceKey(setId, number) {
  const sid = String(setId || '').toLowerCase()
  if (!sid) return ''
  return `${sid}-${normEnNumber(number)}`
}
