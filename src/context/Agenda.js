/**
 * Agenda — what actually reached the floor, and what the floor recorded
 * (ADR-104 D4 / U3 / U4).
 *
 * Pure computation: no I/O, no Three.js, no DOM. (PHILOSOPHY #3)
 * Returns new documents; never mutates its inputs. (PHILOSOPHY #6)
 *
 * States and transitions are specified in `docs/STATE_TRANSITIONS.md` §議題 —
 * not restated here (§1.1).
 *
 * ## The one rule (D4)
 *
 *   > Derived values are not stored. Human acts are stored.
 *
 * A conflict is re-derived by R6 from the requirement graph on every validate,
 * so it is never written down: opening the floor and looking at conflicts
 * leaves no trace, which is correct — nobody did anything yet. Tabling one,
 * settling it, and closing it undecided cannot be recomputed from the document,
 * so those are stored. This is why `agenda[]` holds **only tabled conflicts**
 * while the agenda a person sees is `agenda[] ∪ proposals[]`, assembled on read
 * by `projectAgenda()`: a proposal is already an agenda item the moment it
 * exists, and copying it into a second array would be the second source this
 * rule exists to prevent (§1.1).
 *
 * ## Undecided is a result (D4)
 *
 * "We met and did not settle it" is stored exactly like a settlement. If
 * tabling something is history, then quietly deleting the ones that went
 * nowhere is not.
 *
 * ## Re-flaring makes a new item (U3)
 *
 * A settled conflict that comes back is a **new** agenda item carrying
 * `supersedes`, never a reopened old one. Receipts stay an append-only line, so
 * "what is the current conclusion" always has one answer — the last settlement.
 * A branching history would give that question as many answers as branches, and
 * the provenance walk (Why tab, ADR-052) reconstructs the lineage from the
 * references anyway, which is the derived value D4 says not to store.
 *
 * @module context/Agenda
 */

import { ownerOf, TARGET_KIND, isOwnerUndeclared, isOwnerlessDeclared } from './Ownership.js'
import { APPROVAL_OF, withApprovals, withoutApprovals } from './Approvals.js'
import { PROPOSAL_STATE } from './Proposal.js'
import {
  isLineProposal, requiredApprovers, marginNeedsReading, marginSentence, marginIsStale, marginReadBy,
  marginReassessGuards,
} from './CriteriaLine.js'
import { hasKey } from './Keyring.js'
import { APPROVED_DECISION_STATUS } from './PersonaProjection.js'

/** Ref prefix for agenda items (parallel to `conflict_` / `nc_` / `prop_`). */
export const AGENDA_REF_PREFIX = 'ag_'

/** Agenda-item lifecycle (`docs/STATE_TRANSITIONS.md` §議題). */
export const AGENDA_STATE = Object.freeze({
  /** On the floor. The only non-terminal state. */
  OPEN: 'open',
  /** Resolved with every involved party's key. Terminal, and a receipt. */
  SETTLED: 'settled',
  /** Closed without a conclusion. Terminal, and **also** a receipt. */
  CLOSED_UNDECIDED: 'closed_undecided',
})

/** Legal transitions. Both ends terminal — re-flaring means a *new* item (U3). */
const AGENDA_TRANSITIONS = Object.freeze({
  [AGENDA_STATE.OPEN]:             [AGENDA_STATE.SETTLED, AGENDA_STATE.CLOSED_UNDECIDED],
  [AGENDA_STATE.SETTLED]:          [],
  [AGENDA_STATE.CLOSED_UNDECIDED]: [],
})

/** What an agenda row came from. Proposals are derived; conflicts are tabled. */
export const AGENDA_SOURCE = Object.freeze({
  CONFLICT: 'conflict',
  PROPOSAL: 'proposal',
})

/**
 * Table a conflict — the human act that starts the record (D4).
 *
 * @param {ContextDoc} ctx
 * @param {string} ref        — `ag_*`
 * @param {string} conflictRef — an R6 conflict ref (`conflict_*`)
 * @param {string} by          — who put it on the floor
 * @param {{supersedes?: string}} [opts]  the settled item this one re-opens (U3)
 * @returns {object} a new context object
 * @throws {Error} when the conflict already awaits a decision (0..1 — see `raiseGuards`)
 */
