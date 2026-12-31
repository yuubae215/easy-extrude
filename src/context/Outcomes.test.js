/** Outcomes — a result is a copy of one day, and says only what somebody or some check said (ADR-254). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { CRITERIA_ELEMENTS } from './CriteriaCatalog.js'
import { validateContext } from './ContextValidator.js'
import { manyTrialSession } from './ManyTrialSession.js'
import { knobsOf, questionsOf, startOf } from './ManyTrial.js'
import { QUOTIENT_TABLE } from './SynonymQuotient.js'
import { actualOf, draftOutcome, metIn, OUTCOME_BASIS, OUTCOME_STAGE, outcomeFrom, outcomeIssues, whyNotSave, withOutcome, withoutOutcome, withRatios } from './Outcomes.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const { DECIDED, RAN } = OUTCOME_STAGE
const NOTHING = { numbers: {}, seconds: [], holds: [] }
const heard = () => ({
  version: 'context/0.7',
  actors: [{ ref: 'ann', role: 'maintainer', endUser: true, mix: { D: 20, Q: 45, C: 15, S: 20 } }, { ref: 'bob', role: 'productionEng', endUser: true }, { ref: 'cy', role: 'developer' }],
  variables: [{ ref: 'v_a', unit: 'mm', domain: [0, 10] }, { ref: 'v_b', domain: [0, 10] }],
  requirements: [
    { ref: 'r1', by: 'cy', owner: 'ann', kpi: { name: 'takt', unit: 's' }, criterion: { op: '<=', value: 6 }, weight: 3 },
    { ref: 'r2', by: 'cy', owner: 'bob', kpi: { name: 'takt', unit: 's' }, criterion: { op: '<=', value: 5 } },
    { ref: 'r3', by: 'cy', kpi: { name: 'view width', unit: 'mm', expr: '20 * v_a' }, criterion: { op: '>=', value: 160 }, constrains: ['v_a'] },
  ],
  decisions: [{ ref: 'd1', resolves: 'conflict_v_a', nominal: 9 }],
})
const said = (more = {}) => ({ ref: 'out_1', on: '2026-12-31', project: 'Cell', stage: DECIDED, entered: {}, why: '', ...more })
const rowOf = (draft, key) => draft.rows.find(r => r.key === key)

test('every element has a line, asked for or not, and what nobody said stays blank', () => {
  const draft = draftOutcome(heard(), NOTHING)
  assert.deepEqual(draft.rows.map(r => r.key), [...CRITERIA_ELEMENTS.map(e => e.key), 'r3'])
  assert.ok(draft.rows.every(r => r.calculated === null))
  const outcome = outcomeFrom(draft, said())
  assert.deepEqual(outcome.numbers.map(n => n.element ?? n.name), ['takt', 'view width'], 'a line with neither side is not kept')
  assert.ok(outcome.numbers.every(n => !('actual' in n)))
  assert.deepEqual(metIn(outcome, 'ann'), { met: 0, missed: 0, blank: 1 })
})

test('it keeps the decided values, says which are open, and whose criteria they were', () => {
  const draft = draftOutcome(heard(), NOTHING)
  assert.deepEqual(draft.values, [{ variable: 'v_a', value: 9, unit: 'mm' }])
  assert.deepEqual(draft.undecided, ['v_b'])
  assert.deepEqual(draft.people, [{ actor: 'ann', role: 'maintainer', mix: { D: 20, Q: 45, C: 15, S: 20 } }, { actor: 'bob', role: 'productionEng' }])
  assert.deepEqual(rowOf(draft, 'takt').number.expected, [{ by: 'ann', op: '<=', value: 6, weight: 3 }, { by: 'bob', op: '<=', value: 5 }])
  assert.deepEqual(rowOf(draft, 'r3').number.expected, [{ op: '>=', value: 160 }], 'who typed it is not who wanted it')
})

test('a ratio said while recording is in the result and is the person\'s answer in the document', () => {
  const doc = heard(), before = structuredClone(doc)
  doc.actors[2].mix = undefined
  doc.requirements.push({ ref: 'r4', by: 'cy', owner: 'cy', kpi: { name: 'holdMargin' }, criterion: { op: '>=', value: 2 } })
  const draft = draftOutcome(doc, NOTHING), ratios = { ann: { D: 99 }, bob: { D: 3, S: 1 }, cy: { Q: 1 } }
  assert.deepEqual(draft.unrated, [{ actor: 'bob', blank: ['D', 'Q', 'C', 'S'], joins: false }, { actor: 'cy', blank: ['D', 'Q', 'C', 'S'], joins: true }])
  assert.deepEqual(outcomeFrom(draft, said({ ratios })).people.map(p => p.mix), [{ D: 20, Q: 45, C: 15, S: 20 }, { D: 3, S: 1 }, { Q: 1 }], 'what was said before stays, and blanks stay blank')
  const after = withRatios(doc, draft, ratios)
  assert.deepEqual(after.actors.map(a => [a.endUser ?? false, a.mix]), [[true, before.actors[0].mix], [true, { D: 3, S: 1 }], [true, { Q: 1 }]])
  assert.equal(withRatios(doc, draft, {}), doc, 'nothing said, nothing changed')
  assert.match(whyNotSave(draft, said({ ratios: { bob: { D: 0, Q: 0, C: 0, S: 0 } } })), /above 0/)
  assert.match(whyNotSave(draft, said({ ratios: { bob: { D: -1 } } })), /below 0/)
})

test('one result meets one person and misses another', () => {
  const outcome = outcomeFrom(draftOutcome(heard(), { ...NOTHING, seconds: [5.2, 5.5] }), said())
  assert.deepEqual(outcome.numbers[0].actual, { value: 5.5, basis: 'derived' }, 'the slower of two cycles')
  assert.deepEqual([metIn(outcome, 'ann').met, metIn(outcome, 'bob').missed], [1, 1])
  assert.deepEqual(metIn(outcome), { met: 1, missed: 1, blank: 1 })
})

test('what was calculated is no measurement: after running, only what somebody read counts', () => {
  const row = rowOf(draftOutcome(heard(), { ...NOTHING, holds: [2.4, 2.1] }), 'holdMargin')
  assert.deepEqual(actualOf(row, DECIDED, undefined), { value: 2.1, basis: 'derived' })
  assert.deepEqual(actualOf(row, DECIDED, 3), { value: 3, basis: 'declared' })
  assert.equal(actualOf(row, RAN, undefined), null)
  assert.deepEqual(actualOf(row, RAN, 0), { value: 0, basis: 'measured' }, 'a measured 0 is an answer')
})

test('nothing to keep is not kept, and it says why', () => {
  const draft = draftOutcome(heard(), NOTHING)
  assert.equal(whyNotSave(draft, said()), null, 'the decided values alone are worth keeping')
  assert.match(whyNotSave(draft, said({ project: ' ' })), /name/)
  assert.match(whyNotSave(draft, said({ stage: RAN })), /at least one number/)
  assert.match(whyNotSave(draftOutcome({ version: 'context/0.7' }, NOTHING), said()), /Nothing is decided/)
})

test('what changes in the document afterwards does not change the result', () => {
  const doc = heard(), kept = withOutcome(doc, outcomeFrom(draftOutcome(doc, NOTHING), said({ why: ' short of room ' })))
  const before = JSON.stringify(kept.outcomes)
  const later = { ...kept, actors: [], variables: [], requirements: [], decisions: [] }
  assert.deepEqual(validateContext(later).errors, [], 'nothing it names has to be there still')
  assert.equal(JSON.stringify(later.outcomes), before)
  assert.equal(kept.outcomes[0].why, 'short of room')
  assert.deepEqual(withoutOutcome(kept, 'out_1'), doc)
})

test('R18: a result that cannot be read by itself is refused', () => {
  const good = outcomeFrom(draftOutcome(heard(), NOTHING), said()), issues = (more) => outcomeIssues({ outcomes: [{ ...good, ...more }] })
  assert.deepEqual(issues({}), [])
  for (const [more, says] of /** @type {[object, RegExp][]} */ ([
    [{ ref: 'x' }, /ref must be/], [{ on: 'yesterday' }, /is not a day/], [{ stage: 'later' }, /not one of/], [{ project: '' }, /project is missing/], [{ people: null }, /people must be a list/],
    [{ numbers: [{ element: 'speed' }] }, /criteria elements/], [{ numbers: [{ name: 'x', actual: { value: '3', basis: 'derived' } }] }, /needs a number/], [{ numbers: [{ name: 'x', expected: [{ op: 'about', value: 1 }] }] }, /comparison/],
  ])) assert.match(issues(more).join('\n'), says)
  assert.match(outcomeIssues({ outcomes: [good, good] }).join(), /more than once/)
})

