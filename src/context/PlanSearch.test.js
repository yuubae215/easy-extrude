/** ADR-273: several plans, every one of them a yes to everything, each with the room it really has. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { questionsOf } from './ManyTrial.js'
import { plansFrom, WAY, withPlan } from './PlanSearch.js'
import { proposalFrom } from './TrialProposal.js'
import { manyTrialSession } from './ManyTrialSession.js'

const DOC = /** @type {any} */ ({
  version: 'context/0.7', given: [],
  decisions: [{ ref: 'd', resolves: ['v_a', 'v_b'], nominals: { v_a: 10, v_b: 90 } }],
  variables: [{ ref: 'v_a', unit: 'mm', domain: [0, 100] }, { ref: 'v_b', unit: 'mm', domain: [0, 100] }],
  requirements: [
    { ref: 'r_a', kpi: { name: 'a', expr: 'v_a' }, criterion: { op: '>=', value: 40 }, constrains: ['v_a'] },
    { ref: 'r_sum', kpi: { name: 'sum', expr: 'v_a + v_b' }, criterion: { op: '<=', value: 140 }, constrains: ['v_a', 'v_b'] },
  ],
})
const START = { v_a: 10, v_b: 90 }, none = new Set()
const asking = () => questionsOf(DOC, { armOf: null })
const all = (steps) => [...steps].filter(p => p !== undefined)
const run = (steps) => { for (;;) { const n = steps.next(); if (n.done) return n.value } }
/** How far the tightest value may be off, asked one step after another: slow, and nothing to get wrong. */
const roomAsked = (q, values) => Math.min(...q.knobs.flatMap(({ ref, scale }) => [-1, 1].flatMap(way => {
  for (let i = 1; ; i++) {
    const value = values[ref] + way * i * scale.step
    if (value < scale.from - 1e-9 || value > scale.to + 1e-9) return []
    if (q.refusals({ ...values, [ref]: value }, none).length) return [(i - 1) * scale.step / (scale.to - scale.from)]
  }
})))

test('the first is what is proposed anyway; every plan is all yes; each after it has something the first lacks', () => {
  const q = asking(), plans = all(plansFrom(q, START, none, DOC.requirements)), first = run(proposalFrom(q, START, none, DOC.requirements))
  assert.deepEqual(plans[0].values, first.values)
  assert.ok(plans.length > 1)
  for (const p of plans) {
    assert.deepEqual(q.refusals(p.values, none, 9), [])
    assert.ok(Math.abs(p.room.share - roomAsked(q, p.values)) < 1e-6, `${JSON.stringify(p)} ${roomAsked(q, p.values)}`)
    assert.equal(p.seconds, null)   // nothing here measures a cycle
  }
  assert.equal(plans[0].room.share, 0)
  assert.deepEqual(plans[0].room.tight[0], { ref: 'v_a', by: 0, way: 'down' })
  assert.ok(plans.at(-1).room.share > 0.05)
})

test('values that all say yes already are the first plan, with nothing changed', () => {
  const from = { v_a: 45, v_b: 90 }, [first] = all(plansFrom(asking(), from, none, DOC.requirements))
  assert.deepEqual(first.values, from)
  assert.deepEqual(first.changed, [])
})

test('a fixed value is moved by no plan, nor one that was just moved where the others do', () => {
  for (const p of all(plansFrom(asking(), START, none, DOC.requirements, { fixed: ['v_b'] }))) assert.equal(p.values.v_b, 90)
  const moved = { v_a: 80, v_b: 90 }, plans = all(plansFrom(asking(), moved, none, DOC.requirements, { stay: 'v_a' }))
  assert.ok(plans.length)
  for (const p of plans) assert.equal(p.values.v_a, 80)
})

test('no plan where nothing passes', () => {
  const none_ = { ...DOC, requirements: [...DOC.requirements, { ref: 'r_no', kpi: { name: 'n', expr: 'v_a' }, criterion: { op: '>=', value: 500 }, constrains: ['v_a'] }] }
  assert.deepEqual(all(plansFrom(questionsOf(none_, { armOf: null }), START, none, none_.requirements)), [])
})

test('a plan that is better in nothing is left out; those it beats go, but not the first, nor one that is looked at', () => {
  const plan = (changes, share, seconds) => /** @type {any} */ ({ changed: Array(changes).fill('v'), room: { share }, seconds })
  const first = plan(2, 0, 5), rough = plan(4, 0.02, 5), good = plan(4, 0.05, 4.9), worse = plan(5, 0.01, 5)
  assert.deepEqual(withPlan([first, rough], good), [first, good])
  assert.deepEqual(withPlan([first, rough], good, p => p === rough), [first, rough, good])
  const list = [first, good]
  assert.equal(withPlan(list, worse), list)
  assert.deepEqual(withPlan([first], plan(2, 0.1, 4)).length, 2)
})

test('the session tells each plan as it is found, then that no more come', async () => {
  const replies = [], ask = manyTrialSession(r => replies.push(r))
  await ask({ kind: 'open', doc: DOC, arms: {}, waiting: [], unseen: [] })
  await ask({ kind: 'plans', run: 7, values: START, moved: null, fixed: [] })
  const plans = replies.filter(r => r.kind === 'plan').map(r => r.plan)
  assert.deepEqual(plans, all(plansFrom(asking(), START, none, DOC.requirements)))
  assert.deepEqual(replies.at(-1), { kind: 'plans', run: 7, stopped: false })
})

test('the two ways on, each gone alone from the first plan, tell what one search of both tells', () => {
  const both = all(plansFrom(asking(), START, none, DOC.requirements)), room = all(plansFrom(asking(), START, none, DOC.requirements, { ways: [WAY.ROOM] }))
  const fast = all(plansFrom(asking(), START, none, DOC.requirements, { ways: [WAY.FAST], first: room[0] }))
  assert.deepEqual([...room, ...fast], both)
})

test('a proposal that is known already is the first plan, and is not looked for once more', () => {
  const proposed = run(proposalFrom(asking(), START, none, DOC.requirements)).values
  assert.deepEqual(all(plansFrom(asking(), START, none, DOC.requirements, { proposed })), all(plansFrom(asking(), START, none, DOC.requirements)))
})
