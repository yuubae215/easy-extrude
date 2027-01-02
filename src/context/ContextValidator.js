/**
 * ContextValidator — validate a Context DSL object and *generate* OpenQuestions.
 *
 * Pure computation: no I/O, no Three.js, no DOM.
 *
 * The key design point (ADR-046 §4): OpenQuestions are not authored by humans.
 * They are emitted mechanically by these rules, so that requirement/spec gap
 * detection no longer depends on who happened to attend the review.
 *
 * Rules implemented (MVP):
 *   R1 unknown-attr        — Fact.attrs value === "unknown"        → OpenQuestion
 *   R2 dangling-trace      — trace.from must reference an existing
 *                            fact / intent / obligation / decision
 *                            / requirement                          → error
 *   R3 orphan-spec         — every spec entity and constraint must
 *                            appear as trace.to                     → error
 *   R4 unassigned-scope    — Obligation.responsible === "unassigned"→ OpenQuestion
 *   R5 blocked-acceptance  — acceptance.requires resolves to an
 *                            unknown attr or assumed/unknown fact   → blockedChecks
 *
 * ADR-049 Phase 1 rules (context/0.2):
 *   R6 conflict            — requirements constraining the same shared
 *                            variable with disjoint admissible
 *                            intervals                              → conflicts
 *   R7 negotiation-cluster — alternating cycle in the Requirement–
 *                            Variable bipartite graph               → negotiationClusters
 *   R9 stated-without-kpi  — admissible.source === "stated" with no
 *                            (kpi, criterion) backing               → OpenQuestion
 *
 * ADR-049 Phase 2 rules:
 *   stated→derived promotion — a stated requirement carrying a closed-form
 *                            monotonic kpi is promoted to a derived interval
 *                            (AdmissiblePromotion) BEFORE R6/R7/R9 run
 *   R8 role-kpi-catalog    — an actor of a discipline whose catalog-mandatory
 *                            KPI is contributed by no requirement → OpenQuestion
 *
 * ADR-165 PR1 rules (context/0.6):
 *   R12 unheard-criteria   — no end user at all, or an end user with blank
 *                            fields in the value tree (CriteriaElicitation)
 *                                                                   → OpenQuestion
 *   R13 undeclared-function— an end user whose job function is not declared
 *                            (incl. the legacy role "endUser")      → OpenQuestion
 *
 * ADR-165 PR2 rules:
 *   R12 unagreed-criteria  — everything is heard but not every end user has
 *                            agreed to the line                     → OpenQuestion
 *   R14 line integrity     — the agreement names end users; the document's
 *                            line equals agreed ⊕ approved proposals (drift is
 *                            a frozen field rewritten without a proposal)
 *                                                                   → error
 *
 * ADR-168 S1 rule (context/0.7):
 *   R15 arrangement        — every declared arrangement names an actor (`by`),
 *                            Solids of the layout, 1..2 sides, a direction in
 *                            the frame of reference its contact allows, a
 *                            declared viewer for front/back/left/right, one
 *                            claim per (pair × claimant), at most one kinematic
 *                            link per pair (domain/arrangement.js)  → error
 *       claim conflicts    — two claimants saying different things about the
 *                            same pair on the same axis and frame   → arrangementConflicts
 *
 * ADR-170 S3 rule (additive within context/0.7):
 *   R16 zone owner         — every `owners[]` row names a zone of the layout
 *                            (only zones may carry one yet), an actor or
 *                            "none", and at most one row per zone   → error
 *
 * ADR-218 rule (additive within context/0.7):
 *   R17 value set          — every `valueSets[]` row holds numbers for variables
 *                            of the document, and names an actor if anyone → error
 *
 * ADR-256 rule (additive within context/0.7):
 *   R18 approval           — every `approvals[]` row names a thing and an actor of
 *                            the document, and a time in UTC        → error
 *
 * @module context/ContextValidator
 */

import {
  CONTEXT_DSL_VERSION,
  SUPPORTED_VERSIONS,
  VALID_FACT_STATUS,
  BLOCKING_FACT_STATUS,
  VALID_CHECK_MODES,
  VALID_TRACE_KINDS,
  VALID_NEGOTIABILITY,
  VALID_ADMISSIBLE_SOURCE,
  VALID_REGION_KINDS,
  VALID_PREDICATE_KINDS,
  KPI_PICTURES,
  REGION_AXES,
  CONFLICT_REF_PREFIX,
  VALID_PROPOSAL_STATE,
  VALID_AGENDA_STATE,
  UNKNOWN,
  UNASSIGNED,
} from './ContextDslSchema.js'
import { PROPOSAL_REF_PREFIX, PROPOSAL_STATE, sameClaimValue } from './Proposal.js'
import { AGENDA_REF_PREFIX, AGENDA_STATE } from './Agenda.js'
import { APPROVED_DECISION_STATUS } from './PersonaProjection.js'
import { OWNER_NONE_DECLARED, TARGET_KIND, isOwnerUndeclared, isOwnerlessDeclared, claimExists } from './Ownership.js'
import { isZonePlaceType } from '../domain/zone.js'
import { detectConflicts, detectNegotiationClusters } from './RequirementGraph.js'
import { promoteAdmissible } from './AdmissiblePromotion.js'
import { requiredKpis } from './RoleKpiCatalog.js'
import { MalformedPredicate } from './PredicateEngine.js'
import { MalformedSensingPredicate } from './SensingPreconditions.js'
import { answerCheck } from './PoseChecks.js'
import { CRITERIA_CATEGORIES, CRITERIA_ELEMENTS, criteriaElementOf } from './CriteriaCatalog.js'
import { countUnheard, BLANK_FIELD } from './CriteriaElicitation.js'
import { isEndUser, jobFunctionOf, writesLegacyStanceRole } from './ActorStance.js'
import { lineStatus, lineDrift, LINE_STATUS, agreementOf } from './CriteriaLine.js'
import { arrangementIssues, claimConflicts } from '../domain/arrangement.js'
import { arrangementWorldOf } from '../layout/ArrangementReport.js'
import { layoutForChecks, navigate, predicateForChecks } from './LayoutReferences.js'
import { againstErrors } from './ValueAgainst.js'
import { valueSetIssues } from './ValueSets.js'
import { planOrderIssues } from './PlanOrder.js'
import { outcomeIssues } from './Outcomes.js'
import { equipmentIssues } from './Equipment.js'
import { approvalIssues } from './Approvals.js'

