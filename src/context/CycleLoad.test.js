/** ADR-228: the time of a cycle and the grip on it, on the way `can_carry` finds. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { questionsOf } from './ManyTrial.js'
import { validateContext } from './ContextValidator.js'
import { manyTrialSession } from './ManyTrialSession.js'
import { gripCheckLines } from './SensingCheckOffers.js'
import { canStand, FOR_SUPPLY, jawDrives, machineNumbers, withDriveKind, withNumber } from './MachineNumbers.js'
import { cycleFrame, cycleTimeline } from '../view/CycleMotionMath.js'
import { LEG } from '../robotics/cyclePath.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)), armOf = () => arm
const START = { v_hand_length: 150, v_opening: 124, v_picture_distance: 460, v_robot_distance: 650, v_lift: 100, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
const YES = { ...START, v_opening: 128, v_lift: 136 }
const cell = (change = _ => {}) => { const doc = JSON.parse(read('examples/cell_together_context.json')); change(doc); return doc }
const thing = (doc, ref) => doc.specification.layout.entities.find(e => e.ref === ref)
const timeOf = (doc, values) => questionsOf(doc, { armOf }).answerOf('r_cycle_time', values)
const heldOf = (doc, values) => questionsOf(doc, { armOf }).answerOf('a_stays_held', values)
const finish = (steps) => { for (;;) { const s = steps.next(); if (s.done) return s.value } }

test('the time is what its parts come to, and the cycle is played in it, leg by leg', () => {
  const asking = questionsOf(cell(), { armOf }), { kpi, parts, status } = asking.answerOf('r_cycle_time', YES)
  assert.equal(status, 'pass')
  assert.ok(Math.abs(Object.values(parts).reduce((a, b) => a + b, 0) - kpi) < 1e-9)
  assert.equal(parts.picture, 0.4)
  // Four straight ways of 136 mm at 400 mm/s and 1200 mm/s²: each just over the 133 mm it takes to reach that speed.
  assert.ok(Math.abs(parts.lines - 4 * (136 / 400 + 400 / 1200)) < 1e-9)
  const plan = finish(asking.cycle(YES)), timeline = cycleTimeline(plan.cycle, plan.seconds, plan.paces)
  assert.ok(Math.abs(timeline.seconds - kpi) < 1e-9)
  // No joint is ever faster than told on a move between the places, and one of them gets there.
  const carry = timeline.legs.find(l => l.phase === LEG.CARRY)
  let most = 0
  for (let i = 0; i < 200; i++) {
    const [a, b] = [i, i + 1].map(k => cycleFrame(timeline, carry.start + k / 200.001 * carry.length).joints)
    most = Math.max(most, ...a.map((x, j) => Math.abs(b[j] - x) / (carry.length / 200.001) * 180 / Math.PI))
  }
  assert.ok(most <= 100 + 1e-6 && most > 60, `${most}`)
})

test('the values hang together: faster needs a stronger grip, a wider opening costs time, a stronger grip saves some', () => {
  const doc = cell(), asking = questionsOf(doc, { armOf })
  const time = more => asking.answerOf('r_cycle_time', { ...YES, ...more }).kpi, held = more => asking.answerOf('a_stays_held', { ...YES, ...more })
  assert.ok(time({ v_joint_acceleration: 800 }) < time({}))
  assert.equal(held({}).status, 'pass')
  assert.equal(held({ v_joint_acceleration: 800 }).status, 'fail')
  assert.equal(held({ v_joint_acceleration: 800, v_grip_force: 90 }).status, 'pass')
  assert.ok(time({ v_opening: 140 }) > time({}))
  assert.ok(time({ v_grip_force: 120 }) < time({}))
  // Not said how often the needed force: the fingers are waited for until their force has settled.
  const without = cell(d => { d.acceptance = d.acceptance.filter(c => c.ref !== 'a_stays_held') })
  assert.ok(timeOf(without, YES).kpi > time({}))
})

test('air or a motor: the same time constant gives another time', () => {
  const electric = cell(d => { thing(d, 'tcp').hand.drive.kind = 'electric' })
  assert.ok(timeOf(electric, YES).kpi > timeOf(cell(), YES).kpi, 'the motor also has to come up to speed')
  const slower = cell(d => { d.given.find(f => f.ref === 'f_grip_time_constant').attrs.value.value = 0.2 })
  assert.ok(timeOf(slower, YES).kpi > timeOf(cell(), YES).kpi)
})

test('the way that was found is kept while a speed or a force is tried', () => {
  const asking = questionsOf(cell(), { armOf })
  const first = asking.answerOf('a_can_carry', YES)
  assert.equal(asking.answerOf('a_can_carry', { ...YES, v_joint_speed: 60, v_joint_acceleration: 700, v_grip_force: 140 }), first)
})

test('what is not said is asked for by name, and nothing is filled in', () => {
  const asks = (change, of = heldOf) => { const a = of(cell(change), YES); assert.equal(a.status, 'blocked'); assert.ok(!a.waitsForYes); return a.needs.join() }
  assert.match(asks(d => { delete thing(d, 'part').mass }), /the mass of "part"/)
  assert.match(asks(d => { delete thing(d, 'part').centerOfMass }), /centre of mass/)
  assert.match(asks(d => { delete thing(d, 'tcp').hand.hold }), /presses \(N\)/)
  assert.match(asks(d => { delete thing(d, 'robot_base').motion.jointAcceleration }), /speeds up \(°\/s²\)/)
  assert.match(asks(d => { delete d.acceptance.find(c => c.ref === 'a_stays_held').predicate.safety }), /how many times/)
  assert.match(asks(d => { delete thing(d, 'tcp').hand.drive }, timeOf), /time constant/)
  assert.match(asks(d => { delete thing(d, 'robot_base').motion }, timeOf), /how fast the leading joint turns/)
  const alone = cell(d => { d.requirements = d.requirements.filter(r => r.ref !== 'r_cycle_time'); d.acceptance = d.acceptance.filter(c => c.ref !== 'a_can_carry') })
  assert.match(validateContext(alone, { armOf }).checkResults.find(c => c.check === 'a_stays_held').needs.join(), /add “can carry”/)
})

test('what cannot be told only because another check says no is not given up on', async () => {
  const doc = cell(), replies = [], ask = manyTrialSession(r => replies.push(r))
  assert.equal(timeOf(doc, START).waitsForYes, true)
  assert.equal(heldOf(doc, START).waitsForYes, true)
  await ask({ kind: 'open', doc, arms: { ur5e: arm }, waiting: [], unseen: [] })
  const going = ask({ kind: 'try', run: 1, values: START, moved: null })
  while (!replies.length) await new Promise(done => setTimeout(done, 5))
  assert.deepEqual(replies[0].open, [])
  await ask({ kind: 'try', run: 2, values: { ...START, v_lift: 101 }, moved: null })
  await going
})

test('the words say how hard, how hard it has to be, and what asks for it', () => {
  const doc = cell(), row = values => ({ kind: 'stays_held', ...heldOf(doc, values) })
  assert.match(gripCheckLines(row(YES)).join(' · '), /each finger presses with 50 N, and \d+ N is needed: \d+ N to just keep it, times 2 · most is asked while carrying it across/)
  assert.equal(row({ ...YES, v_grip_force: 20 }).violations[0].kind, 'slips')
})

test('a requirement measured on something that is no way to carry is an error', () => {
  const bad = cell(d => { d.requirements.find(r => r.ref === 'r_cycle_time').kpi.measuredBy = 'a_can_grip' })
  assert.match(validateContext(bad, { armOf }).errors.join(), /measuredBy "a_can_grip"/)
  assert.deepEqual(validateContext(cell(), { armOf }).errors, [])
})

test('the numbers of the real machine: which answers stand on each, and measured they are no longer provisional', () => {
  const doc = cell(), numbers = machineNumbers(doc), by = name => numbers.find(n => n.path.startsWith(`${name}.`))
  assert.equal(numbers.length, doc.given.length - 1, 'how many lie loose is not asked where they lie in rows')
  assert.ok(numbers.every(n => n.provisional))
  assert.deepEqual(by('f_part_mass').of, ['r_cycle_time', 'a_stays_held', FOR_SUPPLY])
  assert.deepEqual(by('f_grip_time_constant').of, ['r_cycle_time', FOR_SUPPLY], 'no check on a pose reads it')
  assert.ok(canStand(by('f_grip_delay'), 0) && !canStand(by('f_part_mass'), 0) && !canStand(by('f_grip_delay'), -1) && !canStand(by('f_part_mass'), NaN))
  const { path } = by('f_part_mass'), after = withNumber(doc, path, 1.6, true)
  assert.deepEqual([doc.given[0].attrs.value.value, doc.given[0].status], [0.8, 'assumed'], 'the document it came from is as it was')
  const now = machineNumbers(after).find(n => n.path === path)
  assert.deepEqual([now.value, now.provisional, now.unit], [1.6, false, 'kg'])
  assert.equal(machineNumbers(withNumber(after, path, 1.7, false)).find(n => n.path === path).provisional, true, 'only tried')
  const [light, heavy] = [doc, after].map(d => heldOf(d, YES).detail.held.force)
  assert.ok(Math.abs(heavy / light - 2) < 1e-9)
})

test('air changed for a motor: what was measured on the one is provisional again, the rest stays', () => {
  const doc = machineNumbers(cell()).reduce((d, n) => withNumber(d, n.path, n.value, true), cell())
  const [{ ref, kind }] = jawDrives(doc), after = withDriveKind(doc, ref, 'electric')
  assert.deepEqual([kind, jawDrives(after)[0].kind, jawDrives(doc)[0].kind], ['pneumatic', 'electric', 'pneumatic'])
  assert.deepEqual(machineNumbers(after).filter(n => n.provisional).map(n => n.path.split('.')[0]).sort(), ['f_grip_delay', 'f_grip_speed', 'f_grip_time_constant'])
  assert.deepEqual(validateContext(after, { armOf }).errors, [])
  assert.notEqual(timeOf(after, YES).kpi, timeOf(doc, YES).kpi)
})

test('less and less friction: the answer and the cycle that is played say the same of the part', () => {
  const ask = friction => {
    const doc = cell(d => { d.given.find(f => f.ref === 'f_friction').attrs.value.value = friction }), asking = questionsOf(doc, { armOf })
    const held = asking.answerOf('a_stays_held', YES), plan = finish(asking.cycle(YES)), timeline = cycleTimeline(plan.cycle, plan.seconds, plan.paces, plan.slip)
    return { held: held.detail.held, words: gripCheckLines({ kind: 'stays_held', ...held })[0], plan, timeline, last: cycleFrame(timeline, timeline.end) }
  }
  const { friction } = ask(0.3).held
  assert.ok(friction.safe > friction.keeps && friction.keeps > friction.lifts)
  const margin = ask(friction.keeps * 1.01)
  assert.deepEqual([margin.plan.slip, margin.timeline.stops], [null, false])
  assert.match(margin.words, /less than the margin/)
  const drops = ask(friction.keeps * 0.99)
  assert.deepEqual([drops.plan.slip.phase, drops.plan.slip.by, drops.last.phase], ['carry', 'motion', 'carry'])
  assert.ok(drops.plan.slip.fall > 100 && drops.plan.slip.fall < 200, 'down to what is under it, not to the floor')
  assert.ok(Math.abs(drops.last.fallen - drops.plan.slip.fall) < 1e-6)
  const stays = ask(friction.lifts * 0.99)
  assert.deepEqual([stays.plan.slip.phase, stays.plan.slip.by, stays.last.partAt], ['lift', 'weight', 'pick'])
  assert.match(stays.words, /not lifted/)
  assert.equal(stays.timeline.end, stays.timeline.legs.find(l => l.phase === 'carry').start, 'the hand goes up without it, and no farther')
})
