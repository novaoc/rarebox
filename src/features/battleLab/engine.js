import { getCard, requireCard } from './cards.js'
import {
  BENCH_SIZE,
  MAX_TURNS,
  OPENING_HAND,
  PRIZE_COUNT,
  REPLAY_SCHEMA,
} from './constants.js'
import { resolveDeck } from './decks.js'
import { AbortRunError, IllegalActionError, throwIfAborted } from './errors.js'
import { createRng, pickIndex, shuffleInPlace } from './prng.js'

function clone(value) {
  return structuredClone(value)
}

function makeInstance(playerId, cardId, copyIndex) {
  const card = requireCard(cardId)
  return {
    instanceId: `p${playerId}-${cardId}-${copyIndex}`,
    cardId,
    name: card.name,
    kind: card.kind,
  }
}

function buildDeckInstances(playerId, cardIds) {
  const counts = new Map()
  return cardIds.map(cardId => {
    const next = (counts.get(cardId) || 0) + 1
    counts.set(cardId, next)
    return makeInstance(playerId, cardId, next)
  })
}

function makePokemon(cardInst, turn) {
  const card = requireCard(cardInst.cardId)
  return {
    instanceId: cardInst.instanceId,
    cardId: card.id,
    name: card.name,
    stage: card.stage,
    hp: card.hp,
    maxHp: card.hp,
    damage: 0,
    energy: 0,
    prizeValue: card.prizeValue,
    retreat: card.retreat,
    playedOnTurn: turn,
    evolvedOnTurn: null,
    stack: [cardInst],
  }
}

function remainingHp(pokemon) {
  return Math.max(0, pokemon.maxHp - pokemon.damage)
}

function isBasic(cardId) {
  return getCard(cardId)?.stage === 'basic'
}

function findInHand(player, instanceId) {
  return player.hand.find(card => card.instanceId === instanceId) || null
}

function removeFromHand(player, instanceId) {
  const index = player.hand.findIndex(card => card.instanceId === instanceId)
  if (index === -1) return null
  return player.hand.splice(index, 1)[0]
}

function allInPlay(player) {
  return [player.active, ...player.bench].filter(Boolean)
}

function findInPlay(player, instanceId) {
  return allInPlay(player).find(slot => slot.instanceId === instanceId) || null
}

function firstEmptyBench(player) {
  return player.bench.findIndex(slot => !slot)
}

function action(id, type, label, extra = {}) {
  return { id, type, label, ...extra }
}

function snapshotPokemon(slot) {
  if (!slot) return null
  return {
    instanceId: slot.instanceId,
    cardId: slot.cardId,
    name: slot.name,
    stage: slot.stage,
    hp: remainingHp(slot),
    maxHp: slot.maxHp,
    damage: slot.damage,
    energy: slot.energy,
  }
}

function snapshotPlayer(player) {
  return {
    id: player.id,
    name: player.name,
    deck: player.deck.map(card => ({ ...card })),
    deckCount: player.deck.length,
    hand: player.hand.map(card => ({ ...card })),
    handCount: player.hand.length,
    discard: player.discard.map(card => ({ ...card })),
    discardCount: player.discard.length,
    prizes: player.prizes.map(card => ({ ...card })),
    prizesRemaining: player.prizes.length,
    active: snapshotPokemon(player.active),
    bench: player.bench.map(snapshotPokemon),
  }
}

export function snapshotBoard(state) {
  return {
    stadium: state.stadium ? { ...state.stadium } : null,
    players: state.players.map(snapshotPlayer),
  }
}

function stadiumBonus(state, attacker) {
  if (!state.stadium) return 0
  if (state.stadium.cardId === 'greenhouse') return 10
  if (state.stadium.cardId === 'festival-grounds' && (attacker.cardId === 'applin' || attacker.cardId === 'dipplin')) {
    return 10
  }
  return 0
}

function canAttackThisTurn(state) {
  if (state.turn === 1 && state.activePlayer === state.firstPlayer) return false
  const active = state.players[state.activePlayer].active
  return Boolean(active)
}

function canPlaySupporter(state) {
  if (state.players[state.activePlayer].supporterPlayed) return false
  if (state.turn === 1 && state.activePlayer === state.firstPlayer) return false
  return true
}