export function tableConflict(ctx, ref, conflictRef, by, { supersedes } = {}) {
  if (!ref?.startsWith(AGENDA_REF_PREFIX)) {
    throw new Error(`[Agenda] ref must start with "${AGENDA_REF_PREFIX}", got "${ref}"`)
  }
  if (!by) throw new Error('[Agenda] tabling is a human act — it must name who did it (ADR-104 D4)')
  const open = openItemFor(ctx, conflictRef)
  if (open) throw new Error(`[Agenda] "${conflictRef}" is already awaiting decision as "${open.ref}" — one conflict has at most one open item`)
  const item = { ref, conflict: conflictRef, by, state: AGENDA_STATE.OPEN }
  if (supersedes) item.supersedes = supersedes
  return { ...ctx, agenda: [...(ctx.agenda ?? []), item] }
}

/** The one item under which this conflict awaits a decision, or null (0..1). */
export function openItemFor(/** @type {ContextDoc} */ ctx, conflictRef) {
  return (ctx?.agenda ?? []).find(a => a.conflict === conflictRef && a.state === AGENDA_STATE.OPEN) ?? null
}

/**
 * **The raising gate** — may this conflict be put up for a decision, why not,
 * and what it follows (#483). The button and the command read this one answer,
 * so a refusal always has its reason (PHILOSOPHY #11), and the lineage
 * (`supersedes`, U3) is derived from the record, never supplied by a caller.
 *
 * @param {ContextDoc} ctx
 * @param {string} conflictRef
 * @param {{ inConflict: boolean, settled: boolean }} standing — read by the
 *   caller through `isSettled`, the one completion predicate
 * @returns {{ok: boolean, reasons: string[], openItem: object|null,
 *            supersedes: string|null, settled: boolean}}
 */
export function raiseGuards(ctx, conflictRef, { inConflict, settled }) {
  const reasons = []
  const openItem = openItemFor(ctx, conflictRef)
  if (!inConflict) reasons.push(`"${conflictRef}" is no longer a conflict in the file — there is nothing to raise.`)
  if (settled) reasons.push('This conflict is already resolved.')
  if (openItem) reasons.push('This conflict is already awaiting decision.')
  const closed = (ctx?.agenda ?? []).filter(a => a.conflict === conflictRef && a.state !== AGENDA_STATE.OPEN)
  return { ok: reasons.length === 0, reasons, openItem, supersedes: closed.at(-1)?.ref ?? null, settled }
}

/** How many rows of the projected agenda still await a decision — the header's count and the Floor tab's badge. */
export function openAgendaCount(rows) {
  return (rows ?? []).filter(r => r.state === AGENDA_STATE.OPEN).length
}

/** Remove a tabled item — the **undo** of tabling, not a domain transition. */
export function removeAgendaItem(/** @type {ContextDoc} */ ctx, ref) {
  return { ...ctx, agenda: (ctx.agenda ?? []).filter(a => a.ref !== ref) }
}

/** @param {ContextDoc} ctx @param {string} ref */
export function findAgendaItem(ctx, ref) {
  return (ctx?.agenda ?? []).find(a => a.ref === ref) ?? null
}

/**
 * The actors whose keys a settlement needs: the owners of every requirement the
 * conflict is between. Same shape as the existing n-ary joint Decision
 * (ADR-049 invariant 8) — a conflict over one variable is settled once, by
 * everyone, not pairwise.
 *
 * @param {ContextDoc} ctx
 * @param {object} conflict — an R6 conflict (`{ ref, variable, between[] }`)
 * @returns {string[]} distinct declared owners, in document order
 */
export function involvedOwners(ctx, conflict) {
  const owners = []
  for (const reqRef of conflict?.between ?? []) {
    const owner = ownerOf(ctx, { kind: TARGET_KIND.REQUIREMENT_ADMISSIBLE, ref: reqRef })
    if (!isOwnerUndeclared(owner) && !isOwnerlessDeclared(owner) && !owners.includes(owner)) {
      owners.push(owner)
    }
  }
  return owners
}

/**
 * **The settlement gate** — every reason a settlement is refused, from one call
 * (PHILOSOPHY #11, same shape as `approvalGuards`).
 *
 * @param {ContextDoc} ctx
 * @param {object} item      — the agenda item
 * @param {object} conflict  — the R6 conflict it tabled (live, re-derived)
 * @param {Set<string>|string[]} keyring
 * @returns {{ok: boolean, reasons: string[], required: string[], held: string[], conflict: object|null, decision: object|null, [more: string]: any}}
 */
