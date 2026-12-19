/**
 * Default viewer projection. Never exposes opponent hand identities,
 * prize identities, or either player's deck order.
 */

function publicPokemon(slot) {
  if (!slot) return null
  return {
    instanceId: slot.instanceId,
    cardId: slot.cardId,
    name: slot.name,
    stage: slot.stage,
    hp: slot.hp,
    maxHp: slot.maxHp,
    damage: slot.damage,
    energy: slot.energy,
  }
}

function publicPrizes(player) {
  const remaining = Number(player?.prizesRemaining ?? player?.prizes?.length ?? 0)
  return {
    remaining,
    slots: Array.from({ length: remaining }, () => ({ faceDown: true })),
  }
}

function publicHand(player, { revealHand }) {
  const count = Array.isArray(player?.hand) ? player.hand.length : Number(player?.handCount ?? 0)
  if (!revealHand) {
    return { handCount: count, hand: null }
  }
  const hand = Array.isArray(player?.hand)
    ? player.hand.map(card => ({
        instanceId: card.instanceId,
        cardId: card.cardId,
        name: card.name,
        kind: card.kind,
      }))
    : []
  return { handCount: hand.length, hand }
}

export function projectPlayer(player, { revealHand }) {
  const hand = publicHand(player, { revealHand })
  return {
    id: player.id,
    name: player.name,
    deckCount: Number(player.deckCount ?? player.deck?.length ?? 0),
    discardCount: Number(player.discardCount ?? player.discard?.length ?? 0),
    prizes: publicPrizes(player),
    prizesRemaining: Number(player.prizesRemaining ?? player.prizes?.remaining ?? player.prizes?.length ?? 0),
    active: publicPokemon(player.active),
    bench: Array.isArray(player.bench) ? player.bench.map(publicPokemon) : [],
    handCount: hand.handCount,
    hand: hand.hand,
  }
}

export function projectBoard(board, perspective = 0) {
  const players = (board?.players || []).map((player, index) =>
    projectPlayer(player, { revealHand: index === perspective }),
  )
  return {
    stadium: board?.stadium
      ? { cardId: board.stadium.cardId, name: board.stadium.name, owner: board.stadium.owner }
      : null,
    players,
  }
}

function publicAction(action, { redactHiddenIds }) {
  if (!action) return null
  if (!redactHiddenIds) {
    return { id: action.id, type: action.type, label: action.label }
  }
  return {
    id: action.type,
    type: action.type,
    label: action.label,
  }
}

export function projectStep(step, perspective = 0) {
  const redactOpponentChoices = step.actor !== perspective
  return {
    index: step.index,
    turn: step.turn,
    phase: step.phase,
    actor: step.actor,
    action: publicAction(step.action, { redactHiddenIds: redactOpponentChoices }),
    legalActions: Array.isArray(step.legalActions)
      ? step.legalActions.map((action, index) => {
          if (!redactOpponentChoices) return publicAction(action, { redactHiddenIds: false })
          return { id: `${action.type}-${index}`, type: action.type, label: action.type }
        })
      : [],
    events: Array.isArray(step.events) ? step.events.map(event => ({ ...event })) : [],
    board: projectBoard(step.board, perspective),
  }
}

export function projectReplayForViewer(replay, perspective = 0) {
  if (!replay) return null
  return {
    schema: replay.schema,
    mode: replay.mode,
    seed: replay.seed,
    matchup: replay.matchup ? { ...replay.matchup } : null,
    players: (replay.players || []).map(player => ({ id: player.id, name: player.name, deckId: player.deckId })),
    steps: (replay.steps || []).map(step => projectStep(step, perspective)),
    result: replay.result ? { ...replay.result } : null,
    perspective,
  }
}

export function collectHiddenLeaks(projected, sourceReplay, perspective = 0) {
  const leaks = []
  if (!projected?.steps) return ['missing projected steps']

  for (const step of projected.steps) {
    const source = sourceReplay?.steps?.[step.index]
    for (let i = 0; i < (step.board?.players || []).length; i++) {
      const view = step.board.players[i]
      const raw = source?.board?.players?.[i]
      if (view.deck) leaks.push(`step ${step.index} player ${i} exposed deck`)
      if (Array.isArray(view.deckOrder)) leaks.push(`step ${step.index} player ${i} exposed deck order`)
      if (view.prizes?.slots?.some(slot => slot && (slot.cardId || slot.name || slot.instanceId))) {
        leaks.push(`step ${step.index} player ${i} exposed prize identity`)
      }
      if (i !== perspective) {
        if (Array.isArray(view.hand) && view.hand.length) {
          leaks.push(`step ${step.index} opponent hand identities visible`)
        }
        const hiddenNames = (raw?.hand || []).map(card => card.name).filter(Boolean)
        const encoded = JSON.stringify(view)
        for (const name of hiddenNames) {
          const onBoard = [view.active, ...(view.bench || [])].some(slot => slot?.name === name)
          if (!onBoard && encoded.includes(`"name":"${name}"`) && view.hand) {
            leaks.push(`step ${step.index} leaked opponent hand name ${name}`)
          }
        }
      }
    }
  }
  return leaks
}
