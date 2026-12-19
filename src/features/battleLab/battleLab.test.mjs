import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBattleLabAdapter, getAdaptiveV5Status } from './adapter.js'
import { validateCardIds } from './cards.js'
import {
  ADAPTIVE_V5_CHECKPOINT_SHA256,
  ADAPTIVE_V5_ENGINE_PROFILE,
  DECK_IDS,
  FORMATS,
  MODES,
  REPLAY_SCHEMA,
} from './constants.js'
import { validateFormat } from './decks.js'
import {
  applyAction,
  createInitialState,
  listLegalActions,
  runRulesBaselineMatch,
  verifyReplayLegality,
} from './engine.js'
import { IllegalActionError } from './errors.js'
import {
  collectHiddenLeaks,
  isRecordedAdaptiveV5Match,
  projectReplayForViewer,
  recordedAdaptiveV5Facts,
  stageLabel,
} from './hiddenInfo.js'
import {
  createReplayCursor,
  firstStep,
  jumpToStep,
  lastStep,
  nextStep,
  prevStep,
} from './replayCursor.js'

const adapter = createBattleLabAdapter()

async function runMatch(seed, p1 = DECK_IDS.FESTIVAL_LEAD, p2 = DECK_IDS.MEGA_VENUSAUR) {
  return adapter.run({
    mode: MODES.RULES_BASELINE,
    p1DeckId: p1,
    p2DeckId: p2,
    seed,
    format: FORMATS.REDUCED_GRASS,
  })
}

test('same matchup and seed produce the exact same replay and result', async () => {
  const a = await runMatch(7)
  const b = await runMatch(7)
  assert.equal(JSON.stringify(a.replay), JSON.stringify(b.replay))
  assert.deepEqual(a.replay.result, b.replay.result)
  const c = await runMatch(8)
  assert.notEqual(JSON.stringify(a.replay.steps), JSON.stringify(c.replay.steps))
})

test('mirrors stay deterministic and legal', async () => {
  const festival = await runMatch(11, DECK_IDS.FESTIVAL_LEAD, DECK_IDS.FESTIVAL_LEAD)
  const venusaur = await runMatch(11, DECK_IDS.MEGA_VENUSAUR, DECK_IDS.MEGA_VENUSAUR)
  assert.equal(verifyReplayLegality(festival.replay).ok, true)
  assert.equal(verifyReplayLegality(venusaur.replay).ok, true)
})

test('every emitted action is in that step legal-action set', async () => {
  const { replay } = await runMatch(42)
  const legality = verifyReplayLegality(replay)
  assert.equal(legality.ok, true, JSON.stringify(legality.illegal))
  for (const step of replay.steps) {
    const ids = step.legalActions.map(action => action.id)
    assert.ok(ids.includes(step.action.id), `step ${step.index} action ${step.action.id} not legal`)
  }
})

test('illegal action attempts fail closed', () => {
  const state = createInitialState({
    p1DeckId: DECK_IDS.FESTIVAL_LEAD,
    p2DeckId: DECK_IDS.MEGA_VENUSAUR,
    seed: 7,
    format: FORMATS.REDUCED_GRASS,
  })
  const legal = listLegalActions(state)
  assert.ok(legal.length > 0)
  assert.throws(
    () => applyAction(state, { id: 'attack:0' }),
    err => err instanceof IllegalActionError && /Illegal action/.test(err.message),
  )
  applyAction(state, legal[0])
})