function canEvolveTarget(state, pokemon, evolutionId) {
  const evo = requireCard(evolutionId)
  if (evo.evolvesFrom !== pokemon.cardId) return false
  if (pokemon.playedOnTurn === state.turn) return false
  if (pokemon.evolvedOnTurn === state.turn) return false
  if (state.turn === 1) return false
  return true
}

export function listLegalActions(state) {
  if (state.winner != null || state.drawn) return []
  const player = state.players[state.activePlayer]
  const actions = []

  if (state.phase === 'setup') {
    const basics = player.hand.filter(card => isBasic(card.cardId))
    if (!player.active) {
      for (const card of basics) {
        actions.push(action(
          `setup-active:${card.instanceId}`,
          'setup-place-active',
          `Place ${card.name} as Active`,
          { instanceId: card.instanceId },
        ))
      }
      return actions
    }
    const empty = firstEmptyBench(player)
    if (empty !== -1) {
      for (const card of basics) {
        actions.push(action(
          `setup-bench:${card.instanceId}:${empty}`,
          'setup-place-bench',
          `Bench ${card.name}`,
          { instanceId: card.instanceId, benchIndex: empty },
        ))
      }
    }
    actions.push(action(`setup-done:p${player.id}`, 'setup-done', 'Finish setup'))
    return actions
  }

  if (state.phase === 'promote') {
    player.bench.forEach((slot, benchIndex) => {
      if (!slot) return
      actions.push(action(
        `promote:${slot.instanceId}:${benchIndex}`,
        'promote',
        `Promote ${slot.name}`,
        { benchIndex, instanceId: slot.instanceId },
      ))
    })
    return actions
  }

  if (state.phase !== 'main') return actions

  const empty = firstEmptyBench(player)
  if (empty !== -1) {
    for (const card of player.hand.filter(c => isBasic(c.cardId))) {
      actions.push(action(
        `play-basic:${card.instanceId}:${empty}`,
        'play-basic',
        `Play ${card.name} to Bench`,
        { instanceId: card.instanceId, benchIndex: empty },
      ))
    }
  }

  for (const card of player.hand) {
    const def = getCard(card.cardId)
    if (def?.kind === 'pokemon' && def.stage !== 'basic') {
      for (const target of allInPlay(player)) {
        if (!canEvolveTarget(state, target, card.cardId)) continue
        actions.push(action(
          `evolve:${card.instanceId}:${target.instanceId}`,
          'evolve',
          `Evolve ${target.name} into ${card.name}`,
          { instanceId: card.instanceId, targetId: target.instanceId },
        ))
      }
    }
    if (def?.kind === 'energy' && !player.energyAttached) {
      for (const target of allInPlay(player)) {
        actions.push(action(
          `attach:${card.instanceId}:${target.instanceId}`,
          'attach-energy',
          `Attach Grass Energy to ${target.name}`,
          { instanceId: card.instanceId, targetId: target.instanceId },
        ))
      }
    }
    if (def?.kind === 'trainer' && def.trainerType === 'item') {
      actions.push(action(
        `item:${card.instanceId}`,
        'play-item',
        `Play ${card.name}`,
        { instanceId: card.instanceId },
      ))
    }
    if (def?.kind === 'trainer' && def.trainerType === 'supporter' && canPlaySupporter(state)) {
      actions.push(action(
        `supporter:${card.instanceId}`,
        'play-supporter',
        `Play ${card.name}`,
        { instanceId: card.instanceId },
      ))
    }
    if (def?.kind === 'stadium') {
      actions.push(action(
        `stadium:${card.instanceId}`,
        'play-stadium',
        `Play ${card.name}`,
        { instanceId: card.instanceId },
      ))
    }
  }

  if (player.active && !player.retreated) {
    const cost = player.active.retreat
    if (player.active.energy >= cost) {
      player.bench.forEach((slot, benchIndex) => {
        if (!slot) return
        actions.push(action(
          `retreat:${benchIndex}`,
          'retreat',
          `Retreat to ${slot.name}`,
          { benchIndex },
        ))
      })
    }
  }

  if (canAttackThisTurn(state) && player.active) {
    const def = requireCard(player.active.cardId)
    def.attacks.forEach((attack, attackIndex) => {
      if (player.active.energy >= attack.cost) {
        actions.push(action(
          `attack:${attackIndex}`,
          'attack',
          `Attack with ${attack.name}`,
          { attackIndex, attackId: attack.id },
        ))
      }
    })
  }

  actions.push(action(`end-turn:p${player.id}:t${state.turn}`, 'end-turn', 'End turn'))
  return actions
}

