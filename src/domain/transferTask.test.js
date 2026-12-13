/**
 * transferTask — the task NAME derived from a transfer's two nodes (ADR-181 S3).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  TRANSFER_TASK_NAMES, TRANSFER_NAME_TABLE, TASK_NAME_STATE, TASK_AGREEMENT,
  taskNameOf, taskAgreement, movingOf, nameOfPair, pairPatternOfName, nameOfPattern,
  pairMatches, assertNameTable, patternOfPair,
} from './transferTask.js'
import { estimateThroughput, ESTIMATE_KIND, CAMERA_CONFIGURATION, MEASURED_THROUGHPUT_ROWS } from './throughputEstimate.js'
import { resolveTransfers, transferEstimates } from './transfer.js'
import { ROBOT_MODEL_ID } from './robotModel.js'
import { QUOTIENT_TABLE } from '../context/SynonymQuotient.js'

const node = (kind, arrangement, extra = {}) => ({ flowNode: { kind, arrangement, ...extra } })

// ── Forward: pair → name (D5) ───────────────────────────────────────────────

test('D5: the owner\'s five names, each from its pair — conveyor or fixture on the arranged side', () => {
  const cases = [
    [node('conveyor', 'arranged'), node('pallet', 'stacked'), 'palletize'],
    [node('fixture', 'arranged'), node('pallet', 'stacked'), 'palletize'],
    [node('pallet', 'stacked'), node('conveyor', 'arranged'), 'depalletize'],
    [node('pallet', 'stacked'), node('fixture', 'arranged'), 'depalletize'],
    [node('pallet', 'stacked'), node('pallet', 'stacked'), 'repalletize'],
    [node('container', 'bulk'), node('conveyor', 'arranged'), 'bulkPicking'],
    [node('container', 'bulk'), node('fixture', 'arranged'), 'bulkPicking'],
    [node('conveyor', 'arranged'), node('cageCart', 'stacked'), 'cageCartLoading'],
  ]
  for (const [from, to, name] of cases) {
    const d = taskNameOf(from, to)
    assert.equal(d.state, TASK_NAME_STATE.NAMED, name)
    assert.equal(d.name, name)
  }
  assert.deepEqual([...TRANSFER_TASK_NAMES].sort(), ['bulkPicking', 'cageCartLoading', 'depalletize', 'palletize', 'repalletize'])
})

test('D5: a pair the table has no row for is an unnamed combination — never a guessed name', () => {
  // a conveyor carrying things in bulk to a pallet: palletize needs "arranged"
  const d = taskNameOf(node('conveyor', 'bulk'), node('pallet', 'stacked'))
  assert.equal(d.state, TASK_NAME_STATE.UNNAMED)
  assert.equal(d.name, null)
  assert.deepEqual(d.pair, { from: { kind: 'conveyor', arrangement: 'bulk' }, to: { kind: 'pallet', arrangement: 'stacked' } })
})

test('D5: an undeclared node or field cannot be named, and the answer says which', () => {
  assert.deepEqual(taskNameOf(null, node('pallet', 'stacked')).missing, ['from'])           // not on the scene
  assert.deepEqual(taskNameOf({ id: 'x' }, node('pallet', 'stacked')).missing, ['from'])    // not declared a node
  assert.deepEqual(taskNameOf({ flowNode: {} }, { flowNode: { kind: 'pallet' } }).missing,
    ['from.kind', 'from.arrangement', 'to.arrangement'])
  assert.equal(taskNameOf({ flowNode: { kind: 'conveyor' } }, node('pallet', 'stacked')).state, TASK_NAME_STATE.UNDERIVABLE)
})

test('D5: what moves and what stands between are not part of the name', () => {
  const d = taskNameOf(node('conveyor', 'arranged', { moving: true }), node('pallet', 'stacked'))
  assert.equal(d.name, 'palletize')
  assert.equal(movingOf(node('conveyor', 'arranged', { moving: true }), node('pallet', 'stacked')), true)
  assert.equal(movingOf(node('conveyor', 'arranged', { moving: false }), node('pallet', 'stacked', { moving: false })), false)
  // undeclared is not "still" (原則 #31)
  assert.equal(movingOf(node('conveyor', 'arranged', { moving: false }), node('pallet', 'stacked')), null)
})

// ── Reverse: name → pairs (suggestion-level — it decides nothing) ───────────

test('reverse: a name stands for a SET of pairs, and every pair in it names it back (round trip up to the table)', () => {
  for (const name of TRANSFER_TASK_NAMES) {
    const p = pairPatternOfName(name)
    assert.ok(p, name)
    assert.equal(nameOfPattern(p), name)
    for (const fk of p.from.kinds) for (const tk of p.to.kinds) {
      const pair = { from: { kind: fk, arrangement: p.from.arrangement }, to: { kind: tk, arrangement: p.to.arrangement } }
      assert.equal(nameOfPair(pair), name, `${name}: ${fk} → ${tk}`)
    }
  }
  assert.deepEqual([...pairPatternOfName('palletize').from.kinds].sort(), ['conveyor', 'fixture'])
  assert.equal(pairPatternOfName('weld'), null)
})

test('the table is a function: one pair, at most one name — an overlapping row is refused', () => {
  const extra = { name: 'stacking', from: { kinds: ['fixture'], arrangement: 'arranged' }, to: { kinds: ['pallet'], arrangement: 'stacked' } }
  assert.throws(() => assertNameTable([...TRANSFER_NAME_TABLE, extra]), /both claim a node pair/)
  assert.throws(() => assertNameTable([{ ...extra, from: { kinds: ['robot'], arrangement: 'arranged' } }]), /not a node kind/)
})

test('the names are the dictionary\'s words (category materialFlow) — Q1 (a): the table says the pair, the dictionary how it is said', () => {
  const dict = new Set(QUOTIENT_TABLE.filter(e => e.cat === 'materialFlow').map(e => e.key))
  for (const name of TRANSFER_TASK_NAMES) assert.ok(dict.has(name), `${name} has no dictionary row`)
})

// ── Against the migration-time task (D6) ────────────────────────────────────

test('D6: the derived name and the declared task — agrees, disagrees, or not comparable', () => {
  const named = taskNameOf(node('pallet', 'stacked'), node('pallet', 'stacked'))
  assert.equal(taskAgreement(named, 'repalletize'), TASK_AGREEMENT.AGREES)
  assert.equal(taskAgreement(named, 'palletize'), TASK_AGREEMENT.DISAGREES)
  assert.equal(taskAgreement(taskNameOf(node('conveyor', 'bulk'), node('pallet', 'stacked')), 'palletize'), TASK_AGREEMENT.DISAGREES)
  assert.equal(taskAgreement(named, null), TASK_AGREEMENT.NOT_COMPARABLE)
  assert.equal(taskAgreement(taskNameOf(null, null), 'palletize'), TASK_AGREEMENT.NOT_COMPARABLE)
})

// ── The measured rows, looked up by pair (D7) ───────────────────────────────

const facts = (over = {}) => ({
  basePose: { position: { x: 0, y: 0, z: 0 }, quaternion: null },
  from: { x: 1000, y: 0, z: 0 }, to: { x: 0, y: 1000, z: 0 },
  robotModel: ROBOT_MODEL_ID.UR20, cameraConfiguration: CAMERA_CONFIGURATION.HAND,
  ...over,
})
const pairOf = (a, b) => taskNameOf(a, b).pair

test('D7: a declared pair finds the rows — the same number as the task did (regression)', () => {
  const byTask = estimateThroughput(facts({ task: 'palletize' }))
  const byPair = estimateThroughput(facts({ nodePair: pairOf(node('fixture', 'arranged'), node('pallet', 'stacked')) }))
  assert.equal(byTask.kind, ESTIMATE_KIND.ESTIMATED)
  assert.deepEqual(byPair, byTask)
})

test('D7 / S3 Q2 (a): a declared pair wins over a task that says otherwise', () => {
  const repal = pairOf(node('pallet', 'stacked'), node('pallet', 'stacked'))
  assert.equal(estimateThroughput(facts({ nodePair: repal, task: 'palletize' })).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  const pal = pairOf(node('conveyor', 'arranged'), node('pallet', 'stacked'))
  assert.equal(estimateThroughput(facts({ nodePair: pal, task: 'depalletize' })).kind, ESTIMATE_KIND.ESTIMATED)
})

test('D7: an unnamed pair can have a row — rows are keyed by pairs, not names', () => {
  const pair = pairOf(node('conveyor', 'bulk'), node('pallet', 'stacked'))
  assert.equal(estimateThroughput(facts({ nodePair: pair })).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  const rows = MEASURED_THROUGHPUT_ROWS.map(r => ({ ...r, nodePairs: [patternOfPair(pair)] }))
  assert.equal(estimateThroughput(facts({ nodePair: pair }), rows).kind, ESTIMATE_KIND.ESTIMATED)
  assert.ok(rows[0].nodePairs.every(p => pairMatches(p, pair)))
})

test('S3 Q4 (a): a node declared moving finds no row (the rows were measured still); undeclared does not constrain yet', () => {
  const pal = pairOf(node('conveyor', 'arranged'), node('pallet', 'stacked'))
  assert.equal(estimateThroughput(facts({ nodePair: pal, moving: true })).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  assert.equal(estimateThroughput(facts({ nodePair: pal, moving: false })).kind, ESTIMATE_KIND.ESTIMATED)
  assert.equal(estimateThroughput(facts({ nodePair: pal, moving: null })).kind, ESTIMATE_KIND.ESTIMATED)
})

// ── Through the transfer (what the panel reads) ─────────────────────────────

const scene = (fromNode, toNode) => [
  { id: 'base', name: 'base', parentId: null, robotRole: 'base', robotModel: ROBOT_MODEL_ID.UR20,
    transfers: [{ from: 'a', to: 'b', task: 'palletize' }] },
  { id: 'tcp', name: 'tcp', parentId: 'base', robotRole: 'tcp' },
  { id: 'cam', name: 'cam', parentId: 'tcp', camera: { fovHalfAngle: 0.5 } },
  { id: 'a', name: 'a', parentId: null, ...(fromNode ?? {}) },
  { id: 'b', name: 'b', parentId: null, ...(toNode ?? {}) },
]
const robotOf = (objs) => ({ baseFrame: objs[0], tcpFrame: objs[1] })
const geometry = {
  basePose: { position: { x: 0, y: 0, z: 0 } },
  positionOf: id => ({ a: { x: 1000, y: 0, z: 0 }, b: { x: 0, y: 1000, z: 0 } })[id] ?? null,
}

test('resolveTransfers carries the derived name and its agreement with the task', () => {
  const [agreeing] = resolveTransfers(scene(node('conveyor', 'arranged'), node('pallet', 'stacked'))[0], scene(node('conveyor', 'arranged'), node('pallet', 'stacked')))
  assert.equal(agreeing.taskName.name, 'palletize')
  assert.equal(agreeing.agreement, TASK_AGREEMENT.AGREES)
  const objs = scene(node('pallet', 'stacked'), node('pallet', 'stacked'))
  const [t] = resolveTransfers(objs[0], objs)
  assert.equal(t.taskName.name, 'repalletize')
  assert.equal(t.agreement, TASK_AGREEMENT.DISAGREES)
})

test('S3 Q3 (a): nodes undeclared → the task is read through its name\'s pattern (the shipped example keeps its number)', () => {
  const objs = scene(null, null)
  const [t] = resolveTransfers(objs[0], objs)
  assert.equal(t.taskName.state, TASK_NAME_STATE.UNDERIVABLE)
  assert.equal(t.agreement, TASK_AGREEMENT.NOT_COMPARABLE)
  const [e] = transferEstimates(robotOf(objs), objs, geometry)
  assert.equal(e.estimate.kind, ESTIMATE_KIND.ESTIMATED)
  // a pair the nodes DO name overrides the task
  const repal = scene(node('pallet', 'stacked'), node('pallet', 'stacked'))
  assert.equal(transferEstimates(robotOf(repal), repal, geometry)[0].estimate.kind, ESTIMATE_KIND.NO_MATCHING_ROW)
})