export function settlementGuards(ctx, item, conflict, keyring) {
  const keys = keyring instanceof Set ? keyring : new Set(keyring ?? [])
  const reasons = []

  if (item.state !== AGENDA_STATE.OPEN) {
    reasons.push(`This item is already ${item.state} — a decided item is not decided again. Raise a new one that replaces it.`)
  }

  if (!conflict) {
    reasons.push(`"${item.conflict}" is no longer a conflict in the file — the disagreement is gone, so close the item without deciding rather than deciding a conflict that no longer exists.`)
  }

  const required = conflict ? involvedOwners(ctx, conflict) : []
  const missing  = required.filter(owner => !hasKey(keys, owner))
  if (conflict && required.length === 0) {
    reasons.push('None of the requirements in this conflict has a declared owner, so nobody can approve a decision. Declare owners first.')
  } else if (missing.length) {
    reasons.push(`Deciding needs approval from everyone involved — missing ${missing.join(', ')}.`)
  }

  return {
    ok: reasons.length === 0, reasons, required, held: required.filter(o => hasKey(keys, o)),
    // What the decision is about, so the row can show it before it is made (ADR-199).
    conflict: conflict ?? null,
    decision: decisionFor(ctx, item.conflict),
    // Requirements in it that nobody owns yet: the row asks for them where the
    // decision waits, not on a list of everything the file leaves open.
    undeclared: (conflict?.between ?? []).filter(ref =>
      isOwnerUndeclared(ownerOf(ctx, { kind: TARGET_KIND.REQUIREMENT_ADMISSIBLE, ref }))),
  }
}

/**
 * The Decision that resolves this conflict, or null (0..1 — ADR-199). The last
 * one wins, as the validator stamps `resolvedBy`.
 */
export function decisionFor(/** @type {ContextDoc} */ ctx, conflictRef) {
  return (ctx?.decisions ?? []).findLast(d => d.resolves === conflictRef) ?? null
}

/** The axes a value for this conflict needs, or null when it is one number. */
export function valueAxes(conflict) {
  const set = Object.values(conflict?.admissibleSets ?? {})[0]
  if (!set) throw new Error('[Agenda] a conflict without admissible sets has no value to decide')
  return Array.isArray(set) ? null : Object.keys(set)
}

/**
 * Why this value and reason cannot be written as a decision — `[]` when they can
 * (ADR-199 D2). The button and the command read this one answer.
 *
 * @param {object} conflict — live R6 conflict
 * @param {{nominal: number|object, rationale: string}|null} outcome
 */
export function outcomeProblems(conflict, outcome) {
  const axes = valueAxes(conflict)
  const nominal = outcome?.nominal
  const complete = axes ? axes.every(ax => Number.isFinite(nominal?.[ax])) : Number.isFinite(nominal)
  const problems = []
  if (!complete) problems.push(axes ? `Enter the value to decide (${axes.join(', ')}).` : 'Enter the value to decide.')
  if (!outcome?.rationale?.trim()) problems.push('Write the reason — it is saved with the decision.')
  return problems
}

/** Replace one agenda item, checking the transition is legal. */
function withAgendaState(/** @type {ContextDoc} */ ctx, ref, state, extra = {}) {
  const agenda = (ctx.agenda ?? []).map(item => {
    if (item.ref !== ref) return item
    const legal = AGENDA_TRANSITIONS[item.state] ?? []
    if (!legal.includes(state)) {
      throw new Error(
        `[Agenda] ${item.state} → ${state} is not a legal transition for "${ref}" ` +
        `(legal: ${legal.length ? legal.join(', ') : 'none — terminal'}). ` +
        'See docs/STATE_TRANSITIONS.md §議題.')
    }
    return { ...item, ...extra, state }
  })
  return { ...ctx, agenda }
}

/**
 * Settle a tabled conflict. Terminal, and a receipt.
 *
 * The item and the Decision move in one transform (ADR-199 D1): the Decision that
 * already resolves the conflict becomes `agreed`, or one is written from
 * `outcome` when there is none. `isSettled` reads only the Decision, so without
 * it the floor would say "decided" while the conflict stayed open (#483).
 *
 * `decidedBy` comes from the keyring intersection, never from the caller (U4),
 * and the keyring's size at this moment is burned in alongside it: a settlement
 * reached when only one party held keys is not invalidated later, it is
 * **counted** — the context that made it correct cannot be re-derived once more
 * people join (D4).
 *
 * @param {ContextDoc} ctx
 * @param {string} ref
 * @param {{decidedBy: string[], keyCardinality: number, at: string, condition?: string}} signature
 *   `at` and `condition` go to one row of `approvals[]` for each of them (ADR-256)
 * @param {{nominal: number|object, rationale: string}|null} [outcome]  read only
 *   when no Decision resolves the conflict yet; then required
 * @returns {object} a new context object
 */