function findLegal(state, candidate) {
  const legal = listLegalActions(state)
  const id = typeof candidate === 'string' ? candidate : candidate?.id
  return { legal, match: legal.find(item => item.id === id) || null }
}

function discardPokemon(player, pokemon) {
  for (const card of pokemon.stack) player.discard.push(card)
  for (let i = 0; i < pokemon.energy; i++) {
    player.discard.push(makeInstance(player.id, 'basic-grass-energy', 900 + player.discard.length))
  }
}

function takePrizes(state, winnerId, count, events) {
  const winner = state.players[winnerId]
  for (let i = 0; i < count; i++) {
    if (!winner.prizes.length) break
    winner.hand.push(winner.prizes.shift())
  }
  events.push({ type: 'prizes', player: winnerId, remaining: winner.prizes.length })
  if (!winner.prizes.length) {
    state.winner = winnerId
    state.winReason = 'Took all prize cards'
  }
}

function checkupKnockouts(state, events) {
  const order = [state.activePlayer, 1 - state.activePlayer]
  for (const playerId of order) {
    const player = state.players[playerId]
    const opponentId = 1 - playerId
    const knocked = []
    if (player.active && remainingHp(player.active) <= 0) {
      knocked.push({ zone: 'active', pokemon: player.active })
      player.active = null
    }
    player.bench = player.bench.map(slot => {
      if (slot && remainingHp(slot) <= 0) {
        knocked.push({ zone: 'bench', pokemon: slot })
        return null
      }
      return slot
    })
    for (const entry of knocked) {
      events.push({ type: 'knockout', player: playerId, name: entry.pokemon.name })
      discardPokemon(player, entry.pokemon)
      takePrizes(state, opponentId, entry.pokemon.prizeValue, events)
    }
  }

  if (state.winner != null) return

  for (const player of state.players) {
    if (!player.active && !player.bench.some(Boolean)) {
      state.winner = 1 - player.id
      state.winReason = `${player.name} has no Pokémon remaining`
      return
    }
  }

  const current = state.players[state.activePlayer]
  if (!current.active && current.bench.some(Boolean)) {
    state.phase = 'promote'
    state.promotePlayer = state.activePlayer
  } else {
    const other = state.players[1 - state.activePlayer]
    if (!other.active && other.bench.some(Boolean)) {
      state.phase = 'promote'
      state.promotePlayer = 1 - state.activePlayer
      state.activePlayer = 1 - state.activePlayer
    }
  }
}

function drawCards(player, count, events) {
  for (let i = 0; i < count; i++) {
    if (!player.deck.length) return false
    player.hand.push(player.deck.shift())
  }
  events.push({ type: 'draw', player: player.id, count })
  return true
}

function beginTurn(state, events) {
  const player = state.players[state.activePlayer]
  player.energyAttached = false
  player.supporterPlayed = false
  player.retreated = false
  state.phase = 'main'
  const skipFirstDraw = state.turnsStarted === 0
  state.turnsStarted = (state.turnsStarted || 0) + 1
  if (!skipFirstDraw) {
    if (!player.deck.length) {
      state.winner = 1 - player.id
      state.winReason = `${player.name} cannot draw a card`
      return
    }
    drawCards(player, 1, events)
  }
}

function applySetupActive(state, match, events) {
  const player = state.players[state.activePlayer]
  const card = removeFromHand(player, match.instanceId)
  player.active = makePokemon(card, 0)
  events.push({ type: 'setup-active', player: player.id, name: card.name })
}

function applySetupBench(state, match, events) {
  const player = state.players[state.activePlayer]
  const card = removeFromHand(player, match.instanceId)
  player.bench[match.benchIndex] = makePokemon(card, 0)
  events.push({ type: 'setup-bench', player: player.id, name: card.name })
}

function finishSetupIfReady(state, events) {
  if (state.players.every(player => player.active) && state.phase === 'setup-wait-p2-done') {
    for (const player of state.players) {
      player.prizes = player.deck.splice(0, PRIZE_COUNT)
    }
    state.firstPlayer = state.coinFirst
    state.activePlayer = state.firstPlayer
    state.turn = 1
    state.turnsStarted = 0
    state.phase = 'main'
    events.push({ type: 'first-player', player: state.firstPlayer })
    beginTurn(state, events)
  }
}

