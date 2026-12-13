/**
 * TransferTaskMath — the task-name line under a transfer's row (ADR-181 S3).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { taskNameLine } from './TransferTaskMath.js'
import { taskNameOf, taskAgreement } from '../domain/transferTask.js'

const node = (kind, arrangement) => ({ flowNode: { kind, arrangement } })
const row = (from, to, task = null, extra = {}) => {
  const taskName = taskNameOf(from, to)
  return { taskName, agreement: taskAgreement(taskName, task), task, moving: null, steps: null, ...extra }
}

test('named: the name, said as derived, with its modifiers beside it', () => {
  const l = taskNameLine(row(node('conveyor', 'arranged'), node('pallet', 'stacked'), 'palletize', { moving: true, steps: ['inspect'] }))
  assert.equal(l.text, 'palletize — from the nodes · a node moves · inspect between')
  assert.equal(l.caution, null)
  assert.equal(l.suggestion, null)
})

test('unnamed: said as the combination', () => {
  assert.equal(taskNameLine(row(node('conveyor', 'bulk'), node('pallet', 'stacked'))).text,
    'no name for conveyor (bulk) → pallet (stacked) — said as the combination')
})

test('underivable: names what is undeclared; with a task, the reverse lookup is offered as a suggestion', () => {
  const l = taskNameLine(row({ id: 'a' }, { flowNode: { kind: 'pallet' } }, 'palletize'))
  assert.equal(l.text, 'no name from the nodes — undeclared: from node, to arrangement')
  assert.equal(l.suggestion, 'palletize would be: from conveyor or fixture (arranged) → to pallet (stacked) — declare it on the nodes to derive the name (suggestion)')
  assert.equal(taskNameLine(row(null, null)).suggestion, null)
})

test('a task that disagrees with the nodes is said, with which one the estimate reads', () => {
  assert.equal(taskNameLine(row(node('pallet', 'stacked'), node('pallet', 'stacked'), 'palletize')).caution,
    'the nodes say repalletize, the task says palletize — the estimate reads the nodes')
  assert.match(taskNameLine(row(node('conveyor', 'bulk'), node('pallet', 'stacked'), 'palletize')).caution,
    /the nodes say an unnamed combination \(conveyor \(bulk\) → pallet \(stacked\)\), the task says palletize/)
})

test('a state with no sentence throws (原則 #31)', () => {
  assert.throws(() => taskNameLine({ taskName: { state: 'guessed' }, agreement: 'notComparable', task: null }), /no sentence/)
})