test('unsupported cards and formats fail clearly without approximation', async () => {
  const cards = validateCardIds(['applin', 'charizard-ex', 'pikachu'])
  assert.equal(cards.ok, false)
  assert.match(cards.error, /Unsupported card ID/)
  assert.match(cards.error, /charizard-ex/)
  assert.doesNotMatch(cards.error, /using similar/i)

  const format = validateFormat('full-standard')
  assert.equal(format.ok, false)
  assert.match(format.error, /full Standard/)
  assert.match(format.error, /will not approximate Standard/)

  await assert.rejects(
    () => adapter.run({
      mode: MODES.RULES_BASELINE,
      p1DeckId: 'lugia-standard',
      p2DeckId: DECK_IDS.MEGA_VENUSAUR,
      seed: 1,
      format: FORMATS.REDUCED_GRASS,
    }),
    /Unsupported deck/,
  )
  await assert.rejects(
    () => adapter.run({
      mode: MODES.RULES_BASELINE,
      p1DeckId: DECK_IDS.FESTIVAL_LEAD,
      p2DeckId: DECK_IDS.MEGA_VENUSAUR,
      seed: 1,
      format: 'full-standard',
    }),
    /Unsupported format/,
  )
})

test('default viewer projection never leaks hidden information', async () => {
  const { replay, viewer } = await runMatch(7)
  const leaks = collectHiddenLeaks(viewer, replay, 0)
  assert.deepEqual(leaks, [])
  for (const step of viewer.steps) {
    const you = step.board.players[0]
    const opp = step.board.players[1]
    assert.equal(opp.hand, null)
    assert.equal(typeof opp.handCount, 'number')
    assert.ok(Array.isArray(you.hand))
    for (const player of step.board.players) {
      assert.equal(player.deck, undefined)
      assert.equal(player.discard, undefined)
      assert.equal(typeof player.deckCount, 'number')
      for (const slot of player.prizes.slots) {
        assert.deepEqual(slot, { faceDown: true })
      }
    }
  }
  for (const step of replay.steps) {
    const view = viewer.steps[step.index]
    const encoded = JSON.stringify(view)
    for (const prize of step.board.players.flatMap(player => player.prizes || [])) {
      if (prize?.instanceId) assert.equal(encoded.includes(prize.instanceId), false)
    }
    for (const card of [...(step.board.players[0].deck || []), ...(step.board.players[1].deck || [])]) {
      assert.equal(encoded.includes(`"${card.instanceId}"`), false)
    }
    for (const card of step.board.players[1].hand || []) {
      const visibleOnBoard = [view.board.players[1].active, ...(view.board.players[1].bench || [])]
        .some(slot => slot?.instanceId === card.instanceId)
      if (!visibleOnBoard) assert.equal(encoded.includes(`"${card.instanceId}"`), false)
    }
    if (step.actor !== 0) {
      for (const action of view.legalActions) {
        assert.equal(String(action.id).includes('p1-'), false)
      }
    }
  }
})

test('sample replay loads and stays hidden-info safe', () => {
  const replay = adapter.loadSampleReplay()
  assert.equal(replay.mode, 'sample-replay')
  assert.equal(replay.synthetic, true)
  const viewer = projectReplayForViewer(replay, 0)
  assert.equal(viewer.steps[0].board.players[1].hand, null)
  const leaks = collectHiddenLeaks(viewer, replay, 0)
  assert.deepEqual(leaks, [])
})

test('imported engine JSON is accepted and projected safely', async () => {
  const { replay } = await runMatch(3)
  const imported = adapter.loadReplayJson(JSON.stringify(replay))
  const viewer = adapter.projectForViewer(imported, 0)
  assert.equal(viewer.steps.length, replay.steps.length)
  assert.equal(viewer.steps[2].board.players[1].hand, null)
})

test('replay controls step, jump, and clamp accurately', async () => {
  const { replay } = await runMatch(7)
  let cursor = createReplayCursor(replay)
  assert.equal(cursor.index, 0)
  cursor = nextStep(cursor)
  assert.equal(cursor.index, 1)
  cursor = prevStep(cursor)
  assert.equal(cursor.index, 0)
  cursor = lastStep(cursor)
  assert.equal(cursor.index, replay.steps.length - 1)
  cursor = nextStep(cursor)
  assert.equal(cursor.index, replay.steps.length - 1)
  cursor = firstStep(cursor)
  assert.equal(cursor.index, 0)
  cursor = jumpToStep(cursor, 5)
  assert.equal(cursor.index, 5)
  cursor = jumpToStep(cursor, 9999)
  assert.equal(cursor.index, replay.steps.length - 1)
  cursor = jumpToStep(cursor, -4)
  assert.equal(cursor.index, 0)
})

