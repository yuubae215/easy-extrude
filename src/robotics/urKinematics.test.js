/** ADR-224 — the form of the arm: which side the shoulder, the elbow and the wrist are on. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFormOf, forwardKinematics, inverseKinematics, sameForm } from './urKinematics.js'

const { dh } = JSON.parse(readFileSync(new URL('../../fixtures/cross-language/ur5e-inverse-kinematics.json', import.meta.url), 'utf8'))

test('the ways to reach one place differ in their form, each of the eight in its own', () => {
  let eight = 0
  for (const q1 of [-2, 0.3, 1.9]) for (const q3 of [-1.6, 1.1]) for (const q5 of [-1.4, 0.8]) {
    const forms = inverseKinematics(dh, forwardKinematics(dh, [q1, -1.2, q3, -0.7, q5, 0.4])).map(q => armFormOf(dh, q))
    if (forms.length === 8) eight++
    forms.forEach((a, i) => forms.forEach((b, k) => assert.equal(sameForm(a, b), i === k)))
  }
  assert.ok(eight > 0)
})

test('turning the base, or any joint a full turn, is no change of form; an arm on the border is of both', () => {
  const q = [0.3, -1.2, 1.1, -0.7, 0.8, 0.4], form = armFormOf(dh, q)
  assert.ok(sameForm(form, armFormOf(dh, [q[0] + 3, ...q.slice(1)])))
  q.forEach((_, i) => assert.ok(sameForm(form, armFormOf(dh, q.map((x, k) => (k === i ? x - 2 * Math.PI : x))))))
  for (const wrist of [1, -1]) assert.ok(sameForm(armFormOf(dh, [0.3, -1.2, 1.1, -0.7, 0, 0.4]), [form[0], form[1], wrist]))
})
