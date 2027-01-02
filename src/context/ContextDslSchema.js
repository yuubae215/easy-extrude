/**
 * ContextDslSchema — constants and type definitions for Context DSL v0.1 (ADR-046).
 *
 * Pure data: no I/O, no Three.js, no DOM.
 *
 * Context DSL v0.1 encodes the requirement context *upstream* of Layout DSL:
 *   L0 Provenance   → actors / sources           (who said it, based on what)
 *   L1 Given        → given[]                    (site facts — may be unknown / interval)
 *   L2 Intent       → intents[]                  (business goals)
 *   L3 Obligation   → obligations[]              (scope of work = defect boundary unit)
 *   L4 Specification→ specification.layout       (layout/1.0 shape with $fact/$decision/$expr refs)
 *   L5 Acceptance   → acceptance[]               (checkable predicates, static or witnessed)
 *
 * Constitutional invariants (ADR-046 §2.3, continued by ADR-049 §2.2):
 *   1. No orphan spec — every L4 entity/constraint has ≥1 TraceLink
 *   2. Intervals are never silently collapsed — only an explicit Decision resolves them
 *   3. AcceptanceChecks referencing assumed/unknown facts are blocked
 *   4. OpenQuestions are emitted by the validator, never hand-written
 *   6. Admissible regions are canonically derived from (kpi, criterion);
 *      hand-stated regions are provisional and raise an OpenQuestion (R9)
 *   7. Conflicts / NegotiationClusters are emitted by the validator (R6 / R7),
 *      never hand-written — only Decision.resolves may reference them
 *   8. A negotiation cluster is resolved by a single n-ary Decision
 *      (resolves: Variable[] + nominals{}), never by pairwise decisions
 *
 * context/0.2 (ADR-049) adds L2.5 on top of 0.1 — additive only:
 *   variables[]     shared design variables that several actors' KPIs reference
 *   requirements[]  (kpi, criterion) pairs constraining those variables
 *
 * ADR-049 Phase 2 additive fields (all optional, backward compatible):
 *   actor.discipline        engineering discipline (e.g. "vision"/"robot"/"mech");
 *                           keys the role-KPI catalog for R8 (see RoleKpiCatalog.js)
 *   ctx.kpiCatalog          per-context override of the default role-KPI catalog
 *   admissible.promotedFrom set to "stated" when a derived interval was produced
 *                           by stated→derived auto-promotion (AdmissiblePromotion.js)
 *
 * context/0.3 (ADR-049 Phase 3) additive fields (all optional, backward compatible):
 *   variable.region         { kind:"aabb", axes:[...], domain:{axis:[lo,hi]} } —
 *                           a 2-D footprint / 3-D volume variable instead of a
 *                           scalar `domain: [lo,hi]`
 *   admissible.region       { axis:[lo,hi], ... } — an AABB admissible box on a
 *                           region variable (instead of `interval`)
 *   acceptance[].predicate  polymorphic: a string (documentation-only, not
 *                           executed) OR a structured object { kind, ... } the
 *                           predicate engine evaluates (no_overlap/reach_covers/
 *                           swept_volume — see PredicateEngine.js)
 *
 * AABB / Helly-2-D caveat: region conflict (R6) is AABB-only. Box intersection
 * decomposes per-axis, where the 1-D Helly property holds; convex-polygon
 * footprints are rejected at R0' (their intersection breaks the per-axis gap
 * contract). See RegionGeometry.js.
 *
 * context/0.4 (ADR-053 Phase 1) additive change (backward compatible):
 *   acceptance[].predicate  gains two robotics predicate kinds —
 *                           robot_reach / collision_free (see PredicateEngine.js).
 *                           They evaluate pre-baked measurement-instrument
 *                           operands (reachable flags / contact clearances); the
 *                           heavy FK/IK/BVH geometry lives in a future side-effect
 *                           layer, never in the pure predicate. No prior field
 *                           changes shape, so 0.1–0.3 docs remain valid.
 *
 * context/0.5 (ADR-104) additive fields (all optional, backward compatible):
 *   requirement.owner       actorRef | "none" — who may write this claim. Its
 *                           ABSENCE is meaningful and counted: an undeclared
 *                           owner collapses "really nobody" / "forgot" /
 *                           "waiting for someone else" into one silence, so R10
 *                           raises an OpenQuestion rather than defaulting it
 *                           (PHILOSOPHY #31 — see Ownership.js).
 *   proposals[]             what an edit gesture becomes without the owner's
 *                           key: a stored diff (from → to) + rationale. Human
 *                           acts are stored (ADR-104 D4).
 *   agenda[]                TABLED CONFLICTS ONLY. Conflicts themselves are
 *                           re-derived by R6 every validate and never written
 *                           down; proposals are agenda items by existing. The
 *                           agenda a person reads is assembled on demand
 *                           (Agenda.projectAgenda) so nothing is stored twice.
 *   decision.keyCardinalityAtDecision
 *                           how many keys were held when the receipt was
 *                           written (ADR-104 U4). Not a gate — a count, so
 *                           "decided while only one party was in the room"
 *                           stays visible after more people join.
 *
 * context/0.6 (ADR-165 PR1 — D1 + D2). NOT a strict superset on one field:
 *   actor.role              is the actor's **job function** only (職能). The
 *                           former value `endUser` was a *stance*, not a job,
 *                           so one word carried two facts (PHILOSOPHY #33 (1)).
 *                           It is split out below. Docs of 0.1–0.5 still load:
 *                           `role: "endUser"` is READ as `endUser: true` with
 *                           the job function undeclared (never defaulted — R13
 *                           counts it). A 0.6 doc that writes it is an error.
 *                           The reading lives in ActorStance.js alone.
 *   actor.endUser           true when this actor stands as an end user of the
 *                           project (立場). End users are 1..N — zero means the
 *                           hearing of the criteria cannot start (R12 says so).
 *   actor.mix               the end user's QCD + S ratio { D, Q, C, S } — the
 *                           upper tier of the value tree. Relative numbers;
 *                           a declared 0 is legal, all-zero is not (no ratio).
 *   requirement.weight      how much exceeding the expectation is worth to its
 *                           owner. The expectation itself is the requirement's
 *                           existing `criterion` — no new layer (ADR-165 D2).
 *                           Which criteria element a requirement answers is its
 *                           `kpi.name` against CriteriaCatalog.js.
 *
 * context/0.7 (ADR-168 S1) additive field (optional, backward compatible):
 *   arrangements[]          declared relations between things: who claims
 *                           (`by` — an actor), the subject, 1..2 sides with
 *                           optional contact / toward. Read against the layout
 *                           by layout/ArrangementReport.js; shape and meaning
 *                           live in domain/arrangement.js (R15 asks it).
 *                           Concept model: docs/SPATIAL_RELATION_MODEL.md.
 *
 * ADR-170 S3 additive field (optional, still context/0.7 — the precedent is
 * `hydratedLayout.unclaimedRelations`):
 *   owners[]                who may change a zone: `{of: <zone ref>, owner:
 *                           <actor ref> | "none"}`. No row = undeclared (the
 *                           counted zero, never filled in). R16 asks it.
 *
 * ADR-195 D1 additive field (optional, still context/0.7 — same precedent):
 *   given[].against         per attribute, the layout thing its value is read
 *                           against and the axis: `{stroke: {ref: "workpiece",
 *                           axis: "y"}}`. Meaning (ref resolves to a sized
 *                           thing, the attribute exists) in context/ValueAgainst.js.
 *
 * ADR-273 additive field (optional, still context/0.7 — same precedent):
 *   planOrder               'few' | 'room' | 'fast': the order plans that pass are
 *                           listed in (context/PlanOrder.js). Absent = 'few'.
 *
 * ADR-218 additive field (optional, still context/0.7 — same precedent):
 *   valueSets[]             sets of values kept to be compared: `{ref: "set_1",
 *                           values: {<variable>: number}, by?, note?}`. They decide
 *                           nothing (context/ValueSets.js; R17 asks the shape).
 *
 * ADR-254 additive field (optional, still context/0.7 — same precedent):
 *   outcomes[]              how the project turned out: a copy of the decided values,
 *                           whose criteria they were and what they came to, on one day.
 *                           Refers to nothing here (context/Outcomes.js; R18 asks it).
 *
 * ADR-226 additive field (optional, still context/0.7 — same precedent):
 *   requirements[].kpi.shows
 *                           which picture says in 3D what the KPI counts, and the
 *                           check (`camera_sees`, `hand_fits`) it is read from: `{picture:
 *                           "view_width", check: "a_sees"}` (KPI_PICTURES; R0' asks it).
 *
 * ADR-256 additive field (optional, still context/0.7 — same precedent):
 *   approvals[]             one row for each approval: `{ref: "ap_1", of: {kind, ref?,
 *                           version?}, by?, at, values?, condition?}`. Only ever added to; an
 *                           approval from before has none (context/Approvals.js; R18).
 *
 * ADR-258 additive field (optional, still context/0.7 — same precedent):
 *   specification.layout.entities[].equipment
 *                           which row of the equipment list an arm, a hand or a camera is:
 *                           `{model: "OnRobot RG2", rev: 2}`. The numbers stay on the entity,
 *                           so the list never changes a project (context/Equipment.js; R19).
 *
 * context/0.8 (ADR-275): a robot's hand and hand camera hang under its flange, an entity of its
 * own (`robotRole: 'flange'`, no position: the arm says it). An older document's hand is moved
 * there on load (layout/OpenedLayout.js).
 */

