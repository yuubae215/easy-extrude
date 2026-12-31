/** ADR-255: whether the joints can do what the way asks of them, on the way `can_carry` finds. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { questionsOf } from './ManyTrial.js'
import { validateContext } from './ContextValidator.js'
import { armCheckPose, gripCheckLines } from './SensingCheckOffers.js'
import { machineNumbers } from './MachineNumbers.js'
import { LEG } from '../robotics/cyclePath.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)), armOf = () => arm
const YES = { v_hand_length: 150, v_opening: 128, v_picture_distance: 460, v_robot_distance: 650, v_lift: 136, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
const cell = (change = _ => {}) => { const doc = JSON.parse(read('examples/cell_together_context.json')); change(doc); return doc }
const motionOf = (doc) => doc.specification.layout.entities.find(e => e.ref === 'robot_base').motion
const REF = 'a_joints_keep_up'
const keep = (more, doc = cell()) => ({ kind: 'joints_keep_up', predicate: doc.acceptance.find(c => c.ref === REF).predicate, ...questionsOf(doc, { armOf }).answerOf(REF, { ...YES, ...more }) })

test('how fast each joint may turn comes with the model, in whole degrees', () => {
  assert.deepEqual(arm.jointSpeedLimits, [180, 180, 180, 360, 360, 360])
  assert.deepEqual(armFromUrdf('ur20', read(robotModelById('ur20').urdf)).jointSpeedLimits, [120, 120, 150, 210, 210, 210])
})

test('the same hand on the same straight ways: near the robot the joints keep up, stretched out the elbow does not', () => {
  const near = keep({}), far = keep({ v_robot_distance: 700 })
  assert.equal(near.status, 'pass')
  assert.equal(far.status, 'fail')
  const [no] = far.violations, { tightest } = far.detail.rates
  assert.deepEqual([no.kind, no.joint, no.what, no.limit, no.phase, no.joints], ['joint_over_limit', 3, 'acceleration', 286, LEG.LOWER, [3]])
  assert.ok(no.value > 300 && no.value < 312, `${no.value}`)
  assert.equal(tightest.near.joint, 'elbow')
  const lines = gripCheckLines(far)
  assert.match(lines[0], /^J3 would have to speed up at 306 °\/s² putting it straight down, as it sets off, over its limit of 286 °\/s²/)
  assert.match(lines[1], /the elbow is only 15° from stretched out/)
  assert.deepEqual(armCheckPose(far).joints, tightest.joints)
})

test('between the poses too: a leading joint told to speed up more than it can says no; at the limit it keeps up', () => {
  const { violations: [no], detail } = keep({ v_joint_acceleration: 300 })
  assert.deepEqual([no.what, Math.round(no.value), detail.rates.tightest.along], ['acceleration', 300, null])
  assert.equal(keep({ v_joint_acceleration: 286 }).status, 'pass')
  assert.equal(keep({ v_joint_acceleration: 287 }).status, 'fail')
  const slow = keep({ v_joint_speed: 200, v_joint_acceleration: 286 }), quick = keep({ v_joint_speed: 200, v_joint_acceleration: 4000 }, cell(d => { motionOf(d).jointAccelerationLimit = 1e9 }))
  assert.equal(slow.status, 'pass', 'no move is long enough to get to 200 °/s')
  assert.deepEqual([quick.violations[0].what, quick.violations[0].limit], ['speed', 180])
})

test('a "no" is not slower: the time of the cycle is what it was', () => {
  const time = (doc) => questionsOf(doc, { armOf }).answerOf('r_cycle_time', { ...YES, v_robot_distance: 700 }).kpi
  assert.equal(time(cell()), time(cell(d => { d.acceptance = d.acceptance.filter(c => c.ref !== REF); delete motionOf(d).jointAccelerationLimit })))
})

test('what is not said is asked for, and nothing is filled in', () => {
  const asks = (change) => { const a = keep({}, cell(change)); assert.equal(a.status, 'blocked'); assert.ok(!a.waitsForYes); return a.needs.join() }
  assert.match(asks(d => { delete motionOf(d).jointAccelerationLimit }), /may speed up at most \(°\/s²\)/)
  assert.match(asks(d => { delete motionOf(d).lineSpeed }), /straight line/)
  const alone = cell(d => { d.requirements = d.requirements.filter(r => r.ref !== 'r_cycle_time'); d.acceptance = d.acceptance.filter(c => c.ref !== 'a_can_carry') })
  assert.match(validateContext(alone, { armOf }).checkResults.find(c => c.check === REF).needs.join(), /add “can carry”/)
  const noModel = { ...arm, jointSpeedLimits: null }
  assert.match(questionsOf(cell(), { armOf: () => noModel }).answerOf(REF, YES).needs.join(), /its model does not say it/)
  assert.equal(keep({ v_opening: 124 }).waitsForYes, true)
})

test('the limit is a number of the real machine, read by this check alone; the grip is asked by the other', () => {
  const doc = cell(), numbers = machineNumbers(doc), of = (name) => numbers.find(n => n.path.startsWith(`${name}.`))
  assert.deepEqual([of('f_joint_acceleration_limit').of, of('f_joint_acceleration_limit').provisional], [[REF], true])
  assert.ok(of('f_line_speed').of.includes(REF) && !of('f_part_mass').of.includes(REF))
  // Whichever of the two checks stands first in the file.
  const turned = cell(d => d.acceptance.reverse()), time = (d) => questionsOf(d, { armOf }).answerOf('r_cycle_time', YES).kpi
  assert.equal(time(turned), time(doc))
})