test('the numbers of the bundled cell come out of its checks, the same as in the bar', async () => {
  const doc = JSON.parse(read('examples/cell_together_context.json'))
  const arms = { ur5e: armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)) }
  const values = { ...startOf(knobsOf(doc)), v_opening: 128, v_lift: 136 }, replies = []
  const ask = manyTrialSession(reply => replies.push(reply))
  await ask({ kind: 'open', doc, arms, waiting: [], unseen: [] })
  await ask({ kind: 'now', values })
  const { told } = replies[0], asking = questionsOf(doc, { armOf: id => arms[id] })
  assert.equal(told.numbers.r_cycle_time, asking.answerOf('r_cycle_time', values).kpi)
  const held = asking.answerOf('a_stays_held', values).detail.held
  assert.deepEqual(told.holds, [held.given / held.force])
  const draft = draftOutcome(doc, told)
  assert.equal(rowOf(draft, 'takt').calculated, told.numbers.r_cycle_time)
  assert.ok(rowOf(draft, 'holdMargin').calculated > 1)
  assert.ok(['r_detail', 'r_part_off_its_spot', 'r_fingers_stay_stiff'].every(ref => rowOf(draft, ref).calculated > 0))

  // With one value still open, what reads it is left out instead of being asked with a middle one.
  const { v_joint_speed: _, ...open } = values
  const less = asking.now(open)
  assert.deepEqual([less.seconds, 'r_cycle_time' in less.numbers, 'r_detail' in less.numbers], [[], false, true])
})

test('the words of a result are in the dictionary, one for each stage and each source of a number', () => {
  assert.deepEqual(QUOTIENT_TABLE.filter(e => e.cat === 'outcome').map(e => e.key).sort(), ['outcome', ...Object.values(OUTCOME_STAGE), ...Object.values(OUTCOME_BASIS)].sort())
})
