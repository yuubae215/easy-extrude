/** ADR-219 — deciding on the values in the bar, all at once. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BEFORE_NOTE, decidedAlong, decideTogether, isDecided, whyNotDecide } from './DecideTogether.js'
import { validateContext } from './ContextValidator.js'
import { layoutForChecks, predicateForChecks } from './LayoutReferences.js'
import { knobsOf, startOf, withValues } from './ManyTrial.js'

const example = (name) => JSON.parse(readFileSync(new URL(`../../examples/${name}_context.json`, import.meta.url), 'utf8'))
const SAID = { rationale: ' longer fingers ', by: 'robot_engineer', keys: 1, conflicts: [], at: '2026-12-31T00:00:00Z' }
const conflictsOf = (doc) => validateContext(doc).conflicts.map(c => c.ref)
const judged = (doc) => [layoutForChecks(doc), (doc.acceptance ?? []).map(c => predicateForChecks(c.predicate ?? {}, doc))]

test('what is decided is what was tried: the same layout and the same questions, in every example with values', () => {
  let asked = 0
  for (const name of ['cell_together', 'cell_conflict', 'cell_phase2']) {
    const doc = example(name), values = Object.fromEntries(Object.entries(startOf(knobsOf(doc))).map(([ref, v]) => [ref, v + 7]))
    if (Object.keys(values).length === 0) continue
    asked++
    const decided = decideTogether(doc, values, { ...SAID, by: null, conflicts: conflictsOf(doc) })
    assert.deepEqual(judged(decided), judged(withValues(doc, values)), name)
    assert.deepEqual(validateContext(decided).errors, [], name)
    assert.deepEqual(startOf(knobsOf(decided)), values, name)
    assert.equal(isDecided(decided, values), true, name)
  }
  assert.ok(asked >= 2)
})

test('one act: approved, with the reason and only who pressed; the values before are kept as a set', () => {
  const doc = example('cell_together'), start = startOf(knobsOf(doc)), values = { ...start, v_hand_length: 195 }
  const decided = decideTogether(doc, values, SAID)
  const [d] = decided.decisions
  assert.deepEqual([d.ref, d.status, d.rationale, d.decidedBy, d.keyCardinalityAtDecision], ['d_first_design', 'agreed', 'longer fingers', ['robot_engineer'], 1])
  assert.deepEqual(decided.valueSets, [{ ref: 'set_1', values: start, note: BEFORE_NOTE }])
  assert.equal(doc.decisions[0].status, 'proposed', 'a new document')
  const back = decideTogether(decided, start, SAID)
  assert.deepEqual(back.valueSets.map(s => s.values.v_hand_length), [150, 195], 'and back again, without the same set twice')
  assert.equal(decideTogether(doc, start, SAID).valueSets, undefined, 'approved as it stood: nothing to look back at')
  assert.throws(() => decideTogether(doc, values, { ...SAID, rationale: ' ' }), /reason/)
})

test('a value nobody decided gets a decision: its conflict\'s where there is one, else a joint one', () => {
  const doc = { version: 'context/0.7', variables: [{ ref: 'v_a' }, { ref: 'v_b' }, { ref: 'v_c' }], decisions: [{ ref: 'd_together', resolves: ['v_c'], nominals: { v_c: 1 }, status: 'agreed', rationale: 'its own' }] }
  const { decisions } = decideTogether(doc, { v_a: 1, v_b: 2, v_c: 1 }, { ...SAID, conflicts: ['conflict_v_a'] })
  assert.deepEqual(decisions.map(d => [d.ref, d.resolves, d.nominal ?? d.nominals]), [['d_together', ['v_c'], { v_c: 1 }], ['d_v_a', 'conflict_v_a', 1], ['d_together_2', ['v_b'], { v_b: 2 }]])
  assert.equal(decisions[0].rationale, 'its own', 'decided so already, for its own reason')
})

test('a signed value is not changed; what one decision holds besides is named', () => {
  const doc = { decisions: [{ ref: 'd', resolves: ['v_a', 'v_x'], nominals: { v_a: 1, v_x: 9 }, status: 'signed' }] }
  assert.match(whyNotDecide(doc, { v_a: 2 }), /d is signed/)
  assert.throws(() => decideTogether(doc, { v_a: 2 }, SAID), /signed/)
  assert.equal(whyNotDecide(doc, { v_a: 1 }), null)
  assert.deepEqual(decidedAlong(doc, { v_a: 1 }), [])
  assert.deepEqual(decidedAlong({ decisions: [{ ...doc.decisions[0], status: 'proposed' }] }, { v_a: 1 }), ['v_x'])
})
