/** ADR-221 — one whole cycle for the values at hand: the same poses the checks answer with, and nothing touched between them. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { questionsOf } from './ManyTrial.js'
import { manyTrialSession } from './ManyTrialSession.js'
import { cycleAsked } from './CycleTrial.js'
import { composePose } from '../domain/carriedFrames.js'
import { withinJointLimits } from '../robotics/urKinematics.js'
import { forwardKinematics } from '../robotics/Kinematics.js'
import { LEG } from '../robotics/cyclePath.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf))
const YES = { v_hand_length: 195, v_opening: 128, v_picture_distance: 460, v_robot_distance: 650, v_lift: 150, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
/** The template, with changes to its checks and things more in it; `leaveOut` begins without the check on the way across, which has its own tests. */
const cell = ({ straight = 150, things = [], leaveOut = [] } = {}) => {
  const doc = JSON.parse(read('examples/cell_together_context.json'))
  doc.acceptance = doc.acceptance.filter(c => c.ref !== 'a_can_carry' && !leaveOut.includes(c.ref))
  for (const { predicate } of doc.acceptance) if ('preGraspDistance' in predicate) { if (straight === null) delete predicate.preGraspDistance; else predicate.preGraspDistance = straight }
  doc.specification.layout.entities.push(...things)
  return doc
}
const finish = (steps) => { for (;;) { const s = steps.next(); if (s.done) return s.value } }
const planOf = (doc, values = YES, more = {}) => finish(questionsOf(doc, { armOf: () => arm, ...more }).cycle(values))
const legOf = (plan, phase) => plan.cycle.legs.find(l => l.phase === phase)
/** Where the part is when the hand holds it in this pose. */
const partHeldAt = (plan, joints, handLength = 195) => {
  const f = forwardKinematics({ ...arm.body.chain, tcp: { xyz: [0, 0, handLength / 1000] } }, joints)
  return composePose({ position: { x: f.position.x * 1000, y: f.position.y * 1000, z: f.position.z * 1000 + 400 }, rotation: f.quaternion }, plan.cycle.held)
}
const near = (a, b, by, says) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < by, `${says}: ${JSON.stringify([a, b])}`)

test('the hand takes the part where it is and leaves it where it is put down, without changing its hold', () => {
  const plan = planOf(cell())
  assert.equal(plan.kind, 'way')
  assert.equal(plan.cycle.touch, null)
  assert.deepEqual([plan.robot, plan.tcp, plan.target], ['robot_base', 'tcp', 'part'])
  near(partHeldAt(plan, legOf(plan, LEG.TAKE).points[0]).position, { x: 740, y: 75, z: 380 }, 0.1, 'picked')
  near(partHeldAt(plan, legOf(plan, LEG.LET_GO).points[0]).position, plan.cycle.put.center, 0.1, 'put down')
  near(plan.cycle.put.center, { x: 650, y: 560, z: 370 }, 1e-6, 'on the conveyor')
  // Straight up: the part rises 150 mm over the spot it came from.
  near(partHeldAt(plan, legOf(plan, LEG.LIFT).points.at(-1)).position, { x: 740, y: 75, z: 530 }, 0.1, 'lifted')
  assert.ok([80, 120, 60].includes(plan.width) && plan.width <= YES.v_opening)
})

test('each leg begins where the last one ended, inside the limits, and the cycle closes', () => {
  const { legs } = planOf(cell()).cycle
  assert.deepEqual(legs.map(l => l.phase), Object.values(LEG))
  for (const [i, leg] of legs.entries()) {
    assert.deepEqual(leg.points[0], legs[(i + legs.length - 1) % legs.length].points.at(-1), leg.phase)
    for (const q of leg.points) assert.ok(withinJointLimits(q, arm.jointLimits))
  }
})

test('going higher before turning lets the part clear the tray', () => {
  assert.equal(planOf(cell({ straight: 100 })).cycle.touch.by, 'tray')
  assert.equal(planOf(cell({ straight: 150 })).cycle.touch, null)
})

const box = (ref, position, dimensions) => ({ ref, type: 'Solid', name: ref, position, dimensions })
/** Between the tray and the conveyor, clear of the arm at both. */
const wall = box('wall', { x: 900, y: 330, z: 900 }, { x: 700, y: 20, z: 1800 })

test('a wall between the two places stops the cycle: the arm does not turn over to go round it the other way', () => {
  const { touch, legs } = planOf(cell({ things: [wall] })).cycle
  assert.equal(touch.by, 'wall')
  assert.equal(legs[touch.leg].phase, LEG.CARRY)
  assert.ok(touch.at > 0 && touch.at < 1)
})

test('what only the screen shows is missed too', () => {
  const corners = [0, 1].flatMap(x => [0, 1].flatMap(y => [0, 1].map(z => ({ x: 550 + x * 700, y: 320 + y * 20, z: z * 1800 }))))
  assert.equal(planOf(cell()).cycle.touch, null)
  const { touch } = planOf(cell(), YES, { unseen: [{ name: 'fence', writable: false, corners }] }).cycle
  assert.equal(touch.by, 'fence')
})

test('no cycle is played over an answer that is no, nor without a straight way out', () => {
  assert.deepEqual(planOf(cell(), { ...YES, v_hand_length: 150, v_opening: 124 }), { kind: 'none', why: 'answers', checks: ['a_can_place'] })
  assert.deepEqual(planOf(cell({ straight: null })), { kind: 'none', why: 'no_straight', checks: ['a_can_place'] })
  assert.equal(cycleAsked(cell({ leaveOut: ['a_can_place'] })), null)
  assert.equal(questionsOf(cell({ leaveOut: ['a_can_place'] }), { armOf: () => arm }).cycle(YES), null)
})

test('its time is the requirement on the cycle time; without a picture it begins at rest', () => {
  const by = cell()
  by.requirements.find(r => r.ref === 'r_cycle_time').kpi = { name: 'cycle time', expr: '3 + v_lift / 100', unit: 's' }
  assert.deepEqual([planOf(by).seconds, planOf(by).paces], [4.5, null])
  const doc = cell({ leaveOut: ['a_camera_sees'] })
  doc.requirements = doc.requirements.filter(r => r.ref !== 'r_cycle_time')
  const plan = planOf(doc)
  assert.equal(plan.seconds, null)
  assert.equal(plan.cycle.legs[0].phase, LEG.TO_PART)
  assert.deepEqual(plan.cycle.legs[0].points[0], arm.body.rest)
})

test('the session answers a cycle for the values tried last, and drops one that is too late', async () => {
  const replies = [], ask = manyTrialSession(r => replies.push(r))
  await ask({ kind: 'open', doc: cell(), arms: { ur5e: arm }, waiting: [], unseen: [] })
  const first = ask({ kind: 'try', run: 1, values: YES, moved: null })
  await new Promise(done => setTimeout(done, 5))
  const late = ask({ kind: 'cycle', run: 0, values: YES }), asked = ask({ kind: 'cycle', run: 1, values: YES })
  await Promise.all([late, asked])
  assert.deepEqual(replies.filter(r => r.kind === 'cycle').map(r => [r.run, r.plan.kind]), [[1, 'way']])
  await ask({ kind: 'try', run: 2, values: { ...YES, v_opening: 130 }, moved: 'v_opening' })
  await first
})
