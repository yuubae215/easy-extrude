/** ADR-229: every part that lies in the tray, in rows, loose in one layer, in a heap. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { layoutForChecks } from './LayoutReferences.js'
import { layoutLyingAt, lyingPlaces, NEXT_PART, sideOf, withArrangement } from './LyingPlaces.js'
import { canStand, FOR_SUPPLY, machineNumbers } from './MachineNumbers.js'
import { liesOn } from '../robotics/partPile.js'
import { questionsOf } from './ManyTrial.js'
import { manyTrialSession } from './ManyTrialSession.js'
import { validateContext } from './ContextValidator.js'
import { cycleTimeline } from '../view/CycleMotionMath.js'
import { againWords, howWords, supplyWords } from '../view/SupplyWords.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)), armOf = () => arm
const YES = { v_hand_length: 150, v_opening: 128, v_picture_distance: 460, v_robot_distance: 650, v_lift: 136, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
const tray = (doc) => doc.specification.layout.entities.find(e => e.ref === 'tray')
const cell = (arrangement, change = _ => {}) => {
  const doc = JSON.parse(read('examples/cell_together_context.json'))
  tray(doc).flowNode = withArrangement(tray(doc).flowNode, arrangement)
  change(doc)
  return doc
}
const finish = (steps) => { for (;;) { const s = steps.next(); if (s.done) return s.value } }
const lying = (doc) => lyingPlaces(layoutForChecks(doc), 'part')
const near = (a, b) => Math.abs(a - b) < 1e-6

test('rows go both ways from the drawn part, a gap apart, the drawn one first', () => {
  const doc = cell('arranged'), layout = layoutForChecks(doc), told = lying(doc), part = layout.entities.find(e => e.ref === 'part')
  assert.deepEqual([told.holder, told.wanted, told.places.length], ['tray', null, 4])
  const [a, b] = told.places
  assert.ok(['x', 'y', 'z'].every(k => near(a.stand.position[k], part.position[k])))
  assert.ok(near(a.stand.position.x - b.stand.position.x, part.dimensions.x + 40))
  // The one that is asked stands under its name; all the others are there to be touched.
  const at = layoutLyingAt(layout, 'part', told, b)
  assert.equal(at.entities.length, layout.entities.length + 3)
  assert.equal(new Set(at.entities.map(e => e.ref)).size, at.entities.length)
})

test('loose parts are all inside the tray, the drawn one first; in one layer flat, in a heap on each other and leaning', () => {
  const layout = layoutForChecks(cell('bulk')), { innerDimensions: { x, y } } = layout.entities.find(e => e.ref === 'tray'), part = layout.entities.find(e => e.ref === 'part')
  const flat = lying(cell('scattered')), heap = lying(cell('bulk'))
  for (const { wanted, places } of [flat, heap]) {
    assert.equal(wanted, 8)
    assert.ok(['x', 'y', 'z'].every(k => near(places[0].stand.position[k], part.position[k])))
    for (const { outline } of places) assert.ok(outline.length >= 4 && outline.every(c => Math.abs(c.x) <= x / 2 + 1e-6 && Math.abs(c.y) <= y / 2 + 1e-6))
  }
  assert.ok(flat.places.length < 8, 'no more go in one layer')
  assert.equal(new Set(flat.places.map(p => p.stand.position.z.toFixed(6))).size, 1)
  assert.equal(heap.places.length, 8)
  assert.ok(Math.max(...heap.places.map(p => p.top)) > flat.places[0].top + 60)
})

test('the map says where the robot is and where the part goes, also for a tray that is turned', () => {
  const { sides } = finish(questionsOf(cell('arranged'), { armOf }).supply(YES))
  assert.deepEqual(sides, { robot: 'left', place: 'top' })
  const quarter = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }, holder = { position: { x: 500, y: 0, z: 0 }, rotation: quarter, dimensions: { x: 400, y: 300, z: 100 } }
  assert.equal(sideOf(holder, { x: 0, y: 0, z: 0 }), 'top')
})

test('nobody said how they lie: nothing is asked; without a gap or a count it is said what is missing', () => {
  assert.equal(lying(cell(null)), null)
  assert.equal(lying(cell('stacked')), null)
  const missing = (kind, change) => finish(questionsOf(cell(kind, change), { armOf }).supply(YES)).blockedBy.join()
  assert.match(missing('arranged', d => { delete tray(d).flowNode.gap }), /how far apart/)
  assert.match(missing('bulk', d => { delete tray(d).flowNode.count }), /how many parts lie/)
  assert.match(missing('bulk', d => { tray(d).flowNode.count = 500 }), /no more than 60/)
})

test('the place changes the time and the answer; the drawn part is answered as its own checks answer it', () => {
  const asking = questionsOf(cell('arranged'), { armOf }), told = finish(asking.supply(YES))
  const times = told.places.map(p => p.seconds)
  assert.ok(Math.max(...times) - Math.min(...times) > 0.3, `${times}`)
  assert.ok(Math.abs(times[0] - asking.answerOf('r_cycle_time', YES).kpi) < 0.05, 'with the others beside it, the same way')
  assert.deepEqual([...new Set(told.places.map(p => p.how))].sort(), ['slow', 'yes'])
  assert.match(supplyWords(told), /^1 of 4 parts can be taken now and in time · .* s at the fastest, .* s at the slowest/)
  // What the requirement gives a cycle decides which are too slow.
  const patient = cell('arranged', d => { d.requirements.find(r => r.ref === 'r_cycle_time').criterion.value = 9 })
  assert.ok(finish(questionsOf(patient, { armOf }).supply(YES)).places.every(p => p.how === 'yes'))
})

test('rows too close: the fingers meet another part', () => {
  const asking = questionsOf(cell('arranged', d => { d.given.find(f => f.ref === 'f_part_gap').attrs.value.value = 12 }), { armOf })
  const told = finish(asking.supply(YES)), hit = told.places.findIndex(p => p.by === NEXT_PART)
  assert.equal(howWords(told.places[hit]), 'a finger touches another part')
  const plan = asking.planAt(YES, hit)
  assert.equal(plan.kind, 'none')
  assert.equal(plan.index, hit)
})

test('in a heap the others are in the way, and every part has something to show', () => {
  const asking = questionsOf(cell('bulk'), { armOf }), told = finish(asking.supply(YES)), { places } = told
  assert.ok(places.some(p => p.by === NEXT_PART), 'one is held shut by the others')
  const taken = places.findIndex(p => p.how === 'yes'), plan = asking.planAt(YES, taken)
  assert.ok(Math.abs(cycleTimeline(plan.cycle, plan.seconds, plan.paces).seconds - places[taken].seconds) < 1e-9)
  // The first is the drawn one, which its own checks ask alone, and get a yes.
  assert.notEqual(places[0].how, 'yes')
  const alone = cell('bulk', d => { d.given.find(f => f.ref === 'f_part_count').attrs.value.value = 1 })
  assert.deepEqual(finish(questionsOf(alone, { armOf }).supply(YES)).places.map(p => p.how), ['yes'])
  const hit = places.findIndex(p => p.how === 'touches'), stopped = asking.planAt(YES, hit)
  assert.ok(stopped.kind === 'none' ? stopped.joints.length === 6 : stopped.cycle.touch)
  assert.deepEqual([stopped.index, asking.planAt(YES, 99)], [hit, null])
  // The same count is the same heap whatever the values: a change in the answer is the values' doing.
  const better = finish(asking.supply({ ...YES, v_hand_length: 200, v_lift: 150, v_joint_acceleration: 500, v_grip_force: 100, v_robot_distance: 560 }))
  assert.deepEqual(better.places.map(p => p.outline), places.map(p => p.outline))
})

/** The parts in the order they are taken, and what is left. */
function emptied(doc, values) {
  const asking = questionsOf(doc, { armOf }), gone = []
  for (;;) {
    const plan = finish(asking.nextFromTop(values, gone))
    if (plan.kind === 'none') return { gone, left: plan.left }
    gone.push(plan.index)
  }
}

