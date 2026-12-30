/**
 * SettlementCensus.test.js — "is the negotiation done?" has ONE reading (#483).
 *
 * Run with:  node --test src/context/SettlementCensus.test.js   (also in pnpm test:context)
 *
 * The defect: the validator stamps `resolvedBy` on a conflict as soon as a
 * Decision *references* it (approved or not). The floor header and the
 * celebration counted `!c.resolvedBy`, so a doc whose Decisions were only
 * proposed read "✓ All conflicts resolved" while the Cluster badge (which
 * reads the approval gate) still said 2. Done means APPROVED; every completion
 * display now reads it through `isSettled` / `settlementCensus`.
 *
 * Scenario: examples/cell_conflict_context.json ("Multi-party Conflict") — one
 * R6 conflict on v_camera_standoff (Decision d_standoff) and one R7 cluster
 * (Decision d_cell_joint); both Decisions ship `status: 'proposed'`.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { validateContext } from './ContextValidator.js'
import {
  projectResolutionOrder, projectConflictMatrix, approvedDecisionRefs, isSettled, settlementCensus, RESOLUTION,
} from './PersonaProjection.js'
import { settlementLine, nextStepAfterApproval } from '../view/SettlementLine.js'
import { pickCelebration } from '../view/CelebrationMath.js'

const here = dirname(fileURLToPath(import.meta.url))
const loadScenario = () =>
  JSON.parse(readFileSync(join(here, '../../examples/cell_conflict_context.json'), 'utf8'))

/** The order exactly as ContextService projects it: gated by the doc's approved Decisions. */
const orderOf = doc =>
  projectResolutionOrder(doc, validateContext(doc), { approvedRefs: approvedDecisionRefs(doc) })

const withStatus = (doc, statusByRef) => ({
  ...doc,
  decisions: doc.decisions.map(d => (d.ref in statusByRef ? { ...d, status: statusByRef[d.ref] } : d)),
})

// ── The symptom, reproduced ───────────────────────────────────────────────────

test('#483 repro: proposed Decisions stamp resolvedBy, yet nothing is settled', () => {
  const doc = loadScenario()
  // The trap: the old header count reads zero open conflicts …
  const oldReading = validateContext(doc).conflicts.filter(c => !c.resolvedBy)
  assert.equal(oldReading.length, 0, 'precondition: every conflict carries resolvedBy while only proposed')
  // … but through the one predicate both steps are still open (awaiting approval).
  const census = settlementCensus(orderOf(doc))
  assert.deepEqual(
    { total: census.total, open: census.open, unresolved: census.unresolved, proposed: census.proposed, resolved: census.resolved },
    { total: 2, open: 2, unresolved: 0, proposed: 2, resolved: 0 },
  )
  const line = settlementLine(census)
  assert.equal(line.settled, false, 'no ✓ while Decisions are only proposed')
  assert.doesNotMatch(line.text, /✓/)
  assert.equal(line.text, '2 of 2 resolution steps awaiting approval')
})

test('approving one Decision settles exactly its step; approving both settles all', () => {
  const doc = loadScenario()
  const one = settlementCensus(orderOf(withStatus(doc, { d_standoff: 'agreed' })))
  assert.deepEqual([one.resolved, one.proposed, one.open], [1, 1, 1])
  assert.deepEqual(one.openRefs, ['nc_v_camera_standoff+v_robot_base_x'])
  assert.equal(settlementLine(one).text, '1 of 2 resolution steps awaiting approval')

  const all = settlementCensus(orderOf(withStatus(doc, { d_standoff: 'agreed', d_cell_joint: 'signed' })))
  assert.deepEqual([all.resolved, all.open], [2, 0])
  assert.deepEqual(settlementLine(all), { settled: true, text: '✓ All 2 resolution steps approved' })
})

