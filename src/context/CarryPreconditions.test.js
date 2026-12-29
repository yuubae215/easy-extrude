/** ADR-222, ADR-223, ADR-224 — the way from where the part is taken to where it is put down, with the part in the hand. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { planFor } from './CarryPreconditions.js'
import { readHold } from './GripPreconditions.js'
import { layoutForChecks, predicateForChecks } from './LayoutReferences.js'
import { robotModelById } from '../domain/robotModel.js'
import { questionsOf, withValues } from './ManyTrial.js'
import { armCheckPose, gripCheckLines } from './SensingCheckOffers.js'
import { between, LEG, turnOf } from '../robotics/cyclePath.js'
import { armFormOf, sameForm } from '../robotics/urKinematics.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf))
const YES = { v_hand_length: 195, v_opening: 128, v_picture_distance: 460, v_robot_distance: 650, v_lift: 140, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
const LOW = { ...YES, v_lift: 100 }
/** The template, its check on the way across changed; `undefined` takes a value off. */
const cell = (more = {}) => {
  const doc = JSON.parse(read('examples/cell_together_context.json'))
  const check = doc.acceptance.find(c => c.ref === 'a_can_carry')
  check.predicate = JSON.parse(JSON.stringify({ ...check.predicate, ...more }))
  return doc
}
const askingOf = (doc, more = {}) => questionsOf(doc, { armOf: () => arm, ...more })
const answer = (doc, values, more) => {
  const said = askingOf(doc, more).answerOf('a_can_carry', values)
  return { needs: [], ...said, kind: 'can_carry', predicate: doc.acceptance.find(c => c.ref === 'a_can_carry').predicate }
}
const FREE = [LEG.TO_PART, LEG.CARRY, LEG.BACK]
const keepsItsForm = (plan) => {
  const form = armFormOf(arm.dh, plan.cycle.legs[0].points[0])
  return plan.cycle.legs.filter(l => FREE.includes(l.phase)).every(({ points: [a, b] }) =>
    Array.from({ length: 51 }, (_, i) => armFormOf(arm.dh, between(a, b, i / 50))).every(f => sameForm(form, f)))
}
const finish = (steps) => { for (;;) { const s = steps.next(); if (s.done) return s.value } }

test('lifted too little the part meets its own tray; lifted higher it gets across', () => {
  const low = answer(cell(), LOW)
  assert.equal(low.status, 'fail')
  assert.deepEqual(low.violations.map(v => [v.kind, v.by, v.part]), [['touches_on_the_way', 'tray', 'held part']])
  assert.match(gripCheckLines(low)[0], /the part in the hand touches “tray”/)
  assert.match(armCheckPose(low).words, /touches “tray” on the way across/)
  const high = answer(cell(), YES)
  assert.equal(high.status, 'pass')
  assert.ok(high.detail.example.turn <= 90)
})

test('what is answered is what the cycle shows: it stops at the same thing, and is played over a no', () => {
  for (const values of [LOW, YES, { ...LOW, v_hand_length: 230 }]) {
    const doc = cell(), said = answer(doc, values), plan = finish(askingOf(doc).cycle(values))
    assert.equal(plan.kind, 'way')
    const { touch, legs } = plan.cycle
    assert.equal(touch === null, said.status === 'pass', JSON.stringify(values))
    if (!touch) continue
    assert.equal(legs[touch.leg].phase, LEG.CARRY)
    assert.deepEqual([touch.by, touch.part], [said.violations[0].by, said.violations[0].part])
  }
})

/** The cell with its conveyor somewhere else. */
const conveyorAt = (x, y, more) => {
  const doc = cell(more)
  for (const e of doc.specification.layout.entities) {
    if (['conveyor', 'guide_left', 'guide_right'].includes(e.ref)) e.position = { ...e.position, x, y: y + e.position.y - 560 }
  }
  return doc
}

test('a place far round turns the base as far as it asks, and the arm keeps its form', () => {
  const doc = conveyorAt(-600, 560), said = answer(doc, YES)
  assert.equal(said.status, 'pass', JSON.stringify(said.violations))
  const plan = finish(askingOf(doc).cycle(YES)), [above, over] = plan.cycle.legs.find(l => l.phase === LEG.CARRY).points
  const turns = above.map((x, i) => Math.abs(over[i] - x) * 180 / Math.PI)
  assert.ok(turns[0] > 90, turns.map(Math.round).join())
  assert.equal(keepsItsForm(plan), true)
  assert.ok(gripCheckLines(said).some(l => /stay on their side all the way/.test(l)))
  // A limit on the turn says no to the same place.
  assert.equal(answer(conveyorAt(-600, 560, { maxTurn: 90 }), YES).violations[0].kind, 'turns_too_far')
})

