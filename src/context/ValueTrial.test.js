/**
 * A value typed but not decided places things exactly where deciding it would,
 * and leaves the document alone (ADR-206 D1 / D2).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compileContext } from './ContextCompiler.js'
import { validateContext } from './ContextValidator.js'
import { entitiesUsingVariable, layoutForChecks, undecidedVariableIn } from './LayoutReferences.js'
import { trialThings, withTrial } from './ValueTrial.js'

const simple = () => JSON.parse(readFileSync(new URL('../../examples/cell_phase2_context.json', import.meta.url), 'utf8'))
const CONFLICT = { ref: 'conflict_v_working_distance', variable: 'v_working_distance' }
const camera = (doc) => doc.specification.layout.entities.find(e => e.ref === 'imaging_camera')
const check = (doc) => validateContext(doc).checkResults.find(c => c.check === 'a_sees_workpiece')

test('while nobody decided, the thing is left out and the check names the variable to decide', () => {
  const doc = simple()
  const { layoutDsl, undecided } = compileContext(doc)
  assert.deepEqual(layoutDsl.entities.map(e => e.ref), ['workpiece'])
  assert.deepEqual(undecided, ['imaging_camera'])
  assert.equal(undecidedVariableIn(layoutForChecks(doc).entities.find(e => e.ref === 'imaging_camera').position), 'v_working_distance')
  assert.equal(check(doc).status, 'blocked')
  assert.match(JSON.stringify(check(doc)), /v_working_distance/)
})

test('a tried value places the thing where deciding it does, and the document stays as it was', () => {
  const doc = simple(), before = JSON.stringify(doc)
  for (const value of [400, 400, 120, 1000]) {
    const [thing, ...others] = trialThings(doc, CONFLICT, value)
    assert.equal(others.length, 0)
    const decided = compileContext(withTrial(doc, CONFLICT, value)).layoutDsl.entities.find(e => e.ref === 'imaging_camera')
    assert.deepEqual(thing.shape.position, decided.position)
    assert.equal(thing.shape.position.z, 60 + value)
    // The line is as long as the value: it shows what the variable measures.
    assert.deepEqual([thing.measure.from.z, thing.measure.to.z], [60, 60 + value])
  }
  assert.equal(JSON.stringify(doc), before)
})

test('the checks answer for the tried value', () => {
  const at = (v) => check(withTrial(simple(), CONFLICT, v)).status
  assert.deepEqual([120, 350, 400, 1000].map(at), ['fail', 'pass', 'pass', 'fail'])
})

test('the range for "the whole part is in view" starts where the check starts to pass', () => {
  const doc = simple()
  const { admissibleSets } = validateContext(doc).conflicts[0]
  const [from] = admissibleSets.r_whole_part_in_view
  assert.ok(Math.abs(from - 120 * 3500 / 2448) < 1e-3, `${from}`)   // 171.57 mm
  const at = (v) => check(withTrial(doc, CONFLICT, v)).status
  assert.deepEqual([at(from - 0.5), at(from + 0.5)], ['fail', 'pass'])
})

test('nothing in 3D uses the value: no things, not an error', () => {
  const doc = simple()
  camera(doc).position.z = 460
  assert.deepEqual(entitiesUsingVariable(doc, 'v_working_distance'), [])
  assert.deepEqual(trialThings(doc, CONFLICT, 400), [])
  delete doc.specification
  assert.deepEqual(trialThings(doc, CONFLICT, 400), [])
})

test('a distance that is not the value gets no line, and a division by 0 gives no position', () => {
  const doc = simple()
  camera(doc).position.z = { $expr: '6000 / v_working_distance' }
  const [there] = trialThings(doc, CONFLICT, 100)
  assert.equal(there.shape.position.z, 60)
  assert.equal(there.measure, null)
  const [none] = trialThings(doc, CONFLICT, 0)
  assert.deepEqual([none.nowhere, none.shape], [true, null])
})

test('what is mounted on a waiting thing waits with it, and a joint decision places both', () => {
  const doc = simple()
  const layout = doc.specification.layout
  layout.entities.push({ ref: 'lamp', type: 'Solid', name: 'Lamp', parentRef: 'imaging_camera', position: { x: 0, y: 0, z: 20 }, dimensions: { x: 10, y: 10, z: 10 } })
  doc.specification.trace.push({ to: 'lamp', from: 'r_resolution', kind: 'constrains' })
  assert.deepEqual(compileContext(doc).undecided, ['imaging_camera', 'lamp'])
  doc.decisions = [{ ref: 'd_joint', resolves: ['v_working_distance'], nominals: { v_working_distance: 380 }, status: 'proposed', decidedBy: [], rationale: 'r' }]
  const drawn = compileContext(doc)
  assert.deepEqual(drawn.undecided, [])
  assert.equal(drawn.layoutDsl.entities.find(e => e.ref === 'imaging_camera').position.z, 440)
})
