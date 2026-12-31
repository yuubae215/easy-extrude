/**
 * Approvals — one row for each approval: who, when, of what, on what condition (ADR-256).
 *
 * The cases are chosen so that "a name in a list" and "a row" disagree: the plain Approve, where
 * `decidedBy` names who PROPOSED the value; a value decided again; a file from before there were rows.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { addApproval, approvalRecord, approveDecision, unapproveDecision, whyNotAdd, whyNotApprove, withApprovals } from './Approvals.js'
import { agreeToLine, lineStatus } from './CriteriaLine.js'
import { CRITERIA_ELEMENTS } from './CriteriaCatalog.js'
import { decideTogether } from './DecideTogether.js'
import { validateContext } from './ContextValidator.js'
import { ContextService } from '../service/ContextService.js'
import { emptyKeyring, keyringOf } from './Keyring.js'
import { makeProposal } from './Proposal.js'
import { TARGET_KIND } from './Ownership.js'
import { createApproveDecisionCommand } from '../command/ApproveDecisionCommand.js'
import { createApproveProposalCommand } from '../command/ApproveProposalCommand.js'
import { createProposeChangeCommand } from '../command/ProposeChangeCommand.js'
import { createTableConflictCommand } from '../command/TableConflictCommand.js'
import { createSettleAgendaCommand } from '../command/CloseAgendaCommand.js'
import { approvedWords, beforeWords, timeWords } from '../view/ApprovalWords.js'

const read = (name) => JSON.parse(readFileSync(new URL(`../../examples/${name}_context.json`, import.meta.url), 'utf8'))
const VC = { camera: null, renderer: null, container: null }
const loaded = async (doc) => {
  const svc = new ContextService({ async importFromJson() { return { imported: 0, skipped: 0 } } })
  await svc.loadContext(doc, VC)
  return svc
}
const T1 = '2026-12-31T00:00:00Z', T2 = '2027-01-05T08:15:00Z'
const DAY = 'after the lens is measured'
const errors = (doc) => validateContext(doc).errors
const entryOf = (doc, ref) => approvalRecord(doc, []).find(e => e.of.ref === ref)

/** Do it, take it back, do it again: the document comes back whole, and the time given stays. */
async function there(svc, command) {
  const before = structuredClone(svc.getDoc())
  await command.execute()
  const after = structuredClone(svc.getDoc())
  assert.deepEqual(errors(after), [])
  await command.undo()
  assert.deepEqual(svc.getDoc(), before, 'undo gives the document there was')
  await command.execute()
  assert.deepEqual(svc.getDoc(), after, 'redo keeps the time it was given')
  return after.approvals.slice((before.approvals ?? []).length)
}

test('the plain Approve names the one who approved, not the one who proposed, and when and on what condition', async () => {
  const svc = await loaded(read('cell_conflict'))
  const start = Date.now()
  const [row, ...more] = await there(svc, createApproveDecisionCommand(svc, 'd_standoff', { by: 'robot_engineer', condition: `  ${DAY} ` }, VC))
  assert.deepEqual(more, [])
  const { at, ...rest } = row
  assert.deepEqual(rest, { ref: 'ap_1', of: { kind: 'decision', ref: 'd_standoff' }, by: 'robot_engineer', values: { v_camera_standoff: 400 }, condition: DAY })
  assert.ok(Date.parse(at) >= start && Date.parse(at) <= Date.now(), 'the time is that of the act')
})

test('nobody is assumed: a document that names people is approved by one of them, one that names nobody by nobody', () => {
  const doc = read('cell_conflict')
  assert.match(whyNotApprove(doc, null), /Choose who approves/)
  assert.match(whyNotApprove(doc, 'someone_else'), /not in the file/)
  assert.throws(() => approveDecision(doc, 'd_standoff', { by: null, at: T1 }), /Choose who/)
  const nobody = { version: 'context/0.7', decisions: [{ ref: 'd', resolves: ['v'], nominals: { v: 1 }, status: 'proposed' }] }
  assert.deepEqual(approveDecision(nobody, 'd', { by: null, at: T1 }).approvals, [{ ref: 'ap_1', of: { kind: 'decision', ref: 'd' }, at: T1, values: { v: 1 } }])
  assert.throws(() => approveDecision(doc, 'd_standoff', { by: 'robot_engineer', at: 'yesterday' }), /time/)
})

