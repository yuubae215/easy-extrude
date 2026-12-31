/**
 * Approvals — one row for each approval: who, when, of what, on what condition (ADR-256).
 *
 * A list of names (`decidedBy`, `proposal.approvals`, `criteriaAgreement.agreed.by`) has no place for
 * a date or a condition. Those lists stay what the gates read; what they cannot say stands here.
 *
 * Rows are only ever added. A decision that takes a new number keeps the rows of the old one: each row
 * carries the values it was given for, so whether it still stands is read, never stored. What was
 * approved before there were rows has none, and is said to have no date; no date is made up for it.
 *
 * Pure: a new document, sharing what did not change. The clock is the caller's (`at`).
 *
 * @typedef {import('../types/context-doc').Approval} Approval
 * @typedef {Approval['of']} ApprovalOf
 * @typedef {{at: string, condition?: string}} Said  when, and on what condition
 */
import { CONFLICT_REF_PREFIX } from './ContextDslSchema.js'
import { APPROVED_DECISION_STATUS } from './PersonaProjection.js'

/** What an approval is of. Bound to the schema's enum. */
export const APPROVAL_OF = Object.freeze({
  DECISION: 'decision',
  /** A proposal, before and after its receipt: the criteria line gathers approvals one by one. */
  PROPOSAL: 'proposal',
  /** The end users' criteria, at one version. */
  CRITERIA: 'criteria',
})

const APPROVAL_REF = /^ap_([1-9][0-9]*)$/
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
const isTime = (/** @type {unknown} */ at) => typeof at === 'string' && UTC.test(at) && Number.isFinite(Date.parse(at))

const isOf = (/** @type {Approval} */ row, /** @type {ApprovalOf} */ of) => row.of.kind === of.kind && row.of.ref === of.ref && row.of.version === of.version
const isSame = (a, b) => a === b || JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
const sorted = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v)

/** The values a decision gives, by what it decides. Null when it carries none (a proposal's receipt). */
export function valuesOf(/** @type {import('../types/context-doc').Decision} */ { resolves, nominal, nominals }) {
  if (nominals) return { ...nominals }
  if (nominal == null || typeof resolves !== 'string') return null
  return { [resolves.startsWith(CONFLICT_REF_PREFIX) ? resolves.slice(CONFLICT_REF_PREFIX.length) : resolves]: nominal }
}

/**
 * Write one row for each person who approved.
 * @param {ContextDoc} doc
 * @param {ApprovalOf} of
 * @param {(string|null)[]} by  null = the document names nobody
 * @param {Said} said
 * @returns {ContextDoc}
 */
export function withApprovals(doc, of, by, { at, condition }) {
  if (!isTime(at)) throw new Error(`An approval needs the time it was given (UTC), got "${at}"`)
  if (by.length === 0) return doc
  const last = Math.max(0, ...(doc.approvals ?? []).map(a => Number(APPROVAL_REF.exec(a.ref)?.[1] ?? 0)))
  const values = of.kind === APPROVAL_OF.DECISION ? valuesOf((doc.decisions ?? []).find(d => d.ref === of.ref)) : null
  const words = condition?.trim()
  const rows = by.map((who, i) => /** @type {Approval} */ ({
    ref: `ap_${last + 1 + i}`, of, ...(who ? { by: who } : {}), at, ...(values ? { values } : {}), ...(words ? { condition: words } : {}),
  }))
  return { ...doc, approvals: [...(doc.approvals ?? []), ...rows] }
}

/**
 * Take back rows, for undo only: those of one act. The field goes with its last row, so undo gives the document there was.
 * @param {ContextDoc} doc
 * @param {ApprovalOf} of
 * @param {{by?: string[], at?: string}} [act]  those of these people, or given then; else all of it
 * @returns {ContextDoc}
 */
export function withoutApprovals(doc, of, { by, at } = {}) {
  const rows = (doc.approvals ?? []).filter(a => !(isOf(a, of) && (!by || by.includes(a.by)) && (!at || a.at === at)))
  const { approvals: _all, ...rest } = doc
  return /** @type {ContextDoc} */ (rows.length ? { ...rest, approvals: rows } : rest)
}

