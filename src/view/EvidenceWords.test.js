import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evidenceWords } from './EvidenceWords.js'

const gap = (value, needed = 5, moving = 'tool finger') => ({ name: 'gap', value, needed, unit: 'mm', between: { moving, standing: 'tray' } })
const told = (kind, about, more = {}) => evidenceWords(/** @type {any} */ ({ kind, about, rounding: false, notHanded: ['the part in the hand'], answer: { by: { id: 'x', version: '1' }, method: { kind: 'geometry', name: 'Rapier' }, assumes: [], leavesOut: ['cables'] }, ...more }))

test('it names the tool, says that it is one pose, and tells the gap', () => {
  assert.equal(told('agrees', gap(30.04)).says, 'Gap 30 mm: finger to “tray”')
  assert.equal(told('agrees', gap(3.21)).says, 'Gap 3.2 mm, 5 asked: finger to “tray”')
  assert.equal(told('agrees', gap(-4, 0, 'held part')).says, 'the part in the hand touches “tray”')
  assert.equal(told('agrees', null).says, 'Nothing stands around the arm')
  assert.equal(told('agrees', gap(30)).by, 'Rapier agrees, for this pose only.')
  assert.equal(told('agrees', gap(30)).more[0], 'Not looked at: the part in the hand, cables.')
})

test('a disagreement is said in the colour of caution, and that it changes no count', () => {
  const { by, tone, more } = told('disagrees', gap(6), { rounding: true })
  assert.match(by, /^Rapier disagrees/)
  assert.equal(tone, 'caution')
  assert.match(more[2], /a little too large/)
  assert.match(more[3], /count/)
})

test('not told is neither', () => {
  assert.doesNotMatch(evidenceWords({ kind: 'cannot_tell', reason: 'the tool could not be loaded' }).says, /agree/)
  assert.throws(() => evidenceWords(/** @type {any} */ ({ kind: 'maybe' })))
})
