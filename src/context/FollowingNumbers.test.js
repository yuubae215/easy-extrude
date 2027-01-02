/** ADR-227 — the numbers a tried value decides by a formula. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { followingNumbers } from './FollowingNumbers.js'
import { layoutForChecks } from './LayoutReferences.js'
import { knobsOf, startOf, withValues } from './ManyTrial.js'

const cell = () => JSON.parse(readFileSync(new URL('../../examples/cell_together_context.json', import.meta.url), 'utf8'))
const told = (doc, values) => followingNumbers(doc, values).map(f => [f.owner, f.place, f.of.join(), f.value])

test('every formula of the layout, with the value it reads and the number the checks are asked with', () => {
  const doc = cell(), values = { ...startOf(knobsOf(doc)), v_hand_length: 175, v_robot_distance: 610 }
  assert.deepEqual(told(doc, values), [
    ['TCP', 'housing width', 'v_opening', 134],
    ['TCP', 'finger length', 'v_hand_length', 85],
  ], 'not the camera, whose place on the flange no hand changes (ADR-275), not the bench, which stands at the value itself, nor what is placed from a frame on it')
  const placed = layoutForChecks(withValues(doc, values)).entities
  assert.equal(placed.find(e => e.ref === 'tcp').hand.fingers.length, 85)
})

test('a check asks with a formula too; one that comes to no number says so; one that reads no knob is not here', () => {
  const doc = cell(), values = startOf(knobsOf(doc))
  doc.specification.layout.entities = [{ ref: 'a', type: 'Solid', position: { x: { $expr: 'v_lift / (v_opening - v_opening)' }, y: { $expr: '1 + 2' }, z: 0 } }]
  doc.acceptance.find(c => c.ref === 'a_can_grip').predicate.gripDepth = { $expr: 'v_lift / 4 + v_opening' }
  assert.deepEqual(told(doc, values), [['a', 'x', 'v_lift,v_opening', null], ['a_can_grip', 'grip depth', 'v_lift,v_opening', 149]])
})
