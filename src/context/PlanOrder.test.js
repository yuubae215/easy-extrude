/** ADR-273: an order says which plan stands first, and nothing else. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inOrder, orderOf, orderToAsk, PLAN_ORDERS, planOrderIssues, withOrder } from './PlanOrder.js'
import { asksTheSame } from './ValueSets.js'
import { unknownFields } from './UnknownFields.js'

const plan = (name, changes, share, seconds, moved = 1) => /** @type {any} */ ({ name, values: { v: name }, changed: Array.from({ length: changes }, (_, i) => `v${i}`), moved, room: { share, tight: [] }, seconds })
const few = plan('few', 1, 0, 5.7), room = plan('room', 4, 0.1, 5.5), fast = plan('fast', 6, 0.02, 4.6), middle = plan('middle', 3, 0.05, 5.6)
const found = [few, fast, room, middle]
const names = (plans) => plans.map(p => p.name)

test('each order puts another plan first, keeps every one of them, and leaves the list it was given alone', () => {
  assert.deepEqual(names(inOrder(found, 'few')), ['few', 'middle', 'room', 'fast'])
  assert.deepEqual(names(inOrder(found, 'room')), ['room', 'middle', 'fast', 'few'])
  assert.deepEqual(names(inOrder(found, 'fast')), ['fast', 'room', 'middle', 'few'])
  assert.deepEqual(names(found), ['few', 'fast', 'room', 'middle'])
  assert.throws(() => inOrder(found, /** @type {any} */ ('best')), /undeclared/)
})

test('the same in what decides: the fewer changes, then the smaller ones; no time at all leaves the fewest first', () => {
  assert.deepEqual(names(inOrder([plan('far', 2, 0, 5, 0.9), plan('near', 2, 0, 5, 0.1), plan('one', 1, 0, 5)], 'room')), ['one', 'near', 'far'])
  assert.deepEqual(names(inOrder([plan('two', 2, 0.1, null), plan('one', 1, 0, null)], 'fast')), ['one', 'two'])
})

test('it is asked only about a plan that another order puts first', () => {
  assert.equal(orderToAsk(found, fast, 'few'), 'fast')
  assert.equal(orderToAsk(found, room, 'few'), 'room')
  assert.equal(orderToAsk(found, few, 'few'), null)
  assert.equal(orderToAsk(found, middle, 'few'), null)
  assert.equal(orderToAsk(found, undefined, 'few'), null)
  assert.equal(orderToAsk([few], few, 'fast'), null)
})

test('the document keeps one order; without one the fewest changes come first, and no answer depends on it', () => {
  const doc = /** @type {any} */ ({ version: 'context/0.7', variables: [] }), kept = withOrder(doc, 'fast')
  assert.equal(orderOf(doc), 'few')
  assert.equal(orderOf(null), 'few')
  assert.equal(orderOf(kept), 'fast')
  assert.ok(asksTheSame(doc, kept))
  for (const o of PLAN_ORDERS) assert.deepEqual(planOrderIssues(withOrder(doc, o)), [])
  assert.equal(planOrderIssues({ ...doc, planOrder: 'best' }).length, 1)
  assert.deepEqual(unknownFields(kept), [])
})
