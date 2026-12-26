/**
 * A position written as a decision is the decided position — for the 3D scene and
 * for the checks alike (ADR-201 D3 / D4 / D5).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { layoutForChecks, entitiesUsingDecisions } from './LayoutReferences.js'
import { compileContext } from './ContextCompiler.js'
import { validateContext } from './ContextValidator.js'
import { checksNaming } from './SensingCheckOffers.js'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const load = (name) => JSON.parse(read(`examples/${name}_context.json`))
const armOf = (id) => armFromUrdf(id, read(robotModelById(id).urdf))
const entity = (layout, ref) => layout.entities.find(e => e.ref === ref)
const statusOf = (doc, ref) => validateContext(doc, { armOf }).checkResults.find(c => c.check === ref).status

for (const name of ['cell_conflict', 'cell_region']) {
  test(`${name}: the checks judge the same positions the 3D scene draws`, () => {
    const doc = load(name)
    const drawn = compileContext(doc).layoutDsl
    const judged = layoutForChecks(doc)
    for (const e of drawn.entities) assert.deepEqual(entity(judged, e.ref).position, e.position, e.ref)
    assert.equal(statusOf(doc, 'a_reach_workpiece'), 'pass')
    assert.equal(statusOf(doc, 'a_sees_workpiece'), 'pass')
  })
}

test('another decided value moves the thing and changes the answer', () => {
  const doc = load('cell_conflict')
  doc.decisions.find(d => d.ref === 'd_cell_joint').nominals.v_robot_base_x = 0
  assert.equal(entity(compileContext(doc).layoutDsl, 'robot_base').position.x, 0)
  assert.equal(statusOf(doc, 'a_reach_workpiece'), 'fail')

  const far = load('cell_conflict')
  far.decisions.find(d => d.ref === 'd_standoff').nominal = 900
  assert.equal(entity(compileContext(far).layoutDsl, 'imaging_camera').position.z, 1310)
  assert.equal(statusOf(far, 'a_sees_workpiece'), 'fail')
})

test('a decided value with no such axis stops the layout, and a check names what is missing', () => {
  const doc = load('cell_region')
  entity(doc.specification.layout, 'robot_base').position.x = { $decision: 'd_footprint.w' }
  assert.throws(() => compileContext(doc), /has no number "w"/)
  // Judging keeps the marker, so the check cannot be answered — it is not judged on a guess.
  assert.deepEqual(entity(layoutForChecks(doc), 'robot_base').position.x, { $decision: 'd_footprint.w' })
  assert.equal(statusOf(doc, 'a_reach_workpiece'), 'blocked')
})

test('which things a decision places, zero included', () => {
  const uses = entitiesUsingDecisions(load('cell_conflict'))
  assert.deepEqual(uses.get('d_cell_joint'), ['robot_pedestal', 'robot_base'])
  assert.deepEqual(uses.get('d_standoff'), ['imaging_camera'])   // read through an $expr
  const doc = load('cell_conflict')
  doc.specification.layout.entities = []
  assert.deepEqual([...entitiesUsingDecisions(doc)], [['d_standoff', []], ['d_cell_joint', []]])
})

test('the checks that name a placed thing, with their question', () => {
  const doc = load('cell_conflict')
  const checks = doc.acceptance.map(a => ({ ref: a.ref, kind: a.predicate.kind, predicate: a.predicate, status: 'pass' }))
  assert.deepEqual(checksNaming(checks, ['robot_pedestal', 'robot_base']),
    [{ ref: 'a_reach_workpiece', kind: 'robot_reach', status: 'pass', question: 'Can “robot_base” reach “workpiece”?',
      about: [{ ref: 'robot_base', name: 'robot_base' }, { ref: 'workpiece', name: 'workpiece' }], why: [] }])
  assert.deepEqual(checksNaming(checks, ['robot_zone']), [])
})

test('the command line judges the decided values too', () => {
  const run = spawnSync('node', ['cli/index.js', 'check', 'examples/cell_conflict_context.json'], { cwd: new URL('../..', import.meta.url), encoding: 'utf8' })
  assert.match(run.stdout, /PASS\s+a_reach_workpiece/, run.stderr)
  assert.match(run.stdout, /PASS\s+a_sees_workpiece/)
})
