import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evidenceWords } from './EvidenceWords.js'

const gap = (value, needed = 5, moving = 'tool finger') => ({ name: 'gap', value, needed, unit: 'mm', between: { moving, standing: 'tray' } })
const told = (kind, about, more = {}) => evidenceWords(/** @type {any} */ ({ kind, about, rounding: false, notHanded: ['the part in the hand'], answer: { by: { id: 'x', version: '1' }, method: { kind: 'geometry', name: 'Rapier' }, assumes: [], leavesOut: ['cables'] }, ...more }))

test('it names the tool, says that it is one pose, and tells the gap', () => {
  assert.equal(told('agrees', gap(30.04)).says, 'Rapier agrees, for this pose only: the nearest is tool finger to “tray”, 30 mm.')
  assert.equal(told('agrees', gap(3.21)).says, 'Rapier agrees, for this pose only: tool finger is only 3.2 mm from “tray”, and 5 mm is asked.')
  assert.equal(told('agrees', gap(-4, 0, 'held part')).says, 'Rapier agrees, for this pose only: the part in the hand touches “tray”.')
  assert.equal(told('agrees', null).says, 'Rapier agrees, for this pose only: nothing stands around the arm.')
  assert.ok(told('agrees', gap(30)).more.includes('Not looked at: the part in the hand, cables.'))
})

test('a disagreement is said in the colour of caution, and that it changes no count', () => {
  const { says, tone, more } = told('disagrees', gap(6), { rounding: true })
  assert.match(says, /^Rapier disagrees/)
  assert.equal(tone, 'caution')
  assert.match(more[0], /a little too large/)
  assert.match(more[1], /count/)
})

test('not told is neither', () => {
  assert.doesNotMatch(evidenceWords({ kind: 'cannot_tell', reason: 'the tool could not be loaded' }).says, /agree/)
  assert.throws(() => evidenceWords(/** @type {any} */ ({ kind: 'maybe' })))
})
