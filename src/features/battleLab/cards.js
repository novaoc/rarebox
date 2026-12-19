/**
 * Closed reduced Grass pool for the Battle Lab preview.
 * Trainer/Stadium names and effects are original preview text, not official card scripts.
 */

export const CARD_POOL = Object.freeze({
  applin: {
    id: 'applin',
    name: 'Applin',
    kind: 'pokemon',
    stage: 'basic',
    hp: 40,
    retreat: 1,
    prizeValue: 1,
    evolvesTo: 'dipplin',
    attacks: [{ id: 'rollout', name: 'Rollout', cost: 1, damage: 10 }],
  },
  dipplin: {
    id: 'dipplin',
    name: 'Dipplin',
    kind: 'pokemon',
    stage: 'stage1',
    evolvesFrom: 'applin',
    hp: 80,
    retreat: 1,
    prizeValue: 1,
    attacks: [{ id: 'syrup-bomb', name: 'Syrup Bomb', cost: 1, damage: 30 }],
  },
  grookey: {
    id: 'grookey',
    name: 'Grookey',
    kind: 'pokemon',
    stage: 'basic',
    hp: 70,
    retreat: 1,
    prizeValue: 1,
    evolvesTo: 'thwackey',
    attacks: [{ id: 'branch-poke', name: 'Branch Poke', cost: 1, damage: 10 }],
  },
  thwackey: {
    id: 'thwackey',
    name: 'Thwackey',
    kind: 'pokemon',
    stage: 'stage1',
    evolvesFrom: 'grookey',
    hp: 100,
    retreat: 1,
    prizeValue: 1,
    attacks: [{ id: 'beat', name: 'Beat', cost: 2, damage: 40 }],
  },
  'teal-mask-ogerpon-ex': {
    id: 'teal-mask-ogerpon-ex',
    name: 'Teal Mask Ogerpon ex',
    kind: 'pokemon',
    stage: 'basic',
    hp: 210,
    retreat: 1,
    prizeValue: 2,
    attacks: [
      { id: 'grass-needle', name: 'Grass Needle', cost: 1, damage: 30 },
      { id: 'teal-swing', name: 'Teal Swing', cost: 3, damage: 100 },
    ],
  },
  bulbasaur: {
    id: 'bulbasaur',
    name: 'Bulbasaur',
    kind: 'pokemon',
    stage: 'basic',
    hp: 70,
    retreat: 1,
    prizeValue: 1,
    evolvesTo: 'ivysaur',
    attacks: [{ id: 'vine-whip', name: 'Vine Whip', cost: 1, damage: 20 }],
  },
  ivysaur: {
    id: 'ivysaur',
    name: 'Ivysaur',
    kind: 'pokemon',
    stage: 'stage1',
    evolvesFrom: 'bulbasaur',
    hp: 110,
    retreat: 2,
    prizeValue: 1,
    evolvesTo: 'mega-venusaur-ex',
    attacks: [{ id: 'razor-leaf', name: 'Razor Leaf', cost: 2, damage: 40 }],
  },
  'mega-venusaur-ex': {
    id: 'mega-venusaur-ex',
    name: 'Mega Venusaur ex',
    kind: 'pokemon',
    stage: 'stage2',
    evolvesFrom: 'ivysaur',
    hp: 280,
    retreat: 3,
    prizeValue: 2,
    attacks: [
      { id: 'jungle-hammer', name: 'Jungle Hammer', cost: 2, damage: 80 },
      { id: 'mega-bloom', name: 'Mega Bloom', cost: 4, damage: 160 },
    ],
  },
  'basic-grass-energy': {
    id: 'basic-grass-energy',
    name: 'Basic Grass Energy',
    kind: 'energy',
  },
  'garden-aid': {
    id: 'garden-aid',
    name: 'Garden Aid',
    kind: 'trainer',
    trainerType: 'item',
    text: 'Search your deck for a Basic Pokémon and put it into your hand.',
  },
  'leafy-camper': {
    id: 'leafy-camper',
    name: 'Leafy Camper',
    kind: 'trainer',
    trainerType: 'supporter',
    text: 'Draw 2 cards.',
  },
  'festival-grounds': {
    id: 'festival-grounds',
    name: 'Festival Grounds',
    kind: 'stadium',
    text: 'Applin and Dipplin attacks do 10 more damage.',
  },
  greenhouse: {
    id: 'greenhouse',
    name: 'Greenhouse',
    kind: 'stadium',
    text: 'Grass Pokémon attacks do 10 more damage.',
  },
})

export const SUPPORTED_CARD_IDS = Object.freeze(Object.keys(CARD_POOL))

export function getCard(cardId) {
  return CARD_POOL[cardId] || null
}

export function requireCard(cardId) {
  const card = getCard(cardId)
  if (!card) {
    throw new Error(
      `Unsupported card ID "${cardId}". Battle Lab preview only supports the closed reduced Grass pool: ${SUPPORTED_CARD_IDS.join(', ')}.`,
    )
  }
  return card
}

export function validateCardIds(cardIds) {
  if (!Array.isArray(cardIds)) {
    return { ok: false, error: 'Card ID list must be an array.' }
  }
  if (cardIds.length > 120) {
    return { ok: false, error: 'Card ID list is too long for this preview validator.' }
  }
  const unknown = []
  for (const raw of cardIds) {
    const id = String(raw || '').trim()
    if (!id) continue
    if (!CARD_POOL[id]) unknown.push(id)
  }
  if (unknown.length) {
    return {
      ok: false,
      error: `Unsupported card ID${unknown.length > 1 ? 's' : ''}: ${unknown.map(id => `"${id}"`).join(', ')}. Battle Lab preview does not approximate unknown cards or full Standard printings.`,
      unknown,
    }
  }
  return { ok: true, error: null, unknown: [] }
}
