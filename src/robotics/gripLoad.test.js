/** ADR-228: how hard the fingers have to press, against cases worked out by hand. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from '../context/ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { gripNeeded as needIn, leastFriction, leastToLift, loadsOnTheWay, meanRadius, slipOn } from './gripLoad.js'
import { LEG } from './cyclePath.js'
import { solutionsForFlange } from './gripSurvey.js'

const G = 9.80665
const arm = armFromUrdf('ur5e', readFileSync(new URL(`../../${robotModelById('ur5e').urdf}`, import.meta.url), 'utf8'))
const NO_TURN = { x: 0, y: 0, z: 0, w: 1 }, base = { position: { x: 0, y: 0, z: 0 }, rotation: NO_TURN }
/** The hand points this way at a place of its own; the first joint turns the whole arm about the upright. */
const poseOf = (z, x) => solutionsForFlange({ dh: arm.dh, jointLimits: null }, base, { origin: { x: 500, y: 0, z: 400 }, x, z })[0]
const DOWN = poseOf({ x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 })
const LEVEL = poseOf({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })
/** A part held in its middle: 30 mm deep in the fingers, whose own middle is there too. */
const cycle = (legs) => ({ legs, size: { x: 80, y: 60, z: 30 }, width: 80, held: { position: { x: 0, y: 0, z: -15 }, rotation: NO_TURN } })
const usual = { dh: arm.dh, baseRotation: NO_TURN, middle: { x: 0, y: 0, z: 0 }, mass: 1, friction: 0.5, handLength: 150, gripDepth: 30, fingerWidth: 20, motion: { jointSpeed: 1e-3, jointAcceleration: 1e-3, lineAcceleration: 1e-6 } }
const gripNeeded = ({ friction, ...o }) => needIn(loadsOnTheWay(o), friction)
const near = (a, b, by) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`)
const still = pose => [{ phase: LEG.LIFT, points: [pose, pose] }]

test('the mean distance of a rectangle from its middle, against adding it up', () => {
  for (const [a, b] of [[1, 1], [20, 30], [5, 60]]) {
    let sum = 0
    for (let i = 0; i < 400; i++) for (let k = 0; k < 400; k++) sum += Math.hypot(((i + 0.5) / 400 - 0.5) * a, ((k + 0.5) / 400 - 0.5) * b)
    near(meanRadius(a, b), sum / 160000, 1e-4 * Math.max(a, b))
  }
})

test('held in its middle and lifted: weight and acceleration over two fingers and the friction', () => {
  near(gripNeeded({ ...usual, cycle: cycle(still(DOWN)) }).force, G / 2 / 0.5, 1e-3)
  const fast = gripNeeded({ ...usual, cycle: cycle(still(DOWN)), motion: { ...usual.motion, lineAcceleration: 2000 } })
  near(fast.force, (G + 2) / 2 / 0.5, 1e-3)
  near(fast.twist, 0, 1e-6)
})

test('held away from its middle with the hand level: the weight also turns it between the fingers', () => {
  const off = gripNeeded({ ...usual, middle: { x: 0, y: 0, z: 20 }, cycle: cycle(still(LEVEL)) })
  const r = meanRadius(0.02, 0.03)
  near(off.slide, G / 2, 1e-3)
  near(off.twist, G * 0.02 / 2 / r, 1e-3)
  near(off.force, Math.hypot(G / 2, G * 0.02 / 2 / r) / 0.5, 1e-3)
  // Off to one finger's side it tips: one finger takes more of it, and the friction less twist.
  const tipped = gripNeeded({ ...usual, middle: { x: 20, y: 0, z: 0 }, cycle: cycle(still(LEVEL)) })
  near(tipped.twist, 0, 1e-6)
  near(tipped.slide, G / 2 + G * 0.02 / 0.08, 1e-3)
})

test('swung round the upright: the pull outwards is the speed squared times the distance', () => {
  // The first joint alone, at its speed for most of the way; the jaw closes along the swing, so the pull is along the faces.
  const to = [DOWN[0] + 1.2, ...DOWN.slice(1)], w = 2
  const need = gripNeeded({ ...usual, cycle: cycle([{ phase: LEG.CARRY, points: [DOWN, to] }]), motion: { jointSpeed: w * 180 / Math.PI, jointAcceleration: 1e4, lineAcceleration: 1 } })
  const out = w * w * 0.5
  // While speeding up the closing direction is pushed as well: half of m·a·r off one finger.
  const sped = 1e4 * Math.PI / 180 * 0.5
  assert.equal(need.phase, LEG.CARRY)
  // Twist: the part is sped round with the hand, by its own moment of inertia about the upright only, which is not the closing line.
  const least = sped / 2 + Math.hypot(G / 2, out / 2) / 0.5
  assert.ok(need.force >= least - 1e-2 && need.force < least * 1.1, `${need.force} for ${least}`)
})

test('more friction or a slower move needs less', () => {
  const legs = [{ phase: LEG.CARRY, points: [DOWN, [DOWN[0] + 1, ...DOWN.slice(1)]] }]
  const ask = (more, motion) => gripNeeded({ ...usual, ...more, cycle: cycle(legs), motion: { jointSpeed: 90, jointAcceleration: 300, lineAcceleration: 1000, ...motion } }).force
  assert.ok(ask({ friction: 0.6 }) < ask({}))
  assert.ok(ask({}, { jointAcceleration: 200 }) < ask({}))
  assert.ok(ask({ mass: 2 }) > 1.99 * ask({}))
})

test('less and less friction: first it drops on the way, then it slips out of the lift, then its weight alone is too much', () => {
  const legs = [{ phase: LEG.LIFT, points: [DOWN, DOWN] }, { phase: LEG.CARRY, points: [DOWN, [DOWN[0] + 1.2, ...DOWN.slice(1)]] }]
  const { friction: _, ...o } = usual
  const moments = loadsOnTheWay({ ...o, cycle: cycle(legs), motion: { jointSpeed: 180, jointAcceleration: 400, lineAcceleration: 1000 } }), force = 20
  const at = friction => slipOn(moments, { force, friction })
  const keeps = leastFriction(moments, force), lift = (G + 1) / 2 / force
  near(leastToLift(moments, force), G / 2 / force, 1e-3)
  assert.equal(keeps.phase, LEG.CARRY)
  assert.ok(keeps.friction > lift)
  assert.equal(at(keeps.friction * 1.001), null)
  assert.deepEqual([at(keeps.friction * 0.999).phase, at(keeps.friction * 0.999).by], [LEG.CARRY, 'motion'])
  assert.deepEqual(at(lift * 0.999), { phase: LEG.LIFT, at: 0, by: 'motion', how: 'slides' })
  assert.deepEqual(at(G / 2 / force * 0.999), { phase: LEG.LIFT, at: 0, by: 'weight', how: 'slides' })
  near(needIn(moments, keeps.friction).force, force, 1e-6)
  assert.ok(moments.every((m, i) => i === 0 || m.phase !== moments[i - 1].phase || m.at >= moments[i - 1].at), 'in the order they come')
})
