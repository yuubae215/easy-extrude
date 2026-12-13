/**
 * transferTask — the task NAME derived from a transfer's two nodes (ADR-181 S3),
 * and the names still possible when the nodes cannot name it yet (S4 Q2 (a)).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  TRANSFER_TASK_NAMES, TRANSFER_NAME_TABLE, TASK_NAME_STATE,
  taskNameOf, namesStillPossible, movingOf, nameOfPair, pairPatternOfName, nameOfPattern,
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

// ── What a name could still become (S4 Q2 (a)) ─────────────────────────────

test('S4 Q2 (a): the names still possible are those every declared field allows — undeclared rules nothing out', () => {
  const names = (a, b) => namesStillPossible(a, b).map(n => n.name)
  assert.deepEqual(names(null, null), [...TRANSFER_TASK_NAMES])
  assert.deepEqual(names({ flowNode: {} }, { name: 'not a node' }), [...TRANSFER_TASK_NAMES])
  assert.deepEqual(names(node('conveyor', 'arranged'), null), ['palletize', 'cageCartLoading'])
  assert.deepEqual(names({ flowNode: { kind: 'pallet' } }, null), ['depalletize', 'repalletize'])
  assert.deepEqual(names(null, { flowNode: { arrangement: 'stacked' } }), ['palletize', 'repalletize', 'cageCartLoading'])
  // a declared field no row allows: nothing fits — an unnamed combination in the making
  assert.deepEqual(names({ flowNode: { kind: 'machine' } }, null), [])
  // each comes with what it needs (the pattern), read off the same table
  const [pal] = namesStillPossible(node('conveyor', 'arranged'), null)
  assert.deepEqual(pal.pattern, pairPatternOfName('palletize'))
})

test('S4 Q2 (a): a fully declared pair narrows to its own name or to none (agrees with the forward direction)', () => {
  for (const row of TRANSFER_NAME_TABLE) {
    const a = node(row.from.kinds[0], row.from.arrangement), b = node(row.to.kinds[0], row.to.arrangement)
    assert.deepEqual(namesStillPossible(a, b).map(n => n.name), [taskNameOf(a, b).name])
  }
  assert.deepEqual(namesStillPossible(node('conveyor', 'bulk'), node('pallet', 'stacked')), [])
})

// ── The measured rows, looked up by pair (D7) ───────────────────────────────

const facts = (over = {}) => ({
  basePose: { position: { x: 0, y: 0, z: 0 }, quaternion: null },
  from: { x: 1000, y: 0, z: 0 }, to: { x: 0, y: 1000, z: 0 },
  robotModel: ROBOT_MODEL_ID.UR20, cameraConfiguration: CAMERA_CONFIGURATION.HAND,
  steps: [], moving: false,
  ...over,
})
const pairOf = (a, b) => taskNameOf(a, b).pair

test('D7: every pair in a row\'s pattern finds it — a fixture feeds the pallet like a conveyor does', () => {
  const byConveyor = estimateThroughput(facts({ nodePair: pairOf(node('conveyor', 'arranged'), node('pallet', 'stacked')) }))
  const byFixture = estimateThroughput(facts({ nodePair: pairOf(node('fixture', 'arranged'), node('pallet', 'stacked')) }))
  assert.equal(byConveyor.kind, ESTIMATE_KIND.ESTIMATED)
  assert.deepEqual(byFixture, byConveyor)
  const repal = pairOf(node('pallet', 'stacked'), node('pallet', 'stacked'))
  assert.equal(estimateThroughput(facts({ nodePair: repal })).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
})

test('D7: an unnamed pair can have a row — rows are keyed by pairs, not names', () => {
  const pair = pairOf(node('conveyor', 'bulk'), node('pallet', 'stacked'))
  assert.equal(estimateThroughput(facts({ nodePair: pair })).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  const rows = MEASURED_THROUGHPUT_ROWS.map(r => ({ ...r, nodePairs: [patternOfPair(pair)] }))
  assert.equal(estimateThroughput(facts({ nodePair: pair }), rows).kind, ESTIMATE_KIND.ESTIMATED)
  assert.ok(rows[0].nodePairs.every(p => pairMatches(p, pair)))
})

test('a node declared moving finds no row (the rows were measured still); since S4 undeclared finds none either', () => {
  const pal = pairOf(node('conveyor', 'arranged'), node('pallet', 'stacked'))
  assert.equal(estimateThroughput(facts({ nodePair: pal, moving: true })).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  assert.equal(estimateThroughput(facts({ nodePair: pal, moving: false })).kind, ESTIMATE_KIND.ESTIMATED)
  assert.equal(estimateThroughput(facts({ nodePair: pal, moving: null })).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
})

// ── Through the transfer (what the panel reads) ─────────────────────────────

const scene = (fromNode, toNode) => [
  { id: 'base', name: 'base', parentId: null, robotRole: 'base', robotModel: ROBOT_MODEL_ID.UR20,
    transfers: [{ from: 'a', to: 'b', steps: [] }] },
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

test('resolveTransfers carries the derived name — and, only when it cannot be derived, the names still possible', () => {
  const still = (k, a) => node(k, a, { moving: false })
  const objs = scene(still('conveyor', 'arranged'), still('pallet', 'stacked'))
  const [t] = resolveTransfers(objs[0], objs)
  assert.equal(t.taskName.name, 'palletize')
  assert.equal(t.possibleNames, null)
  assert.equal('agreement' in t, false)
  assert.equal(transferEstimates(robotOf(objs), objs, geometry)[0].estimate.kind, ESTIMATE_KIND.ESTIMATED)
  const half = scene(still('conveyor', 'arranged'), null)
  const [u] = resolveTransfers(half[0], half)
  assert.equal(u.taskName.state, TASK_NAME_STATE.UNDERIVABLE)
  assert.deepEqual(u.possibleNames.map(n => n.name), ['palletize', 'cageCartLoading'])
})

test('S4: nodes undeclared → no estimate (the task no longer stands in for them)', () => {
  const objs = scene(null, null)
  const [e] = transferEstimates(robotOf(objs), objs, geometry)
  assert.equal(e.estimate.kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  assert.equal(e.estimate.conditions.nodePair, null)
})
