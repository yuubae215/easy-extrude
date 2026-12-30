import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isScreenMadeRef, heldBack, linkPosition, readAxes, unlinkPosition } from './PositionValue.js'
import { freeValueName, linkableValues, whyNotLink, zeroFor, STOOD_NOTE } from './NumberValue.js'
import { layoutForChecks } from './LayoutReferences.js'
import { knobsOf, startOf, withValues } from './ManyTrial.js'
import { changedThings } from './ValueTrial.js'
import { decideTogether } from './DecideTogether.js'
import { setEntityPose, createBlankDoc, addVariable } from './DocBuilder.js'
import { validateContext } from './ContextValidator.js'

const cell = () => JSON.parse(readFileSync(new URL('../../examples/cell_together_context.json', import.meta.url), 'utf8'))
const stands = (doc, ref) => layoutForChecks(doc).entities.find(e => e.ref === ref).position
const fresh = { variable: 'v_height', isNew: true, zeroAt: 0, domain: [100, 300] }

test('a number becomes a value: the thing stays, the value moves it, and letting go gives the document back', () => {
  const doc = cell(), linked = linkPosition(doc, 'robot_pedestal', 'z', fresh)
  assert.deepEqual(validateContext(linked).errors, [])
  assert.deepEqual(layoutForChecks(linked).entities, layoutForChecks(doc).entities)
  assert.deepEqual(readAxes(linked, 'robot_pedestal'), [{ axis: 'z', variables: ['v_height'], says: 'v_height', bySize: false }])
  const start = startOf(knobsOf(linked))
  assert.equal(start.v_height, 200)
  assert.deepEqual(changedThings(linked, withValues(linked, { ...start, v_height: 260 })).map(t => [t.ref, t.shape.position.z]), [['robot_pedestal', 260]])
  const back = unlinkPosition(linked, 'robot_pedestal', 'z')
  assert.deepEqual(back.specification, doc.specification)
  assert.deepEqual(back.decisions, doc.decisions)
  assert.deepEqual(doc, cell())
})

test('counted from elsewhere, before and behind it', () => {
  for (const [zeroAt, says] of [[50, 'v_height + 50'], [-12.5, 'v_height - 12.5'], [1e-5, 'v_height + 0.00001']]) {
    const linked = linkPosition(cell(), 'robot_pedestal', 'z', { ...fresh, zeroAt })
    assert.equal(readAxes(linked, 'robot_pedestal')[0].says, says)
    assert.ok(Math.abs(stands(linked, 'robot_pedestal').z - 200) < 1e-6)
  }
})

test('a value that is decided already keeps its number, and moves both things', () => {
  const doc = cell(), { decided } = linkableValues(doc, 'mm').find(v => v.ref === 'v_robot_distance')
  const link = { variable: 'v_robot_distance', isNew: false, zeroAt: zeroFor(0, decided) }
  const linked = linkPosition(doc, 'robot_pedestal', 'x', link)
  assert.deepEqual(linked.decisions, doc.decisions)
  assert.equal(stands(linked, 'robot_pedestal').x, 0)
  const tried = withValues(linked, { v_robot_distance: decided + 40 })
  assert.equal(stands(tried, 'robot_pedestal').x, 40)
  assert.equal(stands(tried, 'conveyor').x, decided + 40)
  assert.match(whyNotLink(doc, 0, { ...link, zeroAt: 0 }), /Type 650 here first/)
})

test('a value nobody decided begins where the thing stands, as a proposal, and can then be decided', () => {
  const doc = addVariable(cell(), { ref: 'v_free', unit: 'mm', domain: [0, 500] })
  const linked = linkPosition(doc, 'robot_pedestal', 'z', { variable: 'v_free', isNew: false, zeroAt: 0 })
  assert.deepEqual(linked.decisions.at(-1), { ref: 'd_v_free', resolves: ['v_free'], nominals: { v_free: 200 }, decidedBy: [], status: 'proposed', rationale: STOOD_NOTE })
  const values = { ...startOf(knobsOf(linked)), v_free: 250 }
  const decided = decideTogether(linked, values, { rationale: 'Higher is better.', by: null, keys: 1, conflicts: [], at: '2026-12-31T00:00:00Z' })
  assert.equal(stands(decided, 'robot_pedestal').z, 250)
  assert.equal(unlinkPosition(decided, 'robot_pedestal', 'z').decisions.length, decided.decisions.length, 'a decision somebody made stays')
})

test('what stands in the way is said', () => {
  const doc = cell()
  const why = (more) => whyNotLink(doc, 200, { ...fresh, ...more })
  assert.equal(why({}), null)
  assert.match(why({ variable: '2 high' }), /name/)
  assert.match(why({ variable: 'v_lift' }), /taken/)
  assert.match(why({ domain: [300, 100] }), /smaller and a larger/)
  assert.match(why({ domain: [NaN, NaN] }), /smaller and a larger/)
  assert.match(why({ domain: [0, 150] }), /is 200 now, outside/)
  assert.match(why({ zeroAt: NaN }), /where the value is 0/)
  assert.match(why({ isNew: false, variable: 'v_grip_force' }), /Choose/, 'a force is no place')
  assert.throws(() => linkPosition(doc, 'bench', 'x', fresh), /already/)
  assert.equal(whyNotLink(null, 200, fresh), null, 'before there is a document')
})

test('names do not collide', () => {
  assert.deepEqual(['frame_2_1798530603896', 'obj_0_1798530599202', 'robot_base', 'part_2', 'f_2_10'].map(isScreenMadeRef), [true, true, false, false, false])
  assert.equal(freeValueName(null, 'camera', 'z'), 'v_camera_z')
  assert.equal(freeValueName(addVariable(createBlankDoc(), { ref: 'v_top_camera_z' }), 'top camera', 'z'), 'v_top_camera_z_2')
})

test('a drag moves the typed numbers and leaves the decided one', () => {
  const doc = cell(), to = { x: 700, y: 30, z: 170 }
  assert.deepEqual(heldBack(doc, 'bench', { position: to }).map(h => h.axis), ['x'])
  assert.deepEqual(heldBack(doc, 'bench', { position: { ...to, x: 650 } }), [])
  const moved = setEntityPose(doc, 'bench', { position: to })
  assert.deepEqual(stands(moved, 'bench'), { x: 650, y: 30, z: 170 })
  assert.deepEqual(changedThings({ variables: [] }, { variables: [] }), [], 'a file of requirements alone draws nothing')
})
