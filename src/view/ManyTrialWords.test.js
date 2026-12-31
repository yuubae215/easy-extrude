import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VALID_PREDICATE_KINDS } from '../context/ContextDslSchema.js'
import { checkShort, countWords, followingWords, formulaWords, knobRangeWords, proposalWords, provisionalWords, requirementShort, requirementWhy, decideWords, setWords, standingWords } from './ManyTrialWords.js'

const time = { ref: 'r_t', kpi: { name: 'cycle time', unit: 's' }, criterion: { op: '<=', value: 5 }, constrains: ['v_a', 'v_b'] }
const bar = (proposal, more = {}) => ({ proposal, fixed: [], numbers: [], answered: true, checks: [], open: [], values: { v_a: 10, v_b: 20 }, knobs: [{ ref: 'v_a', unit: 'mm' }, { ref: 'v_b', unit: null }], requirements: [{ ref: 'r_t', requirement: time, status: 'pass' }], ...more })

test('every kind of check has a short name', () => {
  for (const kind of VALID_PREDICATE_KINDS) assert.ok(checkShort({ kind }))
  assert.throws(() => checkShort({ kind: 'other' }), /undeclared/)
})

test('how many say yes never calls it all while something cannot be told', () => {
  const rows = [{ ref: 'a', status: 'pass' }, { ref: 'b', status: 'fail' }, { ref: 'c', status: 'blocked' }]
  assert.equal(countWords(rows, ['c']), '1 of 2 say yes, 1 cannot be told yet')
  assert.equal(countWords(rows.slice(0, 1), []), 'All 1 say yes')
  assert.equal(countWords(rows.slice(2), ['c']), 'Nothing is asked of these values, 1 cannot be told yet')
})

test('a requirement by its number, or by the range somebody stated', () => {
  assert.deepEqual(requirementShort({ requirement: time, kpi: 5.79824 }), { name: 'cycle time', number: '5.798', unit: 's' })
  assert.match(requirementWhy({ requirement: time, kpi: 5.79824, status: 'fail' }), /5\.798 s — needs at most 5/)
  const stated = { ref: 'r', constrains: ['v_a'], admissible: { interval: [1, 2] } }
  assert.equal(requirementShort({ requirement: stated, kpi: null }).name, 'v_a')
  assert.match(requirementWhy({ requirement: stated, kpi: null, status: 'fail' }), /v_a at 1–2/)
})

test('where a value works, that it does not alone, and that it is still being asked', () => {
  assert.equal(knobRangeWords({ current: true, ranges: [{ from: 1, to: 2 }, { from: 5, to: 5 }] }, 'mm'), '1–2, 5 mm')
  assert.equal(knobRangeWords({ current: true, ranges: [] }, 'mm'), 'not by this alone')
  assert.equal(knobRangeWords({ current: false, ranges: [{ from: 1, to: 2 }] }, 'mm'), 'asking…')
})

test('the proposal: searching is not none, and none says what would have to give', () => {
  const said = (status, more) => proposalWords(bar({ kind: 'not_asked' }, { checks: [{ ref: 'c', status }], ...more })).says
  assert.match(said('pass'), /Nothing has to change/)
  assert.match(said('blocked', { open: ['c'] }), /Nothing has to change/)
  // Decided, and still on the page only: the file is offered there, and not once a value is moved.
  const v = { v_a: 1 }
  const decided = values => proposalWords({ ...bar({ kind: 'not_asked' }, { checks: [{ ref: 'c', status: 'pass' }] }), decided: true, start: v, values })
  assert.equal(decided(v).press, 'Save file')
  assert.equal(decided({ v_a: 2 }).press, null)
  // Between a moved value and its answers the words are the ones of the search, not a third thing.
  assert.equal(said('fail'), proposalWords(bar({ kind: 'searching' })).says)
  assert.equal(said('fail', { answered: false }), 'Asking…')
  assert.match(proposalWords(bar({ kind: 'searching' })).says, /Looking/)
  const found = proposalWords(bar({ kind: 'found', values: { v_a: 15, v_b: 20 }, changed: ['v_a'], stay: null }))
  assert.deepEqual([found.says, found.changes], ['Change one value and every answer is yes:', ['v_a 10 → 15 mm']])
  // The one somebody just moved: it stays, or it is said that it cannot.
  assert.equal(proposalWords(bar({ kind: 'found', values: { v_a: 15, v_b: 20 }, changed: ['v_a'], stay: 'v_b' })).says, 'Leave v_b at 20, change one value and every answer is yes:')
  assert.match(proposalWords(bar({ kind: 'found', values: { v_a: 15, v_b: 20 }, changed: ['v_a'], stay: 'v_a' })).says, /^The others alone do not do it\. Change one value/)
  const none = proposalWords(bar({ kind: 'none', tried: 80, concession: { requirement: 'r_t', kpi: 5.6, values: { v_a: 15, v_b: 9 }, changed: ['v_a', 'v_b'] } }))
  assert.match(none.says, /No combination found \(80 tried\)\. .*cycle time may be 5\.6 s instead of 5/)
  assert.equal(proposalWords(bar({ kind: 'none', tried: 80, concession: null })).press, null)
  // With values fixed it is said which, and that letting one go may do.
  const fixed = (proposal, refs) => proposalWords(bar(proposal, { fixed: refs })).says
  assert.equal(fixed({ kind: 'found', values: { v_a: 15, v_b: 20 }, changed: ['v_a'], stay: null }, ['v_b']), 'With v_b fixed, change one value and every answer is yes:')
  assert.match(fixed({ kind: 'none', tried: 80, concession: null, stopped: true }, ['v_b']), /with v_b fixed \(80 tried, then the time was up\)\. Letting a value go may do/)
  assert.match(fixed({ kind: 'none', tried: 0, concession: null, stopped: false }, ['v_a', 'v_b']), /^Every value is fixed/)
})