test('where only another form of the arm reaches, no way is taken, and that is a no of its own', () => {
  const doc = cell(), pose = finish(askingOf(doc).cycle(YES)).cycle.legs[0].points[0]
  // A wrist that turns to one side only, and a picture taken with it on the other.
  const oneSided = { ...arm, jointLimits: pose.map((x, i) => (i === 4 ? (x > 0 ? [0, Math.PI] : [-Math.PI, 0]) : [-2 * Math.PI, 2 * Math.PI])).map(([min, max]) => ({ min, max })) }
  const tried = withValues(doc, YES), p = predicateForChecks(doc.acceptance.find(c => c.ref === 'a_can_carry').predicate, tried)
  const holding = readHold(p, layoutForChecks(tried), () => oneSided, { enclosed: [] })
  const from = (q) => finish(planFor(p, holding, { poses: [q], picture: true }))
  assert.ok(from(pose).cycle)
  const other = from(pose.map((x, i) => (i === 4 ? -x : x)))
  assert.deepEqual(other, { cycle: null, held: true, leastTurn: null })
  const said = { ...answer(doc, YES), status: 'fail', violations: [{ kind: 'changes_form' }] }
  assert.match(gripCheckLines({ ...said, detail: { ...said.detail, example: null } })[0], /over to its other side/)
})

test('a limit no way keeps to is a no of its own, and there is no cycle to show', () => {
  const doc = cell({ maxTurn: 10 }), none = answer(doc, YES)
  assert.equal(none.violations[0].kind, 'turns_too_far')
  assert.ok(none.violations[0].turn > 10)
  assert.match(gripCheckLines(none)[0], /10° is allowed/)
  assert.equal(armCheckPose(none), null)
  assert.equal(finish(askingOf(doc).cycle(YES)).why, 'too_far')
})

test('a yes across is a yes at both ends, and a no at an end is answered as that end', () => {
  const doc = cell(), asking = askingOf(doc)
  let yes = 0, no = 0
  for (const v_hand_length of [150, 183, 230]) for (const v_opening of [80, 124, 128]) for (const v_lift of [60, 140]) {
    const values = { ...YES, v_hand_length, v_opening, v_lift }
    const [across, ...ends] = ['a_can_carry', 'a_can_place', 'a_can_grip'].map(id => asking.answerOf(id, values))
    if (across.status === 'pass') { yes++; assert.ok(ends.every(e => e.status === 'pass')) }
    if (ends.some(e => e.status !== 'pass')) { no++; assert.equal(across.detail.carry, undefined); assert.deepEqual(across.violations, ends[0].violations) }
  }
  assert.ok(yes && no)
})

test('what is not said is asked for, and a turn that is no number is refused', () => {
  const blocked = answer(cell({ preGraspDistance: undefined }), YES)
  assert.equal(blocked.status, 'blocked')
  assert.match(blocked.needs.join(), /straight in and out/)
  assert.match(answer(cell({ maxTurn: -5 }), YES).needs.join(), /maxTurn/)
})

test('an imported shape in the way cannot be told: only the box around it is judged', () => {
  const corners = [0, 1].flatMap(x => [0, 1].flatMap(y => [0, 1].map(z => ({ x: 600 + x * 700, y: 320 + y * 20, z: z * 1800 }))))
  const said = answer(cell(), YES, { unseen: [{ name: 'fence', writable: false, corners }] })
  assert.equal(said.status, 'blocked')
  assert.match(said.needs.join(), /“?"?fence/)
})

const freeTurns = (plan) => plan.cycle.legs.filter(l => FREE.includes(l.phase)).map(l => turnOf(l.points[0], l.points[1]) * 180 / Math.PI)

test('no move of the cycle swings the arm round, not even one that ends at what it touches', () => {
  const asking = askingOf(cell())
  for (const v_hand_length of [150, 195]) for (const v_lift of [80, 100, 130, 140]) {
    const values = { ...YES, v_hand_length, v_lift }, plan = finish(asking.cycle(values)), turns = freeTurns(plan)
    // It begins in the pose the picture's own answer shows: another would be a jump of the arm.
    assert.deepEqual(plan.cycle.legs[0].points[0], asking.answerOf('a_camera_sees', values).detail.example.joints)
    assert.equal(turns.length, 3)
    assert.equal(keepsItsForm(plan), true)
    assert.ok(turns.every(t => t <= 90 + 1e-6), `hand ${v_hand_length}, lift ${v_lift}: ${turns.map(Math.round)}`)
  }
})

test('the ways from the picture and back to it are asked too, and without a yes to the picture that is said', () => {
  const values = { ...YES, v_hand_length: 150, v_lift: 136 }
  const whole = cell({ maxTurn: 37 }), alone = cell({ maxTurn: 37 })
  alone.acceptance = alone.acceptance.filter(c => c.ref !== 'a_camera_sees')
  const far = answer(whole, values), across = answer(alone, values)
  assert.equal(far.violations[0].kind, 'turns_too_far', 'across it turns 36°, to the part 39°')
  assert.equal(across.status, 'pass')
  assert.ok(gripCheckLines(across).some(l => /not looked at:.*the way to the part and back/.test(l)))
  const yes = gripCheckLines(answer(cell(), values))
  assert.ok(yes.some(l => /begins and ends where “hand_camera” takes the picture/.test(l)))
  assert.ok(!yes.some(l => /the way to the part and back/.test(l)))
  // The picture cannot be taken from so far: its own check says no, and the carrying is still answered.
  assert.equal(answer(cell(), { ...values, v_picture_distance: 690 }).detail.carry.from, null)
})

test('the part in the hand keeps the clearance to things as the arm does, and may start nearer to what it stands on', () => {
  const at = v_lift => answer(cell(), { ...YES, v_hand_length: 181, v_lift })
  assert.equal(at(136).status, 'pass')
  const { by, part } = at(132).violations[0]
  assert.deepEqual([by, part], ['tray', 'held part'], 'over the wall, but by less than the clearance')
})
