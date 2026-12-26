/**
 * Booth — IRL selling shelves you can share with a link or QR.
 *
 * A booth is a shelf with asking prices: pick items, price them, share.
 * Because Rarebox has no server, the booth itself travels INSIDE the
 * share artifact: the URL fragment (#b=...) carries the gzipped booth,
 * so opening the link rebuilds it entirely on the buyer's device —
 * nothing is uploaded, hosted, or tracked. Fragments are never sent to
 * the server by browsers, so even the static host never sees the data.
 *
 * Share size guidance (measured with realistic unique cards): items
 * encode to ~25-60 bytes each after gzip. A single QR holds ~2.3KB
 * (≈ 40 items); past that the share modal switches to the animated
 * RBX2 QR (see qrTransfer.js) and the link keeps working for
 * socials/chat. MAX_BOOTH_ITEMS keeps every share path comfortable:
 * 250 items ≈ 9 RBX2 frames (3.6s/cycle) and a ~7k-char URL, well
 * inside TinyURL's and da.gd's limits.
 *
 * Directories (#d=...) default to embedded booth URLs for offline import.
 * Organizers can separately opt into compact directories backed by da.gd.
 */
import { gzip, gunzip } from './qrTransfer.js'
import { loadWantlist } from './wantlist.js'

const BOOTHS_KEY = 'rarebox_booths'
const SAVED_SHOPS_KEY = 'rarebox_saved_shops'
export const SHARE_VERSION = 1
export const DIR_VERSION = 1
export const MAX_DIRECTORY_ENTRIES = 200

/** Hard cap on listings per booth. Since live/big QRs ride da.gd short
 *  links (measured: 32KB URLs accepted, 64KB rejected), the envelope is
 *  ~24KB of share bytes — 600 items clears that even at worst-case item
 *  entropy. The animated offline fallback still works past 250, just
 *  slower (~35 frames). */
export const MAX_BOOTH_ITEMS = 600
export const MAX_BINDERS = 24
export const MAX_SHARE_WANTS = 80

// ── Local storage ──────────────────────────────────────────────────────

export function loadBooths() {
  try { return JSON.parse(localStorage.getItem(BOOTHS_KEY)) || [] } catch { return [] }
}

export function saveBooths(booths) {
  try { localStorage.setItem(BOOTHS_KEY, JSON.stringify(booths)) } catch { /* quota */ }
}

export function loadSavedShops() {
  try { return JSON.parse(localStorage.getItem(SAVED_SHOPS_KEY)) || [] } catch { return [] }
}

export function saveSavedShops(shops) {
  try { localStorage.setItem(SAVED_SHOPS_KEY, JSON.stringify(shops)) } catch { /* quota */ }
}

// ── Share encoding ─────────────────────────────────────────────────────
// Compact tuple format keeps URLs short: each item becomes
// [type, game, id, name, setName, number, qty, price, img]
//
// Booth meta fields are additive on v1: older clients simply don't read
// `table`/`loc`/`locName`, and older payloads leave them undefined —
// both directions keep working, so no version bump.

function packBooth(booth) {
  const packed = {
    v: SHARE_VERSION,
    // Snapshot stamp (epoch seconds, additive on v1): shares are frozen the
    // moment they're encoded, so the buyer side can say HOW frozen — a QR
    // printed Friday reads as days old by Sunday, while the table-mode
    // kiosk QR re-encodes on every change and always reads fresh.
    ts: Math.floor(Date.now() / 1000),
    n: booth.name || 'Card booth',
    venue: booth.venue || '',
    date: booth.date || '',
    note: booth.note || '',
    items: (booth.items || []).map(it => [
      it.type || 'card',
      it.game || '',
      it.cardId || '',
      it.name || '',
      it.setName || '',
      it.number || '',
      it.qty ?? 1,
      it.price ?? 0,
      it.img || '',
      // v1 extension: public printing identity only. Never pack a private
      // certificate, source lot, price paid, notes or local shelf reference.
      it.gradingCompany || '', String(it.grade || ''), it._lang || '',
      it.priceVariant || '', String(it.tcgplayerId || ''), String(it.pcProductId || ''),
    ]),
  }
  if (booth.table) packed.table = booth.table
  // Branding (additive): a few bytes of identity — accent color + monogram
  // always work offline; a hosted logo URL is optional on top.
  if (booth.brand?.color) packed.ac = booth.brand.color
  if (booth.brand?.mark) packed.mk = String(booth.brand.mark).slice(0, 12)
  if (booth.brand?.logo) packed.lg = booth.brand.logo
  if (booth.binders?.length) {
    // additive: [[name, icon, game, set, type, pmin|-1, pmax|-1], ...]
    packed.bnd = booth.binders.slice(0, MAX_BINDERS).map(b => [
      b.name || '', b.icon || '', b.rule?.game || '', b.rule?.set || '',
      b.rule?.type || '', b.rule?.pmin ?? -1, b.rule?.pmax ?? -1,
    ])
  }
  if (booth.loc?.length === 2) {
    // 5 decimals ≈ 1m precision — plenty for "find the venue"
    packed.loc = [+booth.loc[0].toFixed(5), +booth.loc[1].toFixed(5)]
    if (booth.locName) packed.locName = booth.locName
  }
  // Wantlist (additive, 6.6): shares carry the OWNER's wants so a scanned
  // shop can light up demand flags on the scanner's own table ("the vendor
  // at table 12 wants this"). Own booths (they have a local id) attach the
  // live wantlist at encode time; re-shared scanned booths keep the wl they
  // arrived with — never the re-sharer's. ~20 bytes/entry gzipped, capped.
  const wl = Array.isArray(booth.wl) ? booth.wl : (booth.id ? loadWantlist() : null)
  if (wl?.length) {
    packed.wl = wl.slice(0, MAX_SHARE_WANTS).map(w => [
      w.game || '', w.cardId || '', w.name || '', w.setName || '', w.number || '', w.type || '',
    ])
  }
  return packed
}