test('an approved proposal and a settled conflict write one row for each person, with the condition', async () => {
  const base = read('cell_conflict')
  const svc = await loaded({ ...base, version: 'context/0.5', requirements: base.requirements.map(r => ({ ...r, owner: r.by })), decisions: base.decisions.filter(d => d.ref !== 'd_standoff'),
    acceptance: base.acceptance.filter(a => a.predicate.camera !== 'imaging_camera'),
    specification: { layout: { ...base.specification.layout, entities: base.specification.layout.entities.filter(e => e.ref !== 'imaging_camera') }, trace: base.specification.trace.filter(t => t.to !== 'imaging_camera') } })
  const conflict = svc.getValidatorResult().conflicts[0].ref
  await createTableConflictCommand(svc, 'ag_1', conflict, 'vision_engineer', {}, VC).execute()
  const both = keyringOf(['vision_engineer', 'robot_engineer'])
  const settled = await there(svc, createSettleAgendaCommand(svc, 'ag_1', { ...svc.signatureForSettlement('ag_1', both), condition: DAY }, { nominal: 400, rationale: 'r' }, VC))
  assert.deepEqual(settled.map(r => [r.of.ref, r.by, r.values, r.condition]), ['vision_engineer', 'robot_engineer'].map(who => ['d_ag_1', who, { v_camera_standoff: 400 }, DAY]))

  const change = makeProposal({ ref: 'prop_1', target: { kind: TARGET_KIND.REQUIREMENT_ADMISSIBLE, ref: 'r_cam_resolution' }, by: 'robot_engineer', from: { interval: [200, 350], source: 'stated' }, to: { interval: [220, 380], source: 'stated' }, rationale: 'reach' })
  await createProposeChangeCommand(svc, change, VC).execute()
  assert.equal(svc.signatureForProposal('prop_1', emptyKeyring()), null)
  const approved = await there(svc, createApproveProposalCommand(svc, 'prop_1', { ...svc.signatureForProposal('prop_1', keyringOf(['vision_engineer'])), condition: DAY }, VC))
  assert.deepEqual(approved.map(r => [r.ref, r.of, r.by, r.condition]), [['ap_3', { kind: 'proposal', ref: 'prop_1' }, 'vision_engineer', DAY]])
})

test('a value decided again keeps the row of the first, which no longer stands', () => {
  const doc = read('cell_together')
  const once = decideTogether(doc, { v_opening: 100 }, { rationale: 'a', by: 'robot_engineer', keys: 1, conflicts: [], at: T1 })
  const twice = decideTogether(once, { v_opening: 110 }, { rationale: 'b', by: 'vision_engineer', keys: 1, conflicts: [], at: T2, condition: DAY })
  assert.deepEqual(errors(twice), [])
  const entry = approvalRecord(twice, []).find(e => e.rows.length === 2)
  assert.deepEqual(entry.rows.map(r => [r.by, r.at, r.values.v_opening, r.stands]), [['robot_engineer', T1, 100, false], ['vision_engineer', T2, 110, true]])
  assert.match(beforeWords(entry.rows[0], twice.variables), /v_opening = 100 mm.*changed since/)
  assert.equal(entry.undated.length, 0)
})

test('approved before there were rows: named with no date, and nothing is added to the file', () => {
  const doc = read('cell_conflict')
  const old = { ...doc, decisions: doc.decisions.map(d => ({ ...d, status: 'agreed' })) }
  assert.deepEqual(errors(old), errors(doc))
  const entry = entryOf(old, 'd_standoff')
  assert.deepEqual(entry.rows, [])
  assert.deepEqual(entry.undated, doc.decisions.find(d => d.ref === 'd_standoff').decidedBy)
  assert.equal('approvals' in old, false)
  assert.equal(entryOf(doc, 'd_standoff'), undefined, 'a proposed value is not on the record')
})

