/** ADR-232: why one part in the tray cannot be taken, and what would do. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { withArrangement } from './LyingPlaces.js'
import { questionsOf } from './ManyTrial.js'
import { manyTrialSession } from './ManyTrialSession.js'
import { STOPS, whatWouldDo, whyNot } from './WhyNot.js'
import { changesTitle, changeWords, whyShort, whyWords } from '../view/WhyWords.js'
import { howWords } from '../view/SupplyWords.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)), armOf = () => arm
const YES = { v_hand_length: 150, v_opening: 128, v_picture_distance: 460, v_robot_distance: 650, v_lift: 136, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
const cell = (arrangement) => {
  const doc = JSON.parse(read('examples/cell_together_context.json')), tray = doc.specification.layout.entities.find(e => e.ref === 'tray')
  tray.flowNode = withArrangement(tray.flowNode, arrangement)
  return doc
}
const finish = (steps) => { for (;;) { const s = steps.next(); if (s.done) return s.value } }
const asking = (arrangement) => questionsOf(cell(arrangement), { armOf })
const [ROWS, LOOSE, HEAP] = ['arranged', 'scattered', 'bulk'].map(asking)
const why = (asked, index, more = {}) => finish(whyNot(asked.supplyOf({ ...YES, ...more }), index))
const sum = (rows) => rows.reduce((n, r) => n + r.ways, 0)

test('a part that can be taken has no why, nor has one that is not there', () => {
  assert.equal(why(ROWS, 0), null)
  assert.equal(why(ROWS, 99), null)
})

test('hemmed in: every way that would do alone is counted under the part it touches, by the number that is on the map', () => {
  const told = why(LOOSE, 0)
  assert.deepEqual([told.at, told.ways, told.alone, told.rows, told.gone], ['pick', 144, 8, [{ is: STOPS.TOUCHES, by: 'another part', part: 'tool finger', ways: 8, others: [1] }], [1]])
  // Taken away, that one is enough; so the survey says yes, or only too slow.
  assert.deepEqual(whyWords(told).rows, [{ ways: 8, words: 'a finger touches part 2' }])
  assert.equal(whyShort(told), 'A finger touches part 2. Enough to take out first: part 2.')
})

test('no way even alone: every way is counted once, and without which thing there would be one', () => {
  const told = why(LOOSE, 4)
  assert.equal(told.alone, 0)
  assert.equal(sum(told.rows), told.ways)
  assert.deepEqual(told.without.map(w => w.by), ['tray'])
  assert.equal(told.gone, null)
  assert.match(whyShort(told), /^The forearm link touches bench, in \d+ of 144 ways\. Without tray, \d+ would do\.$/)
})

test('taken hold of and not put down: counted where it is put down', () => {
  const told = why(HEAP, 6)
  assert.equal(told.at, 'put')
  assert.equal(sum(told.rows), told.ways)
  assert.ok(told.shared.put > 0)
  assert.match(whyWords(told).says, /None of them can put it down/)
})

test('a no of numbers says both, and no way to hold it is counted', () => {
  const slow = why(ROWS, 1), weak = why(ROWS, 0, { v_grip_force: 20 }), small = why(ROWS, 0, { v_opening: 60 })
  assert.equal(slow.short.kind, 'time')
  assert.ok(slow.short.has > slow.short.needs && slow.rows.length === 0)
  assert.equal(weak.short.kind, 'force')
  assert.ok(weak.short.needs > weak.short.has)
  assert.match(whyWords(weak).says, /press with 20 N\. .* needs [\d.]+ N, 2 times what just keeps it: [\d.]+ N more/)
  // Not "no hold reaches it": the arm was never asked.
  assert.deepEqual([small.how, small.ways, small.tooWide, small.opens], ['no_fit', 0, [120, 80, 60], 60])
  assert.equal(howWords(small), 'the hand fits none of its sides')
})

test('what would do is found, is no more than is needed, and says what it costs', () => {
  const [change, ...others] = finish(whatWouldDo(ROWS, new Set(), { ...YES, v_opening: 60 }, 0))
  assert.deepEqual([change.ref, change.how, others], ['v_opening', 'yes', []])
  assert.equal(why(ROWS, 0, { v_opening: change.value }), null)
  assert.notEqual(why(ROWS, 0, { v_opening: change.value - 0.5 }), null)
  const slow = finish(whatWouldDo(ROWS, new Set(), YES, 1)), nearer = slow.find(c => c.no.includes('a_can_carry'))
  // Speeding up alone would do for the time, and is told with what it costs: more than a joint can (ADR-255).
  assert.deepEqual(slow.find(c => c.ref === 'v_joint_acceleration').no, ['a_joints_keep_up'])
  const words = changeWords(nearer, { values: YES, knobs: ROWS.knobs, requirements: [], checks: [{ ref: 'a_can_carry', kind: 'can_carry' }] })
  assert.match(words.press, /^v_hand_length 150 → /)
  assert.match(words.but, /then no: .*can carry/)
  assert.match(changesTitle([]), /at the places tried/)   // not: there is none
})

test('the session tells what stops it first and then what would do; asked for another part, it leaves the first', async () => {
  const replies = [], ask = manyTrialSession(r => replies.push(r))
  await ask({ kind: 'open', doc: cell('arranged'), arms: { ur5e: arm }, waiting: [], unseen: [] })
  const tried = ask({ kind: 'try', run: 1, values: YES, moved: null })
  const first = ask({ kind: 'why', run: 1, values: YES, place: 3 }), second = ask({ kind: 'why', run: 1, values: YES, place: 1 })
  await Promise.all([first, second])
  await ask({ kind: 'why', run: 0, values: YES, place: 1 })   // of values that are gone
  const told = replies.filter(r => r.kind === 'why' && r.place === 1)
  assert.deepEqual(told.map(r => r.changes === null), [true, false])
  assert.ok(!replies.some(r => r.kind === 'why' && r.place === 3 && r.changes))
  ask({ kind: 'open', doc: cell('arranged'), arms: { ur5e: arm }, waiting: [], unseen: [] })
  await tried
})

test('told beside what stops the arm: what covers it from the camera, by its number; alone it is what stops it', () => {
  const both = why(HEAP, 0), only = why(HEAP, 5, { v_picture_distance: 300 })
  assert.deepEqual([both.how, both.unseen.kind, both.unseen.by, both.unseen.other, both.unseen.needs], ['touches', 'covered', 'another part', 4, 0.7])
  assert.match(whyWords(both).seen, /^Only 5 % of it is to be seen, and the camera needs 70 %: part 5 is before it\.$/)
  assert.deepEqual([only.how, only.unseen.kind, only.rows], ['unseen', 'out_of_view', []])
  assert.match(whyWords(only).says, /^The arm could take it, but the camera does not find it\. It is not whole in the picture/)
  assert.equal(whyWords(only).seen, null)
  // The value that would do is the distance of the picture.
  assert.ok(finish(whatWouldDo(HEAP, new Set(), { ...YES, v_picture_distance: 300 }, 5)).some(c => c.ref === 'v_picture_distance' && c.value > 300))
})

test('where every way across turns the arm over to its other side, that is said, and no way to hold it is counted (ADR-224)', () => {
  const o = ROWS.supplyOf(YES), [pose] = o.poses, WRIST = 4
  // A wrist that turns to one side only, and a picture taken with it on the other.
  const jointLimits = pose.map((x, i) => (i !== WRIST ? { min: -2 * Math.PI, max: 2 * Math.PI } : x > 0 ? { min: 0, max: Math.PI } : { min: -Math.PI, max: 0 }))
  const from = (q) => finish(whyNot({ ...o, armOf: () => ({ ...arm, jointLimits }), picture: null, held: null, time: null, poses: [q] }, 0))
  assert.equal(from(pose), null)
  const told = from(pose.map((x, i) => (i === WRIST ? -x : x)))
  assert.deepEqual([told.how, told.rows, told.short, told.gone], ['turns_over', [], null, null])
  assert.equal(howWords({ how: told.how }), 'the arm would have to swing round')
  assert.match(whyShort(told), /^It can be taken hold of and put down, but every way across turns/)
})