test('no Decision at all: every step reads unresolved, and a mix names both readings', () => {
  const bare = settlementCensus(orderOf({ ...loadScenario(), decisions: [] }))
  assert.deepEqual([bare.unresolved, bare.proposed, bare.open], [2, 0, 2])
  assert.equal(settlementLine(bare).text, '2 of 2 resolution steps unresolved')

  const mixed = settlementCensus([
    { ref: 'a', resolution: RESOLUTION.UNRESOLVED },
    { ref: 'b', resolution: RESOLUTION.PROPOSED },
    { ref: 'c', resolution: RESOLUTION.RESOLVED },
  ])
  assert.equal(settlementLine(mixed).text, '2 of 3 resolution steps open · 1 unresolved · 1 awaiting approval')
})

// The top line names both counts in their own nouns (PR #517 review — 原則 #33):
// steps (conflicts + clusters) and, while any is open, variables in the
// Document tab's words. Settled lines add nothing.
test('the top line adds the variable count in the Document tab\'s words, only while variables are open', () => {
  const doc = loadScenario()
  const census = settlementCensus(orderOf(doc))
  assert.equal(settlementLine(census, 1).text, '2 of 2 resolution steps awaiting approval · 1 variable to decide')
  assert.equal(settlementLine(census, 3).text, '2 of 2 resolution steps awaiting approval · 3 variables to decide')
  assert.equal(settlementLine(census, 0).text, '2 of 2 resolution steps awaiting approval')
  assert.equal(settlementLine(census).text, '2 of 2 resolution steps awaiting approval')
  const all = settlementCensus(orderOf(withStatus(doc, { d_standoff: 'agreed', d_cell_joint: 'signed' })))
  assert.deepEqual(settlementLine(all, 0), { settled: true, text: '✓ All 2 resolution steps approved' })
})

test('after the last approval the panel names one next step, and none before it (#483)', () => {
  const done = { total: 2, open: 0 }
  const failing = { kind: 'failing', failed: 1, blocked: 1 }
  assert.equal(nextStepAfterApproval({ total: 2, open: 1, proposed: 0 }, { questions: 1, checks: failing }), null)
  // While one waits for approval, the way to where it is approved (#622).
  assert.equal(nextStepAfterApproval({ total: 2, open: 1, proposed: 1 }, { questions: 1, checks: failing }).callback, 'onShowApprovalSteps')
  assert.equal(nextStepAfterApproval({ total: 0, open: 0 }, { questions: 1, checks: failing }), null)
  assert.equal(nextStepAfterApproval(done, { questions: 1, checks: failing }).callback, 'onOpenRequirementsTab')
  assert.deepEqual(nextStepAfterApproval(done, { questions: 0, checks: failing }),
    { text: 'Next: see the 2 checks that do not pass', callback: 'onShowFailingChecks', args: [], stays: true })
  assert.equal(nextStepAfterApproval(done, { questions: 0, checks: { kind: 'all-pass' } }).callback, 'onExportCtxJson')
})

// ── Census: 0 and N (原則 #31) ────────────────────────────────────────────────

test('census: 0 steps is the declared "nothing to settle" state, not a silent all-done', () => {
  for (const empty of [[], null, undefined]) {
    const c = settlementCensus(empty)
    assert.deepEqual([c.total, c.open, c.openRefs.length], [0, 0, 0])
    assert.deepEqual(settlementLine(c), { settled: true, text: '✓ No conflicts to resolve' })
  }
  // N = 1 has its own sentence too (no "All 1").
  const single = settlementCensus([{ ref: 'x', resolution: RESOLUTION.RESOLVED }])
  assert.equal(settlementLine(single).text, '✓ The resolution step is approved')
})

