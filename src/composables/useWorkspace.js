import { computed, readonly, ref } from 'vue'

// A device preference only. Do not switch, clone or migrate the active shelf.
const KEY = 'rarebox_workspace_v1'
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export function calendarDate(at, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(at)
  return ['year', 'month', 'day'].map(type => parts.find(p => p.type === type).value).join('-')
}

function validDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day
}

export function readPreferences(raw) {
  const empty = { role: null, event: null }
  try {
    if (!raw || raw.length > 512) return empty
    const { role, event } = JSON.parse(raw)
    if (role !== 'collector' && role !== 'vendor') return empty
    empty.role = role
    if (validDay(event?.date) && typeof event.zone === 'string' && event.zone.length <= 80) {
      calendarDate(Date.now(), event.zone) // Intl rejects unknown zones
      empty.event = { date: event.date, zone: event.zone }
    }
  } catch { /* Unavailable storage or invalid preferences: never block a route. */ }
  return empty
}

function load() {
  try { return readPreferences(localStorage.getItem(KEY)) } catch { return readPreferences(null) }
}

const preferences = ref(load())
const temporary = ref(false)
const role = computed(() => preferences.value.role || 'collector')
const chosen = computed(() => !!preferences.value.role)
const event = computed(() => preferences.value.event)
const now = ref(Date.now())
const updateClock = () => { now.value = Date.now() }
const today = computed(() => calendarDate(now.value, zone()))
const showToday = computed(() => role.value === 'collector' && !!event.value &&
  calendarDate(now.value, event.value.zone) === event.value.date)

function save(next) {
  preferences.value = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
    temporary.value = false
  } catch { temporary.value = true }
}

function choose(nextRole) {
  if (nextRole !== 'collector' && nextRole !== 'vendor') return
  save({ ...preferences.value, role: nextRole })
}

function schedule(date) {
  updateClock()
  if (!validDay(date) || date < today.value) return false
  save({ role: 'collector', event: { date, zone: zone() } })
  return true
}
function cancel() { save({ ...preferences.value, event: null }) }

export function useWorkspace() {
  return { role, chosen, event, today, showToday, temporary: readonly(temporary), choose, schedule, cancel, updateClock }
}