// Shared payloads are attacker-controllable (anyone can craft a #b= link),
// so decode clamps everything: counts, string lengths, numeric ranges.
// gzip amplifies — a few-KB fragment can inflate to millions of items —
// hence the hard caps BEFORE the data reaches Vue's reactivity.
function str(v, max = 200) {
  return typeof v === 'string' ? v.slice(0, max) : ''
}
function num(v, max = 1e9) {
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0
}
function imgUrl(v) {
  const s = str(v, 500)
  return /^https:\/\//.test(s) ? s : ''
}
function hexColor(v) {
  const s = str(v, 7).toLowerCase()
  return /^#[0-9a-f]{6}$/.test(s) ? s : ''
}

function unpackBooth(packed) {
  if (!packed || packed.v !== SHARE_VERSION || !Array.isArray(packed.items)) {
    throw new Error('Not a Rarebox booth')
  }
  return {
    ts: num(packed.ts, 4102444800) || 0, // epoch seconds, 0 = pre-ts share
    name: str(packed.n, 80),
    venue: str(packed.venue, 120),
    date: str(packed.date, 40),
    note: str(packed.note, 500),
    table: str(packed.table, 40),
    brand: {
      color: hexColor(packed.ac),
      mark: str(packed.mk, 12),
      logo: imgUrl(packed.lg),
    },
    loc: Array.isArray(packed.loc) && packed.loc.length === 2 ? [num(packed.loc[0] + 90, 180) - 90, num(packed.loc[1] + 180, 360) - 180] : null,
    locName: str(packed.locName, 120),
    binders: Array.isArray(packed.bnd) ? packed.bnd.slice(0, MAX_BINDERS).map((b, idx) => {
      const [name, icon, game, set, type, pmin, pmax] = Array.isArray(b) ? b : []
      const rule = {}
      if (str(game, 20)) rule.game = str(game, 20)
      if (str(set, 120)) rule.set = str(set, 120)
      if (str(type, 20)) rule.type = str(type, 20)
      if (Number(pmin) >= 0) rule.pmin = num(pmin)
      if (Number(pmax) >= 0) rule.pmax = num(pmax)
      return { id: 'bn-' + idx, name: str(name, 40), icon: str(icon, 4), rule }
    }).filter(b => b.name && Object.keys(b.rule).length) : [],
    // Wants ride the same hostile-input rules as items: count + length clamps
    wl: Array.isArray(packed.wl) ? packed.wl.slice(0, MAX_SHARE_WANTS).map((w, idx) => {
      const [game, cardId, name, setName, number, type] = Array.isArray(w) ? w : []
      return {
        id: 'wl-' + idx,
        type: str(type, 20),
        game: str(game, 20),
        cardId: str(cardId, 80),
        name: str(name, 120),
        setName: str(setName, 120),
        number: str(number, 20),
      }
    }).filter(w => w.cardId || w.name) : [],
    items: packed.items.slice(0, MAX_BOOTH_ITEMS).map((it) => {
      const [type, game, cardId, name, setName, number, qty, price, img, grader, grade, lang, variant, pid, pcId] = Array.isArray(it) ? it : []
      return {
        type: str(type, 20),
        game: str(game, 20),
        cardId: str(cardId, 80),
        name: str(name, 120),
        setName: str(setName, 120),
        number: str(number, 20),
        qty: num(qty, 9999),
        price: num(price),
        img: imgUrl(img),
        ...(type === 'graded' && grader && grade
          ? { gradingCompany: str(grader, 24), grade: str(grade, 8) } : {}),
        ...(str(lang, 8) && { _lang: str(lang, 8) }),
        ...(str(variant, 48) && { priceVariant: str(variant, 48) }),
        ...(type === 'sealed' && /^\d{1,20}$/.test(str(pid, 24)) && { tcgplayerId: pid }),
        ...(type === 'graded' && /^\d{1,20}$/.test(str(pcId, 24)) && { pcProductId: pcId }),
      }
    }),
  }
}

