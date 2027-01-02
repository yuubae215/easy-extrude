/** ADR-273: a yes to the carrying is taken for a yes at its two ends. It has to be the answer they would have given. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { questionsOf, startOf } from './ManyTrial.js'
import { valueAt } from './TrialRange.js'
import { armFromUrdf } from './ArmPreconditions.js'
import { isPartOfCarry } from './GripPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'

const at = (/** @type {string} */ path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arms = {}, armOf = (id) => (arms[id] ??= armFromUrdf(id, at(robotModelById(id).urdf)))

/** Values that are carried, to go a little way from: of any values at all hardly one in ten is. */
const CARRIED = { cell_together_context: { v_opening: 138, v_lift: 150 }, cell_suction_context: { v_cup_diameter: 46, v_lift: 170, v_joint_acceleration: 445 } }

for (const [cell, carried_] of Object.entries(CARRIED)) {
  test(`${cell}: what a search is told is what each check says for itself`, () => {
    const doc = JSON.parse(at(`examples/${cell}.json`)), { knobs } = questionsOf(doc, { armOf }), start = { ...startOf(knobs), ...carried_ }, none = new Set()
    const searched = questionsOf(doc, { armOf }), asked = questionsOf(doc, { armOf })
    let seed = 11, carried = 0
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    for (let i = 0; i < 60; i++) {
      const values = Object.fromEntries(knobs.map(({ ref, scale }) => [ref, next() < 0.8 ? start[ref] : valueAt(scale, Math.floor(next() * ((scale.to - scale.from) / scale.step + 1)))]))
      const no = [...asked.answers(values)].filter(([, a]) => a.status !== 'pass').map(([id]) => id)
      assert.deepEqual(searched.refusals(values, none, 99).sort(), no.sort())
      if (!no.includes('a_can_carry')) carried++
    }
    assert.ok(carried >= 10 && carried < 60, `${carried} of 60 are carried: both have to be among them`)
  })
}

test('checks that ask something else than the carrying are asked for themselves', () => {
  const carry = { kind: 'can_carry', robot: 'r', target: 't', place: 'p', gripDepth: 20, preGraspDistance: { $variable: 'v' } }
  assert.ok(isPartOfCarry({ ...carry, kind: 'can_place' }, carry))
  assert.ok(isPartOfCarry({ ...carry, kind: 'can_grip', place: undefined }, carry))
  for (const other of [{ place: 'q' }, { gripDepth: 30 }, { preGraspDistance: 100 }, { clearance: 5 }, { target: 'u' }, { kind: 'stays_held' }]) assert.equal(isPartOfCarry({ ...carry, kind: 'can_place', ...other }, carry), false)
})
