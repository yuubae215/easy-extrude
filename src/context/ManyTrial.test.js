/** ADR-215 — several values at once: every answer, the ranges, and what to change. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { validateContext } from './ContextValidator.js'
import { robotModelById } from '../domain/robotModel.js'
import { knobsOf, questionsOf, rangeOf, startOf, withValues } from './ManyTrial.js'
import { proposalFrom } from './TrialProposal.js'
import { manyTrialSession } from './ManyTrialSession.js'
import { changedThings } from './ValueTrial.js'
import { valuesOn } from './TrialRange.js'
import { setEntityPose } from './DocBuilder.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf))
const armOf = () => arm
const cell = () => JSON.parse(read('examples/cell_together_context.json'))
const NONE = new Set()
const run = (steps) => { for (;;) { const s = steps.next(); if (s.done) return s.value } }
const START = { v_hand_length: 150, v_opening: 124, v_picture_distance: 460, v_robot_distance: 650, v_lift: 100, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
const statuses = (asking, values) => Object.fromEntries([...asking.answers(values)].map(([id, a]) => [id, a.status]))

/** Two values and arithmetic only: quick enough to ask at every place. */
const sums = ({ limit = 100, floor = 70 } = {}) => ({
  version: 'context/0.6', given: [], decisions: [{ ref: 'd', resolves: ['v_a', 'v_b'], nominals: { v_a: 10, v_b: 10 } }],
  variables: [{ ref: 'v_a', unit: 'mm', domain: [0, 100] }, { ref: 'v_b', unit: 'mm', domain: [0, 100] }],
  requirements: [
    { ref: 'r_sum', kpi: { name: 'sum', expr: 'v_a + v_b' }, criterion: { op: '<=', value: limit }, constrains: ['v_a', 'v_b'] },
    { ref: 'r_a', kpi: { name: 'a', expr: 'v_a' }, criterion: { op: '>=', value: floor }, constrains: ['v_a'] },
    { ref: 'r_b', constrains: ['v_b'], admissible: { source: 'stated', interval: [20, 60] } },
  ],
})

test('it begins with what is decided, and asks every requirement and check', () => {
  const doc = cell(), asking = questionsOf(doc, { armOf })
  assert.deepEqual(startOf(asking.knobs), START)
  assert.deepEqual(statuses(asking, START), {
    r_detail: 'pass', r_part_off_its_spot: 'pass', r_fingers_stay_stiff: 'pass', r_cycle_time: 'blocked',
    a_hand_fits: 'pass', a_camera_sees: 'pass', a_can_grip: 'fail', a_can_place: 'fail', a_can_carry: 'fail', a_stays_held: 'blocked', a_joints_keep_up: 'blocked',
  })
  const undecided = { ...doc, decisions: [] }
  assert.equal(startOf(knobsOf(undecided)).v_opening, 110, 'nobody decided it: the middle of 60–160')
})

test('a kept answer is the one the document would give: same as reading the whole document anew', () => {
  const doc = cell(), asking = questionsOf(doc, { armOf })
  // One value at a time from one place to the next, so that every kept answer is used by a neighbour.
  const walk = [START, { v_hand_length: 195 }, { v_opening: 128 }, { v_picture_distance: 300 }, { v_robot_distance: 880 }, { v_lift: 150 }, { v_robot_distance: 650 }, { v_joint_acceleration: 700 }, { v_grip_force: 80 }, { v_opening: 76 }, { v_picture_distance: 660 }, { v_hand_length: 290 }, { v_robot_distance: 410 }]
  let values = START
  for (const step of walk) {
    values = { ...values, ...step }
    const anew = validateContext(withValues(doc, values), { armOf }).checkResults
    const kept = asking.answers(values)
    for (const { check, status, violations } of anew) {
      assert.equal(kept.get(check).status, status, `${check} at ${JSON.stringify(values)}`)
      assert.deepEqual(kept.get(check).violations, violations)
    }
  }
})

