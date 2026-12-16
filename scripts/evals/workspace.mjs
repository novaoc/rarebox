import assert from 'node:assert/strict'
import { calendarDate, readPreferences, useWorkspace } from '../../src/composables/useWorkspace.js'

const date = Date.parse('2026-12-16T05:30:00Z')
assert.equal(calendarDate(date, 'America/Merida'), '2026-12-15')
assert.equal(calendarDate(date, 'Asia/Tokyo'), '2026-12-16')
assert.equal(calendarDate(Date.parse('2026-03-08T07:30:00Z'), 'America/New_York'), '2026-03-08')
for (const value of ['not-json', null, 'x'.repeat(514), '{"role":"admin"}']) {
  assert.deepEqual(readPreferences(value), { role: null, event: null })
}
for (const event of [{ date: '2026-02-29', zone: 'UTC' }, { date: '2026-01-01', zone: 'bad/zone' }]) {
  assert.deepEqual(readPreferences(JSON.stringify({ role: 'vendor', event })), { role: 'vendor', event: null })
}
const session = useWorkspace()
assert.equal(session.schedule('2000-01-01'), false)
assert.equal(session.schedule(session.today.value), true)
assert.equal(session.showToday.value, true)
assert.equal(session.temporary.value, true)
session.choose('vendor')
assert.equal(session.showToday.value, false)
session.choose('collector')
assert.equal(session.showToday.value, true)
session.cancel()
assert.equal(session.showToday.value, false)
console.log('✓ Local workspace choice, clock boundaries, storage denial and malformed preferences')