export { navigate } from './LayoutReferences.js'

/**
 * @param {ContextDoc} ctx — Context DSL object
 * @param {{armOf?: ((modelId: string) => import('./ArmPreconditions.js').Arm)|null}} [options]
 *   `armOf` — the arm's shape, for the checks that name a robot (ADR-197 S2); without it they are blocked and say so
 * @returns {{ valid: boolean, errors: string[], openQuestions: object[], blockedChecks: object[],
 *             conflicts: object[], negotiationClusters: object[], promoted: string[],
 *             checkResults: object[], arrangementConflicts: object[] }}
 */
export function validateContext(ctx, { armOf = null } = {}) {
  const errors        = []
  const openQuestions = []
  const blockedChecks = []
  const checkResults  = []
  // A check judges a thing where the document's own values put it — a decided
  // position included (ADR-201 D3). Resolved once, and only if a check asks.
  let resolvedLayout = null
  const judgedLayout = () => (resolvedLayout ??= { of: layoutForChecks(ctx) }).of

  if (!ctx || typeof ctx !== 'object') {
    return { valid: false, errors: ['Context DSL must be a non-null object'], openQuestions, blockedChecks, conflicts: [], negotiationClusters: [], promoted: [], checkResults, arrangementConflicts: [] }
  }

  if (!SUPPORTED_VERSIONS.includes(ctx.version)) {
    errors.push(`version must be one of ${SUPPORTED_VERSIONS.map(v => `"${v}"`).join(', ')}, got "${ctx.version}"`)
  }

  const facts        = new Map((ctx.given        ?? []).map(f => [f.ref, f]))
  const intents      = new Map((ctx.intents      ?? []).map(g => [g.ref, g]))
  const obligations  = new Map((ctx.obligations  ?? []).map(o => [o.ref, o]))
  const decisions    = new Map((ctx.decisions    ?? []).map(d => [d.ref, d]))
  const proposals    = new Map((ctx.proposals    ?? []).map(p => [p.ref, p]))
  const agenda       = new Map((ctx.agenda       ?? []).map(a => [a.ref, a]))
  const variables    = new Map((ctx.variables    ?? []).map(v => [v.ref, v]))
  const requirements = new Map((ctx.requirements ?? []).map(r => [r.ref, r]))

  // ── R0: basic fact shape ────────────────────────────────────────────────────
  for (const fact of facts.values()) {
    if (!VALID_FACT_STATUS.includes(fact.status)) {
      errors.push(`given "${fact.ref}": status "${fact.status}" is not valid. Use one of: ${VALID_FACT_STATUS.join(', ')}`)
    }
  }

  // ── R1: unknown attributes → OpenQuestion ───────────────────────────────────
  for (const fact of facts.values()) {
    for (const [key, value] of Object.entries(fact.attrs ?? {})) {
      if (value === UNKNOWN) {
        openQuestions.push({
          ref:        `oq_unknown_${fact.ref}_${key}`,
          raisedBy:   'R1:unknown-attr',
          about:      `${fact.ref}.attrs.${key}`,
          summary:    `${key} of "${fact.subject}" is not confirmed yet (marked ${fact.status})`,
        })
      }
    }
  }

  // ── R4: unassigned obligations → OpenQuestion ───────────────────────────────
  for (const obligation of obligations.values()) {
    if (obligation.responsible === UNASSIGNED) {
      openQuestions.push({
        ref:      `oq_scope_${obligation.ref}`,
        raisedBy: 'R4:unassigned-scope',
        about:    obligation.ref,
        summary:  `Responsibility for "${obligation.deliverable}" is not agreed — blocks billing sign-off`,
      })
    }
  }

  // ── R0': variable shape — region descriptor (ADR-049 Phase 3) ────────────────
  for (const variable of variables.values()) {
    const region = variable.region
    if (region === undefined) continue
    if (!VALID_REGION_KINDS.includes(region.kind)) {
      errors.push(`variable "${variable.ref}": region.kind "${region.kind}" is not valid. Use one of: ${VALID_REGION_KINDS.join(', ')} (convex polygons are out of scope — ADR-049 Phase 3 AABB-only)`)
    }
    const axes = region.axes
    if (!Array.isArray(axes) || axes.length === 0 || !axes.every(ax => REGION_AXES.includes(ax))) {
      errors.push(`variable "${variable.ref}": region.axes must be a non-empty subset of ${REGION_AXES.join('/')}`)
    } else {
      for (const ax of axes) {
        const dom = region.domain?.[ax]
        if (!isInterval(dom)) {
          errors.push(`variable "${variable.ref}": region.domain.${ax} must be [min, max] with min < max`)
        }
      }
    }
  }

  // ── R0': requirement / variable shape (ADR-049) ─────────────────────────────
  for (const req of requirements.values()) {
    for (const variable of req.constrains ?? []) {
      if (!variables.has(variable)) {
        errors.push(`requirement "${req.ref}": constrains "${variable}" does not reference any variable in variables[]`)
      }
    }
    // A criteria expectation (ADR-165 D2 — kpi.name is a catalog element) is
    // what an end user expects of the outcome (takt, margin …), not a claim on
    // a design variable: which variables a takt expectation bears on is the
    // solver's mapping (core/ — §AI 向けガード 軸 1), so it may constrain none.
    // Everything it does list is still checked above.
    if ((req.constrains ?? []).length === 0 && criteriaElementOf(req) === null) {
      errors.push(`requirement "${req.ref}": constrains must list at least one shared variable`)
    }
    const { measuredBy } = req.kpi ?? {}
    if (measuredBy !== undefined && (ctx.acceptance ?? []).find(c => c.ref === measuredBy)?.predicate?.kind !== 'can_carry') {
      errors.push(`requirement "${req.ref}": kpi.measuredBy "${measuredBy}" is not a "can_carry" check in acceptance[], the only one a time is measured on`)
    }
    if (req.negotiability !== undefined && !VALID_NEGOTIABILITY.includes(req.negotiability)) {
      errors.push(`requirement "${req.ref}": negotiability "${req.negotiability}" is not valid. Use one of: ${VALID_NEGOTIABILITY.join(', ')}`)
    }
    errors.push(...kpiShowsIssues(req, ctx.acceptance ?? []))
    const admissible = req.admissible
    if (admissible !== undefined) {
      if (!VALID_ADMISSIBLE_SOURCE.includes(admissible.source)) {
        errors.push(`requirement "${req.ref}": admissible.source "${admissible.source}" is not valid. Use one of: ${VALID_ADMISSIBLE_SOURCE.join(', ')}`)
      }
      const hasInterval = admissible.interval !== undefined
      const hasRegion   = admissible.region !== undefined
      if (hasInterval && hasRegion) {
        errors.push(`requirement "${req.ref}": admissible has both interval and region — use exactly one`)
      }
      if (hasInterval && !isInterval(admissible.interval)) {
        errors.push(`requirement "${req.ref}": admissible.interval must be [min, max] with min < max`)
      }

      // Region admissible must match a single region variable, axis-for-axis.
      if (hasRegion) {
        const varRef    = (req.constrains ?? []).length === 1 ? req.constrains[0] : null
        const variable  = varRef ? variables.get(varRef) : null
        const region    = variable?.region
        if (!varRef) {
          errors.push(`requirement "${req.ref}": admissible.region requires constraining exactly one region variable`)
        } else if (!region) {
          errors.push(`requirement "${req.ref}": admissible.region constrains "${varRef}", which is not a region variable`)
        } else {
          const box = admissible.region
          for (const ax of region.axes ?? []) {
            if (!isInterval(box?.[ax])) {
              errors.push(`requirement "${req.ref}": admissible.region.${ax} must be [min, max] with min < max`)
            }
          }
          const extra = Object.keys(box ?? {}).filter(ax => !(region.axes ?? []).includes(ax))
          if (extra.length > 0) {
            errors.push(`requirement "${req.ref}": admissible.region axes [${extra.join(', ')}] do not match variable "${varRef}" axes [${(region.axes ?? []).join(', ')}]`)
          }
        }
      }

      // Scalar admissible on a region variable (and vice versa) is a mismatch.
      if (hasInterval && (req.constrains ?? []).length === 1) {
        const variable = variables.get(req.constrains[0])
        if (variable?.region) {
          errors.push(`requirement "${req.ref}": admissible.interval constrains region variable "${req.constrains[0]}" — use admissible.region`)
        }
      }
    }
  }

  // ── stated → derived auto-promotion (ADR-049 Phase 2) ───────────────────────
  // R0' validated the human-authored requirements above. Now promote every
  // promotable `stated` requirement to a `derived` interval (closed-form
  // monotonic KPI inverted over the variable's domain). R9/R6/R7 and the
  // Decision checks run on the promoted set so the canonical region governs
  // both the open-question and the conflict outputs. promoteAdmissible returns
  // a new Map and never mutates the input (PHILOSOPHY #6).
  const { requirements: liveRequirements, promoted } = promoteAdmissible(requirements, variables, facts)

  // ── R9: stated admissible region without KPI backing → OpenQuestion ─────────
  // ADR-049 invariant 6: the canonical admissible region is derived from
  // (kpi, criterion). A stated region (form answer or 3D sketch) is accepted
  // provisionally, but the criterion behind it must be asked for — otherwise
  // a later relaxation cannot be quantified.
  for (const req of liveRequirements.values()) {
    if (req.admissible?.source === 'stated' && (!req.kpi || !req.criterion)) {
      openQuestions.push({
        ref:      `oq_kpi_${req.ref}`,
        raisedBy: 'R9:stated-without-kpi',
        about:    req.ref,
        summary:  `Requirement "${req.ref}" (${req.by}) gives only an allowed range — the KPI and pass/fail criterion behind it are missing, so it cannot be weighed against other requirements`,
      })
    }
  }

  // ── R8: role-KPI catalog (ADR-049 Phase 2) ──────────────────────────────────
  // For each engineering discipline present among the actors, every KPI the
  // versioned catalog marks mandatory for that discipline must be contributed by
  // some requirement authored by an actor of that discipline. A gap surfaces as
  // an OpenQuestion — "did the right expert get asked?" becomes a reviewable
  // asset rather than depending on who attended the kick-off (ADR-049 §5.1).
  const catalog          = ctx.kpiCatalog
  const actors           = ctx.actors ?? []
  const disciplineByActor = new Map(actors.map(a => [a.ref, a.discipline]))
  const disciplines       = [...new Set(actors.map(a => a.discipline).filter(Boolean))].sort()
  for (const discipline of disciplines) {
    const contributed = new Set()
    for (const req of liveRequirements.values()) {
      if (disciplineByActor.get(req.by) === discipline && req.kpi?.name) contributed.add(req.kpi.name)
    }
    for (const kpiName of requiredKpis(discipline, catalog)) {
      if (!contributed.has(kpiName)) {
        openQuestions.push({
          ref:      `oq_rolekpi_${discipline}_${kpiName}`,
          raisedBy: 'R8:role-kpi-catalog',
          about:    discipline,
          summary:  `No requirement constrains the mandatory KPI "${kpiName}" for the ${discipline} discipline — a required catalog item is unmet`,
        })
      }
    }
  }

  // ── R6: conflicts / R7: negotiation clusters (computed, never authored) ─────
  const conflicts           = detectConflicts(liveRequirements)
  const negotiationClusters = detectNegotiationClusters(liveRequirements)
  const conflictByRef       = new Map(conflicts.map(c => [c.ref, c]))

  // ── Decision extensions (ADR-049): resolves conflict | Variable[], relaxes ──
  for (const decision of decisions.values()) {
    const resolves = decision.resolves

    if (Array.isArray(resolves)) {
      // n-ary joint decision over shared variables (invariant 8)
      for (const ref of resolves) {
        if (!variables.has(ref)) {
          errors.push(`decision "${decision.ref}": resolves "${ref}" does not reference any variable in variables[]`)
        }
        if (decision.nominals?.[ref] === undefined) {
          errors.push(`decision "${decision.ref}": nominals is missing an entry for "${ref}" — an n-ary Decision must carry a nominal for every variable at once (ADR-049 invariant 8)`)
        }
      }
      // a joint decision covering all of a cluster's variables resolves it
      for (const cluster of negotiationClusters) {
        if (cluster.variables.every(v => resolves.includes(v))) {
          cluster.resolvedBy = decision.ref
        }
      }
    } else if (typeof resolves === 'string' && resolves.startsWith(CONFLICT_REF_PREFIX)) {
      const conflict = conflictByRef.get(resolves)
      // A conflict that was put up and decided, and that a later edit made go
      // away, was emitted once: its Decision is history, not an error (ADR-199 D4).
      const decidedHere = [...agenda.values()].some(a => a.conflict === resolves && a.decision === decision.ref)
      if (!conflict && !decidedHere) {
        errors.push(`decision "${decision.ref}": resolves "${resolves}" — R6 does not produce this Conflict from the current graph. A conflict that was never emitted cannot be resolved (ADR-049 invariant 7)`)
      } else if (conflict) {
        conflict.resolvedBy = decision.ref
      }
    } else if (typeof resolves === 'string' && resolves.startsWith(PROPOSAL_REF_PREFIX)) {
      // ADR-104 U1: an approval receipt resolves the proposal it accepted. The
      // receipt and the claim move in one transform, so a receipt pointing at a
      // proposal that is not approved means the two came apart somewhere.
      const proposal = proposals.get(resolves)
      if (!proposal) {
        errors.push(`decision "${decision.ref}": resolves "${resolves}" does not reference any proposal in proposals[]`)
      } else if (proposal.state !== PROPOSAL_STATE.APPROVED) {
        errors.push(`decision "${decision.ref}": resolves proposal "${resolves}", which is "${proposal.state}" — a receipt exists only for an approved proposal, and approval writes both in one command (ADR-104 U1)`)
      }
    } else if (typeof resolves === 'string') {
      if (!facts.has(resolves) && !variables.has(resolves)) {
        errors.push(`decision "${decision.ref}": resolves "${resolves}" does not reference any fact, variable, conflict, or proposal`)
      }
    } else {
      errors.push(`decision "${decision.ref}": resolves must be a fact ref, a conflict ref, a proposal ref, or an array of variable refs`)
    }

    if (decision.relaxes !== undefined && !liveRequirements.has(decision.relaxes.requirement)) {
      errors.push(`decision "${decision.ref}": relaxes.requirement "${decision.relaxes?.requirement}" does not reference any requirement in requirements[]`)
    }
  }

  // ── R10: undeclared ownership → OpenQuestion (ADR-104 D2) ───────────────────
  // An absent `owner` is not "no owner". It collapses three situations —
  // genuinely unowned / the owner forgot to say so / everyone is waiting for
  // someone else to claim it — and only the first is legitimate. Zero has no
  // field of its own to look wrong in (PHILOSOPHY #31), so the count is raised
  // here rather than defaulted away. `by` is deliberately not promoted: that
  // would be the default this rule exists to refuse.
  for (const req of liveRequirements.values()) {
    if (isOwnerUndeclared(req.owner)) {
      openQuestions.push({
        ref:      `oq_owner_${req.ref}`,
        raisedBy: 'R10:undeclared-owner',
        about:    req.ref,
        summary:  `Nobody has declared who owns "${req.ref}" — until someone does, changing it can only be proposed. Declare an owner, or declare "${OWNER_NONE_DECLARED}" if it genuinely belongs to no one`,
      })
    }
  }

  // ── R11: proposal integrity (ADR-104 D3 / U2) ───────────────────────────────
  for (const proposal of proposals.values()) {
    if (!proposal.ref?.startsWith(PROPOSAL_REF_PREFIX)) {
      errors.push(`proposal "${proposal.ref}": ref must start with "${PROPOSAL_REF_PREFIX}"`)
    }
    if (!VALID_PROPOSAL_STATE.includes(proposal.state)) {
      errors.push(`proposal "${proposal.ref}": state "${proposal.state}" is not valid. Use one of: ${VALID_PROPOSAL_STATE.join(', ')}`)
    }
    if (!proposal.rationale?.trim()) {
      errors.push(`proposal "${proposal.ref}": a proposal must carry a rationale — it becomes Decision.rationale, and a receipt without one cannot say why the change was accepted (ADR-104 D3)`)
    }
    if (sameClaimValue(proposal.from, proposal.to)) {
      errors.push(`proposal "${proposal.ref}": from and to are equal — a proposal carries a diff, and approving a no-op would record a receipt that states nothing (ADR-104 D3)`)
    }
    if (!Object.values(TARGET_KIND).includes(proposal.target?.kind)) {
      errors.push(`proposal "${proposal.ref}": target.kind "${proposal.target?.kind}" is not a declared claim kind (${Object.values(TARGET_KIND).join(', ')})`)
    } else if (!claimExists(ctx, proposal.target)) {
      errors.push(`proposal "${proposal.ref}": target "${proposal.target.ref}" does not reference any ${proposal.target.kind === TARGET_KIND.ACTOR_MIX ? 'actor in actors[]' : 'requirement in requirements[]'}`)
    }
    // Staleness is NOT checked here. Whether `from` still matches is derived at
    // the moment approval is attempted (U2) — recording it as a document error
    // would turn a live question into a stored answer, which is the second
    // source this design refuses (§1.1). A stale proposal is a legal document.
    if (proposal.state === PROPOSAL_STATE.APPROVED) {
      const receipt = [...decisions.values()].find(d => d.resolves === proposal.ref)
      if (!receipt) {
        errors.push(`proposal "${proposal.ref}": approved but no Decision resolves it — approval writes the claim and the receipt in one command (ADR-104 U1), so a missing receipt means the two came apart`)
      }
      // ADR-165 D5: a line change approved with no other end user present is
      // legitimate and says so (`approversRequired: []`); otherwise every
      // required approver must be in decidedBy.
      const required = proposal.approversRequired
      if (Array.isArray(required)) {
        const missing = required.filter(r => !(proposal.decidedBy ?? []).includes(r))
        if (missing.length) {
          errors.push(`proposal "${proposal.ref}": approved without ${missing.join(', ')} — a change to the agreed line needs every other end user's approval (ADR-165 D5)`)
        }
      } else if (!proposal.decidedBy?.length) {
        errors.push(`proposal "${proposal.ref}": approved without decidedBy — the receipt exists to record that the owner agreed (ADR-104 D5)`)
      }
    }
    if (proposal.state === PROPOSAL_STATE.REJECTED && !proposal.rejectedBy?.length) {
      errors.push(`proposal "${proposal.ref}": rejected without rejectedBy — a rejection is a human act and names who made it`)
    }
  }

  // ── R11': agenda integrity (ADR-104 D4 / U3) ────────────────────────────────
  const openItemByConflict = new Map()
  for (const item of agenda.values()) {
    if (item.state === AGENDA_STATE.OPEN) {
      const other = openItemByConflict.get(item.conflict)
      if (other) errors.push(`agenda item "${item.ref}": conflict "${item.conflict}" is already awaiting decision as "${other}" — one conflict has at most one open item`)
      else openItemByConflict.set(item.conflict, item.ref)
    }
    if (!item.ref?.startsWith(AGENDA_REF_PREFIX)) {
      errors.push(`agenda item "${item.ref}": ref must start with "${AGENDA_REF_PREFIX}"`)
    }
    if (!VALID_AGENDA_STATE.includes(item.state)) {
      errors.push(`agenda item "${item.ref}": state "${item.state}" is not valid. Use one of: ${VALID_AGENDA_STATE.join(', ')}`)
    }
    if (!item.by) {
      errors.push(`agenda item "${item.ref}": tabling is a human act — it must name who did it (ADR-104 D4)`)
    }
    if (typeof item.conflict !== 'string' || !item.conflict.startsWith(CONFLICT_REF_PREFIX)) {
      errors.push(`agenda item "${item.ref}": conflict "${item.conflict}" is not a conflict ref — only R6 output can be tabled (ADR-049 invariant 7)`)
    }
    // A tabled conflict R6 no longer derives is NOT an error: the disagreement
    // may well have been resolved by the edit that made it disappear, and the
    // act of tabling it stays part of the history either way (D4). The
    // settlement gate is where "the conflict is gone" has consequences.
    if (item.supersedes !== undefined) {
      const prior = agenda.get(item.supersedes)
      if (!prior) {
        errors.push(`agenda item "${item.ref}": supersedes "${item.supersedes}" does not reference any agenda item`)
      } else if (prior.state === AGENDA_STATE.OPEN) {
        errors.push(`agenda item "${item.ref}": supersedes "${item.supersedes}", which is still open — a re-flare supersedes a *closed* item, otherwise the same question is on the floor twice (ADR-104 U3)`)
      }
    }
    if (item.state === AGENDA_STATE.SETTLED && !item.decidedBy?.length) {
      errors.push(`agenda item "${item.ref}": settled without decidedBy — settling a conflict needs every involved party's key (ADR-104 D5)`)
    }
    // ADR-199 D1. A settled item without `decision` is a record from before the
    // rule and stays valid; one that names a Decision must name the one it approved.
    if (item.decision !== undefined) {
      const decision = decisions.get(item.decision)
      if (item.state !== AGENDA_STATE.SETTLED) {
        errors.push(`agenda item "${item.ref}": names decision "${item.decision}" but is "${item.state}" — only a settled item names the decision it made`)
      }
      if (!decision) {
        errors.push(`agenda item "${item.ref}": decision "${item.decision}" does not reference any decision in decisions[]`)
      } else if (decision.resolves !== item.conflict) {
        errors.push(`agenda item "${item.ref}": decision "${item.decision}" resolves "${decision.resolves}", not this item's conflict "${item.conflict}"`)
      } else if (!APPROVED_DECISION_STATUS.has(decision.status)) {
        errors.push(`agenda item "${item.ref}": decision "${item.decision}" is "${decision.status}" — settling approves the decision in the same step (ADR-199 D1)`)
      }
    }
  }

  // ── R18: approvals (ADR-256) ────────────────────────────────────────────────
  errors.push(...approvalIssues(ctx))

  // ── ADR-165 D1: stance and job function are two fields ──────────────────────
  for (const actor of ctx.actors ?? []) {
    if (ctx.version === CONTEXT_DSL_VERSION && writesLegacyStanceRole(actor)) {
      errors.push(`actor "${actor.ref}": role "${actor.role}" is a stance, not a job function — in ${CONTEXT_DSL_VERSION} write endUser: true and declare the job in role (ADR-165 D1)`)
    }
    if (actor.mix !== undefined) {
      if (!isEndUser(actor)) {
        errors.push(`actor "${actor.ref}": mix (the QCD + S ratio) is asked of end users only — declare endUser: true or remove it (ADR-165 D2)`)
      } else if (CRITERIA_CATEGORIES.every(c => actor.mix[c] === 0)) {
        errors.push(`actor "${actor.ref}": every mix value is 0 — a ratio of all zeros states no preference at all; leave the unanswered ones blank instead (ADR-165 D2)`)
      }
    }
  }

  // ── R12: unheard criteria → OpenQuestion (ADR-165 力学 1) ───────────────────
  // Counted against the catalog, not against the rows present: safety is the
  // element nobody says aloud, so it has to be a blank before it can be asked.
  const census = countUnheard(ctx)
  if (!census.started) {
    openQuestions.push({
      ref:      'oq_criteria_no_end_user',
      raisedBy: 'R12:no-end-user',
      about:    'actors',
      summary:  'There are no end users yet — collecting the criteria cannot start until at least one person is marked as an end user',
    })
  }
  for (const ref of census.endUsers) {
    const mine = census.blanks.filter(b => b.actor === ref)
    if (mine.length === 0) continue
    const words = mine.map(b => b.field === BLANK_FIELD.MIX
      ? `mix.${b.category}`
      : `${b.element}.${b.field}`)
    openQuestions.push({
      ref:      `oq_criteria_${ref}`,
      raisedBy: 'R12:unheard-criteria',
      about:    ref,
      summary:  `${mine.length} of ${CRITERIA_CATEGORIES.length + 2 * CRITERIA_ELEMENTS.length} criteria answers are still blank for end user "${ref}": ${words.join(', ')}`,
    })
  }
  for (const d of census.duplicates) {
    errors.push(`end user "${d.actor}": ${d.refs.length} requirements (${d.refs.join(', ')}) answer the criteria element "${d.element}" — one expectation per person per element, otherwise which one counts is a guess (ADR-165 D2)`)
  }

  // ── R12 (agreement): heard in full but not yet agreed → OpenQuestion ────────
  // The gate to design has two halves (ADR-165 力学 1): unheard = 0, and every
  // end user agreed. The second half is asked only once the first is met —
  // there is nothing to agree to while blanks remain.
  const line = lineStatus(ctx)
  if (census.complete && line.status === LINE_STATUS.HEARING) {
    openQuestions.push({
      ref:      'oq_criteria_agreement',
      raisedBy: 'R12:unagreed-criteria',
      about:    'criteria',
      summary:  line.rehearing
        ? `The end users changed since the criteria were agreed (v${line.version}) — everyone agrees again with the newcomer. Still to agree: ${line.awaiting.join(', ')}`
        : `Every criterion is answered — the criteria become v1 when every end user agrees. Still to agree: ${line.awaiting.join(', ')}${line.pendingStale ? ' (earlier agreements were to criteria that have since changed)' : ''}`,
    })
  }

  // ── R14: line integrity (ADR-165 D5) ────────────────────────────────────────
  const agreement = agreementOf(ctx)
  for (const [part, rec] of /** @type {[string, any][]} */ ([['agreed', agreement?.agreed], ['pending', agreement?.pending]])) {
    if (!rec) continue
    for (const ref of rec.by ?? []) {
      if (!(ctx.actors ?? []).some(a => a.ref === ref)) {
        errors.push(`criteriaAgreement.${part}: "${ref}" does not reference any actor`)
      }
    }
  }
  // A trial (ADR-165 D4, before agreement) is one person's act of looking;
  // a trial by nobody would put "after trial n" on a person who does not exist.
  for (const [i, t] of (ctx.criteriaHearing?.trials ?? []).entries()) {
    if (!(ctx.actors ?? []).some(a => a.ref === t.actor)) {
      errors.push(`criteriaHearing.trials[${i}]: "${t.actor}" does not reference any actor`)
    }
  }
  for (const d of lineDrift(ctx)) {
    const where = d.element ? `${d.element}.${d.field}` : d.field
    errors.push(`criteria line: "${d.actor}" ${where} is ${JSON.stringify(d.actual)} but the agreed line and its approved proposals say ${JSON.stringify(d.expected)} — the agreed line moves only by a proposal the other end users approve (ADR-165 D5)`)
  }

  // ── R13: an end user with no declared job function → OpenQuestion ──────────
  for (const actor of ctx.actors ?? []) {
    if (isEndUser(actor) && jobFunctionOf(actor) === null) {
      openQuestions.push({
        ref:      `oq_function_${actor.ref}`,
        raisedBy: 'R13:undeclared-function',
        about:    actor.ref,
        summary:  `End user "${actor.ref}" has no declared job — who they are (maintainer, approver, production engineering, …) is a separate fact from being an end user`,
      })
    }
  }

  // ── Specification + trace ────────────────────────────────────────────────────
  const spec  = ctx.specification ?? {}
  const trace = spec.trace ?? []

  const requirementRefs = new Set([
    ...facts.keys(), ...intents.keys(), ...obligations.keys(), ...decisions.keys(),
    ...requirements.keys(),
  ])

  // R2: dangling trace sources
  for (const [i, link] of trace.entries()) {
    if (!requirementRefs.has(link.from)) {
      errors.push(`trace[${i}].from "${link.from}" does not reference any given / intent / obligation / decision`)
    }
    if (!VALID_TRACE_KINDS.includes(link.kind)) {
      errors.push(`trace[${i}].kind "${link.kind}" is not valid. Use one of: ${VALID_TRACE_KINDS.join(', ')}`)
    }
  }

  // R3: orphan spec — every entity and constraint must be a trace target.
  // A blank / intake-stage doc (ADR-051 Entry A) intentionally has no
  // `specification` yet — there is nothing to derive a scene from. Only enforce
  // the layout shape once a specification is actually present; otherwise this
  // rule would reject every authoring-stage doc (createBlankDoc omits it).
  const tracedTargets = new Set(trace.map(link => link.to))

  if (ctx.specification !== undefined) {
    const layout = spec.layout
    if (layout && typeof layout === 'object') {
      for (const entity of layout.entities ?? []) {
        if (!tracedTargets.has(entity.ref)) {
          errors.push(`orphan spec: entity "${entity.ref}" has no TraceLink — a specification nobody requested (ADR-046 invariant 1)`)
        }
      }
      for (const c of layout.constraints ?? []) {
        const cRef = constraintRef(c)
        if (!tracedTargets.has(cRef)) {
          errors.push(`orphan spec: constraint "${cRef}" has no TraceLink (ADR-046 invariant 1)`)
        }
      }
    } else {
      errors.push('specification.layout must be an object (layout/1.0 shape, $fact/$decision/$expr refs allowed)')
    }
  }

  // ── R0'': a size read against a 3D thing (ADR-195 D1) ─────────────────────
  // `fact.against.<attr>` names the layout thing and the axis the value is
  // compared along. A dangling ref / bad axis / missing attr is an error, never
  // a silently absent picture.
  errors.push(...againstErrors(ctx))

  // ── R15: arrangements (ADR-168 S1) ──────────────────────────────────────────
  // Claims about how things stand to each other. The rules live in the domain
  // (one place — 原則 #25); a conflict between two claimants is reported beside
  // R6's conflicts and decides nothing about who is right (ADR-168 D5).
  let arrangementConflicts = []
  const arrangements = ctx.arrangements ?? []
  if (arrangements.length > 0) {
    const issues = arrangementIssues(arrangements, arrangementWorldOf(ctx.specification?.layout, ctx.actors))
    errors.push(...issues)
    if (issues.length === 0) arrangementConflicts = claimConflicts(arrangements)
  }

  // ── R16: zone owners (ADR-170 O2 / S3) ──────────────────────────────────────
  // Which overlaps are conflicts is read on screen from the live plates (the
  // document's layout does not follow a drag); the document only says who owns
  // each zone, and that is what is checked here.
  errors.push(...zoneOwnerIssues(ctx))

  // ── R17: kept sets of values (ADR-218) ───────────────────────────────────────
  errors.push(...valueSetIssues(ctx), ...planOrderIssues(ctx))

  // ── R18: how the project turned out (ADR-254) ────────────────────────────────
  errors.push(...outcomeIssues(ctx))

  // ── R19: which row of the equipment list a thing is (ADR-258) ────────────────
  errors.push(...equipmentIssues(ctx))

  // ── R5: blocked acceptance checks ────────────────────────────────────────────
  for (const check of ctx.acceptance ?? []) {
    if (!VALID_CHECK_MODES.includes(check.mode)) {
      errors.push(`acceptance "${check.ref}": mode "${check.mode}" is not valid. Use one of: ${VALID_CHECK_MODES.join(', ')}`)
    }

    const blockedBy = []
    for (const path of check.requires ?? []) {
      const [factRef, ...rest] = path.split('.')
      const fact = facts.get(factRef)

      if (!fact) {
        errors.push(`acceptance "${check.ref}": requires "${path}" — fact "${factRef}" not found`)
        continue
      }
      if (BLOCKING_FACT_STATUS.includes(fact.status)) {
        blockedBy.push(`oq_status_${factRef}`)   // assumed/unknown fact (invariant 3)
      }
      const leaf = rest.length ? navigate(fact, rest) : undefined
      if (leaf === UNKNOWN) {
        blockedBy.push(`oq_unknown_${factRef}_${rest[rest.length - 1]}`)
      }
    }

    if (blockedBy.length > 0) {
      blockedChecks.push({ check: check.ref, blockedBy })
    }

    // ── Predicate evaluation (ADR-049 Phase 3, ADR-046 §4.2) ────────────────
    // A structured predicate object is executed only when the check is NOT
    // blocked — you cannot evaluate clearance/reach against an assumed or
    // unknown dimension. A string predicate stays documentation-only (the MVP
    // behavior). blocked > fail > pass. (PHILOSOPHY #11: no silent skip.)
    if (check.predicate && typeof check.predicate === 'object') {
      if (!VALID_PREDICATE_KINDS.includes(check.predicate.kind)) {
        errors.push(`acceptance "${check.ref}": predicate.kind "${check.predicate.kind}" is not valid. Use one of: ${VALID_PREDICATE_KINDS.join(', ')}`)
      } else if (blockedBy.length > 0) {
        checkResults.push({ check: check.ref, status: 'blocked', blockedBy })
      } else {
        try {
          // ADR-197: a sensing check names things of the layout, and a missing
          // declaration blocks the check with what to declare.
          // Those sentences ride in `needs`, NOT `blockedBy`: blockedBy holds the
          // facts / questions a check waits on (answered on the Questions tab);
          // a missing declaration is set on the thing itself, so it is not a
          // blocked-by-question and not in `blockedChecks`.
          const answer = answerCheck(predicateForChecks(check.predicate, ctx), judgedLayout(), armOf)
          checkResults.push({ check: check.ref, ...answer, ...(answer.status === 'blocked' ? { blockedBy: [] } : {}) })
        } catch (err) {
          if (err instanceof MalformedPredicate || err instanceof MalformedSensingPredicate) {
            errors.push(`acceptance "${check.ref}": ${err.message}`)
          } else {
            throw err
          }
        }
      }
    }
  }

  return { valid: errors.length === 0, errors, openQuestions, blockedChecks, conflicts, negotiationClusters, promoted, checkResults, arrangementConflicts }
}

