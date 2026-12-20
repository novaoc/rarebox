import { buildCardTitles } from './cardTitles.js'

async function rows(path) {
  const response = await fetch(path, { signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error('Title index unavailable')
  const data = await response.json()
  if (!data.cards?.length) throw new Error('Empty title index')
  return data.cards
}

Promise.all([rows('/name-index.json'), rows('/jp-index.json')])
  .then(([en, ja]) => self.postMessage({ names: buildCardTitles(en, ja), complete: true }))
  .catch(() => self.postMessage(null))