export function applyAction(state, candidate) {
  const { legal, match } = findLegal(state, candidate)
  if (!match) {
    const attempted = typeof candidate === 'string' ? candidate : candidate?.id || JSON.stringify(candidate)
    throw new IllegalActionError(
      `Illegal action "${attempted}" is not in the current legal-action set (${legal.map(item => item.id).join(', ') || 'none'}).`,
    )
  }

  const events = []
  const player = state.players[state.activePlayer]

  if (match.type === 'setup-place-active') {
    applySetupActive(state, match, events)
  } else if (match.type === 'setup-place-bench') {
    applySetupBench(state, match, events)
  } else if (match.type === 'setup-done') {
    events.push({ type: 'setup-done', player: player.id })
    if (state.activePlayer === 0) {
      state.activePlayer = 1
      state.phase = 'setup'
    } else {
      state.phase = 'setup-wait-p2-done'
      finishSetupIfReady(state, events)
    }
  } else if (match.type === 'play-basic') {
    const card = removeFromHand(player, match.instanceId)
    player.bench[match.benchIndex] = makePokemon(card, state.turn)
    events.push({ type: 'play-basic', player: player.id, name: card.name })
  } else if (match.type === 'evolve') {
    const card = removeFromHand(player, match.instanceId)
    const target = findInPlay(player, match.targetId)
    const def = requireCard(card.cardId)
    target.stack.push(card)
    target.cardId = def.id
    target.name = def.name
    target.stage = def.stage
    target.instanceId = card.instanceId
    target.maxHp = def.hp
    target.hp = Math.max(0, def.hp - target.damage)
    target.prizeValue = def.prizeValue
    target.retreat = def.retreat
    target.evolvedOnTurn = state.turn
    events.push({ type: 'evolve', player: player.id, name: def.name })
  } else if (match.type === 'attach-energy') {
    removeFromHand(player, match.instanceId)
    const target = findInPlay(player, match.targetId)
    target.energy += 1
    player.energyAttached = true
    events.push({ type: 'attach-energy', player: player.id, name: target.name })
  } else if (match.type === 'play-item') {
    const card = removeFromHand(player, match.instanceId)
    player.discard.push(card)
    const foundIndex = player.deck.findIndex(entry => isBasic(entry.cardId))
    if (foundIndex !== -1) {
      const [found] = player.deck.splice(foundIndex, 1)
      player.hand.push(found)
      events.push({ type: 'search-basic', player: player.id, found: true })
    } else {
      events.push({ type: 'search-basic', player: player.id, found: false })
    }
  } else if (match.type === 'play-supporter') {
    const card = removeFromHand(player, match.instanceId)
    player.discard.push(card)
    player.supporterPlayed = true
    drawCards(player, 2, events)
    events.push({ type: 'play-supporter', player: player.id, name: card.name })
  } else if (match.type === 'play-stadium') {
    const card = removeFromHand(player, match.instanceId)
    if (state.stadium) {
      const owner = state.players[state.stadium.owner]
      owner.discard.push({
        instanceId: state.stadium.instanceId,
        cardId: state.stadium.cardId,
        name: state.stadium.name,
        kind: 'stadium',
      })
    }
    state.stadium = {
      instanceId: card.instanceId,
      cardId: card.cardId,
      name: card.name,
      owner: player.id,
    }
    events.push({ type: 'play-stadium', player: player.id, name: card.name })
  } else if (match.type === 'retreat') {
    const cost = player.active.retreat
    player.active.energy -= cost
    for (let i = 0; i < cost; i++) {
      player.discard.push(makeInstance(player.id, 'basic-grass-energy', 800 + player.discard.length))
    }
    const incoming = player.bench[match.benchIndex]
    player.bench[match.benchIndex] = player.active
    player.active = incoming
    player.retreated = true
    events.push({ type: 'retreat', player: player.id, name: incoming.name })
  } else if (match.type === 'attack') {
    const def = requireCard(player.active.cardId)
    const attack = def.attacks[match.attackIndex]
    const opponent = state.players[1 - player.id]
    const damage = attack.damage + stadiumBonus(state, player.active)
    if (opponent.active) opponent.active.damage += damage
    events.push({
      type: 'attack',
      player: player.id,
      attack: attack.name,
      damage,
      target: opponent.active?.name || null,
    })
    state.phase = 'checkup'
    state.turnOwner = player.id
    checkupKnockouts(state, events)
    if (state.winner == null && state.phase !== 'promote') {
      endTurn(state, events)
    }
  } else if (match.type === 'promote') {
    const promoter = state.players[state.promotePlayer]
    promoter.active = promoter.bench[match.benchIndex]
    promoter.bench[match.benchIndex] = null
    events.push({ type: 'promote', player: promoter.id, name: promoter.active.name })
    const other = state.players[1 - promoter.id]
    if (!other.active && other.bench.some(Boolean)) {
      state.promotePlayer = other.id
      state.activePlayer = other.id
      state.phase = 'promote'
    } else {
      state.activePlayer = state.turnOwner ?? state.activePlayer
      endTurn(state, events)
    }
  } else if (match.type === 'end-turn') {
    events.push({ type: 'end-turn', player: player.id })
    endTurn(state, events)
  }

  return { action: match, events, legalActions: legal }
}

