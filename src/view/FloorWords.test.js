import test from 'node:test'
import assert from 'node:assert/strict'
import { stoppedAtFloorText } from './FloorWords.js'

test('the reason names the floor, and the way below it on this device', () => {
  assert.match(stoppedAtFloorText(4000, true), /Z = 4000 mm.*press G, then S, then Z/)
  const phone = stoppedAtFloorText(0, false)
  assert.match(phone, /Z = 0 mm.*tap Stack.*Grab.*Along Z/)
  assert.doesNotMatch(phone, /press/)
})