/** Why this person cannot approve, or null. A document that names people is approved by one of them. */
export function whyNotApprove(/** @type {ContextDoc} */ doc, /** @type {string|null} */ by) {
  const people = doc.actors ?? []
  if (by ? people.some(a => a.ref === by) : people.length === 0) return null
  return by ? `${by} is not in the file.` : 'Choose who approves. The record names them.'
}

const isApproved = (/** @type {import('../types/context-doc').Decision} */ d) => APPROVED_DECISION_STATUS.has(d.status)

/**
 * Approve a proposed decision as one person.
 * @param {ContextDoc} doc
 * @param {string} ref
 * @param {Said & {by: string|null}} said
 */
export function approveDecision(doc, ref, said) {
  const refusal = whyNotApprove(doc, said.by)
  if (refusal) throw new Error(refusal)
  const decided = { ...doc, decisions: (doc.decisions ?? []).map(d => (d.ref === ref ? { ...d, status: /** @type {const} */ ('agreed') } : d)) }
  return withApprovals(decided, { kind: APPROVAL_OF.DECISION, ref }, [said.by], said)
}

/** Undo of `approveDecision`. */
export function unapproveDecision(/** @type {ContextDoc} */ doc, /** @type {string} */ ref, /** @type {string} */ at) {
  const proposed = { ...doc, decisions: (doc.decisions ?? []).map(d => (d.ref === ref ? { ...d, status: /** @type {const} */ ('proposed') } : d)) }
  return withoutApprovals(proposed, { kind: APPROVAL_OF.DECISION, ref }, { at })
}

/** Does the row stand for what is decided now? */
const stands = (/** @type {ContextDoc} */ doc, /** @type {Approval} */ row) => {
  const d = (doc.decisions ?? []).find(x => x.ref === row.of.ref)
  return !!d && isApproved(d) && isSame(valuesOf(d), row.values ?? null)
}

/**
 * Why one more person's approval cannot be added to an approved decision, or null. Nothing is decided by it.
 * @param {ContextDoc} doc @param {string} ref @param {string|null} by
 */
export function whyNotAdd(doc, ref, by) {
  const d = (doc.decisions ?? []).find(x => x.ref === ref)
  if (!d || !isApproved(d) || !valuesOf(d)) return `${ref} is not an approved value.`
  if ((doc.approvals ?? []).some(a => a.of.kind === APPROVAL_OF.DECISION && a.of.ref === ref && a.by === by && stands(doc, a))) return `${by} has approved this already.`
  return whyNotApprove(doc, by)
}

/** Add the approval of one more person to what is approved already. */
export function addApproval(/** @type {ContextDoc} */ doc, /** @type {string} */ ref, /** @type {Said & {by: string|null}} */ said) {
  const refusal = whyNotAdd(doc, ref, said.by)
  if (refusal) throw new Error(refusal)
  return withApprovals(doc, { kind: APPROVAL_OF.DECISION, ref }, [said.by], said)
}

/**
 * @typedef {object} ApprovalEntry  one thing that was approved, or is being approved
 * @property {ApprovalOf} of
 * @property {import('../types/context-doc').Decision|null} decision  with values, for `kind: 'decision'`
 * @property {string|null} target     the claim a proposal changes
 * @property {(Approval & {stands: boolean})[]} rows  oldest first
 * @property {string[]} undated       named in the file, with no row: approved before dates were kept, or named when it was proposed
 * @property {boolean} canAdd         one more person may be added
 */

/**
 * Everything approved in the document, to be read by a person.
 * @param {ContextDoc} doc
 * @param {string[]} agreeing  who agrees to the criteria as they read now (`lineStatus().agreedBy`)
 * @returns {ApprovalEntry[]}
 */
