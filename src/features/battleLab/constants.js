/** Battle Lab preview constants. Public, local-first, no private weights. */

export const REPLAY_SCHEMA = 'rarebox.battle-lab.replay.v1'

export const ADAPTIVE_V5_CHECKPOINT_SHA256 =
  '0b1a106f1fc5974b13f2a1a9235d4f4b872d028795dc915a98f158726b2dc610'

export const ADAPTIVE_V5_ENGINE_PROFILE = 'real-grass-v2-snapshot-v1'
export const ADAPTIVE_V5_ADAPTER = 'reduced-grass-core-v2+snapshot-copy-v1'
export const ADAPTIVE_V5_RESEARCH_NOTE =
  'Research checkpoint adaptive v5 scored 115/192 on reduced fixtures — not full Standard.'

export const MODES = Object.freeze({
  ADAPTIVE_V5: 'adaptive-v5',
  RULES_BASELINE: 'rules-baseline',
  SAMPLE_REPLAY: 'sample-replay',
})

export const MODE_META = Object.freeze({
  [MODES.ADAPTIVE_V5]: {
    id: MODES.ADAPTIVE_V5,
    label: 'adaptive v5',
    badge: 'Unavailable / Blocked (Private Bundle Required)',
    tone: 'blocked',
  },
  [MODES.RULES_BASELINE]: {
    id: MODES.RULES_BASELINE,
    label: 'rules baseline',
    badge: 'Local deterministic preview',
    tone: 'local',
  },
  [MODES.SAMPLE_REPLAY]: {
    id: MODES.SAMPLE_REPLAY,
    label: 'sample replay',
    badge: 'Synthetic / distributable demo',
    tone: 'sample',
  },
})

export const FORMATS = Object.freeze({
  REDUCED_GRASS: 'reduced-grass',
  FULL_STANDARD: 'full-standard',
})

export const DECK_IDS = Object.freeze({
  FESTIVAL_LEAD: 'festival-lead-reduced',
  MEGA_VENUSAUR: 'mega-venusaur-reduced',
})

export const MAX_IMPORT_BYTES = 2_000_000
export const MAX_REPLAY_STEPS = 5_000
export const MAX_TURNS = 40
export const PRIZE_COUNT = 3
export const OPENING_HAND = 7
export const BENCH_SIZE = 5
export const DEFAULT_SEED = 7
export const SAMPLE_REPLAY_SEED = 7
