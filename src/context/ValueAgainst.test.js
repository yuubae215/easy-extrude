import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { againstOf, againstErrors, AGAINST_AXES } from './ValueAgainst.js'
import { validateContext } from './ContextValidator.js'
import { projectForm, ANSWER_KIND } from './FormProjection.js'

const robotics = () => JSON.parse(readFileSync(new URL('../../examples/cell_robotics_context.json', import.meta.url), 'utf8'))

test('Robotics Checks reads the gripper opening against the workpiece across y (ADR-195 D1)', () => {
  const doc = robotics()
  assert.deepEqual(againstOf(doc, 'f_gripper.attrs.stroke'),
    { ref: 'workpiece', axis: 'y', name: 'Workpiece', size: { x: 80, y: 40, z: 60 }, objectId: 'solid_workpiece' })
  assert.deepEqual(againstErrors(doc), [])
})

test('the stroke question carries `against`; a question without a declaration does not', () => {
  const doc = robotics()
  const form = projectForm(validateContext(doc), doc)
  const stroke = form.find(q => q.ref === 'oq_unknown_f_gripper_stroke')
  assert.equal(stroke.answerKind, ANSWER_KIND.QUANTITY)
  assert.equal(stroke.against.ref, 'workpiece')
  // Without the document nothing is guessed.
  assert.equal(projectForm(validateContext(doc)).find(q => q.ref === stroke.ref).against, undefined)
  // Without the declaration nothing is guessed either.
  delete doc.given.find(f => f.ref === 'f_gripper').against
  assert.equal(projectForm(validateContext(doc), doc).find(q => q.ref === stroke.ref).against, undefined)
})

test('a dangling thing, a bad axis, a missing attribute or a sizeless thing is a validation error', () => {
  const cases = [
    [{ stroke: { ref: 'nowhere', axis: 'y' } },  /"nowhere" is not a thing/],
    [{ stroke: { ref: 'workpiece', axis: 'w' } }, /axis "w" is not valid/],
    [{ grip: { ref: 'workpiece', axis: 'y' } },   /names an attribute the fact does not have/],
    [{ stroke: { ref: 'tcp_pick', axis: 'y' } },  /has no dimensions/],
  ]
  for (const [against, pattern] of cases) {
    const doc = robotics()
    doc.given.find(f => f.ref === 'f_gripper').against = against
    const errors = validateContext(doc).errors
    assert.ok(errors.some(e => pattern.test(e)), `expected ${pattern} in:\n${errors.join('\n')}`)
    assert.equal(againstOf(doc, 'f_gripper.attrs.stroke'), null)
  }
})

test('the axes are the keys of a Solid\'s dimensions', () => {
  assert.deepEqual([...AGAINST_AXES], ['x', 'y', 'z'])
})
