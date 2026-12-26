/** ADR-218 — sets of values kept to be compared. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asksTheSame, keepValues, noteValueSet, removeValueSet, setLabel, valueSetIssues } from './ValueSets.js'
import { validateContext } from './ContextValidator.js'
import { removeDocEntry } from './DocBuilder.js'
import { layoutForChecks } from './LayoutReferences.js'
import { manyTrialSession } from './ManyTrialSession.js'

const doc = () => ({
  version: 'context/0.7', actors: [{ ref: 'ann' }], given: [],
  decisions: [{ ref: 'd', resolves: ['v_a', 'v_b'], nominals: { v_a: 10, v_b: 10 } }],
  variables: [{ ref: 'v_a', unit: 'mm', domain: [0, 100] }, { ref: 'v_b', unit: 'mm', domain: [0, 100] }],
  requirements: [
    { ref: 'r_sum', kpi: { name: 'sum', expr: 'v_a + v_b' }, criterion: { op: '<=', value: 100 }, constrains: ['v_a', 'v_b'] },
    { ref: 'r_a', kpi: { name: 'a', expr: 'v_a' }, criterion: { op: '>=', value: 70 }, constrains: ['v_a'] },
    { ref: 'r_opaque', kpi: { name: 'x', expr: 'f(v_a)' }, criterion: { op: '>=', value: 1 }, constrains: ['v_a', 'v_b'] },
  ],
  specification: { trace: [{ from: 'd', to: 'box', kind: 'derives' }], layout: { version: 'layout/1.0', entities: [{ ref: 'box', type: 'Solid', position: { x: { $variable: 'v_a' }, y: 0, z: 0 } }] } },
})

test('a set keeps its letter when another is removed, and a new one takes a letter of its own', () => {
  let d = doc()
  for (const v_a of [1, 2, 3]) d = keepValues(d, { v_a, v_b: 0 })
  d = keepValues(removeValueSet(d, 'set_2'), { v_a: 4, v_b: 0 }, 'ann')
  assert.deepEqual(d.valueSets.map(s => [setLabel(s.ref), s.values.v_a, s.by]), [['A', 1, undefined], ['C', 3, undefined], ['D', 4, 'ann']])
  assert.deepEqual(['set_26', 'set_27', 'set_53'].map(setLabel), ['Z', 'AA', 'BA'])
  assert.deepEqual(validateContext(d).errors, [])
})

test('keeping, noting and removing change nothing that is asked or drawn; without a set the field is gone', () => {
  const before = doc(), kept = keepValues(before, { v_a: 80, v_b: 5 }), noted = noteValueSet(kept, 'set_1', '  longer ')
  assert.equal(noted.valueSets[0].note, 'longer')
  assert.equal('note' in noteValueSet(noted, 'set_1', ' ').valueSets[0], false)
  assert.ok(asksTheSame(before, noted))
  assert.deepEqual(layoutForChecks(noted), layoutForChecks(before))
  assert.deepEqual(removeValueSet(noted, 'set_1'), before)
  assert.equal(asksTheSame(before, { ...before, decisions: [] }), false)
})

test('a set that names what the document does not have is an error; removing a variable takes it out of the sets', () => {
  const bad = { ...doc(), valueSets: [{ ref: 'A', values: {} }, { ref: 'set_1', values: { v_x: 1, v_a: NaN }, by: 'bob' }, { ref: 'set_1', values: { v_a: 1 } }] }
  assert.equal(valueSetIssues(bad).length, 6)
  assert.equal(validateContext(bad).valid, false)
  const kept = keepValues(keepValues({ ...doc(), requirements: [], decisions: [] }, { v_a: 1, v_b: 2 }), { v_b: 3 })
  assert.deepEqual(removeDocEntry(kept, 'variable', 'v_b').valueSets, [{ ref: 'set_1', values: { v_a: 1 } }])
})

test('each set is counted by the answers a value can give, before or after the first values are tried', async () => {
  const replies = [], ask = manyTrialSession(r => replies.push(r))
  const counts = () => replies.filter(r => r.kind === 'count').map(({ ref, yes, asked }) => [ref, yes, asked])
  await ask({ kind: 'open', doc: doc(), arms: {}, waiting: [], unseen: [] })
  await ask({ kind: 'sets', sets: [{ ref: 'set_1', values: { v_a: 80, v_b: 5 } }] })
  assert.deepEqual(counts(), [], 'what no value answers is not known yet')
  await ask({ kind: 'try', run: 1, values: { v_a: 10, v_b: 10 }, moved: null })
  assert.deepEqual(counts(), [['set_1', 2, 2]])
  await ask({ kind: 'sets', sets: [{ ref: 'set_2', values: { v_a: 80, v_b: 50 } }] })
  assert.deepEqual(counts().at(-1), ['set_2', 1, 2])
})