/**
 * R0' for `kpi.shows` (ADR-226): the picture is one this version draws, it counts in the KPI's own
 * unit, and the check it is read from asks a camera. A check that is not in the file is no error: the
 * requirement still says all it did, and the screen says why there is no picture (`KpiPicture`).
 * @returns {string[]}
 */
function kpiShowsIssues(/** @type {import('../types/context-doc').Requirement} */ { ref, kpi }, acceptance) {
  const shows = kpi?.shows
  if (shows === undefined) return []
  const picture = Object.hasOwn(KPI_PICTURES, shows?.picture) ? KPI_PICTURES[shows.picture] : null
  if (!picture) return [`requirement "${ref}": kpi.shows.picture "${shows?.picture}" is not valid. Use one of: ${Object.keys(KPI_PICTURES).join(', ')}`]
  const check = acceptance.find(c => c?.ref === shows.check)
  return [
    ...(kpi.unit === picture.unit ? [] : [`requirement "${ref}": kpi.shows.picture "${shows.picture}" counts ${picture.unit}, but the KPI is in ${kpi.unit ?? 'no unit'}`]),
    ...(typeof shows.check !== 'string' || (check && check.predicate?.kind !== picture.check) ? [`requirement "${ref}": kpi.shows.check "${shows.check}" is not a ${picture.check} check, which the picture "${shows.picture}" is read from`] : []),
  ]
}

