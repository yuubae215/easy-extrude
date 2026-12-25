/**
 * IntakeExamples.test.js — a picked example needs no typing (Issue #480).
 *
 * Asked with the forms' OWN submit predicates, so an example that leaves a field
 * for the person to invent fails here. What this cannot see: whether the numbers
 * are sensible for a real cell — they are examples, and the screen says so.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { intakeExamples } from './IntakeExamples.js'
import { actorGaps, variableGaps, requirementGaps } from './IntakeAssist.js'
import { createBlankDoc, addActor, addVariable, addRequirement } from './DocBuilder.js'
import { validateContext } from './ContextValidator.js'
import { promoteAdmissible } from './AdmissiblePromotion.js'

const EMPTY = { actors: [], variables: [], requirements: [] }
const entries = (kind, doc) => intakeExamples(kind, doc).map(x => x.entry)

/** A document with every example actor and variable, before any requirement. */
function filled() {
  let doc = createBlankDoc()
  for (const a of entries('actor', doc)) doc = addActor(doc, a)
  for (const v of entries('variable', doc)) doc = addVariable(doc, v)
  return doc
}

const reqForm = r => ({
  ref: r.ref, by: r.by, kpiName: r.kpi.name, kpiExpr: r.kpi.expr, constrains: r.constrains[0],
  val: String(r.criterion.value), admLo: String(r.admissible.interval[0]), admHi: String(r.admissible.interval[1]),
})

test('every example passes its form without anything typed', () => {
  assert.ok(entries('actor', EMPTY).length > 0)
  assert.ok(entries('variable', EMPTY).length > 0)
  for (const a of entries('actor', EMPTY)) assert.deepEqual(actorGaps(a), [], a.ref)
  for (const v of entries('variable', EMPTY)) {
    assert.deepEqual(variableGaps({ ...v, lo: String(v.domain[0]), hi: String(v.domain[1]) }), [], v.ref)
  }
  for (const r of entries('requirement', filled())) assert.deepEqual(requirementGaps(reqForm(r)), [], r.ref)
})

test('no dead end: whichever ONE actor and ONE variable are picked, a complete requirement is offered', () => {
  for (const a of entries('actor', EMPTY)) {
    for (const v of entries('variable', EMPTY)) {
      const offered = entries('requirement', { ...EMPTY, actors: [a], variables: [v] })
      assert.ok(offered.length > 0, `nothing offered for ${v.ref}`)
      for (const r of offered) assert.deepEqual(requirementGaps(reqForm(r)), [], `${a.ref} × ${r.ref}`)
    }
  }
})

test('the examples together make a document with no validation error', () => {
  let doc = filled()
  for (const r of entries('requirement', doc)) doc = addRequirement(doc, r)
  assert.deepEqual(validateContext(doc).errors, [])
})

test('where the range can be derived, the example states the derived one', () => {
  const doc = filled()
  const byRef = list => new Map(list.map(e => [e.ref, e]))
  const reqs = entries('requirement', doc)
  const { requirements, promoted } = promoteAdmissible(byRef(reqs), byRef(doc.variables), new Map())
  assert.deepEqual(promoted, ['r_camera_detail', 'r_gripper_clear', 'r_install_room'])
  for (const ref of promoted) {
    const said = reqs.find(r => r.ref === ref).admissible.interval
    const derived = requirements.get(ref).admissible.interval
    for (const i of [0, 1]) assert.ok(Math.abs(said[i] - derived[i]) < 1, `${ref}: says ${said}, derived ${derived}`)
  }
})

test('added examples are not offered again, and an ambiguous owner is left for the person', () => {
  const [first] = entries('actor', EMPTY)
  assert.ok(!entries('actor', { ...EMPTY, actors: [first] }).some(a => a.ref === first.ref))
  const variables = entries('variable', EMPTY)
  const strangers = [{ ref: 'x' }, { ref: 'y' }]
  for (const r of entries('requirement', { ...EMPTY, actors: strangers, variables })) assert.equal(r.by, '')
  assert.deepEqual(entries('requirement', EMPTY), [], 'nothing decided yet, so nothing to limit')
})

test('an undeclared kind throws', () => {
  assert.throws(() => intakeExamples('wish', EMPTY), /no examples declared/)
})
