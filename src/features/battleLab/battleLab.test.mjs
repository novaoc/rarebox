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
import { collectHiddenLeaks, projectReplayForViewer } from './hiddenInfo.js'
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