/**
 * True iff `iv` is a [min, max] number pair with min < max.
 *
 * Exported so the intake UI's field-level live checks call THE SAME predicate
 * the validator applies at commit (ADR-058 §B-2 — the rule's source of truth is
 * the validator; the input surface only mirrors it, never re-implements it).
 */
export function isInterval(iv) {
  return Array.isArray(iv) && iv.length === 2
    && typeof iv[0] === 'number' && typeof iv[1] === 'number'
    && iv[0] < iv[1]
}

/** Canonical ref form for a constraint, e.g. "constraint:robot_base→robot_mount". */
export function constraintRef(c) {
  return `constraint:${c.source}→${c.target}`
}

/**
 * R16 — the shape of `owners[]` against the document (ADR-170 S3). Pure.
 * @param {ContextDoc} ctx
 * @returns {string[]}
 */
export function zoneOwnerIssues(ctx) {
  const rows = ctx.owners ?? []
  if (rows.length === 0) return []
  const entities = ctx.specification?.layout?.entities ?? []
  const byRef = new Map(entities.map(e => [e?.ref, e]))
  const actors = new Set((ctx.actors ?? []).map(a => a?.ref))
  const seen = new Set()
  const errors = []
  for (const row of rows) {
    const where = `owners: "${row?.of}"`
    const entity = byRef.get(row?.of)
    if (!entity) errors.push(`${where} is not an entity of specification.layout`)
    else if (!isZonePlaceType(entity.placeType)) {
      errors.push(`${where} is not a zone — only a zone may carry an owner yet; whether other kinds may is not decided (ADR-170 O2)`)
    }
    if (!isOwnerlessDeclared(row?.owner) && !actors.has(row?.owner)) {
      errors.push(`${where}: owner "${row?.owner}" is neither an actor of the document nor "${OWNER_NONE_DECLARED}"`)
    }
    if (seen.has(row?.of)) errors.push(`${where} has more than one owner row — a zone has 0..1 owner (ADR-170 O2)`)
    seen.add(row?.of)
  }
  return errors
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
