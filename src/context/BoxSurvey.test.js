/** ADR-270 — what the colours of a drawn box say is what the thing gets when it is put there. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { boxCount, largestYes, placesOfBox, smallerBox, surveyBox } from './BoxSurvey.js'
import { writeBox } from './DrawnRange.js'
import { knobsOf, questionsOf, startOf } from './ManyTrial.js'
import { manyTrialSession } from './ManyTrialSession.js'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const armOf = id => armFromUrdf(id, read(robotModelById(id).urdf))
const BOX = { x: [-60, 60], y: [-70, 70], height: [260, 420] }, SIDES = ['v_tray_x', 'v_tray_y', 'v_bench_height']
const YES = { v_opening: 128, v_lift: 136 }

test('a box is asked from far apart to close, each place once, its corners first', () => {
  const places = placesOfBox([{ from: 0, to: 80, step: 1 }, { from: 0, to: 40, step: 1 }, { from: 100, to: 140, step: 1 }])
  assert.equal(places.length, 9 * 9 * 5)
  assert.equal(new Set(places.map(String)).size, places.length)
  assert.ok(places.slice(0, 18).some(p => p.join() === '80,40,140'))
  assert.equal(placesOfBox([{ from: 0, to: 32, step: 1 }, { from: 0, to: 32, step: 1 }]).length, 17 * 17)
  // A step that does not land on the end: the end is asked about too.
  assert.ok(placesOfBox([{ from: 0, to: 9.5, step: 1 }, { from: 0, to: 9, step: 1 }]).some(p => p[0] === 9.5))
})

test('the largest box of yeses leaves every no outside', () => {
  const places = [0, 1, 2, 3].flatMap(x => [0, 1, 2].map(y => ({ at: [x, y], no: x === 3 || (x === 0 && y === 0) ? 'a' : null })))
  assert.deepEqual(largestYes(places), [[1, 2], [0, 2]])
  assert.equal(largestYes(places.map(p => ({ ...p, no: 'a' }))), null)
  assert.deepEqual(boxCount([...places, { at: [9, 9], no: 'b' }]), { asked: 13, yes: 8, most: 'a' })
  const tall = [0, 1].flatMap(x => [0, 1].flatMap(y => [0, 5, 9].map(z => ({ at: [x, y, z], no: z === 9 ? 'a' : null }))))
  assert.deepEqual(largestYes(tall), [[0, 1], [0, 1], [0, 5]])
})

test('too few yeses for a box of their own: the range goes closely around them, the next places with it', () => {
  const places = [0, 1, 2, 3, 4].flatMap(x => [0, 1, 2].map(y => ({ at: [x, y], no: x === 1 ? null : 'a' })))
  assert.deepEqual(smallerBox(places), { kind: 'around', sides: [[0, 2], [0, 2]] })
  assert.deepEqual(smallerBox(places.map(p => (p.at[0] === 2 ? { ...p, no: null } : p))), { kind: 'all', sides: [[1, 2], [0, 2]] })
  for (const no of [null, 'a']) assert.equal(smallerBox(places.map(p => ({ ...p, no }))), null)
  // Nothing smaller to go to.
  assert.equal(smallerBox(places.map(p => ({ ...p, no: [0, 2, 4].includes(p.at[0]) && p.at[1] === 1 ? null : 'a' }))), null)
})

test('the colour of a place is the answer when the thing stands there, in the sample cell', async () => {
  const doc = writeBox(JSON.parse(read('examples/cell_together_context.json')), 'tray', BOX), asking = questionsOf(doc, { armOf }), values = { ...startOf(knobsOf(doc)), ...YES }
  const knobs = SIDES.map(ref => asking.knobs.find(k => k.ref === ref)), steps = surveyBox(asking, values, knobs, new Set()), told = []
  for (let i = 0; i < 18; i++) told.push(steps.next().value)
  assert.ok(told.some(p => p.no === null) && told.some(p => p.no !== null), 'both colours are there')
  for (const { at, no } of [told.find(p => p.no === null), told.find(p => p.no !== null)]) {
    const answers = questionsOf(doc, { armOf }).answers({ ...values, ...Object.fromEntries(SIDES.map((ref, i) => [ref, at[i]])) })
    assert.equal([...answers.values()].every(a => a.status === 'pass'), no === null)
    if (no) assert.notEqual(answers.get(no).status, 'pass')
  }
})

test('the session tells the places in turn, and stops when other values are asked about', async () => {
  const doc = writeBox(JSON.parse(read('examples/cell_together_context.json')), 'tray', BOX), replies = []
  const answer = manyTrialSession(r => replies.push(r)), values = { ...startOf(knobsOf(doc)), ...YES }
  await answer({ kind: 'open', doc, arms: { ur5e: armOf('ur5e') }, waiting: [], unseen: [] })
  const first = answer({ kind: 'box', run: 1, values, sides: SIDES })
  while (!replies.some(r => r.kind === 'box')) await new Promise(done => setTimeout(done))
  const second = answer({ kind: 'box', run: 2, values, sides: [] })
  await Promise.all([first, second])
  const places = replies.filter(r => r.kind === 'box' && r.run === 1)
  assert.ok(places.length > 0 && places.every(r => r.places.length > 0 && !r.done))
})