function endTurn(state, events) {
  if (state.winner != null) return
  if (state.turn >= MAX_TURNS && state.activePlayer !== state.firstPlayer) {
    const [a, b] = state.players
    if (a.prizes.length === b.prizes.length) {
      state.drawn = true
      state.winReason = 'Turn limit reached with equal prizes'
    } else {
      state.winner = a.prizes.length < b.prizes.length ? 0 : 1
      state.winReason = 'Turn limit reached; fewer prizes remaining wins'
    }
    return
  }
  state.activePlayer = 1 - state.activePlayer
  if (state.activePlayer === state.firstPlayer) state.turn += 1
  beginTurn(state, events)
}

function chooseAction(state, rng) {
  const legal = listLegalActions(state)
  if (!legal.length) {
    throw new IllegalActionError('No legal actions available; rules baseline fails closed.')
  }

  const scored = legal.map(item => {
    let score = 0
    if (item.type === 'setup-place-active') {
      const card = getCard(state.players[state.activePlayer].hand.find(c => c.instanceId === item.instanceId)?.cardId)
      score = 50 + (card?.hp || 0)
    } else if (item.type === 'setup-place-bench') score = 40
    else if (item.type === 'setup-done') {
      const player = state.players[state.activePlayer]
      const basicsLeft = player.hand.filter(card => isBasic(card.cardId)).length
      score = basicsLeft === 0 || player.bench.filter(Boolean).length >= 3 ? 60 : 5
    } else if (item.type === 'promote') score = 100
    else if (item.type === 'evolve') score = 86
    else if (item.type === 'attach-energy') {
      const active = state.players[state.activePlayer].active
      score = item.targetId === active?.instanceId ? 78 : 60
    } else if (item.type === 'play-basic') score = 82
    else if (item.type === 'play-item') {
      const hand = state.players[state.activePlayer].hand
      score = hand.some(card => isBasic(card.cardId)) ? 30 : 74
    }
    else if (item.type === 'play-supporter') score = 46
    else if (item.type === 'play-stadium') score = state.stadium ? 20 : 36
    else if (item.type === 'attack') {
      const player = state.players[state.activePlayer]
      const def = requireCard(player.active.cardId)
      const attack = def.attacks[item.attackIndex]
      const damage = attack.damage + stadiumBonus(state, player.active)
      const opp = state.players[1 - player.id].active
      const lethal = opp && remainingHp(opp) <= damage
      const hasBench = player.bench.some(Boolean)
      score = lethal ? 120 : hasBench ? 70 + attack.damage / 10 : 25
    } else if (item.type === 'retreat') {
      const active = state.players[state.activePlayer].active
      score = active && remainingHp(active) <= 30 ? 35 : 5
    } else if (item.type === 'end-turn') score = 8
    score += rng() * 0.01
    return { item, score }
  })

  scored.sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id))
  return scored[0].item
}

function mulliganIfNeeded(player, rng, events) {
  let mulligans = 0
  while (!player.hand.some(card => isBasic(card.cardId))) {
    mulligans += 1
    if (mulligans > 8) {
      return false
    }
    player.deck.push(...player.hand.splice(0, player.hand.length))
    shuffleInPlace(player.deck, rng)
    player.hand.push(...player.deck.splice(0, OPENING_HAND))
    events.push({ type: 'mulligan', player: player.id, count: mulligans })
  }
  return true
}