import { PROPOSAL_STATE, PROPOSAL_REF_PREFIX } from './Proposal.js'
import { AGENDA_STATE, AGENDA_REF_PREFIX } from './Agenda.js'

export const CONTEXT_DSL_VERSION = 'context/0.8'

/**
 * Accepted input versions — each is an additive superset of the prior, except
 * that 0.6 stops *writing* the legacy role below (it is still read).
 */
export const SUPPORTED_VERSIONS = ['context/0.1', 'context/0.2', 'context/0.3', 'context/0.4', 'context/0.5', 'context/0.6', 'context/0.7', 'context/0.8']

/**
 * Actor job functions (職能 — "who is this person"). Whether the actor stands
 * as an end user of this project is a separate fact (`actor.endUser`,
 * ADR-165 D1): the stance is not a job, and one person may be both a
 * maintainer and an end user.
 */
export const VALID_ROLES = [
  'developer', 'maintainer', 'agent', 'customer',
  'approver',          // 決裁者
  'productionEng',     // 生産技術
  'manufacturingEng',  // 製造技術
  'ehs',               // 環境安全
  'integrator',        // SIer
]

/**
 * The value 0.1–0.5 docs wrote into `role` for what is really a stance.
 * Accepted on input only, read by ActorStance.js as `endUser: true` with the
 * job function undeclared. A `context/0.6` doc that writes it is an error.
 */
