export const titleKey = value => String(value || '').normalize('NFKC').toLowerCase()
  .replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function buildCardTitles(en, ja) {
  const names = new Map()
  const add = (name, game, lang) => {
    const key = titleKey(name)
    if (!key) return
    if (!names.has(key)) names.set(key, new Set())
    names.get(key).add(game + ':' + lang)
  }
  for (const [game, , , name] of en) add(name, game, 'en')
  for (const [, , name] of ja) add(name, 'pokemon', 'ja')
  return names
}