test('census: every declared reading is counted into exactly one bucket, buckets sum to total', () => {
  const readings = Object.values(RESOLUTION)
  assert.deepEqual(readings.sort(), ['proposed', 'resolved', 'unresolved'], 'the enum is the whole vocabulary')
  // N of each reading → each bucket holds exactly N.
  const N = 3
  const order = readings.flatMap(r => Array.from({ length: N }, (_, i) => ({ ref: `${r}-${i}`, resolution: r })))
  const c = settlementCensus(order)
  for (const r of readings) assert.equal(c[r], N, `bucket ${r}`)
  assert.equal(c.unresolved + c.proposed + c.resolved, c.total)
  assert.equal(c.open, c.unresolved + c.proposed, 'open = everything not approved')
  assert.deepEqual(order.filter(s => !isSettled(s)).map(s => s.ref), c.openRefs)
})

test('census: an undeclared reading throws instead of defaulting (原則 #31)', () => {
  assert.throws(() => settlementCensus([{ ref: 'legacy', approved: true }]), /undeclared resolution/)
  assert.throws(() => isSettled({ ref: 'typo', resolution: 'settled' }), /undeclared resolution/)
})

test('every projected step carries a declared resolution and no second "approved" name (原則 #33)', () => {
  const doc = withStatus(loadScenario(), { d_standoff: 'agreed' })
  for (const step of orderOf(doc)) {
    assert.ok(Object.values(RESOLUTION).includes(step.resolution), step.ref)
    assert.ok(!('approved' in step), `${step.ref} must not carry a derived "approved" alongside resolution`)
  }
  const matrix = projectConflictMatrix(doc, validateContext(doc), { approvedRefs: approvedDecisionRefs(doc) })
  for (const s of Object.values(matrix.variableSummary)) assert.ok(!('approved' in s))
})

// ── The celebration reads the same predicate ─────────────────────────────────

test('celebration: proposing Decisions never fires "conflicts-cleared"; approving the last one does', () => {
  const doc  = loadScenario()
  const bare = settlementCensus(orderOf({ ...doc, decisions: [] })).openRefs        // 2 unresolved
  const prop = settlementCensus(orderOf(doc)).openRefs                               // 2 proposed
  const done = settlementCensus(orderOf(withStatus(doc, { d_standoff: 'agreed', d_cell_joint: 'agreed' }))).openRefs

  assert.equal(pickCelebration({ conflicts: { prev: bare, cur: prop } }), null,
    'unresolved → proposed is not a win')
  assert.equal(pickCelebration({ conflicts: { prev: prop, cur: done } })?.kind, 'conflicts-cleared',
    'proposed → approved is')
})

// ── Where it is asked: the completion readers go through the predicate ───────

const codeOf = rel => readFileSync(join(here, '..', rel), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/.*$/gm, '')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

test('the floor header, Cluster badge and celebration read settlementCensus, never resolvedBy', () => {
  for (const rel of ['components/Context/ContextLayer.jsx', 'components/Feedback/Celebration.jsx']) {
    const code = codeOf(rel)
    assert.match(code, /settlementCensus\(/, `${rel} must count through settlementCensus`)
    assert.doesNotMatch(code, /resolvedBy/, `${rel} must not read resolvedBy as "done" (#483)`)
  }
  // The Cluster badge reads the census, not its own `!s.approved` filter.
  assert.doesNotMatch(codeOf('components/Context/ContextLayer.jsx'), /resolutionOrder\?\.filter/)
})

test('no reader names a second "approved" for the same fact — every done-display goes through isSettled', () => {
  for (const rel of [
    'components/Context/ContextLayer.jsx', 'components/ContextDemo/NegotiationClusterView.jsx',
    'components/ContextDemo/ConflictMatrix.jsx',
    'components/NPanel/NPanelVariable.jsx',
  ]) {
    assert.doesNotMatch(codeOf(rel), /\.approved\b/, `${rel} reads .approved — use isSettled (#483 review)`)
    // `variableStanding` / `standingsOf` read through isSettled (view/VariableStanding.js — ADR-193).
    assert.match(codeOf(rel), /isSettled|settlementCensus|variableStanding|standingsOf/, `${rel} must read through the predicate`)
  }
})
