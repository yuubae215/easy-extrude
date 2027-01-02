import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { trialScale, valuesOn, yesRanges } from './TrialRange.js'
import { withTrial } from './ValueTrial.js'
import { validateContext } from './ContextValidator.js'
import { layoutForChecks } from './LayoutReferences.js'
import { variableWaitedFor } from './SensingPreconditions.js'

const simple = () => JSON.parse(readFileSync(new URL('../../examples/cell_phase2_context.json', import.meta.url), 'utf8'))
const CONFLICT = { ref: 'conflict_v_working_distance', variable: 'v_working_distance' }
const predicatesOf = (doc) => doc.acceptance.map(a => a.predicate)
const rangeOf = (doc) => yesRanges(doc, CONFLICT, predicatesOf(doc), trialScale(doc, doc.variables[0]))

test('the ends of the range are where the check itself changes its answer', () => {
  const doc = simple()
  const { ranges, answered, notAsked } = rangeOf(doc)
  assert.equal(answered, true)
  assert.equal(notAsked, 0)
  assert.equal(ranges.length, 1)
  const status = (v) => validateContext(withTrial(doc, CONFLICT, v)).checkResults[0].status
  const { from, to } = ranges[0]
  assert.deepEqual([status(from - 1), status(from), status(to), status(to + 1)], ['fail', 'pass', 'pass', 'fail'])
})

test('no value gives a yes, and a check that lacks more than the value: two different zeros', () => {
  const never = simple()
  never.acceptance[0].predicate.minPixels = 1e6
  assert.deepEqual(rangeOf(never), { ranges: [], asked: 1, notAsked: 0, answered: true })
  const lacking = simple()
  delete lacking.specification.layout.entities[1].camera.resolution
  assert.deepEqual(rangeOf(lacking), { ranges: [], asked: 1, notAsked: 0, answered: false })
  assert.deepEqual(yesRanges(never, CONFLICT, [], { from: 0, to: 1, step: 1 }), { ranges: [], asked: 0, notAsked: 0, answered: false })
})

test('every check has to say yes, and an arm\'s check is counted as not asked', () => {
  const doc = simple()
  const alone = rangeOf(doc).ranges[0]
  doc.acceptance.push({ ref: 'closer', mode: 'static', requires: [], predicate: { ...doc.acceptance[0].predicate, minPixels: 700 } })
  const both = rangeOf(doc).ranges[0]
  assert.ok(both.from === alone.from && both.to < alone.to, JSON.stringify([alone, both]))
  const arm = { kind: 'robot_reach', robot: 'r', target: 'workpiece' }
  assert.equal(yesRanges(doc, CONFLICT, [...predicatesOf(doc), arm], trialScale(doc, doc.variables[0])).notAsked, 1)
  // So is a camera's once an arm carries it (ADR-214): it looks for a pose too.
  const { entities } = doc.specification.layout
  const camera = entities.find(e => e.ref === doc.acceptance[0].predicate.camera)
  const robot = [['r', 'base'], ['f', 'flange', 'r'], ['tcp', 'tcp', 'f']].map(([ref, robotRole, parentRef]) => ({ ref, type: 'CoordinateFrame', name: ref, robotRole, ...(parentRef ? { parentRef } : {}), position: { x: 0, y: 0, z: 100 } }))
  const scale = trialScale(doc, doc.variables[0])
  doc.specification.layout.entities = [...entities.filter(e => e !== camera), ...robot, { ...camera, parentRef: 'tcp' }]
  assert.deepEqual([yesRanges(doc, CONFLICT, predicatesOf(doc), scale)].map(r => [r.asked, r.notAsked, r.answered]), [[0, 2, false]])
})

test('the scale is the declared domain, else what is allowed, else none', () => {
  const doc = simple()
  const [variable] = doc.variables
  assert.deepEqual(trialScale(doc, variable), { from: 100, to: 1000, step: 1 })
  assert.deepEqual(trialScale(doc, { ref: variable.ref }), { from: 0, to: 1500, step: 2 })
  assert.equal(trialScale({ requirements: [] }, { ref: 'v' }), null)
  assert.deepEqual(valuesOn({ from: 0, to: 0.5, step: 0.2 }), [0, 0.2, 0.4, 0.5])
})

test('a check waits for the variable that places a thing it names, or what that thing hangs from', () => {
  const doc = simple()
  const [check] = predicatesOf(doc)
  assert.equal(variableWaitedFor(check, layoutForChecks(doc)), 'v_working_distance')
  assert.equal(variableWaitedFor(check, layoutForChecks(withTrial(doc, CONFLICT, 300))), null)
  const camera = doc.specification.layout.entities[1]
  doc.specification.layout.entities.push({ ref: 'filter', type: 'CoordinateFrame', parentRef: camera.ref, position: { x: 0, y: 0, z: 5 } })
  assert.equal(variableWaitedFor({ kind: 'camera_sees', camera: 'filter' }, layoutForChecks(doc)), 'v_working_distance')
  assert.equal(variableWaitedFor({ kind: 'no_overlap', boxes: [] }, layoutForChecks(doc)), null)
})