export const LEGACY_END_USER_ROLE = 'endUser'

/** Every value the `role` field may carry on input (the schema's enum). */
export const ACCEPTED_ROLE_VALUES = Object.freeze([...VALID_ROLES, LEGACY_END_USER_ROLE])

/** Epistemic status of a Fact. */
export const VALID_FACT_STATUS = ['measured', 'asserted', 'assumed', 'unknown']

/** Fact statuses that block an AcceptanceCheck depending on them. */
export const BLOCKING_FACT_STATUS = ['assumed', 'unknown']

/** Acceptance check modes: compile-time geometric vs. witnessed at 立会. */
export const VALID_CHECK_MODES = ['static', 'witnessed']

/** TraceLink kinds (requirement → spec element). */
export const VALID_TRACE_KINDS = ['derives', 'satisfies', 'constrains']

/** Decision lifecycle. */
export const VALID_DECISION_STATUS = ['proposed', 'agreed', 'signed']

/** Sentinel for an attribute whose value nobody has provided yet. */
export const UNKNOWN = 'unknown'

/** Sentinel for an obligation whose responsibility split is not yet agreed. */
export const UNASSIGNED = 'unassigned'

/** Requirement negotiability — which side bends when a conflict is resolved. */
export const VALID_NEGOTIABILITY = ['must', 'should']

