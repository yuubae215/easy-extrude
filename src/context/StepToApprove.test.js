/** ADR-211 — which proposed value is approved next on the way to settling a variable. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { validateContext } from './ContextValidator.js'
import { approvedDecisionRefs, projectResolutionOrder, RESOLUTION, stepToApprove } from './PersonaProjection.js'

const step = (ref, variables, resolution, dependsOn = []) =>
  ({ ref, variables, dependsOn, resolution, resolvedBy: resolution === RESOLUTION.UNRESOLVED ? null : `d_${ref}` })
const { PROPOSED, RESOLVED, UNRESOLVED } = RESOLUTION
const next = (order, variable) => {
  const at = stepToApprove(order, variable)
  return at && [at.step.ref, at.left]
}

test('the shipped conflict sample: the single value first, then the joint one, then nothing', () => {
  const doc = JSON.parse(readFileSync(new URL('../../examples/cell_conflict_context.json', import.meta.url), 'utf8'))
  const at = (variable) => {
    const found = stepToApprove(projectResolutionOrder(doc, validateContext(doc), { approvedRefs: approvedDecisionRefs(doc) }), variable)
    return found && [found.step.resolvedBy, found.left]
  }
  for (const variable of ['v_camera_standoff', 'v_robot_base_x']) assert.deepEqual(at(variable), ['d_standoff', 1], variable)
  doc.decisions[0].status = 'agreed'
  assert.deepEqual(at('v_camera_standoff'), ['d_cell_joint', 0])
  doc.decisions[1].status = 'agreed'
  assert.equal(at('v_camera_standoff'), null)
})

test('nothing to approve: no step, all settled, or nobody proposed a value for what comes first', () => {
  assert.equal(next([], 'a'), null)
  assert.equal(next([step('1', ['b'], PROPOSED)], 'a'), null)
  assert.equal(next([step('1', ['a'], RESOLVED)], 'a'), null)
  assert.equal(next([step('1', ['a'], UNRESOLVED)], 'a'), null)
  assert.equal(next([step('1', ['b'], UNRESOLVED), step('2', ['a', 'b'], PROPOSED, ['1'])], 'a'), null)
})

test('what is left stops where nobody proposed a value, and a loop of dependencies ends', () => {
  assert.deepEqual(next([step('1', ['a'], PROPOSED), step('2', ['a', 'b'], UNRESOLVED, ['1']), step('3', ['a'], PROPOSED, ['2'])], 'a'), ['1', 0])
  assert.deepEqual(next([step('1', ['a'], PROPOSED, ['2']), step('2', ['b'], PROPOSED, ['1'])], 'a'), ['2', 1])
})
