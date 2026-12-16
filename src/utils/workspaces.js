// Workspace preference is device-local navigation, not a user profile or
// a data partition. A pending entry lets a pristine browser reload before
// choosing without treating the auto-created empty shelf as prior use.
export const WORKSPACE_KEY = 'rarebox_workspace'
export const workspaceContext = Symbol('rarebox-workspace')

const priorUseKeys = [
  'rarebox_tcg_prefs',
  'rarebox_card_db_ready',
  'rarebox_booths',
  'rarebox_saved_shops',
  'rarebox_wantlist',
  'rarebox_decks',
]

export function workspacePreference() {
  try {
    const value = localStorage.getItem(WORKSPACE_KEY)
    return ['collector', 'vendor', 'pending'].includes(value) ? value : null
  } catch { return null }
}

export function saveWorkspacePreference(value) {
  if (!['collector', 'vendor', 'pending'].includes(value)) return
  try { localStorage.setItem(WORKSPACE_KEY, value) } catch { /* session-only */ }
}

export function hasPriorWorkspaceUse() {
  try { return priorUseKeys.some(key => localStorage.getItem(key) !== null) }
  catch { return false }
}

export function isPlainWorkspaceEntry(route) {
  return route.path === '/' && !route.hash && Object.keys(route.query || {}).length === 0
}

export function shouldOfferWorkspace({ preference, restored, priorUse }) {
  return preference === 'pending' || (!preference && !restored && !priorUse)
}

export const workspaceHome = role => role === 'vendor' ? '/booth' : '/'