test('the green range is what asking one by one says, for each value while the others stay', () => {
  const asking = questionsOf(sums(), { armOf: null }), values = { v_a: 72, v_b: 25 }
  for (const knob of asking.knobs) {
    const ranges = run(rangeOf(asking, values, knob, NONE))
    for (const value of valuesOn(knob.scale)) {
      const yes = asking.refusals({ ...values, [knob.ref]: value }, NONE).length === 0
      assert.equal(ranges.some(r => value >= r.from && value <= r.to), yes, `${knob.ref} ${value} in ${JSON.stringify(ranges)}`)
    }
  }
  assert.deepEqual(run(rangeOf(asking, values, asking.knobs[0], NONE)), [{ from: 70, to: 75 }])
  assert.deepEqual(run(rangeOf(asking, { ...values, v_b: 40 }, asking.knobs[0], NONE)), [], 'the other value moved, and none is left')
})

test('with an arm in it: the edges found are edges', () => {
  const asking = questionsOf(cell(), { armOf }), values = { ...START, v_hand_length: 195, v_opening: 128, v_lift: 140, v_joint_speed: 180, v_joint_acceleration: 500, v_grip_force: 90 }
  const knob = asking.knobs.find(k => k.ref === 'v_opening')
  // So quick that the time lets both through; that a joint cannot speed up like that is another check's to say.
  const others = new Set(['a_joints_keep_up'])
  const ranges = run(rangeOf(asking, values, knob, others))
  assert.equal(ranges.length, 2, 'the open fingers meet the tray in between')
  const yes = value => asking.refusals({ ...values, v_opening: value }, others).length === 0
  for (const { from, to } of ranges) {
    assert.ok(yes(from) && yes(to))
    if (from > knob.scale.from) assert.ok(!yes(from - knob.scale.step))
    if (to < knob.scale.to) assert.ok(!yes(to + knob.scale.step))
  }
})

test('what is proposed says yes to everything, no smaller set of changes does, and none is moved farther than it has to be', () => {
  const doc = cell(), asking = questionsOf(doc, { armOf })
  const found = run(proposalFrom(asking, START, NONE, doc.requirements))
  assert.equal(found.kind, 'found')
  assert.deepEqual(found.changed, ['v_opening', 'v_lift'])
  assert.deepEqual(asking.refusals(found.values, NONE), [])
  for (const knob of asking.knobs) assert.deepEqual(run(rangeOf(asking, START, knob, NONE)), [], `${knob.ref} alone does not do it`)
  for (const ref of found.changed) {
    const { step } = asking.knobs.find(k => k.ref === ref).scale
    const nearer = { ...found.values, [ref]: found.values[ref] - Math.sign(found.values[ref] - START[ref]) * step }
    assert.notDeepEqual(asking.refusals(nearer, NONE), [], `${ref} one step nearer`)
  }
})

test('the value somebody just moved stays where it was put while one or two others are enough; else it is told by being among the changes', () => {
  const doc = cell(), asking = questionsOf(doc, { armOf })
  const yes = { ...START, v_hand_length: 181, v_opening: 128, v_lift: 136 }
  assert.deepEqual(asking.refusals(yes, NONE), [])
  const near = { ...yes, v_robot_distance: 525 }
  const around = run(proposalFrom(asking, near, NONE, doc.requirements, 'v_robot_distance'))
  assert.deepEqual(around, { kind: 'found', values: around.values, changed: around.changed, stay: 'v_robot_distance' })
  assert.equal(around.values.v_robot_distance, 525)
  assert.deepEqual(asking.refusals(around.values, NONE), [])
  // Beyond what any picture is sharp at: only the picture's own distance can give.
  const far = run(proposalFrom(asking, { ...yes, v_picture_distance: 520 }, NONE, doc.requirements, 'v_picture_distance'))
  assert.ok(far.changed.includes('v_picture_distance'))
  assert.deepEqual(asking.refusals(far.values, NONE), [])
})

test('with no answer: which requirement has to give and how little; giving it is enough', () => {
  const doc = sums({ limit: 60 })
  const none = run(proposalFrom(questionsOf(doc, { armOf: null }), { v_a: 10, v_b: 10 }, NONE, doc.requirements))
  assert.equal(none.kind, 'none')
  assert.ok(none.tried > 60)
  const { requirement, kpi, values } = none.concession
  const given = structuredClone(doc)
  given.requirements.find(r => r.ref === requirement).criterion.value = kpi
  assert.deepEqual(questionsOf(given, { armOf: null }).refusals(values, NONE), [])
  // Two that cannot both hold, and no number of one requirement that would do.
  const stuck = sums({ limit: 60 })
  stuck.requirements.push({ ref: 'r_b2', constrains: ['v_b'], admissible: { source: 'stated', interval: [70, 90] } })
  assert.equal(run(proposalFrom(questionsOf(stuck, { armOf: null }), { v_a: 10, v_b: 10 }, NONE, stuck.requirements)).concession, null)
})