export function approvalRecord(doc, agreeing) {
  const rowsOf = (/** @type {ApprovalOf} */ of) => (doc.approvals ?? []).filter(a => isOf(a, of)).map(a => ({ ...a, stands: of.kind !== APPROVAL_OF.DECISION || stands(doc, a) }))
  const entry = (/** @type {ApprovalOf} */ of, /** @type {string[]} */ names, more = {}) => {
    const rows = rowsOf(of)
    return { of, decision: null, target: null, canAdd: false, rows, undated: [...new Set(names)].filter(n => !rows.some(r => r.by === n && r.stands)), ...more }
  }
  const list = (/** @type {string|string[]|undefined} */ v) => (v === undefined ? [] : [v].flat())

  const decisions = (doc.decisions ?? []).filter(d => valuesOf(d) && (isApproved(d) || rowsOf({ kind: APPROVAL_OF.DECISION, ref: d.ref }).length > 0)).map(d => {
    const settled = (doc.agenda ?? []).filter(a => a.decision === d.ref).flatMap(a => a.decidedBy ?? [])
    return entry({ kind: APPROVAL_OF.DECISION, ref: d.ref }, isApproved(d) ? [...list(d.decidedBy), ...settled] : [], { decision: d, canAdd: isApproved(d) })
  })
  const proposals = (doc.proposals ?? []).filter(p => p.state === 'approved' || (p.approvals ?? []).length > 0)
    .map(p => entry({ kind: APPROVAL_OF.PROPOSAL, ref: p.ref }, [...list(p.decidedBy), ...(p.approvals ?? [])], { target: p.target.ref }))

  const { agreed } = doc.criteriaAgreement ?? {}
  const versions = [...new Set([...(doc.approvals ?? []).flatMap(a => (a.of.kind === APPROVAL_OF.CRITERIA ? a.of.version : [])), ...(agreed ? [agreed.version] : [])])].sort((a, b) => a - b)
  const criteria = versions.map(version => {
    if (version !== versions.at(-1)) return entry({ kind: APPROVAL_OF.CRITERIA, version }, agreed?.version === version ? agreed.by : [])
    // An answer changed after somebody agreed: they agreed to other criteria, and agree again.
    const now = entry({ kind: APPROVAL_OF.CRITERIA, version }, agreeing)
    return { ...now, rows: now.rows.map(r => ({ ...r, stands: agreeing.includes(r.by) && r === now.rows.findLast(x => x.by === r.by) })) }
  })
  return [...decisions, ...proposals, ...criteria]
}

/**
 * R18 — what a row says is in the document: the thing approved, and the person.
 * @param {ContextDoc} doc
 * @returns {string[]}
 */
export function approvalIssues(doc) {
  const issues = [], seen = new Set()
  const people = new Set((doc.actors ?? []).map(a => a.ref))
  for (const { ref, of, by, at } of doc.approvals ?? []) {
    const say = (/** @type {string} */ what) => issues.push(`approval "${ref}": ${what}`)
    if (seen.has(ref)) say('two approvals have this ref')
    seen.add(ref)
    if (!isTime(at)) say(`at "${at}" is not a time in UTC, like 2026-12-31T09:30:00Z`)
    if (by !== undefined && !people.has(by)) say(`by "${by}" does not reference any actor in actors[]`)
    if (of?.kind === APPROVAL_OF.DECISION) {
      if (!(doc.decisions ?? []).some(d => d.ref === of.ref)) say(`of "${of.ref}" does not reference any decision in decisions[]`)
    } else if (of?.kind === APPROVAL_OF.PROPOSAL) {
      const proposal = (doc.proposals ?? []).find(p => p.ref === of.ref)
      if (!proposal) say(`of "${of.ref}" does not reference any proposal in proposals[]`)
      else if (![proposal.decidedBy, proposal.approvals].flat().includes(by)) say(`"${by}" is not among those who approved proposal "${of.ref}"`)
    } else if (of?.kind === APPROVAL_OF.CRITERIA) {
      if (!Number.isInteger(of.version)) say('an approval of the criteria names their version')
      else if (!doc.criteriaAgreement) say('the document has no criteria agreement')
    } else say(`of.kind "${of?.kind}" is not one of ${Object.values(APPROVAL_OF).join(', ')}`)
  }
  return issues
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
