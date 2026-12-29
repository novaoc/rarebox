// Rows in the deployment graph follow the independent rules registry. Row zero
// is padding. Attacks follow the Blood move menu, in print order, never by name.
import { keys } from './registry.js'

const pokemon = {
  // slot: [stage, HP, retreat, printed base damage feature, attack count, type, weakness, resistance]
  1: [0, 70, 1, 40, 2, 'dragon'],
  2: [1, 90, 1, 70, 1, 'dragon'],
  3: [2, 320, 1, 200, 2, 'dragon'],
  4: [0, 30, 0, 10, 1, 'grass', 'fire'],
  5: [0, 110, 1, 60, 1, 'psychic', 'dark', 'fighting'],
  6: [0, 60, 0, 30, 2, 'colorless', 'fighting'],
  7: [1, 140, 3, 90, 1, 'colorless', 'fighting'],
  8: [1, 270, 3, 150, 2, 'colorless', 'fighting'],
  9: [0, 170, 1, 60, 1, 'colorless', 'fighting'],
  10: [0, 210, 1, 0, 1, 'dark', 'fighting'],
  26: [0, 110, 1, 60, 2, 'fire', 'water'],
  27: [0, 120, 1, 20, 1, 'fire', 'water'],
  28: [0, 80, 1, 30, 1, 'grass', 'fire'],
}
const energyChannels = { 23: 5, 24: 2, 25: 7 }
const draw = [2, 7, 10, 11, 15, 21, 26, 29]
let attack = 0
const db = keys.map((_, i) => {
  if (!i) return null
  if (pokemon[i]) {
    const [stage, hp, retreat, max_dmg, count, ptype, weak, res] = pokemon[i]
    const is_ex = [3, 8, 9, 10].includes(i)
    return {
      hp,
      retreat,
      max_dmg,
      ptype,
      weak,
      res,
      is_basic: stage === 0,
      is_stage1: stage === 1,
      is_stage2: stage === 2,
      is_ex,
      prize_risk: is_ex ? 2 : 1,
      attacks: Array.from({ length: count }, () => ++attack),
    }
  }
  if (energyChannels[i]) return { is_energy: true, is_basic_energy: true, channel: energyChannels[i] }
  if (i >= 11 && i <= 15) return { is_supporter: true }
  if (i >= 16 && i <= 21) return { is_item: true }
  if (i === 22) return { is_stadium: true }
  if (i === 29) return { is_tool: true }
  throw Error('Missing policy slot.')
})
export const vocabulary = { keys, db, draw }
