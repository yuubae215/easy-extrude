/**
 * transfer — ADR-178 S2: what a robot moves, from where to where.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  TRANSFER_STEPS, TRANSFER_STATE, transferKey, stepsIssues, retiredTaskReason,
  transferDeclarationErrors, assertTransfers, normalizeTransfers,
  transferEndpointRefusal, assertTransferEndpoints, resolveTransfers, transferEstimates,
} from './transfer.js'
import { ESTIMATE_KIND, MEASURED_THROUGHPUT_ROWS, assertMeasuredRows } from './throughputEstimate.js'
import { resolveRobots } from './robotFrames.js'
import { ROBOT_MODEL_ID } from './robotModel.js'

// The nodes as the measured rows were taken (ADR-181 S4): declared, still.
const CONVEYOR = { kind: 'conveyor', arrangement: 'arranged', moving: false }
const PALLET = { kind: 'pallet', arrangement: 'stacked', moving: false }

// A UR20 with a hand camera at the origin; a conveyor at +X, pallets at +Y and −X.
function scene(transfers, over = {}) {
  const base = { id: 'base', name: 'robot_base', parentId: null, robotRole: 'base', robotModel: ROBOT_MODEL_ID.UR20, transfers, ...over }
  return [
    base,
    { id: 'tcp', name: 'tcp', parentId: 'base', robotRole: 'tcp' },
    { id: 'cam', name: 'wrist cam', parentId: 'tcp', camera: { fovHalfAngle: 0.5 } },
    { id: 'conv', name: 'conveyor', parentId: null, flowNode: CONVEYOR },
    { id: 'p1', name: 'pallet 1', parentId: null, flowNode: PALLET },
    { id: 'p2', parentId: null, flowNode: PALLET },
  ]
}
const POS = { conv: { x: 1000, y: 0, z: 0 }, p1: { x: 0, y: 1000, z: 0 }, p2: { x: -1000, y: 0, z: 0 } }
const geometry = { basePose: { position: { x: 0, y: 0, z: 0 } }, positionOf: id => POS[id] ?? null }

test('which transfer is said by its pair of ends', () => {
  assert.equal(transferKey({ from: 'conv', to: 'p1' }), 'conv→p1')
  assert.notEqual(transferKey({ from: 'conv', to: 'p1' }), transferKey({ from: 'p1', to: 'conv' }))
})

test('a declaration is checked for shape, every reason at once', () => {
  assert.deepEqual(transferDeclarationErrors(undefined), [])
  assert.deepEqual(transferDeclarationErrors([]), [])
  assert.deepEqual(transferDeclarationErrors([{ from: 'conv', to: 'p1', steps: [] }]), [])
  assert.deepEqual(transferDeclarationErrors({}), ['transfers must be a list'])
  const errors = transferDeclarationErrors([
    { from: 'conv', to: 'conv' },
    { from: '', to: 'p1' },
    { from: 'conv', to: 'p1', task: 'palletize' },
    { from: 'conv', to: 'p2', pick: 'x' },
    { from: 'conv', to: 'p1' },
  ])
  assert.equal(errors.length, 5, errors.join('\n'))
  assert.match(errors[0], /same/)
  assert.match(errors[1], /"from"/)
  assert.match(errors[2], /"task" is retired \(ADR-181 S4\)/)
  assert.match(errors[3], /unknown field "pick"/)
  assert.match(errors[4], /declared twice/)
  assert.throws(() => assertTransfers([{ from: 'a', to: 'a' }]), /transfers: /)
})

test('ADR-181 S4 Q1 (a): a "task" is refused with what to declare on the nodes instead — no migration rule', () => {
  assert.match(retiredTaskReason('palletize'),
    /for palletize, declare flowNode on the from node as conveyor or fixture \(arranged\) and on the to node as pallet \(stacked\)/)
  assert.match(retiredTaskReason('stack'), /declare flowNode \(kind, arrangement\) on the from and to nodes/)
  // even an empty task is refused: the field itself is gone (never silently dropped — 原則 #11)
  for (const task of ['palletize', null, '']) {
    assert.throws(() => normalizeTransfers([{ from: 'a', to: 'b', task }]), /"task" is retired/)
  }
})

test('normalize keeps undeclared steps undeclared (never a default)', () => {
  assert.deepEqual(normalizeTransfers([{ from: 'a', to: 'b' }, { from: 'b', to: 'c', steps: [] }]),
    [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', steps: [] }])
  assert.throws(() => normalizeTransfers([{ from: 'a', to: 'a' }]))
})

// ── ADR-181 S2 (D4): the steps between pick and put ─────────────────────────

test('steps: absent is undeclared, [] is "nothing between", and order is kept', () => {
  assert.deepEqual([...TRANSFER_STEPS], ['inspect', 'process'])
  const steps = [{ kind: 'inspect' }, { kind: 'process' }, { kind: 'inspect' }]
  const [absent, none, three] = normalizeTransfers([
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c', steps: [] },
    { from: 'c', to: 'd', steps },
  ])
  assert.equal('steps' in absent, false, 'absent stays absent (never [])')
  assert.deepEqual(none.steps, [])
  assert.deepEqual(three.steps, steps, 'in order — entry inspect, process, exit inspect')
  assert.notEqual(three.steps, steps, 'a copy')
})

test('steps: the measured rows say theirs in the same words, and a row without them is refused', () => {
  for (const row of MEASURED_THROUGHPUT_ROWS) {
    assert.ok(Array.isArray(row.steps), 'every row says what stood between when it was measured')
    for (const k of row.steps) assert.ok(TRANSFER_STEPS.includes(k), k)
  }
  const { steps, ...noSteps } = MEASURED_THROUGHPUT_ROWS[0]
  assert.throws(() => assertMeasuredRows([noSteps]), /steps must be a list/)
})

test('steps: an unknown kind, an extra field or a non-list is refused with its reason', () => {
  assert.deepEqual(stepsIssues(undefined), [])
  assert.deepEqual(stepsIssues([]), [])
  assert.deepEqual(stepsIssues({ kind: 'inspect' }), ['"steps" must be a list (in order, from → to)'])
  const issues = stepsIssues([{ kind: 'weld' }, { kind: 'inspect', by: 'camera' }, 'process'])
  assert.equal(issues.length, 3, issues.join('\n'))
  assert.match(issues[0], /step 1: unknown step "weld"/)
  assert.match(issues[1], /step 2: unknown field "by"/)
  assert.match(issues[2], /step 3: not an object/)
  assert.throws(() => normalizeTransfers([{ from: 'a', to: 'b', steps: [{ kind: 'weld' }] }]), /unknown step/)
})

test('an end may not be a robot frame or something that moves with this robot', () => {
  const objects = scene([])
  const [robot] = resolveRobots(objects)
  const byId = id => objects.find(o => o.id === id)
  assert.equal(transferEndpointRefusal(byId('conv'), robot, objects), null)
  assert.match(transferEndpointRefusal(byId('base'), robot, objects), /robot's own frame/)
  assert.match(transferEndpointRefusal(byId('tcp'), robot, objects), /robot's own frame/)
  assert.match(transferEndpointRefusal(byId('cam'), robot, objects), /moves with this robot/)
  assert.match(transferEndpointRefusal(undefined, robot, objects), /not on the scene/)
})

test('the one endpoint check both writers run: refuses a robot frame and what rides the robot, passes an end not on the scene', () => {
  const objects = scene([])
  const robot = { baseFrame: { id: 'base' } }
  assert.doesNotThrow(() => assertTransferEndpoints([{ from: 'conv', to: 'gone' }], robot, objects), 'a deleted end reads as broken, it is not refused')
  assert.doesNotThrow(() => assertTransferEndpoints(null, robot, objects))
  assert.throws(() => assertTransferEndpoints([{ from: 'conv', to: 'tcp' }], robot, objects), /^Error: transfers: ".*" cannot be an end — a robot's own frame/)
})

test('0 transfers is a declared absence, not an error', () => {
  const objects = scene(undefined)
  assert.deepEqual(resolveTransfers(objects[0], objects), [])
  assert.deepEqual(transferEstimates(resolveRobots(objects)[0], objects, geometry), [])
})

test('many transfers resolve one row each; a deleted end is broken and says which', () => {
  const objects = scene([
    { from: 'conv', to: 'p1', steps: [] },
    { from: 'conv', to: 'gone' },
    { from: 'gone2', to: 'gone' },
  ])
  const rows = resolveTransfers(objects[0], objects)
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map(r => r.state), [TRANSFER_STATE.OK, TRANSFER_STATE.BROKEN, TRANSFER_STATE.BROKEN])
  assert.deepEqual(rows.map(r => [...r.missing]), [[], ['to'], ['from', 'to']])
  assert.equal(rows[0].fromLabel, 'conveyor')
  assert.equal(rows[1].toLabel, 'gone')        // the id, never dropped
  assert.equal(rows[0].taskName.name, 'palletize')
  assert.equal('task' in rows[0], false)
  // a broken end cannot name the transfer; what the other node declares still narrows it
  assert.deepEqual(rows[1].possibleNames.map(n => n.name), ['palletize', 'cageCartLoading'])
  assert.equal(rows[0].possibleNames, null)
})

test('a nameless end is labelled by its id', () => {
  const objects = scene([{ from: 'conv', to: 'p2' }])
  assert.equal(resolveTransfers(objects[0], objects)[0].toLabel, 'p2')
})

test('each transfer gets its own estimate (D7) — 90°, 180°, undeclared steps, broken end', () => {
  const objects = scene([
    { from: 'conv', to: 'p1', steps: [] },     // 90°, palletize
    { from: 'p2', to: 'conv', steps: [] },     // 180°, depalletize
    { from: 'p1', to: 'conv' },                // steps undeclared (ADR-181 S4)
    { from: 'conv', to: 'gone', steps: [] },   // broken
  ])
  const [robot] = resolveRobots(objects)
  const out = transferEstimates(robot, objects, geometry)
  assert.deepEqual(out.map(o => o.key), ['conv→p1', 'p2→conv', 'p1→conv', 'conv→gone'])
  assert.equal(out[0].estimate.kind, ESTIMATE_KIND.ESTIMATED)
  assert.equal(Math.round(out[0].estimate.swingDeg), 90)
  assert.deepEqual({ ...out[0].estimate.secondsPerCase }, { min: 18, max: 18 })
  assert.equal(out[1].estimate.kind, ESTIMATE_KIND.ESTIMATED)
  assert.equal(Math.round(out[1].estimate.swingDeg), 180)
  assert.equal(out[2].estimate.kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  assert.equal(out[2].estimate.conditions.steps, null)
  assert.equal(out[3].estimate.kind, ESTIMATE_KIND.NOT_DECLARED)
  assert.deepEqual([...out[3].estimate.missing], ['to'])
})

test('the robot\'s own model and camera configuration are what the rows are matched on', () => {
  const objects = scene([{ from: 'conv', to: 'p1', steps: [] }], { robotModel: ROBOT_MODEL_ID.UR5E })
  const [robot] = resolveRobots(objects)
  const [{ estimate }] = transferEstimates(robot, objects, geometry)
  assert.equal(estimate.kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  assert.equal(estimate.conditions.robotModel, ROBOT_MODEL_ID.UR5E)
  assert.equal(estimate.conditions.cameraConfiguration, 'hand')
})

test('beside each estimate: how far the azimuth misses J1 for this arm (ADR-178 D3 — owner chose (b))', () => {
  const objects = scene([
    { from: 'conv', to: 'p1', steps: [] },   // equal radii (1 m / 1 m) → inside the line
    { from: 'near', to: 'p1', steps: [] },   // 0.5 m / 1 m → beyond it
    { from: 'conv', to: 'p1' },              // no estimate (steps undeclared) → nothing to qualify
  ]).concat([{ id: 'near', parentId: null, flowNode: CONVEYOR }])
  const pos = { ...POS, near: { x: 500, y: 0, z: 0 } }
  const [robot] = resolveRobots(objects)
  const geo = { ...geometry, positionOf: id => pos[id] ?? null, shoulderOffsetM: 0.201 }
  const [same, near, none] = transferEstimates(robot, objects, geo)
  assert.equal(same.azimuthError.deg, 0)
  assert.equal(same.azimuthError.beyondTolerance, false)
  assert.ok(near.azimuthError.beyondTolerance)
  assert.ok(Math.abs(near.azimuthError.deg - (Math.asin(0.201 / 0.5) - Math.asin(0.201)) * 180 / Math.PI) < 1e-9)
  assert.equal(none.azimuthError, null)
  // Without the arm's d4 there is nothing to measure with — null, not a guess.
  assert.equal(transferEstimates(robot, objects, { ...geometry, positionOf: id => pos[id] ?? null })[1].azimuthError, null)
  // The four answers stay four: the estimate itself is unchanged.
  assert.equal(near.estimate.kind, ESTIMATE_KIND.ESTIMATED)
})