test('what follows a value by a formula: its number under the slider, the formula where there is room', () => {
  const following = [{ id: '1', of: ['v_a'], owner: 'Hand', place: 'finger length', formula: 'v_a - 90', value: 60 }, { id: '2', of: ['v_a', 'v_b'], owner: 'Part', place: 'x', formula: 'v_a / v_b', value: null }]
  assert.equal(followingWords(following, 'v_a'), 'Hand finger length 60 · Part x no number')
  assert.equal(followingWords(following, 'v_c'), '')
  assert.deepEqual(formulaWords(following, 'v_b'), ['Part x = v_a / v_b, which is no number here'])
  assert.deepEqual(formulaWords(following.slice(0, 1), 'v_a'), ['Hand finger length = v_a - 90 = 60'])
})

test('a kept set says where it leaves the decided values, what it does not name, and who kept it', () => {
  const bar = { start: { a: 1, b: 2 }, knobs: [{ ref: 'a', unit: 'mm' }, { ref: 'b', unit: 'mm' }] }
  assert.equal(setWords({ values: { a: 5, b: 2 }, missing: [], by: 'ann' }, bar), 'a 1 → 5 mm · kept by ann')
  assert.equal(setWords({ values: { a: 1, b: 2 }, missing: ['b'], by: null }, bar), 'The values it began with · b not kept, so as decided')
})

test('before it is decided, what says no is named, and what is decided along; how the values stand is told in one place', () => {
  const row = (ref, status, name) => ({ ref, status, kpi: 1, requirement: { kpi: { name }, constrains: ['a'] } })
  const bar = { told: true, refusal: null, along: [], open: ['r3'], requirements: [row('r1', 'fail', 'cycle time'), row('r2', 'pass', 'x'), row('r3', 'blocked', 'y')], checks: [{ ref: 'c', kind: 'can_grip', status: 'fail' }] }
  assert.equal(decideWords(bar), 'Says no: cycle time, can pick up')
  assert.equal(decideWords({ ...bar, requirements: [], checks: [], along: ['v_x'] }), 'Every answer is yes · also decides v_x as it stands')
  assert.equal(decideWords({ ...bar, told: false }), 'Asking…', 'never the answers of the values before')
  assert.equal(decideWords({ ...bar, refusal: 'd is signed' }), 'd is signed')
  assert.deepEqual([standingWords({ decided: true }, true, 'A'), standingWords({ decided: true }, false, 'A'), standingWords({ decided: false }, true, null), standingWords({ decided: true }, false, null)],
    ['decided', 'kept as A', 'not decided', 'not saved'])
})

test('an answer that stands on a number nobody has measured says which, and it is said when nothing else is', () => {
  const numbers = [
    { path: 'f_m.attrs.value.value', name: 'Mass of the part', value: 0.8, unit: 'kg', note: null, provisional: true, mayBeZero: false, of: ['a_held'] },
    { path: 'f_t.attrs.value.value', name: 'Delay', value: 0.03, unit: 's', note: null, provisional: false, mayBeZero: true, of: ['a_held', 'r_t'] },
  ]
  assert.equal(provisionalWords(numbers, 'a_held'), 'Provisional: nobody has measured mass of the part (0.8 kg).')
  assert.equal(provisionalWords(numbers, 'r_t'), null)
  assert.match(proposalWords(bar({ kind: 'not_asked' }, { numbers, decided: false, start: {} })).says, /provisional numbers/)
})

test('a time measured on the way is said like any other number: what it goes into is in its picture (ADR-226)', () => {
  assert.match(requirementWhy({ requirement: time, kpi: 5.62, status: 'fail' }), /5\.62 s — needs at most \d/)
})