export function settleAgendaItem(ctx, ref, signature, outcome = null) {
  const { decidedBy, keyCardinality } = signature
  if (!decidedBy?.length) {
    throw new Error(`[Agenda] settling "${ref}" needs at least one held key (ADR-104 D5 / U4)`)
  }
  const item = findAgendaItem(ctx, ref)
  if (!item) throw new Error(`[Agenda] no agenda item "${ref}"`)
  const existing = decisionFor(ctx, item.conflict)
  if (!existing && (outcome?.nominal == null || !outcome.rationale?.trim())) {
    throw new Error(`[Agenda] "${item.conflict}" has no decision yet — settling "${ref}" needs a value and a reason (ADR-199 D2)`)
  }
  /** @type {import('../types/context-doc').Decision} */
  const decision = existing
    ? { ...existing, status: APPROVED_DECISION_STATUS.has(existing.status) ? existing.status : 'agreed' }
    : {
        ref: `d_${ref}`,
        resolves: item.conflict,
        nominal: outcome.nominal,
        decidedBy,
        status: 'agreed',
        rationale: outcome.rationale.trim(),
        keyCardinalityAtDecision: keyCardinality,
      }
  const settled = withAgendaState(ctx, ref, AGENDA_STATE.SETTLED, {
    decidedBy,
    keyCardinalityAtDecision: keyCardinality,
    decision: decision.ref,
  })
  return withApprovals({
    ...settled,
    decisions: existing
      ? ctx.decisions.map(d => (d === existing ? decision : d))
      : [...(ctx.decisions ?? []), decision],
  }, { kind: APPROVAL_OF.DECISION, ref: decision.ref }, decidedBy, signature)
}

/**
 * Reverse `settleAgendaItem` — the **undo** path only. The item reopens and its
 * Decision goes back to `priorDecision`, or away when settling wrote it (`null`).
 * The rows given `at` that time go too.
 */
export function unsettleAgendaItem(/** @type {ContextDoc} */ ctx, ref, priorDecision, /** @type {string} */ at) {
  const { decision } = findAgendaItem(ctx, ref) ?? {}
  if (!decision) throw new Error(`[Agenda] "${ref}" names no decision to take back`)
  return {
    ...restoreAgendaState(withoutApprovals(ctx, { kind: APPROVAL_OF.DECISION, ref: decision }, { at }), ref, AGENDA_STATE.OPEN),
    decisions: priorDecision
      ? ctx.decisions.map(d => (d.ref === decision ? priorDecision : d))
      : ctx.decisions.filter(d => d.ref !== decision),
  }
}

/**
 * Close a tabled conflict without a conclusion. Terminal, and **also** a
 * receipt (D4) — it needs no key set, because nobody is claiming agreement.
 *
 * @param {ContextDoc} ctx
 * @param {string} ref
 * @param {{by: string, note?: string}} closer
 * @returns {object} a new context object
 */
export function closeAgendaItemUndecided(ctx, ref, { by, note }) {
  if (!by) throw new Error('[Agenda] closing is a human act — it must name who did it (ADR-104 D4)')
  return withAgendaState(ctx, ref, AGENDA_STATE.CLOSED_UNDECIDED, { closedBy: by, ...(note ? { note } : {}) })
}

/** Reverse a terminal transition — the **undo** path only (never a domain move). */
export function restoreAgendaState(/** @type {ContextDoc} */ ctx, ref, state) {
  const agenda = (ctx.agenda ?? []).map(item => {
    if (item.ref !== ref) return item
    const next = { ...item, state }
    delete next.decidedBy
    delete next.keyCardinalityAtDecision
    delete next.closedBy
    delete next.decision
    return next
  })
  return { ...ctx, agenda }
}

