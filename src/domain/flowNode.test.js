import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FLOW_NODE_KINDS, FLOW_NODE_ARRANGEMENTS, FLOW_NODE_FIELDS,
  flowNodeIssues, normalizeFlowNode, flowNodeOf, withFlowNodeField,
} from './flowNode.js'

test('the vocabulary is the six kinds and four arrangements ADR-181 (D2/D3) and ADR-229 name', () => {
  assert.deepEqual([...FLOW_NODE_KINDS], ['pallet', 'conveyor', 'container', 'cageCart', 'fixture', 'machine'])
  assert.deepEqual([...FLOW_NODE_ARRANGEMENTS], ['stacked', 'scattered', 'bulk', 'arranged'])
  assert.deepEqual([...FLOW_NODE_FIELDS], ['kind', 'arrangement', 'gap', 'count', 'seed', 'friction', 'moving'])
})

test('absent = not a node; {} = a node with every field undeclared (two different nothings)', () => {
  assert.equal(flowNodeOf({}), null)
  assert.equal(flowNodeOf({ flowNode: null }), null)
  assert.deepEqual(flowNodeOf({ flowNode: {} }), { kind: null, arrangement: null, gap: null, count: null, seed: null, friction: null, moving: null })
})

test('each field is its own fact — the kind fills in nothing (D3, 原則 #31)', () => {
  assert.deepEqual(flowNodeOf({ flowNode: { kind: 'conveyor' } }), { kind: 'conveyor', arrangement: null, gap: null, count: null, seed: null, friction: null, moving: null })
  assert.deepEqual(flowNodeOf({ flowNode: { kind: 'conveyor', arrangement: 'bulk', moving: true } }),
    { kind: 'conveyor', arrangement: 'bulk', gap: null, count: null, seed: null, friction: null, moving: true })
  // "stopped" is a declaration, not the reading of an absence
  assert.equal(flowNodeOf({ flowNode: { moving: false } }).moving, false)
  assert.equal(flowNodeOf({ flowNode: { kind: 'pallet' } }).moving, null)
})

test('an unknown word or field is refused with the reason, never dropped', () => {
  assert.match(flowNodeIssues({ kind: 'shelf' }).join(), /"shelf" is not a node kind/)
  assert.match(flowNodeIssues({ arrangement: 'random' }).join(), /"random" is not an arrangement/)
  assert.match(flowNodeIssues({ gap: 0 }).join(), /gap must be a number > 0/)
  assert.match(flowNodeIssues({ count: 2.5 }).join(), /count must be a whole number > 0/)
  assert.match(flowNodeIssues({ seed: -1 }).join(), /seed must be a whole number/)
  assert.match(flowNodeIssues({ moving: 'yes' }).join(), /true or false/)
  assert.match(flowNodeIssues({ task: 'palletize' }).join(), /no field "task"/)
  assert.match(flowNodeIssues([]).join(), /must be an object/)
  assert.throws(() => normalizeFlowNode({ kind: 'shelf' }), /not a node kind/)
  assert.deepEqual(flowNodeIssues(null), [])
})

test('normalize keeps only the declared fields (null = undeclared) and freezes', () => {
  const v = normalizeFlowNode({ kind: 'pallet', arrangement: null, gap: null, count: null, seed: null, friction: null, moving: false })
  assert.deepEqual({ ...v }, { kind: 'pallet', moving: false })
  assert.ok(Object.isFrozen(v))
  assert.equal(normalizeFlowNode(undefined), null)
})

test('setting one field leaves the others as they were; clearing makes it undeclared', () => {
  const a = withFlowNodeField(null, 'kind', 'pallet')
  assert.deepEqual({ ...a }, { kind: 'pallet' })
  const b = withFlowNodeField(a, 'arrangement', 'stacked')
  assert.deepEqual({ ...b }, { kind: 'pallet', arrangement: 'stacked' })
  const c = withFlowNodeField(b, 'kind', null)
  assert.deepEqual({ ...c }, { arrangement: 'stacked' })
  assert.throws(() => withFlowNodeField(b, 'task', 'x'), /no field/)
})