test('one more person approves what is approved: a row and nothing else, once', () => {
  const doc = approveDecision(read('cell_conflict'), 'd_standoff', { by: 'robot_engineer', at: T1 })
  assert.match(whyNotAdd(doc, 'd_standoff', 'robot_engineer'), /already/)
  assert.match(whyNotAdd(doc, 'd_standoff', ''), /Choose/)
  assert.match(whyNotAdd(read('cell_conflict'), 'd_standoff', 'robot_engineer'), /not an approved/)
  const more = addApproval(doc, 'd_standoff', { by: 'vision_engineer', at: T2, condition: DAY })
  assert.deepEqual({ ...more, approvals: null }, { ...doc, approvals: null })
  assert.deepEqual(entryOf(more, 'd_standoff').rows.map(r => [r.by, r.at, r.stands]), [['robot_engineer', T1, true], ['vision_engineer', T2, true]])
  assert.deepEqual(errors(more), [])
  assert.equal(unapproveDecision(more, 'd_standoff', T1).approvals.length, 1, 'undo takes only its own row')
})

test('an agreement to criteria that changed afterwards is kept, and does not stand', () => {
  const heard = { version: 'context/0.7', actors: ['a', 'b'].map(ref => ({ ref, role: 'maintainer', endUser: true, mix: { D: 3, Q: 2, C: 1, S: 4 } })),
    requirements: ['a', 'b'].flatMap(owner => CRITERIA_ELEMENTS.map(e => ({ ref: `crit_${owner}_${e.key}`, by: owner, owner, kpi: { name: e.key, unit: e.unit }, criterion: { op: e.op, value: 10 }, weight: 1 }))) }
  const rowsOf = (doc) => approvalRecord(doc, lineStatus(doc).agreedBy).at(-1).rows.map(r => [r.by, r.condition, r.stands])
  const one = agreeToLine(heard, 'a', { at: T1, condition: DAY })
  assert.deepEqual(rowsOf(one), [['a', DAY, true]])
  const changed = { ...one, requirements: one.requirements.map(r => (r.ref === 'crit_b_takt' ? { ...r, weight: 5 } : r)) }
  assert.deepEqual(rowsOf(changed), [['a', DAY, false]])
  const both = agreeToLine(agreeToLine(changed, 'b', { at: T2 }), 'a', { at: T2 })
  assert.deepEqual(rowsOf(both), [['a', DAY, false], ['b', undefined, true], ['a', undefined, true]])
  assert.deepEqual(both.approvals.map(r => r.of), Array(3).fill({ kind: 'criteria', version: 1 }))
  assert.deepEqual(errors(both), [])
})

test('R18: a row names what is in the document', () => {
  const doc = approveDecision(read('cell_conflict'), 'd_standoff', { by: 'robot_engineer', at: T1 })
  const [row] = doc.approvals
  const said = (more) => errors({ ...doc, approvals: [{ ...row, ...more }] }).join(' ')
  assert.equal(said({}), '')
  assert.match(said({ by: 'ghost' }), /actor/)
  assert.match(said({ at: '2026-12-31' }), /UTC/)
  assert.match(said({ of: { kind: 'decision', ref: 'd_none' } }), /decision/)
  assert.match(said({ of: { kind: 'proposal', ref: 'prop_9' } }), /proposal/)
  assert.match(said({ of: { kind: 'criteria' } }), /version/)
  assert.match(errors({ ...doc, approvals: [row, row] }).join(' '), /two approvals/)
})

test('refs go on from the highest there is, and the words are on the reader\'s clock', () => {
  const doc = { version: 'context/0.7', approvals: [{ ref: 'ap_7', of: { kind: 'criteria', version: 1 }, at: T1 }] }
  assert.deepEqual(withApprovals(doc, { kind: 'criteria', version: 1 }, ['a'], { at: T2 }).approvals.map(r => r.ref), ['ap_7', 'ap_8'])
  assert.match(timeWords(T1), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  assert.equal(Date.parse(timeWords(T1).replace(' ', 'T')), Date.parse(T1))
  assert.equal(approvedWords({ of: { kind: 'criteria', version: 2 } }, []), 'End users\' criteria v2')
})
