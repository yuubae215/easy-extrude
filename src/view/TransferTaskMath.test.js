/**
 * TransferTaskMath — the task-name line under a transfer's row (ADR-181 S3/S4).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { taskNameLine } from './TransferTaskMath.js'
import { taskNameOf, namesStillPossible, TASK_NAME_STATE } from '../domain/transferTask.js'

const node = (kind, arrangement) => ({ flowNode: { kind, arrangement } })
/** A row as `resolveTransfers` makes it: the possible names only when the name cannot be derived. */
const row = (from, to, extra = {}) => {
  const taskName = taskNameOf(from, to)
  const possibleNames = taskName.state === TASK_NAME_STATE.UNDERIVABLE ? namesStillPossible(from, to) : null
  return { taskName, possibleNames, moving: null, steps: null, ...extra }
}

test('named: the name, said as derived, with its modifiers beside it — no suggestion', () => {
  const l = taskNameLine(row(node('conveyor', 'arranged'), node('pallet', 'stacked'), { moving: true, steps: ['inspect'] }))
  assert.equal(l.text, 'palletize — from the nodes · a node moves · inspect between')
  assert.equal(l.suggestion, null)
  assert.equal('caution' in l, false, 'no task to disagree with since ADR-181 S4')
})

test('unnamed: said as the combination — no suggestion (the pair is declared; there is nothing to fill in)', () => {
  const l = taskNameLine(row(node('conveyor', 'bulk'), node('pallet', 'stacked')))
  assert.equal(l.text, 'no name for conveyor (bulk) → pallet (stacked) — said as the combination')
  assert.equal(l.suggestion, null)
})

test('S4 Q2 (a) underivable: names what is undeclared, and the names what IS declared still allows', () => {
  const l = taskNameLine(row({ id: 'a' }, { flowNode: { kind: 'pallet' } }))
  assert.equal(l.text, 'no name from the nodes — undeclared: from node, to arrangement')
  assert.equal(l.suggestion,
    'could be palletize (from conveyor or fixture (arranged) → to pallet (stacked)), or repalletize (from pallet (stacked) → to pallet (stacked))'
    + ' — declare it on the nodes to derive the name (suggestion)')
})

test('S4 Q2 (a) underivable: nothing declared lists no names; a declaration no name allows says so', () => {
  assert.equal(taskNameLine(row(null, null)).suggestion,
    'declare kind and arrangement on both nodes to derive the name — any of the task names could fit (suggestion)')
  assert.equal(taskNameLine(row({ flowNode: { kind: 'machine' } }, null)).suggestion,
    'no task name fits what the nodes declare — once declared, it is said as the combination (suggestion)')
})

test('a state with no sentence throws (原則 #31)', () => {
  assert.throws(() => taskNameLine({ taskName: { state: 'guessed' }, possibleNames: null }), /no sentence/)
})
