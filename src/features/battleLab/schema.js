import { MAX_IMPORT_BYTES, MAX_REPLAY_STEPS, REPLAY_SCHEMA } from './constants.js'
import { BattleLabError } from './errors.js'

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function parseReplayJson(input) {
  if (typeof input === 'string') {
    if (input.length > MAX_IMPORT_BYTES) {
      throw new BattleLabError('Replay JSON is too large to import.', 'IMPORT_TOO_LARGE')
    }
    try {
      return JSON.parse(input)
    } catch {
      throw new BattleLabError('Replay file is not valid JSON.', 'INVALID_JSON')
    }
  }
  if (!isObject(input)) {
    throw new BattleLabError('Replay payload must be a JSON object.', 'INVALID_REPLAY')
  }
  return input
}

export function validateReplay(payload) {
  const replay = parseReplayJson(payload)
  if (replay.schema !== REPLAY_SCHEMA) {
    throw new BattleLabError(
      `Unsupported replay schema "${replay.schema || 'missing'}". Expected ${REPLAY_SCHEMA}.`,
      'UNSUPPORTED_SCHEMA',
    )
  }
  if (!Array.isArray(replay.steps) || replay.steps.length === 0) {
    throw new BattleLabError('Replay must include a non-empty steps array.', 'INVALID_REPLAY')
  }
  if (replay.steps.length > MAX_REPLAY_STEPS) {
    throw new BattleLabError('Replay has too many steps for this preview.', 'INVALID_REPLAY')
  }
  replay.steps.forEach((step, index) => {
    if (!isObject(step)) {
      throw new BattleLabError(`Replay step ${index} is not an object.`, 'INVALID_REPLAY')
    }
    if (!isObject(step.board) || !Array.isArray(step.board.players) || step.board.players.length !== 2) {
      throw new BattleLabError(`Replay step ${index} is missing a two-player board.`, 'INVALID_REPLAY')
    }
    if (!Array.isArray(step.legalActions)) {
      throw new BattleLabError(`Replay step ${index} is missing legalActions.`, 'INVALID_REPLAY')
    }
    if (!step.action || typeof step.action.id !== 'string') {
      throw new BattleLabError(`Replay step ${index} is missing an action id.`, 'INVALID_REPLAY')
    }
  })
  return replay
}

export function serializeReplay(replay) {
  return JSON.stringify(replay)
}
