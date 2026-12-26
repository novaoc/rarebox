import { deckDictionary } from '../utils/deckDictionary.js'

// Price-free English snapshot. A cold share can use the same verified printing
// facts as the link codec while the complete, current catalog loads. Never mark
// the live catalog fresh or overwrite an existing cache with this snapshot.
let snapshot
export function deckPokemonIndex() {
  if (!snapshot) {
    snapshot = deckDictionary('pokemon').then(rows => {
      const byId = new Map()
      for (const row of rows) byId.set(row[0], row)
      return byId
    }).catch(error => {
      snapshot = null
      throw error
    })
  }
  return snapshot
}

export async function deckPokemonCard(cardId) {
  const entry = (await deckPokemonIndex()).get(cardId)
  if (!entry) return null
  const [id, name, setId, number, set, rarity, , art] = entry
  const path = art === 'p' ? setId + '/' + id.slice(setId.length + 1) + '.png' : art
  const image = art === 's' ? 'https://images.scrydex.com/pokemon/' + id + '/small'
    : 'https://images.pokemontcg.io/' + path
  return { id, name, setId, number, set, rarity, image }
}
