/** ADR-274 — pressing a hand of the list makes the project's hand that hand: its length and opening too. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BUILT_IN, equipmentIn, modelsOf, rowsOf, valuesIn } from './Equipment.js'
import { holdsWith, planSwap } from './EquipmentSwap.js'
import { layoutForChecks } from './LayoutReferences.js'
import { poseOnFlange } from '../domain/armMounting.js'
import { validateContext } from './ContextValidator.js'

const cell = () => JSON.parse(readFileSync(new URL('../../examples/cell_together_context.json', import.meta.url), 'utf8'))
const row = (kind, model) => rowsOf(BUILT_IN, kind, model)[0]
const line = (lines, path) => lines.find(l => l.path === path)
const hands = modelsOf(BUILT_IN).filter(m => m.kind === 'hand').map(m => m.rows[0])

test('every hand that comes with the app can be put on the sample cell, and is then that hand', () => {
  const doc = cell(), before = JSON.stringify(doc)
  assert.ok(hands.length > 20)
  for (const r of hands) {
    const { doc: after, refusal } = planSwap(doc, 'tcp', r)
    assert.equal(refusal, null, r.model)
    assert.deepEqual(validateContext(after).errors, [], r.model)
    const is = valuesIn(after, 'tcp')
    if (r.values.position) assert.equal(is.position.z, r.values.position.z, r.model)
    if (r.values.hand.maxOpening) assert.equal(is.hand.maxOpening, r.values.hand.maxOpening, r.model)
    assert.deepEqual(equipmentIn(after, BUILT_IN).find(e => e.ref === 'tcp').differs, [], r.model)
  }
  assert.equal(JSON.stringify(doc), before)
})

test('the values that go with the hand are told, with the ranges that had to be widened', () => {
  const { lines, widened } = planSwap(cell(), 'tcp', row('hand', 'CKD LSH-A16D1-HP1'))
  assert.deepEqual(widened, ['v_hand_length', 'v_opening'])
  const { what, now, then } = line(lines, 'position.z')
  assert.deepEqual([what, now, then], ['value', 150, 67.3])
  assert.deepEqual(lines.filter(l => l.what === 'decided'), [])
})

test('a formula written for the hand before says so, once', () => {
  const first = planSwap(cell(), 'tcp', row('hand', 'CKD LSH-A16D1-HP1'))
  assert.deepEqual(first.formulaOfBefore, ['r_fingers_stay_stiff'])
  const second = planSwap(first.doc, 'tcp', row('hand', 'OnRobot RG2')).doc.requirements.find(r => r.ref === 'r_fingers_stay_stiff')
  assert.equal(second.note.split('written for the device before').length, 2)
  assert.deepEqual(planSwap(first.doc, 'tcp', row('hand', 'CKD LSH-A16D1-HP1')).formulaOfBefore, [], 'the same hand again changes nothing')
})

test('what was agreed has to be agreed again, and what is signed stays', () => {
  const doc = cell()
  doc.decisions[0].status = 'agreed'
  assert.deepEqual(planSwap(doc, 'tcp', row('hand', 'OnRobot RG2')).reopened, ['d_first_design'])
  doc.decisions[0].status = 'signed'
  const { doc: after, refusal, lines } = planSwap(doc, 'tcp', row('hand', 'OnRobot RG2'))
  assert.deepEqual([after, line(lines, 'position.z').what], [null, 'decided'])
  assert.match(refusal, /is signed/)
})

test('a length moved away from the hand after it was taken is told', () => {
  const { doc } = planSwap(cell(), 'tcp', row('hand', 'OnRobot RG2'))
  doc.decisions[0].nominals.v_hand_length = 180
  assert.deepEqual(equipmentIn(doc, BUILT_IN).find(e => e.ref === 'tcp').differs.map(l => l.path), ['position.z'])
})

test('a camera still leaves what the project decides', () => {
  const doc = cell()
  doc.specification.layout.entities.find(e => e.ref === 'hand_camera').camera.fovHalfAngles.horizontal = { $variable: 'v_lift' }
  assert.equal(line(planSwap(doc, 'hand_camera', row('camera', 'RealSense D405')).lines, 'camera.fovHalfAngles.horizontal').what, 'decided')
})

test('which hands hold the part is the answer of the project\'s own check', () => {
  const doc = cell(), says = s => hands.filter(r => holdsWith(doc, 'tcp', r).status === s).map(r => r.model).sort()
  assert.deepEqual(says('pass'), ['OnRobot RG2', 'Robotiq 2F-140', 'Robotiq 2F-85'])
  assert.ok(says('fail').includes('CKD LSH-A16D1-HP1'))
  assert.ok(says('blocked').includes('OnRobot VGP20'), 'the check asks how deep fingers hold')
  doc.acceptance = doc.acceptance.filter(c => c.predicate.kind !== 'hand_fits')
  assert.equal(holdsWith(doc, 'tcp', hands[0]), null, 'nobody asks it')
})

test('the camera beside the hand stays where it is on the flange, whichever hand is put on (ADR-275)', () => {
  const where = doc => { const all = layoutForChecks(doc).entities; return poseOnFlange(all, all.find(e => e.camera)) }
  const before = where(cell())
  assert.ok(before)
  for (const hand of hands) assert.deepEqual(where(planSwap(cell(), 'tcp', hand).doc), before, hand.model)
})