test('AbortController cancellation stops cleanly without mutating completed state', async () => {
  const completed = await runMatch(7)
  const frozen = JSON.stringify(completed.replay)
  const controller = new AbortController()
  const pending = runRulesBaselineMatch({
    p1DeckId: DECK_IDS.FESTIVAL_LEAD,
    p2DeckId: DECK_IDS.MEGA_VENUSAUR,
    seed: 99,
    format: FORMATS.REDUCED_GRASS,
    signal: controller.signal,
    yieldEvery: 1,
  })
  controller.abort()
  await assert.rejects(pending, err => err.name === 'AbortError' || err.code === 'ABORTED')
  assert.equal(JSON.stringify(completed.replay), frozen)
})

test('adaptive v5 stays blocked and never fabricates inference', async () => {
  const status = getAdaptiveV5Status()
  assert.equal(status.available, false)
  assert.equal(status.blocked, true)
  assert.equal(status.checkpointSha256, ADAPTIVE_V5_CHECKPOINT_SHA256)
  assert.equal(status.engineProfile, ADAPTIVE_V5_ENGINE_PROFILE)
  assert.deepEqual(status.missing, [
    'private v5 checkpoint bundle',
    'verified inference/replay-parity export',
  ])
  await assert.rejects(
    () => adapter.run({ mode: MODES.ADAPTIVE_V5, seed: 7 }),
    /Private Bundle Required/,
  )
})

function omittedHandPlayer(id, handCount, extras = {}) {
  return {
    id,
    name: `Player ${id + 1}`,
    deckCount: extras.deckCount ?? 53,
    discardCount: extras.discardCount ?? 0,
    prizesRemaining: extras.prizesRemaining ?? 0,
    handCount,
    hand: null,
    active: extras.active ?? null,
    bench: extras.bench ?? [],
  }
}

function syntheticRecordedReplay(stepCount = 74) {
  const steps = Array.from({ length: stepCount }, (_, index) => ({
    index,
    turn: index === stepCount - 1 ? 12 : Math.min(12, Math.floor(index / 6)),
    phase: 'main',
    actor: index % 3 === 0 ? 0 : 1,
    action: { id: `choice-${index}`, type: 'synthetic', label: `Synthetic action ${index}` },
    legalActions: [{ id: `choice-${index}`, type: 'synthetic', label: `Synthetic action ${index}` }],
    events: [],
    board: {
      stadium: null,
      players: [
        omittedHandPlayer(0, index === 0 || index === stepCount - 1 ? 7 : 6, {
          prizesRemaining: index > 2 ? 6 : 0,
          active: index > 2 ? { name: 'Applin', stage: 0, hp: 40, maxHp: 40, damage: 0, energy: 0 } : null,
        }),
        omittedHandPlayer(1, index === stepCount - 1 ? 2 : 7, {
          prizesRemaining: index > 2 ? 6 : 0,
          active: index > 2 ? { name: 'Bulbasaur', stage: 1, hp: 70, maxHp: 70, damage: 0, energy: 1 } : null,
        }),
      ],
    },
  }))
  return {
    schema: REPLAY_SCHEMA,
    mode: 'adaptive-v5',
    synthetic: false,
    distributable: true,
    label: 'Synthetic recorded adaptive v5 fixture',
    seed: 'withheld',
    provenance: {
      recordedOnly: true,
      policyActions: 25,
      opponent: 'rules baseline',
      privacy: 'both hands, deck order, prize identities withheld',
    },
    matchup: { p1: 'festival-lead-reduced', p2: 'mega-venusaur-reduced' },
    players: [
      { id: 0, name: 'Player 1', deckId: 'festival-lead-reduced' },
      { id: 1, name: 'Player 2', deckId: 'mega-venusaur-reduced' },
    ],
    steps,
    result: { winner: 1, draw: false, reason: 'opponent no pokemon', steps: stepCount, turns: 12 },
  }
}

