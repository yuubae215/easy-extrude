import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VALID_PREDICATE_KINDS } from '../context/ContextDslSchema.js'
import { ANSWER_GROUPS, answerGroups, checkNameInGroup } from './AnswerGroups.js'

const check = (ref, kind, status = 'pass') => ({ ref, kind, status })
const number = (ref, kpi, status = 'pass') => ({ ref, status, requirement: { ref, kpi } })
const bar = {
  requirements: [number('r_time', { measuredBy: 'a_carry' }, 'blocked'), number('r_px', { shows: { picture: 'pixels_per_mm', check: 'a_see' } }), number('r_other', { name: 'cost' }), number('r_stated', undefined)],
  checks: [check('a_see', 'camera_sees'), check('a_grip', 'can_grip', 'fail'), check('a_carry', 'can_carry')], open: [],
}

test('every kind of check has a group and a name in it', () => {
  for (const kind of VALID_PREDICATE_KINDS) {
    assert.ok(checkNameInGroup({ kind }))
    assert.equal(answerGroups({ requirements: [], checks: [check('a', kind)], open: [] }).length, 1)
  }
  assert.throws(() => checkNameInGroup({ kind: 'other' }), /undeclared/)
})

test('a number stands with what it is read from, and no answer is lost or told twice', () => {
  const groups = answerGroups(bar), refs = groups.flatMap(g => g.answers.map(a => a.ref))
  assert.deepEqual(groups.map(g => [g.name, g.answers.map(a => a.ref)]), [['Camera', ['r_px', 'a_see']], ['Arm', ['r_time', 'a_grip', 'a_carry']], ['Cell', ['r_other', 'r_stated']]])
  assert.deepEqual([...refs].sort(), [...bar.requirements, ...bar.checks].map(r => r.ref).sort())
  assert.ok(groups.every(g => ANSWER_GROUPS.includes(g.name)))
})

test('a no is told before what cannot be told, and what no value answers is not counted', () => {
  const arm = (more) => answerGroups({ ...bar, ...more }).find(g => g.name === 'Arm')
  assert.deepEqual([arm({}).status, arm({}).yes, arm({}).asked], ['fail', 1, 3])
  const open = arm({ open: ['r_time'], checks: bar.checks.map(c => ({ ...c, status: 'pass' })) })
  assert.deepEqual([open.status, open.yes, open.asked], ['blocked', 2, 2])
})

test('an answer that changes moves neither a group nor an answer', () => {
  const where = b => answerGroups(b).map(g => [g.name, g.answers.map(a => a.ref)])
  assert.deepEqual(where({ ...bar, checks: bar.checks.map(c => ({ ...c, status: 'blocked' })) }), where(bar))
})
