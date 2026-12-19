import {
  ADAPTIVE_V5_ADAPTER,
  ADAPTIVE_V5_CHECKPOINT_SHA256,
  ADAPTIVE_V5_ENGINE_PROFILE,
  ADAPTIVE_V5_RESEARCH_NOTE,
  DEFAULT_SEED,
  FORMATS,
  MODE_META,
  MODES,
} from './constants.js'
import { validateCardIds } from './cards.js'
import { listDecks, resolveDeck, validateFormat } from './decks.js'
import { runRulesBaselineMatch, verifyReplayLegality } from './engine.js'
import { AbortRunError, BattleLabError, throwIfAborted } from './errors.js'
import { collectHiddenLeaks, projectReplayForViewer } from './hiddenInfo.js'
import { normalizeSeed } from './prng.js'
import { validateReplay } from './schema.js'
import sampleReplay from './sample-replay.json' with { type: 'json' }

export function getAdaptiveV5Status() {
  return {
    available: false,
    blocked: true,
    mode: MODES.ADAPTIVE_V5,
    label: 'adaptive v5',
    badge: MODE_META[MODES.ADAPTIVE_V5].badge,
    checkpointSha256: ADAPTIVE_V5_CHECKPOINT_SHA256,
    engineProfile: ADAPTIVE_V5_ENGINE_PROFILE,
    adapter: ADAPTIVE_V5_ADAPTER,
    researchNote: ADAPTIVE_V5_RESEARCH_NOTE,
    missing: [
      'private v5 checkpoint bundle',
      'verified inference/replay-parity export',
    ],
    message:
      'adaptive v5 is Unavailable / Blocked (Private Bundle Required). This public preview does not bundle private weights, private engine code, or a browser ONNX export, and it never claims v5 inference runs locally.',
  }
}

function blockedV5Result() {
  const status = getAdaptiveV5Status()
  const error = new BattleLabError(status.message, 'ADAPTIVE_V5_BLOCKED')
  error.status = status
  throw error
}

export function createBattleLabAdapter() {
  return {
    listModes() {
      return Object.values(MODE_META)
    },
    listDecks,
    getAdaptiveV5Status,
    validateCardIds,
    validateFormat,
    validateSetup(request = {}) {
      const mode = request.mode || MODES.SAMPLE_REPLAY
      if (!MODE_META[mode]) {
        return { ok: false, error: `Unknown Battle Lab mode "${mode}".` }
      }
      if (mode === MODES.ADAPTIVE_V5) {
        return { ok: false, error: getAdaptiveV5Status().message, status: getAdaptiveV5Status() }
      }
      if (mode === MODES.SAMPLE_REPLAY) return { ok: true, mode }
      const formatCheck = validateFormat(request.format || FORMATS.REDUCED_GRASS)
      if (!formatCheck.ok) return formatCheck
      try {
        resolveDeck(request.p1DeckId, formatCheck.format)
        resolveDeck(request.p2DeckId, formatCheck.format)
        normalizeSeed(request.seed ?? DEFAULT_SEED)
      } catch (err) {
        return { ok: false, error: err.message }
      }
      if (request.cardIds) {
        const cards = validateCardIds(request.cardIds)
        if (!cards.ok) return cards
      }
      return { ok: true, mode }
    },
    loadReplayJson(payload) {
      return validateReplay(payload)
    },
    loadSampleReplay() {
      return validateReplay(sampleReplay)
    },
    projectForViewer(replay, perspective = 0) {
      return projectReplayForViewer(replay, perspective)
    },
    inspectHiddenLeaks(replay, perspective = 0) {
      return collectHiddenLeaks(projectReplayForViewer(replay, perspective), replay, perspective)
    },
    verifyReplayLegality,
    async run(request = {}, { signal } = {}) {
      throwIfAborted(signal)
      const mode = request.mode || MODES.SAMPLE_REPLAY
      if (mode === MODES.ADAPTIVE_V5) blockedV5Result()
      if (mode === MODES.SAMPLE_REPLAY) {
        const replay = this.loadSampleReplay()
        return { replay, viewer: projectReplayForViewer(replay, 0), mode }
      }
      if (mode !== MODES.RULES_BASELINE) {
        throw new BattleLabError(`Unknown Battle Lab mode "${mode}".`, 'UNKNOWN_MODE')
      }
      const setup = this.validateSetup({ ...request, mode })
      if (!setup.ok) throw new BattleLabError(setup.error, 'INVALID_SETUP')
      const seed = normalizeSeed(request.seed ?? DEFAULT_SEED)
      const replay = await runRulesBaselineMatch({
        p1DeckId: request.p1DeckId,
        p2DeckId: request.p2DeckId,
        seed,
        format: request.format || FORMATS.REDUCED_GRASS,
        signal,
      })
      const legality = verifyReplayLegality(replay)
      if (!legality.ok) {
        throw new BattleLabError('Rules baseline emitted an illegal action and failed closed.', 'ILLEGAL_REPLAY')
      }
      return { replay, viewer: projectReplayForViewer(replay, 0), mode }
    },
  }
}

export { AbortRunError, MODES, MODE_META }