/**
 * Proposal / agenda vocabularies (ADR-104). **Derived from the behavioural
 * enums**, not retyped here — the transition tables in Proposal.js / Agenda.js
 * own these states, and a hand-copied list in the shape contract would be the
 * one that quietly disagrees after a state is added (§1.1).
 */
export const VALID_PROPOSAL_STATE = Object.freeze(Object.values(PROPOSAL_STATE))
export const VALID_AGENDA_STATE   = Object.freeze(Object.values(AGENDA_STATE))

export { PROPOSAL_REF_PREFIX, AGENDA_REF_PREFIX }

/**
 * Provenance of a Requirement's admissible region (ADR-049 invariant 6).
 * 'derived' — computed from (kpi, criterion); the canonical form.
 * 'stated'  — supplied by a human (form answer or 3D sketch); provisional,
 *             promoted to 'derived' once KPI backing exists (R9 asks for it).
 */
export const VALID_ADMISSIBLE_SOURCE = ['stated', 'derived']

/** Deterministic ref prefix for validator-emitted Conflicts (R6). */
export const CONFLICT_REF_PREFIX = 'conflict_'

/** Deterministic ref prefix for validator-emitted NegotiationClusters (R7). */
export const CLUSTER_REF_PREFIX = 'nc_'

/** Region variable kinds (ADR-049 Phase 3). AABB only — see RegionGeometry.js. */
export const VALID_REGION_KINDS = ['aabb']

/** Region axes, canonical order. */
export const REGION_AXES = ['x', 'y', 'z']

/**
 * The pictures a KPI can be shown as in the 3D view (ADR-226), each with the one unit it counts in.
 * and the kind of check it is read from: that check names the camera and the part, or the hand. Every key is a word of the dictionary (`KpiPicture.test.js`).
 */
export const KPI_PICTURES = Object.freeze({
  view_width:    Object.freeze({ unit: 'mm', check: 'camera_sees' }),
  pixels_per_mm: Object.freeze({ unit: 'px/mm', check: 'camera_sees' }),
  finger_bend:   Object.freeze({ unit: 'mm', check: 'hand_fits' }),
})

/**
 * Executable acceptance predicate kinds.
 * no_overlap / reach_covers / swept_volume — ADR-049 Phase 3, ADR-046 §4.2.
 * robot_reach / collision_free — ADR-053 Phase 1: evaluate pre-baked robotics
 * measurement operands (the measurement instrument bakes the operands; the
 * predicate is the pure formal evaluation — see PredicateEngine.js / ADR-053 §2).
 *   Either also has a NAMED form, `robot` + `target` refs (and `preGraspDistance`),
 *   measured from the layout by `ArmPreconditions.js` — ADR-197 S2.
 * camera_sees / hand_fits — ADR-197: sensing / holding preconditions that NAME
 * things of the layout (`camera` / `hand` / `target` refs); the validator resolves
 * them (`SensingPreconditions.js`), a missing declaration blocks the check.
 * can_grip / can_place — ADR-214: one pose that holds the part, and the same hold where
 *   it is put down (`GripPreconditions.js`).
 * can_carry — ADR-222: the way between the two with the part in the hand (`CarryPreconditions.js`).
 * stays_held — ADR-228: on that way the part does not move in the hand (`CycleLoad.js`).
 * gap_between — ADR-262: at least so much room between two things. A proof function answers it, named in `by` (`AddedChecks.js`).
 * joints_keep_up — ADR-255: on that way no joint has to turn, or speed up, more than it can (`JointsKeepUp.js`).
 */
export const VALID_PREDICATE_KINDS = ['no_overlap', 'reach_covers', 'swept_volume', 'robot_reach', 'collision_free', 'camera_sees', 'hand_fits', 'can_grip', 'can_place', 'can_carry', 'stays_held', 'joints_keep_up', 'gap_between']
