/**
 * Follow the device unless the user picks light or dark.
 *
 * The choice persists in localStorage and is applied as
 * document.documentElement.dataset.theme before paint (index.html bootstrap)
 * so there is no flash. Everything else follows from the token remap in
 * main.css under :root[data-theme="dark"].
 */

const KEY = 'rarebox_theme'
const META_COLORS = { light: '#f2f6f5', dark: '#101a1b' }
const MEDIA_QUERY = '(prefers-color-scheme: dark)'

function normalize(pref) {
  return pref === 'light' || pref === 'dark' ? pref : 'system'
}

function readPreference() {
  try { return normalize(localStorage.getItem(KEY)) } catch { return 'system' }
}

function getDeviceScheme() {
  try { return window.matchMedia?.(MEDIA_QUERY) ?? null } catch { return null }
}

let preference = readPreference()
const deviceScheme = getDeviceScheme()

export function getThemePref() {
  return preference
}

export function resolvedTheme(pref = getThemePref()) {
  const choice = normalize(pref)
  if (choice !== 'system') return choice
  return deviceScheme?.matches ? 'dark' : 'light'
}

export function applyTheme(pref = getThemePref()) {
  const t = resolvedTheme(pref)
  document.documentElement.dataset.theme = t
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', META_COLORS[t])
  window.dispatchEvent(new CustomEvent('rarebox-theme', { detail: t }))
  return t
}

export function setThemePref(pref) {
  preference = normalize(pref)
  try { localStorage.setItem(KEY, preference) } catch { /* current tab still honors the choice */ }
  return applyTheme()
}

export function isDark() {
  return document.documentElement.dataset.theme === 'dark'
}

export function isLight() {
  return document.documentElement.dataset.theme === 'light'
}

function followDevice() {
  if (preference === 'system') applyTheme()
}

// Older Safari exposes only MediaQueryList.addListener.
if (deviceScheme?.addEventListener) deviceScheme.addEventListener('change', followDevice)
else deviceScheme?.addListener?.(followDevice)

window.addEventListener('storage', event => {
  if (event.key !== KEY) return
  preference = normalize(event.newValue)
  applyTheme()
})
