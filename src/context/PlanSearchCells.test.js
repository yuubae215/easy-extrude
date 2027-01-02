/** ADR-273 on the two sample cells, with the arm: three plans at least, each asked again from nothing. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { questionsOf, startOf } from './ManyTrial.js'
import { plansFrom, withPlan } from './PlanSearch.js'
import { inOrder } from './PlanOrder.js'
import { proposalFrom } from './TrialProposal.js'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'

const at = (/** @type {string} */ path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arms = {}, armOf = (id) => (arms[id] ??= armFromUrdf(id, at(robotModelById(id).urdf)))
const run = (steps) => { for (;;) { const n = steps.next(); if (n.done) return n.value } }

for (const cell of ['cell_together_context', 'cell_suction_context']) {
  test(`${cell}: three plans that pass, in three orders, the first as it is proposed today`, () => {
    const doc = JSON.parse(at(`examples/${cell}.json`)), asking = questionsOf(doc, { armOf }), start = startOf(asking.knobs)
    const open = new Set([...asking.answers(start)].filter(([, a]) => a.status === 'blocked' && !a.waitsForYes).map(([id]) => id))
    let plans = []
    for (const plan of plansFrom(asking, start, open, doc.requirements)) {
      if (plan) plans = withPlan(plans, plan)
      if (plans.length === 3) break
    }
    assert.equal(plans.length, 3)
    assert.deepEqual(inOrder(plans, 'few')[0].values, run(proposalFrom(asking, start, open, doc.requirements)).values)
    for (const { values, seconds } of plans) {
      const again = questionsOf(doc, { armOf })
      assert.deepEqual(again.refusals(values, open, 99), [])
      assert.equal(again.secondsOf(values), seconds)
    }
    assert.ok(inOrder(plans, 'fast')[0].seconds < plans[0].seconds)
    assert.ok(inOrder(plans, 'room')[0].room.share > plans[0].room.share)
  })
}