export function createInitialState({ p1DeckId, p2DeckId, seed, format }) {
  const p1Deck = resolveDeck(p1DeckId, format)
  const p2Deck = resolveDeck(p2DeckId, format)
  const rng = createRng(seed)
  const players = [p1Deck, p2Deck].map((deck, id) => {
    const cards = shuffleInPlace(buildDeckInstances(id, deck.cards), rng)
    const hand = cards.splice(0, OPENING_HAND)
    return {
      id,
      name: `Player ${id + 1}`,
      deckId: deck.id,
      deck: cards,
      hand,
      discard: [],
      prizes: [],
      active: null,
      bench: Array.from({ length: BENCH_SIZE }, () => null),
      energyAttached: false,
      supporterPlayed: false,
      retreated: false,
    }
  })

  const events = []
  for (const player of players) {
    if (!mulliganIfNeeded(player, rng, events)) {
      return {
        failed: true,
        reason: `${player.name} could not draw a Basic Pokémon after repeated mulligans`,
      }
    }
  }

  const coinFirst = pickIndex(2, rng)
  return {
    failed: false,
    rng,
    seed,
    format,
    turn: 0,
    phase: 'setup',
    activePlayer: 0,
    firstPlayer: null,
    coinFirst,
    turnsStarted: 0,
    stadium: null,
    winner: null,
    drawn: false,
    winReason: null,
    promotePlayer: null,
    turnOwner: null,
    players,
    setupEvents: events,
    matchup: {
      p1: p1Deck.id,
      p2: p2Deck.id,
      p1Name: p1Deck.name,
      p2Name: p2Deck.name,
    },
  }
}

function recordStep(state, index, applied) {
  return {
    index,
    turn: applied.turn ?? state.turn,
    phase: applied.phase ?? state.phase,
    actor: applied.actor,
    action: {
      id: applied.action.id,
      type: applied.action.type,
      label: applied.action.label,
    },
    legalActions: applied.legalActions.map(item => ({
      id: item.id,
      type: item.type,
      label: item.label,
    })),
    events: applied.events,
    board: snapshotBoard(state),
  }
}

export function verifyReplayLegality(replay) {
  const illegal = []
  for (const step of replay.steps || []) {
    const legalIds = new Set((step.legalActions || []).map(item => item.id))
    if (!step.action?.id || !legalIds.has(step.action.id)) {
      illegal.push({ index: step.index, action: step.action?.id || null })
    }
  }
  return { ok: illegal.length === 0, illegal }
}

export async function runRulesBaselineMatch({
  p1DeckId,
  p2DeckId,
  seed,
  format,
  signal,
  yieldEvery = 8,
} = {}) {
  throwIfAborted(signal)
  const state = createInitialState({ p1DeckId, p2DeckId, seed, format })
  if (state.failed) {
    throw new Error(state.reason)
  }

  const steps = []
  steps.push({
    index: 0,
    turn: 0,
    phase: 'setup',
    actor: 0,
    action: { id: 'deal-opening', type: 'deal', label: 'Shuffle and draw opening hands' },
    legalActions: [{ id: 'deal-opening', type: 'deal', label: 'Shuffle and draw opening hands' }],
    events: [{ type: 'deal' }, ...state.setupEvents, { type: 'coin', firstPlayer: state.coinFirst }],
    board: snapshotBoard(state),
  })

  let guard = 0
  while (state.winner == null && !state.drawn) {
    throwIfAborted(signal)
    guard += 1
    if (guard > 2500) {
      throw new Error('Rules baseline exceeded the step guard without finishing.')
    }
    const actor = state.activePlayer
    const turn = state.turn
    const phase = state.phase
    const chosen = chooseAction(state, state.rng)
    const applied = applyAction(state, chosen)
    applied.actor = actor
    applied.turn = turn
    applied.phase = phase
    steps.push(recordStep(state, steps.length, applied))
    if (yieldEvery && guard % yieldEvery === 0) {
      await new Promise(resolve => setTimeout(resolve, 0))
      throwIfAborted(signal)
    }
  }

  const result = {
    winner: state.drawn ? null : state.winner,
    draw: Boolean(state.drawn),
    reason: state.winReason,
    turns: state.turn,
    steps: steps.length,
    seed,
    mode: 'rules-baseline',
  }

  return {
    schema: REPLAY_SCHEMA,
    mode: 'rules-baseline',
    seed,
    format,
    matchup: state.matchup,
    players: state.players.map(player => ({
      id: player.id,
      name: player.name,
      deckId: player.deckId,
    })),
    steps,
    result,
  }
}

export function tryIllegalAction(state, actionId) {
  return applyAction(state, { id: actionId })
}

export { findInHand, clone }