test('a trial never touches the document, and moves a thing however its place names the value', () => {
  const doc = sums()
  doc.specification = { layout: { version: 'layout/1.0', entities: [
    { ref: 'one', name: 'one', type: 'Solid', position: { x: { $variable: 'v_a' }, y: 0, z: 0 }, dimensions: { x: 1, y: 1, z: 1 } },
    { ref: 'two', name: 'two', type: 'Solid', position: { x: { $decision: 'd.v_a' }, y: 0, z: 0 }, dimensions: { x: 1, y: 1, z: 1 } },
    { ref: 'still', name: 'still', type: 'Solid', position: { x: 5, y: 0, z: 0 }, dimensions: { x: 1, y: 1, z: 1 } },
  ] } }
  const before = JSON.stringify(doc)
  const moved = changedThings(doc, withValues(doc, { v_a: 33, v_b: 10 }))
  assert.deepEqual(moved.map(t => [t.ref, t.shape.position.x]), [['one', 33], ['two', 33]])
  assert.equal(JSON.stringify(doc), before)
})

test('a check asks with a value too: undecided it cannot tell and says which; one it cannot ask with is no answer', () => {
  const doc = cell()
  const { checkResults, valid } = validateContext({ ...doc, decisions: [] }, { armOf })
  assert.equal(valid, true)
  const sees = checkResults.find(c => c.check === 'a_camera_sees')
  assert.equal(sees.status, 'blocked')
  assert.match(sees.needs.join(), /v_picture_distance/)
  const asking = questionsOf(doc, { armOf })
  assert.equal(asking.answerOf('a_camera_sees', { ...START, v_picture_distance: 0 }).status, 'blocked')
  const waiting = questionsOf(doc, { armOf, waiting: ['a_can_grip'] })
  assert.ok(!waiting.questions.some(q => q.id === 'a_can_grip'), 'one that waits for a fact is not asked here')
})

test('the session answers the newest values only, everything first, then the ranges, the moved one last', async () => {
  const replies = []
  const ask = manyTrialSession(r => replies.push(r))
  const doc = sums()
  await ask({ kind: 'open', doc, arms: {}, waiting: [], unseen: [] })
  await Promise.all([ask({ kind: 'try', run: 1, values: { v_a: 1, v_b: 1 }, moved: null }), ask({ kind: 'try', run: 2, values: { v_a: 10, v_b: 25 }, moved: 'v_a' })])
  assert.deepEqual(replies.map(r => [r.run, r.kind, r.ref]), [[2, 'answers', undefined], [2, 'range', 'v_b'], [2, 'range', 'v_a'], [2, 'proposal', undefined]])
  assert.deepEqual(replies[3].proposal, { kind: 'found', values: { v_a: 70, v_b: 25 }, changed: ['v_a'], stay: 'v_a' })
  await ask({ kind: 'try', run: 3, values: { v_a: 70, v_b: 30 }, moved: null })
  assert.equal(replies.at(-1).proposal, null, 'nothing to propose when everything says yes')
})

test('what has no answer whatever the value is counted apart, not as a no', async () => {
  const doc = sums()
  doc.requirements.push({ ref: 'r_opaque', kpi: { name: 'x', expr: 'f(v_a)' }, criterion: { op: '>=', value: 1 }, constrains: ['v_a', 'v_b'] })
  const replies = []
  const ask = manyTrialSession(r => replies.push(r))
  await ask({ kind: 'open', doc, arms: {}, waiting: [], unseen: [] })
  await ask({ kind: 'try', run: 1, values: { v_a: 70, v_b: 30 }, moved: null })
  assert.deepEqual(replies[0].open, ['r_opaque'])
  assert.equal(replies.at(-1).proposal, null)
})

