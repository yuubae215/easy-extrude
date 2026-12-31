/** ADR-254: what a straight way asks of the joints, against the closed-form inverse followed in small steps of time. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from '../context/ArmPreconditions.js'
import { questionsOf } from '../context/ManyTrial.js'
import { robotModelById } from '../domain/robotModel.js'
import { LEG } from './cyclePath.js'
import { paceOf, wayAfter } from './cycleTiming.js'
import { forwardKinematics, inverseKinematics, wrapAngle } from './urKinematics.js'
import { jointMoments, mostOfEach, nearlyStraight, turnPerMm } from './jointLoad.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)), DEG = Math.PI / 180
const motion = { jointSpeed: 100, jointAcceleration: 250, lineSpeed: 400, lineAcceleration: 1200 }
const VALUES = { v_hand_length: 150, v_opening: 128, v_picture_distance: 460, v_robot_distance: 650, v_lift: 136, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
const cycleAt = (more) => questionsOf(JSON.parse(read('examples/cell_together_context.json')), { armOf: () => arm }).answerOf('a_can_carry', { ...VALUES, ...more }).detail.carry.cycle

/** The most of each joint on one leg, the closed-form inverse asked every millisecond and differenced. */
function followed(cycle, phase) {
  const { points } = cycle.legs.find(l => l.phase === phase), start = forwardKinematics(arm.dh, points[0]), goes = [LEG.DOWN, LEG.LOWER].includes(phase) ? 1 : -1
  const pace = paceOf(cycle.straight, motion.lineSpeed, motion.lineAcceleration), dt = 1e-3, n = Math.floor(pace.seconds / dt)
  let last = points[0]
  const way = Array.from({ length: n + 1 }, (_, i) => {
    const s = wayAfter(i * dt / pace.seconds, pace.ramp) * cycle.straight * goes / 1000, to = [...start]
    for (const [k, axis] of [[3, 2], [7, 6], [11, 10]]) to[k] += start[axis] * s
    const near = q => q.map((x, j) => last[j] + wrapAngle(x - last[j])), far = q => Math.max(...q.map((x, j) => Math.abs(x - last[j])))
    last = inverseKinematics(arm.dh, to).map(near).reduce((a, b) => (far(b) < far(a) ? b : a))
    return last
  })
  return points[0].map((_, j) => ({
    speed: Math.max(...way.slice(1).map((q, i) => Math.abs(q[j] - way[i][j]) / dt)) / DEG,
    acceleration: Math.max(...way.slice(2).map((q, i) => Math.abs(q[j] - 2 * way[i + 1][j] + way[i][j]) / dt ** 2)) / DEG,
  }))
}

for (const distance of [650, 700]) test(`the straight ways ask of each joint what following them in small steps of time does, robot ${distance} away`, () => {
  const cycle = cycleAt({ v_robot_distance: distance }), moments = jointMoments({ cycle, dh: arm.dh, motion })
  for (const phase of [LEG.DOWN, LEG.LIFT, LEG.LOWER, LEG.LEAVE]) {
    const want = followed(cycle, phase), got = mostOfEach(moments.filter(m => m.phase === phase))
    got.forEach((g, j) => {
      assert.ok(Math.abs(g.speed.value - want[j].speed) < 0.5 + want[j].speed * 0.01, `${phase} J${j + 1} speed ${g.speed.value} ≠ ${want[j].speed}`)
      assert.ok(Math.abs(g.acceleration.value - want[j].acceleration) < 2 + want[j].acceleration * 0.02, `${phase} J${j + 1} acceleration ${g.acceleration.value} ≠ ${want[j].acceleration}`)
    })
  }
})

test('nearer to stretched out the elbow is asked for much more, by the same hand', () => {
  const most = (d) => mostOfEach(jointMoments({ cycle: cycleAt({ v_robot_distance: d }), dh: arm.dh, motion }).filter(m => m.phase === LEG.LOWER))[2].acceleration
  const [near, far] = [650, 700].map(most)
  assert.ok(far.value > 1.5 * near.value, `${near.value} ${far.value}`)
  assert.equal(nearlyStraight(near.joints), null)
  assert.equal(nearlyStraight(far.joints).joint, 'elbow')
})

test('between the poses the leading joint does what it is told, the others their share', () => {
  const turn = { legs: [{ phase: LEG.CARRY, points: [[0, 0, 0, 0, 0, 0], [Math.PI, Math.PI / 2, 0, 0, 0, 0]] }], straight: 100 }
  const most = mostOfEach(jointMoments({ cycle: turn, dh: arm.dh, motion }))
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`)
  near(most[0].speed.value, 100); near(most[1].speed.value, 50); near(most[2].speed.value, 0)
  near(most[0].acceleration.value, 250); near(most[1].acceleration.value, 125)
  // Too short to come up to speed.
  const short = { legs: [{ phase: LEG.CARRY, points: [[0, 0, 0, 0, 0, 0], [10 * DEG, 0, 0, 0, 0, 0]] }], straight: 100 }
  near(mostOfEach(jointMoments({ cycle: short, dh: arm.dh, motion }))[0].speed.value, 50)
})

test('stretched out exactly, there is no turn that keeps the hand on its way', () => {
  assert.equal(turnPerMm(arm.dh, [0, -Math.PI / 2, 0, 0.3, 0.8, 0]), null)
})