/**
 * **The agenda as a person sees it** — tabled conflicts ∪ proposals, assembled
 * on read so neither is stored twice (§1.1).
 *
 * Proposals appear as open items while they are `proposed`; approving or
 * withdrawing one moves it off the floor by the proposal's own transition,
 * which is why an approval does not also have to remember to close an agenda
 * row (there is no row to forget).
 *
 * @param {ContextDoc} ctx
 * @param {{conflicts?: object[]}} [validatorResult]  live R6 output
 * @returns {{ref: string, source: string, state: string, subject: string,
 *            by: string|undefined, live: boolean, supersedes?: string}[]}
 */
export function projectAgenda(ctx, validatorResult = {}) {
  const liveConflicts = new Set((validatorResult.conflicts ?? []).map(c => c.ref))

  const tabled = (ctx?.agenda ?? []).map(item => ({
    ref:     item.ref,
    source:  AGENDA_SOURCE.CONFLICT,
    state:   item.state,
    subject: item.conflict,
    by:      item.by,
    // A tabled conflict R6 no longer derives is still on the floor — the record
    // of tabling it is a human act. `live: false` says the disagreement itself
    // went away, which is a settlement gate, not a reason to drop the row.
    live:    liveConflicts.has(item.conflict),
    ...(item.supersedes ? { supersedes: item.supersedes } : {}),
    ...(item.decidedBy ? { decidedBy: item.decidedBy } : {}),
    // The Decision itself, so the row can say what was decided (ADR-199).
    ...(item.decision ? { decision: ctx.decisions?.find(d => d.ref === item.decision) } : {}),
  }))

  const proposed = (ctx?.proposals ?? [])
    .filter(p => p.state === PROPOSAL_STATE.PROPOSED)
    .map(p => ({
      ref:     p.ref,
      source:  AGENDA_SOURCE.PROPOSAL,
      state:   AGENDA_STATE.OPEN,
      subject: p.target.ref,
      by:      p.by,
      live:    true,
      // ADR-165 D5: a change to the agreed line waits on every other end user,
      // so the row says how many have approved out of how many.
      ...(isLineProposal(ctx, p)
        ? { line: {
            approvals: p.approvals ?? [], required: requiredApprovers(ctx, p),
            // ADR-165 D5 / D6 (PR4): what core/ said the change gives up, and who read it.
            // A margin is of one version of the line: a stale one says so, its
            // earlier reads no longer count, and it can be assessed again.
            margin: p.margin ?? null, marginNeedsReading: marginNeedsReading(p, ctx),
            marginSentence: marginSentence(p, ctx), offeringsReadBy: marginReadBy(ctx, p),
            marginIsStale: marginIsStale(ctx, p), marginReassess: marginReassessGuards(ctx, p),
          } }
        : {}),
    }))

  return [...tabled, ...proposed]
}

/**
 * What is left to resolve, counted by kind (D4). The header prints their sum as one number and
 * the kinds in words behind it (ADR-272, `view/OpenItems.js`); `raised` is what the sum needs to
 * count a conflict once, since a raised one is both an open conflict and an open item.
 *
 * Zero is displayed, not hidden (PHILOSOPHY #15 / #31).
 *
 * @param {ContextDoc} ctx
 * @param {{conflicts?: object[]}|null|undefined} validatorResult
 * @param {{openConflicts: string[], undeclaredOwners: number, questions: number}} counts —
 *   `openConflicts` (refs) is read by the caller through `isSettled` (#483): R6 keeps deriving a conflict
 *   after its decision is approved, so the raw list is not what is left to resolve
 * @returns {{conflicts: number, raised: number, agenda: number, questions: number, unowned: number}}
 *   `unowned` is the part of `questions` that asks for an owner
 */
export function agendaCounters(ctx, validatorResult, counts) {
  if (!Array.isArray(counts?.openConflicts) || !Number.isInteger(counts.questions) || !Number.isInteger(counts.undeclaredOwners)) {
    throw new Error('[Agenda] agendaCounters needs openConflicts, questions and undeclaredOwners — a missing count is not 0 (PHILOSOPHY #31)')
  }
  const rows = projectAgenda(ctx, validatorResult)
  const open = new Set(counts.openConflicts)
  return {
    conflicts: open.size,
    raised:    openAgendaCount(rows.filter(r => r.source === AGENDA_SOURCE.CONFLICT && open.has(r.subject))),
    agenda:    openAgendaCount(rows),
    questions: counts.questions,
    unowned:   counts.undeclaredOwners,
  }
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