test('the bench top tilted, the tray and the part lean with it, and the answers are about them there (ADR-231)', () => {
  const values = { ...START, v_opening: 128, v_lift: 136 }, half = -10 * Math.PI / 180
  const tilted = setEntityPose(cell(), 'bench_top', { rotation: { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) } })
  const held = (doc) => { const { status, violations } = questionsOf(doc, { armOf }).answers(values).get('a_stays_held'); return [status, violations.map(v => v.kind)] }
  assert.deepEqual(held(cell()), ['pass', []])
  assert.deepEqual(held(tilted), ['fail', ['slips']], 'the weight now pulls along the fingers too')
})

test('every example that has values to move can be opened; what cannot be computed says so and the rest answers (Issue 619)', () => {
  const opened = []
  for (const file of readdirSync(new URL('../../examples/', import.meta.url)).filter(f => f.endsWith('_context.json'))) {
    const doc = JSON.parse(read(`examples/${file}`))
    const knobs = knobsOf(doc)
    if (knobs.length === 0) continue
    const answers = questionsOf(doc, { armOf }).answers(startOf(knobs))
    const moved = new Set(knobs.map(k => k.ref))   // a region is decided on the Floor tab
    for (const q of doc.requirements ?? []) if (q.constrains.every(v => moved.has(v))) assert.ok(answers.get(q.ref)?.status, `${file}: ${q.ref}`)
    opened.push(file)
  }
  assert.ok(opened.includes('cell_conflict_context.json'))

  const conflict = JSON.parse(read('examples/cell_conflict_context.json'))
  const solverOnly = conflict.requirements.filter(r => /motion_time/.test(r.kpi?.expr)).map(r => r.ref)
  assert.equal(solverOnly.length, 1)
  const said = questionsOf(conflict, { armOf }).answers(startOf(knobsOf(conflict))).get(solverOnly[0])
  assert.equal(said.status, 'blocked')
  assert.match(said.needs[0], /formula that can be computed/)
  assert.ok([...questionsOf(conflict, { armOf }).answers(startOf(knobsOf(conflict))).values()].some(a => a.status !== 'blocked'))
})

test('a value fixed is moved by no proposal, and one let go may be again', async () => {
  const replies = [], ask = manyTrialSession(r => replies.push(r)), last = () => replies.at(-1).proposal
  await ask({ kind: 'open', doc: sums(), arms: {}, waiting: [], unseen: [] })
  await ask({ kind: 'try', run: 1, values: { v_a: 10, v_b: 25 }, moved: null })
  assert.deepEqual([last().kind, last().changed], ['found', ['v_a']])
  const before = replies.length
  await ask({ kind: 'fix', fixed: ['v_a'] })
  assert.deepEqual(replies.slice(before).map(r => r.kind), ['proposal'], 'no value moved: only the proposal is asked again')
  assert.ok(last().kind === 'none' || !last().changed.includes('v_a'))
  await ask({ kind: 'fix', fixed: ['v_a', 'v_b'] })
  assert.deepEqual([last().kind, last().tried], ['none', 0])
  // It holds for the values tried after it, also for the one that was moved.
  await ask({ kind: 'fix', fixed: ['v_a'] })
  await ask({ kind: 'try', run: 2, values: { v_a: 12, v_b: 25 }, moved: 'v_a' })
  assert.ok(last().kind === 'none' || !last().changed.includes('v_a'))
  await ask({ kind: 'fix', fixed: [] })
  assert.deepEqual([last().kind, last().changed], ['found', ['v_a']])
})

test('the search ends when its time is up, and says so', async () => {
  const replies = [], ask = manyTrialSession(r => replies.push(r), undefined, 0)
  await ask({ kind: 'open', doc: sums(), arms: {}, waiting: [], unseen: [] })
  await ask({ kind: 'fix', fixed: ['v_a'] })
  await ask({ kind: 'try', run: 1, values: { v_a: 1, v_b: 1 }, moved: null })
  assert.deepEqual(replies.at(-1).proposal, { kind: 'none', tried: 0, concession: null, stopped: true })
  // With nothing fixed too (ADR-262 D5): with many values there may be nothing to find for hours.
  await ask({ kind: 'fix', fixed: [] })
  assert.equal(replies.at(-1).proposal.kind === 'none' && replies.at(-1).proposal.stopped, true)
})