test('omitted hand:null preserves handCount for both players', () => {
  const replay = adapter.loadReplayJson(syntheticRecordedReplay())
  const viewer = adapter.projectForViewer(replay, 0)
  for (const step of viewer.steps) {
    for (const player of step.board.players) {
      assert.equal(player.hand, null)
      assert.equal(typeof player.handCount, 'number')
      assert.ok(player.handCount > 0)
    }
  }
  assert.equal(viewer.steps[0].board.players[0].handCount, 7)
  assert.equal(viewer.steps[0].board.players[1].handCount, 7)
  assert.equal(viewer.steps.at(-1).board.players[0].handCount, 7)
  assert.equal(viewer.steps.at(-1).board.players[1].handCount, 2)
  assert.equal(viewer.steps[0].board.players[0].deckCount, 53)
  assert.equal(viewer.steps[3].board.players[0].prizesRemaining, 6)
  assert.equal(viewer.steps[3].board.players[0].prizes.slots.length, 6)
})

test('numeric stage labels map 0/1/2 to Basic and evolution stages', () => {
  assert.equal(stageLabel(0), 'Basic')
  assert.equal(stageLabel('0'), 'Basic')
  assert.equal(stageLabel('basic'), 'Basic')
  assert.equal(stageLabel(1), 'Stage 1')
  assert.equal(stageLabel('stage1'), 'Stage 1')
  assert.equal(stageLabel(2), 'Stage 2')
  assert.equal(stageLabel('stage2'), 'Stage 2')
  const viewer = projectReplayForViewer(syntheticRecordedReplay(), 0)
  assert.equal(viewer.steps[3].board.players[0].active.stageLabel, 'Basic')
  assert.equal(viewer.steps[3].board.players[1].active.stageLabel, 'Stage 1')
})

test('recorded adaptive v5 labeling preserves provenance and stays recorded-only', () => {
  const replay = adapter.loadReplayJson(syntheticRecordedReplay())
  const viewer = adapter.projectForViewer(replay, 0)
  assert.equal(viewer.mode, 'adaptive-v5')
  assert.equal(viewer.synthetic, false)
  assert.equal(viewer.distributable, true)
  assert.equal(viewer.label, 'Synthetic recorded adaptive v5 fixture')
  assert.equal(viewer.provenance.recordedOnly, true)
  assert.equal(viewer.provenance.policyActions, 25)
  assert.equal(viewer.seed, 'withheld')
  assert.equal(isRecordedAdaptiveV5Match(viewer), true)
  const facts = recordedAdaptiveV5Facts(viewer).join(' | ')
  assert.match(facts, /25 model actions/)
  assert.match(facts, /seed: withheld/)
  assert.match(facts, /not live browser inference/)
})

test('74-step scrubber reaches the final recorded action', () => {
  const replay = adapter.loadReplayJson(syntheticRecordedReplay(74))
  assert.equal(replay.steps.length, 74)
  assert.deepEqual(replay.steps.map(step => step.index), Array.from({ length: 74 }, (_, i) => i))
  let cursor = createReplayCursor(replay)
  assert.equal(cursor.index, 0)
  cursor = lastStep(cursor)
  assert.equal(cursor.index, 73)
  cursor = jumpToStep(cursor, 73)
  assert.equal(cursor.index, 73)
  assert.equal(replay.steps[cursor.index].index, 73)
  assert.equal(replay.result.turns, 12)
  assert.equal(replay.result.winner, 1)
})