test('emptied from the top: no part is taken from under another, and taking some opens the way to others', () => {
  const doc = cell('bulk'), better = { ...YES, v_hand_length: 200, v_lift: 150, v_robot_distance: 560 }, { places } = lying(doc), size = { x: 120, y: 80, z: 60 }
  const { gone, left } = emptied(doc, better)
  assert.equal(new Set([...gone, ...left.map(l => l.index)]).size, 8)
  gone.forEach((i, k) => {
    const later = places.map((_, j) => j).filter(j => j !== i && !gone.slice(0, k).includes(j))
    assert.ok(later.every(j => !liesOn(places[j].stand, places[i].stand, size)), `${i + 1}`)
  })
  const first = finish(questionsOf(doc, { armOf }).supply(better)).places
  assert.ok(gone.length > first.filter(p => ['yes', 'slow'].includes(p.how)).length, `${gone} of ${first.map(p => p.how)}`)
  assert.ok(left.every(l => !['yes', 'slow'].includes(l.how)))
})

test('in rows all of them are taken; without a count it is said what is missing', () => {
  assert.deepEqual(emptied(cell('arranged'), YES), { gone: [0, 1, 2, 3], left: [] })
  const plan = finish(questionsOf(cell('bulk', d => { delete tray(d).flowNode.count }), { armOf }).nextFromTop(YES, []))
  assert.match(plan.blockedBy.join(), /how many parts lie/)
})

