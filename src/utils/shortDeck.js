import { base64ToBytes } from './qrTransfer.js'
import { MAX_TOKEN } from './deckShare.js'

const api = '/api/deck-links'
const codePattern = /^[\w-]{12}$/
const request = () => ({
  credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  signal: AbortSignal.timeout(8000),
})

export async function localLinksAvailable() {
  // No probes or uploads on public builds until a durable binding is approved.
  if (location.hostname !== '127.0.0.1' || !navigator.onLine) return false
  try {
    const res = await fetch(api, request())
    return res.ok && (await res.json()).enabled === true
  } catch { return false }
}

export async function createShortLink(direct) {
  const token = new URL(direct).searchParams.get('d')
  const body = base64ToBytes(token.replaceAll('-', '+').replaceAll('_', '/'))
  const res = await fetch(api, { ...request(), method: 'POST', body,
    headers: { 'Content-Type': 'application/octet-stream' } })
  if (!res.ok) throw new Error('Short link unavailable')
  const { code } = await res.json()
  if (typeof code !== 'string' || !codePattern.test(code)) throw new Error('Invalid deck code')
  return location.origin + '/d/' + code
}

export class ShortLinkUnavailable extends Error {}

export async function shortToken(code) {
  if (typeof code !== 'string' || !codePattern.test(code)) throw new Error('Invalid link')
  const marker = document.querySelector('meta[name="rarebox-deck"]')
  marker?.remove()
  // Keep only the most recent snapshot for an offline reload in the same tab.
  // Never turn an explicit server error into a different cached result.
  const key = 'rarebox_short_deck'
  let token = marker?.dataset.code === code ? marker.content : null
  if (marker?.dataset.error) {
    if (marker.dataset.error === '400') throw new Error('Invalid link')
    throw new ShortLinkUnavailable(marker.dataset.error)
  }
  if (!token) {
    try {
      const last = JSON.parse(sessionStorage.getItem(key))
      if (last?.code === code) token = last.token
    } catch { /* optional session storage */ }
  }
  if (!token) {
    // Internal navigation, retry, or a service worker serving the bare shell.
    try {
      const res = await fetch(api + '?lookup=' + code, request())
      if (!res.ok) throw new ShortLinkUnavailable(String(res.status))
      token = (await res.json()).token
    } catch (err) {
      throw err instanceof ShortLinkUnavailable ? err : new ShortLinkUnavailable()
    }
  }
  if (typeof token !== 'string' || token.length > MAX_TOKEN || !/^[\w-]+$/.test(token)) throw new Error('Invalid link')
  try { sessionStorage.setItem(key, JSON.stringify({ code, token })) } catch { /* optional */ }
  return token
}