function bytesToBase64Url(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToBytes(b64u) {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** booth → raw share bytes (for QR frames) */
export async function encodeBoothBytes(booth) {
  return gzip(JSON.stringify(packBooth(booth)))
}

/** Build a self-contained link from the same bytes used in the QR frames. */
export function boothShareUrl(bytes, kind = 'b', origin = window.location.origin) {
  if (bytes.length > MAX_SHARE_BYTES) throw new Error('Share payload too large')
  return `${origin}/booth#${kind}=${bytesToBase64Url(bytes)}`
}

export async function boothToUrl(booth, origin = window.location.origin) {
  return boothShareUrl(await encodeBoothBytes(booth), 'b', origin)
}

// Decompression amplification guard: a legit 250-item booth gzips to
// ~15KB; anything past 64KB compressed is not a booth someone made.
const MAX_SHARE_BYTES = 64 * 1024

/** share bytes → booth (QR scan path) */
export async function decodeBoothBytes(bytes) {
  if (bytes.length > MAX_SHARE_BYTES) throw new Error('Share payload too large')
  return unpackBooth(JSON.parse(await gunzip(bytes)))
}

/** URL fragment (or full URL) → booth, or null if it isn't a booth share */
export async function boothFromLocation(hashOrUrl) {
  const m = String(hashOrUrl).match(/[#&]b=([A-Za-z0-9_-]+)/)
  if (!m) return null
  return decodeBoothBytes(base64UrlToBytes(m[1]))
}

// ── Binders — rules-based lenses over the listings ─────────────────────
// Same philosophy as master sets: pure view-layer grouping, items are
// never mutated or assigned. A binder is a saved filter; counts and
// contents stay live as the table churns. Lenses may overlap.

function normGame(g) { return g && g !== 'pokemon' ? g : 'pokemon' }

export function binderMatch(rule, it) {
  if (!rule) return false
  if (rule.type && (it.type || 'card') !== rule.type) return false
  if (rule.game && normGame(it.game) !== rule.game) return false
  if (rule.set && (it.setName || '') !== rule.set) return false
  if (rule.pmin != null && !((it.price || 0) >= rule.pmin)) return false
  if (rule.pmax != null && !((it.price || 0) > 0 && it.price <= rule.pmax)) return false
  return true
}

export function binderItems(booth, binder) {
  return (booth?.items || []).filter(it => binderMatch(binder?.rule, it))
}

const GAME_LABELS = { pokemon: 'Pokémon', mtg: 'Magic', yugioh: 'Yu-Gi-Oh!', lorcana: 'Lorcana', 'one-piece': 'One Piece', riftbound: 'Riftbound' }

/** Auto-suggest binders from what's actually listed: graded slabs, sealed,
 *  per-TCG when multi-game, the dominant sets, and price bands. */
export function suggestBinders(booth) {
  const items = booth?.items || []
  const out = []
  const push = (name, icon, rule) => out.push({ id: 'bn-' + Math.random().toString(36).slice(2, 8), name, icon, rule })

  if (items.filter(i => i.type === 'graded').length >= 3) push('Graded slabs', '🏆', { type: 'graded' })
  if (items.filter(i => i.type === 'sealed').length >= 3) push('Sealed', '📦', { type: 'sealed' })

  const games = new Map()
  for (const it of items) games.set(normGame(it.game), (games.get(normGame(it.game)) || 0) + 1)
  if (games.size >= 2) {
    for (const [g, n] of [...games.entries()].sort((a, b) => b[1] - a[1])) {
      if (n >= 6) push(GAME_LABELS[g] || g, '🃏', { game: g })
    }
  }

  const sets = new Map()
  for (const it of items) if ((it.type || 'card') === 'card' && it.setName) sets.set(it.setName, (sets.get(it.setName) || 0) + 1)
  for (const [set, n] of [...sets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
    if (n >= 8) push(set, '📚', { set, type: 'card' })
  }

  if (items.filter(i => i.price > 0 && i.price <= 5).length >= 10) push('Bargain bin — under $5', '🪙', { pmax: 5 })
  if (items.filter(i => i.price >= 50).length >= 4) push('Heavy hitters — $50+', '💎', { pmin: 50 })

  return out.slice(0, 12)
}

export function boothTotal(booth) {
  return (booth.items || []).reduce((s, it) => s + (it.qty || 1) * (it.price || 0), 0)
}

export function generateBoothId() {
  return 'booth-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}

/** Booth dates are ISO (yyyy-mm-dd) from the date picker; older booths
 *  carried free text ("Sat June 14") — render those untouched. */
export function fmtBoothDate(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return d || ''
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

// ── Location ───────────────────────────────────────────────────────────

/** Best "open in maps" URL for a booth location. Apple/Android map apps
 *  register the geo: scheme; desktop browsers get Google Maps (works
 *  everywhere, needs no key). */
export function directionsUrl(loc, label = '') {
  const [lat, lon] = loc
  const isMobile = /iPhone|iPad|Android/i.test(navigator.userAgent)
  if (isMobile) return `geo:${lat},${lon}?q=${lat},${lon}${label ? `(${encodeURIComponent(label)})` : ''}`
  return `https://www.google.com/maps?q=${lat},${lon}`
}

// ── Directory shares (#d=...) ──────────────────────────────────────────
// A directory is a list of pointers to booths, not the booths themselves:
// entries [[name, venue, itemCount, total, ref], ...] where ref is either
// a da.gd short code ("dgd:XyZ12") or a full self-contained booth URL
// (offline fallback — bigger, but needs no resolver).

function packDirectory(title, entries) {
  return {
    dv: DIR_VERSION,
    t: title || 'Booth directory',
    e: entries.map(en => [en.name || '', en.venue || '', en.count || 0, +(en.total || 0).toFixed(2), en.ref]),
  }
}

function unpackDirectory(packed) {
  if (!packed || packed.dv !== DIR_VERSION || !Array.isArray(packed.e)) {
    throw new Error('Not a Rarebox booth directory')
  }
  return {
    title: str(packed.t, 120),
    entries: packed.e.slice(0, MAX_DIRECTORY_ENTRIES).map((en) => {
      const [name, venue, count, total, ref] = Array.isArray(en) ? en : []
      // Self-contained entries carry a full #b= booth URL, which can run to
      // many KB — a 200-char clamp broke every offline directory at decode
      // time. Short-code refs stay tightly clamped.
      const refLimit = /^https?:\/\/[^\s]*#b=/.test(String(ref || '')) ? 65536 : 200
      return { name: str(name, 80), venue: str(venue, 120), count: num(count, 9999), total: num(total), ref: str(ref, refLimit) }
    }),
  }
}

export async function encodeDirectoryBytes(title, entries) {
  return gzip(JSON.stringify(packDirectory(title, entries)))
}

export async function directoryToUrl(title, entries, origin = window.location.origin) {
  return boothShareUrl(await encodeDirectoryBytes(title, entries), 'd', origin)
}

export async function decodeDirectoryBytes(bytes) {
  if (bytes.length > MAX_SHARE_BYTES) throw new Error('Share payload too large')
  return unpackDirectory(JSON.parse(await gunzip(bytes)))
}

/** URL fragment (or full URL) → directory, or null */
export async function directoryFromLocation(hashOrUrl) {
  const m = String(hashOrUrl).match(/[#&]d=([A-Za-z0-9_-]+)/)
  if (!m) return null
  return decodeDirectoryBytes(base64UrlToBytes(m[1]))
}

/** Shorten a URL with da.gd. Unlike TinyURL, da.gd also lets the browser
 *  RESOLVE codes (CORS * on /coshorten), which is what makes compact
 *  directories possible. Returns the short code (not the full URL). */
export async function dagdShorten(url, signal) {
  // half-dead venue Wi-Fi hangs fetches for minutes — fail fast instead
  const timeout = AbortSignal.timeout(8000)
  const resp = await fetch('https://da.gd/shorten?url=' + encodeURIComponent(url), {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout, referrerPolicy: 'no-referrer',
  })
  const text = (await resp.text()).trim()
  if (!resp.ok || !text.startsWith('https://da.gd/')) throw new Error('shorten failed')
  return text.slice('https://da.gd/'.length)
}

/** da.gd short code → destination URL (CORS-open, fragment preserved). */
export async function dagdResolve(code) {
  const resp = await fetch('https://da.gd/coshorten/' + encodeURIComponent(code), { signal: AbortSignal.timeout(8000) })
  const text = (await resp.text()).trim()
  if (!resp.ok || !/^https?:\/\//.test(text)) throw new Error('resolve failed')
  return text
}

/** Directory entry ref → booth. Handles both da.gd codes and inline URLs. */
export async function boothFromDirectoryRef(ref) {
  const url = ref.startsWith('dgd:') ? await dagdResolve(ref.slice(4)) : ref
  const booth = await boothFromLocation(url)
  if (!booth) throw new Error('not a booth link')
  return booth
}
