/** ADR-234: does the part stay on a suction cup? The numbers are worked out by hand. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { resolveHand } from '../domain/robotHand.js'
import { questionsOf } from './ManyTrial.js'
import { validateContext } from './ContextValidator.js'
import { whyNot } from './WhyNot.js'
import { whyWords } from '../view/WhyWords.js'
import { howWords, supplyWords } from '../view/SupplyWords.js'
import { slipWords } from '../view/CycleWords.js'
import { gripCheckLines } from './SensingCheckOffers.js'
import { gripNeeded, leastFriction, loadsOnTheWay, slipOn } from '../robotics/gripLoad.js'
import { LEG } from '../robotics/cyclePath.js'
import { jawDrives, machineNumbers } from './MachineNumbers.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)), armOf = () => arm
const cell = (change = _ => {}) => { const doc = JSON.parse(read('examples/cell_suction_context.json')); change(doc); return doc }
const YES = { v_hand_length: 150, v_cup_diameter: 40, v_picture_distance: 460, v_robot_distance: 650, v_lift: 136, v_joint_speed: 100, v_joint_acceleration: 250, v_vacuum: 60 }
const finish = (steps) => { for (;;) { const s = steps.next(); if (s.done) return s.value } }
const G = 9.80665, near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`)

/** The hand still, pointing straight down (`down`) or level, the part on it with its middle that far beside the cup and that far from its rim, mm. */
const DOWN = [0, -Math.PI / 2, Math.PI / 2, -Math.PI / 2, -Math.PI / 2, 0], LEVEL = [0, -Math.PI / 2, Math.PI / 2, 0, -Math.PI / 2, 0]
const moments = (pose, { beside = 0, off = 30, acceleration = 1e-9, cup = 40 } = {}) => loadsOnTheWay({
  cycle: { legs: [{ phase: LEG.LIFT, points: [pose, pose] }], size: { x: 60, y: 60, z: 60 }, width: 60, held: { position: { x: beside, y: 0, z: off }, rotation: { x: 0, y: 0, z: 0, w: 1 } } },
  dh: arm.dh, baseRotation: { x: 0, y: 0, z: 0, w: 1 }, middle: { x: 0, y: 0, z: 0 }, mass: 1, handLength: 150, gripDepth: null, fingerWidth: null, cupDiameter: cup,
  motion: { jointSpeed: 100, jointAcceleration: 100, lineAcceleration: acceleration } })

test('hanging straight under it: the weight and what the lift adds, whatever the friction', () => {
  near(gripNeeded(moments(DOWN), 0.5).force, G, 1e-3)
  near(gripNeeded(moments(DOWN, { acceleration: 2000 }), 0.1).force, G + 2, 1e-3)
})

test('hanging beside its middle, the edge comes off first: weight plus 2M/r, and a wider cup needs less', () => {
  const all = moments(DOWN, { beside: 15 }), { force } = gripNeeded(all, 0.5)
  near(force, G + 2 * G * 15 / 20, 1e-3)
  near(gripNeeded(moments(DOWN, { beside: 15, cup: 60 }), 0.5).force, G + 2 * G * 15 / 30, 1e-3)
  assert.equal(slipOn(all, { force: force + 0.01, friction: 0.5 }), null)
  assert.deepEqual(slipOn(all, { force: force - 0.01, friction: 0.5 }), { phase: LEG.LIFT, at: 0, by: 'weight', how: 'peels' })
  assert.equal(leastFriction(all, force - 0.01).friction, Infinity, 'no friction helps')
})

test('held from the side, a slippery face slides and a rough one peels', () => {
  const all = moments(LEVEL, { off: 5 })
  near(gripNeeded(all, 0.3).force, G / 0.3, 1e-3)
  near(gripNeeded(all, 5).force, 2 * G * 5 / 20, 1e-3)
  assert.equal(slipOn(all, { force: 10, friction: 0.3 }).how, 'slides')
})

test('the sample is whole, and a wider cup or a stronger vacuum keeps the part on while the arm swings it over', () => {
  assert.equal(validateContext(cell()).valid, true)
  const asking = questionsOf(cell(), { armOf }), held = (more) => asking.answerOf('a_stays_held', { ...YES, ...more })
  assert.equal(held({}).status, 'pass')
  const weak = held({ v_vacuum: 12 }), { slip, peels } = weak.detail.held
  assert.deepEqual([weak.status, slip.how, slip.phase, slip.by, peels], ['fail', 'peels', LEG.CARRY, 'motion', true])
  assert.match(slipWords(slip), /the edge of the cup comes off/)
  assert.equal(held({ v_vacuum: 12, v_joint_acceleration: 40 }).detail.held.slip, null, 'swung over slowly it stays on')
  assert.ok(held({ v_cup_diameter: 60 }).detail.held.wanted < held({}).detail.held.wanted)
  const lines = gripCheckLines({ ...weak, kind: 'stays_held' }).join('\n')
  assert.match(lines, /the cup sucks with 15 N/)
  assert.match(lines, /peeling off/)
  assert.doesNotMatch(lines, /finger/)
})

test('in the tray it is the reason, with how much is missing; how often it works is not told', () => {
  const asking = questionsOf(cell(), { armOf }), weak = { ...YES, v_vacuum: 12 }, told = finish(asking.supply(weak))
  assert.ok(told.places.every(p => p.how === 'peels'))
  assert.equal(howWords(told.places[0]), 'the edge of the cup may come off')
  assert.match(whyWords(finish(whyNot(asking.supplyOf(weak), 0))).says, /^The cup sucks with 15\.1 N\. .* needs [\d.]+ N for the edge of the cup to stay on, 2 times what just keeps it: [\d.]+ N more\.$/)
  assert.match(supplyWords(told), /not worked out for a cup/)
})

test('the cycle waits for the vacuum; its numbers are asked for, and no kind of drive is offered', () => {
  const at = (seconds) => questionsOf(cell(d => { d.given.find(f => f.ref === 'f_vacuum_time_constant').attrs.value.value = seconds }), { armOf }).answerOf('r_cycle_time', YES).kpi
  assert.ok(at(0.4) > at(0.08) + 0.3)
  const blind = cell(d => { delete d.specification.layout.entities.find(e => e.ref === 'tcp').hand.drive })
  assert.match(questionsOf(blind, { armOf }).answerOf('r_cycle_time', YES).needs.join(), /how the vacuum of "tcp" comes/)
  assert.deepEqual(jawDrives(cell()), [])
  assert.ok(machineNumbers(cell()).some(n => n.path.startsWith('f_vacuum_delay')))
  const cup = { kind: 'suction', cupDiameter: 40 }
  assert.equal(resolveHand({ ...cup, drive: { kind: 'vacuum', timeConstant: 0.1, delay: 0 } }).state, 'declared')
  assert.equal(resolveHand({ ...cup, drive: { kind: 'pneumatic', timeConstant: 0.1, delay: 0, speed: 100 } }).state, 'malformed')
  assert.equal(resolveHand({ kind: 'parallelJaw', maxOpening: 60, drive: { kind: 'vacuum', timeConstant: 0.1, delay: 0 } }).state, 'malformed')
})