test('a weak grip drops every one of them', () => {
  const { places } = finish(questionsOf(cell('arranged'), { armOf }).supply({ ...YES, v_grip_force: 20 }))
  assert.ok(places.every(p => p.how === 'slips'))
})

test('the overview comes with the answers of a run, and one of the parts can be taken', async () => {
  const told = [], ask = manyTrialSession(m => told.push(m), async () => {}), doc = cell('arranged')
  await ask({ kind: 'open', doc, arms: { ur5e: arm }, waiting: [], unseen: [] })
  await ask({ kind: 'try', run: 1, values: YES, moved: null })
  assert.deepEqual(told.filter(m => m.kind === 'supply').map(m => m.supply.places.length), [4])
  await ask({ kind: 'cycle', run: 1, values: YES, place: 0 })
  assert.equal(told.at(-1).plan.index, 0)
})

test('the gap of the rows and the count of loose ones are numbers of the real machine, each while it is read, and no answer reads them', () => {
  const numbers = (doc) => machineNumbers(doc).filter(n => ['f_part_gap', 'f_part_count'].includes(n.path.split('.')[0])), [count] = numbers(cell('bulk'))
  assert.deepEqual(numbers(cell('arranged')).map(n => [n.path.split('.')[0], n.of]), [['f_part_gap', [FOR_SUPPLY]]])
  assert.deepEqual(numbers(cell('bulk')).map(n => [n.path.split('.')[0], n.of]), [['f_part_count', [FOR_SUPPLY]]])
  assert.ok(canStand(count, 12) && !canStand(count, 2.5) && !canStand(count, 0))
  assert.deepEqual(validateContext(cell('scattered')).errors, [])
})

const fact = (ref, value) => (d) => { d.given.find(f => f.ref === ref).attrs.value.value = value }
const again = (change, values = YES, kind = 'arranged') => finish(questionsOf(cell(kind, change), { armOf }).supply(values)).places

test('the same seed gives the same heap and the same misses, another one others; none chosen is a seed too, and it is said which', () => {
  const survey = (seed) => finish(questionsOf(cell('bulk', d => { if (seed !== null) tray(d).flowNode.seed = seed }), { armOf }).supply(YES))
  const one = survey(1), two = survey(2), none = survey(null)
  assert.deepEqual(survey(1), one)
  assert.notDeepEqual(two.places.map(p => p.outline), one.places.map(p => p.outline))
  assert.deepEqual([one.seed, survey(none.seed)], [1, none])
  assert.deepEqual(validateContext(cell('bulk', d => { tray(d).flowNode.seed = 7 })).errors, [])
})

test('picked over and over a little beside: the more it misses by, the less often it works, and a wider jaw helps', () => {
  const ok = (places) => places[0].again.ok
  const still = again(d => { for (const ref of ['f_place_spread', 'f_turn_spread', 'f_friction_spread']) fact(ref, 0)(d) })
  assert.ok(still.every(p => p.again.ok === p.again.picks && p.again.crooked === 0), 'no miss: as its checks say')
  const wide = again(fact('f_place_spread', 4))
  assert.ok(ok(again()) > ok(wide) && ok(wide) > 0)
  assert.ok(wide[0].again.lost.lands > 0)
  assert.ok(ok(again(fact('f_place_spread', 4), { ...YES, v_opening: 140 })) > ok(wide))
  assert.match(againWords(wide[0].again), /^works \d+ times of 200 · \d+: the hand comes down on the part/)
})

test('nobody said how the picks differ: it is said that this is missing, and the rest is told', () => {
  const told = finish(questionsOf(cell('arranged', d => { delete d.specification.layout.entities.find(e => e.ref === 'tcp').hand.spread }), { armOf }).supply(YES))
  assert.ok(told.places.every(p => p.again === null))
  assert.match(supplyWords(told), /how often it works is not told, for nobody said how far the hand comes beside/)
})

test('what differs from pick to pick are numbers of the real machine, read by the overview alone; nothing is a possible one', () => {
  const numbers = machineNumbers(cell('bulk')).filter(n => /_spread|_give/.test(n.path))
  assert.equal(numbers.length, 4)
  for (const n of numbers) { assert.deepEqual(n.of, [FOR_SUPPLY]); assert.ok(canStand(n, 0) && !canStand(n, -1)) }
})
