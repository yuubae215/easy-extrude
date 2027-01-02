/** Made from schema/context-0.8.schema.json by `pnpm gen:types` (ADR-245). Change the schema, not this file. */

/**
 * Closed numeric interval [lo, hi] (or a bound pair). Semantic ordering is checked in the validator.
 */
export type Interval = number[];
export type NumOrRef = number | Ref;

/**
 * Public schema for Context DSL up to context/0.8 (ADR-046, ADR-049, ADR-053, ADR-104, ADR-165, ADR-168, ADR-170). This is the SHAPE contract: closed field sets + enum vocabularies. The MEANING contract (R1-R13: orphan-spec, conflicts, negotiation clusters, blocked acceptance, stated->derived promotion, role-KPI obligations, undeclared ownership, proposal/agenda integrity, unheard criteria, undeclared job function, arrangement integrity R15, zone owners R16 — ADR-170) stays in ContextValidator.js (ADR-064 Phase 2). Each context/0.x is an additive superset of the prior, so 0.1-0.7 docs all conform here (0.6 stops writing the legacy role value `endUser`, which is still accepted on input and rejected by the validator in a 0.6 doc — ADR-165 D1); `version` is bound to SUPPORTED_VERSIONS by the drift test. Domain-open bags (Fact.attrs, constraint.properties, meta.baseline) are kept open on purpose, mirroring the grasp-contract discipline (PHILOSOPHY #29).
 */
export interface ContextDSL {
  /**
   * Context DSL version. Bound to SUPPORTED_VERSIONS.
   */
  version:
    | "context/0.1"
    | "context/0.2"
    | "context/0.3"
    | "context/0.4"
    | "context/0.5"
    | "context/0.6"
    | "context/0.7"
    | "context/0.8";
  meta?: Meta;
  actors?: Actor[];
  sources?: Source[];
  given?: Fact[];
  intents?: Intent[];
  obligations?: Obligation[];
  variables?: Variable[];
  requirements?: Requirement[];
  /**
   * ADR-168 (context/0.7): declared relations between things — who claims (by), what (subject) and against what (1..2 sides: 1 = two things, 2 = between / clamped). Each axis of a side is optional; an omitted axis is NOT declared (never defaulted). Mobility is not a field: it is the jointType of the specification.layout constraints between subject and side, looked up. One claim per (pair x claimant); claims by different actors are kept side by side and a disagreement is reported as a claim conflict, not overwritten. Concept model: docs/SPATIAL_RELATION_MODEL.md.
   */
  arrangements?: Arrangement[];
  /**
   * ADR-170 O2 / S3 (additive within context/0.7): who may change a ZONE — one row per owned zone, `of` = the zone's layout ref, `owner` = an actor ref or "none" (declared to belong to nobody). A zone with no row is UNDECLARED, the counted zero: it is never filled in from who drew it (provenance) or who claimed a belonging. 0..1 row per zone (a second row is a validator error, R16). Only zones may carry a row yet; any other kind is "not decided", reported by R16.
   */
  owners?: EntityOwner[];
  /**
   * ADR-218 (additive within context/0.7): sets of values kept to be compared. A set decides nothing and no marker reads it; what it answers is never written with it. Cardinality 0..N. Meaning (each key a variable, `by` an actor) is R17.
   */
  valueSets?: ValueSet[];
  /**
   * ADR-273 (additive within context/0.7): the order the plans that pass are listed in: fewest changes, most room, shortest cycle. A preference of the project: it hides no plan and changes no answer. Cardinality 0..1; absent = nobody has said one, and the fewest changes come first.
   */
  planOrder?: "few" | "room" | "fast";
  /**
   * ADR-254 (additive within context/0.7): how the project turned out, one row for each time it was recorded. Each is a copy of that day on purpose: it refers to nothing in the document and nothing reads it to decide. Cardinality 0..N. Meaning is R18.
   */
  outcomes?: Outcome[];
  /**
   * ADR-256 (additive within context/0.7): one row for each approval, only ever added. A decision that takes a new number keeps the rows of the old one. Absent = nothing was approved since rows are kept; what was approved before has no row, and its date is unknown. Meaning (the thing approved and the person are in the document) is R18.
   */
  approvals?: Approval[];
  decisions?: Decision[];
  /**
   * ADR-104 D3. What an edit gesture becomes when its author holds no key for the claim's owner: a stored diff plus a rationale. Cardinality 0..N — several proposals may stand against the same claim at once; approval carries the optimistic-locking guard (from === current value, U2) rather than last-write-wins.
   */
  proposals?: Proposal[];
  /**
   * ADR-049 Phase 2: this project's own list of the KPIs each discipline has to answer, in place of the built-in one. A row is a KPI name, or the KPI with its unit and expression as RoleKpiCatalog.js has it.
   */
  kpiCatalog?: {
    [k: string]: (
      | string
      | {
          name: string;
        }
    )[];
  };
  /**
   * ADR-165 D5. The end users' agreement to the criteria line (every end user × {mix, expectation, weight per element}). `agreed` is the snapshot every end user agreed to (version 1 the first time, the current version on a re-hearing); `pending` gathers agreements toward the next completion. Status, current version and drift are derived (CriteriaLine.js) — never stored.
   */
  criteriaAgreement?: {
    agreed?: {
      line: {
        [k: string]: CriteriaLineSlice;
      };
      version: number;
      by: string[];
    };
    pending?: {
      line: {
        [k: string]: CriteriaLineSlice;
      };
      by: string[];
    };
  };
  /**
   * ADR-165 D3 / D4 (before agreement). The hearing flow's trials: each time an end user opens "Try it", what they held then (`line`, that end user's slice of the criteria line) and the candidates shown (`seen` — core/'s ids; an empty list is a declared zero). Only the human act is stored: what changed after trial n (afterTrial), its direction and "safety was cut" are derived by diffing consecutive trials (CriteriaHearing.hearingHistory) — never stored.
   */
  criteriaHearing?: {
    trials?: {
      actor: string;
      line: CriteriaLineSlice;
      /**
       * The candidates shown on this look, each as it was shown (core/'s answer copied — id, label, actual values with their basis and range), so the look stays readable after core/'s model changes. An empty list is a declared zero (the solver was not reachable, or had nothing to show). ADR-165 PR4.
       */
      seen: SeenCandidate[];
      /**
       * The candidate id the person picked on this look (one of `seen`). A human act, stored; inferring weights from it is core/'s (DEF-067).
       */
      chosen?: string;
    }[];
  };
  /**
   * ADR-104 D4. TABLED CONFLICTS ONLY. Conflicts are re-derived by R6 on every validate and are never stored; proposals are agenda items by existing. The agenda a person reads is the union, assembled on demand by Agenda.projectAgenda() so neither side is stored twice.
   */
  agenda?: AgendaItem[];
  specification?: Specification;
  /**
   * ADR-243 (additive within context/0.7): what was on the screen and in no document when the file was saved — measurements, STEP shapes, things nobody wrote requirements for — in the scene file's own words (scene-1.6.schema.json, where the shape of each entry is said), except that a STEP shape's numbers may be packed without loss (ADR-244, src/context/PackedShape.js). No part of the document: no rule, check or trace reads it. Absent = the document says it all.
   */
  onScreen?: {
    version: string;
    objects: {}[];
    links?: {}[];
    unclaimedRelations?: {}[];
  };
  acceptance?: Acceptance[];
}
export interface Meta {
  name?: string;
  description?: string;
  /**
   * Baseline snapshot — domain-open on purpose (object or null).
   */
  baseline?: {
    [k: string]: unknown;
  };
}
export interface Actor {
  ref: string;
  /**
   * Job function (職能). Bound to VALID_ROLES plus LEGACY_END_USER_ROLE ("endUser"), which 0.1-0.5 docs wrote for what is a stance; ActorStance.js reads it as endUser: true with the job undeclared (ADR-165 D1).
   */
  role?:
    | "developer"
    | "maintainer"
    | "agent"
    | "customer"
    | "approver"
    | "productionEng"
    | "manufacturingEng"
    | "ehs"
    | "integrator"
    | "endUser";
  discipline?: string;
  /**
   * ADR-165 D1. True when this actor stands as an end user of the project (立場) — a separate fact from the job function in `role`. End users are 1..N.
   */
  endUser?: boolean;
  /**
   * ADR-165 D2. The end user's QCD + S ratio — the upper tier of the value tree. Relative non-negative numbers; a declared 0 is an answer, an absent key is a blank the census counts. Keys bound to CRITERIA_CATEGORIES.
   */
  mix?: {
    D?: number;
    Q?: number;
    C?: number;
    S?: number;
  };
}
export interface Source {
  ref: string;
  by?: string;
  kind?: string;
  capturedAt?: string;
}
export interface Fact {
  ref: string;
  subject?: string;
  /**
   * Epistemic status. Bound to VALID_FACT_STATUS.
   */
  status?: "measured" | "asserted" | "assumed" | "unknown";
  /**
   * Domain-open attribute bag (measured/asserted attributes). Kept open on purpose.
   */
  attrs?: {
    [k: string]: unknown;
  };
  /**
   * Per attribute: the layout thing its value is read against, and the axis (ADR-195 D1). Optional; axis bound to AGAINST_AXES.
   */
  against?: {
    [k: string]: {
      ref: string;
      axis: "x" | "y" | "z";
    };
  };
  quantity?: {
    interval?: Interval;
    unit?: string;
  };
  evidence?: unknown[];
  note?: string;
}
export interface Intent {
  ref: string;
  verb?: string;
  summary?: string;
  parent?: string;
  successCriteria?: string;
  inputs?: {
    [k: string]: unknown;
  };
  outputs?: {
    [k: string]: unknown;
  };
}
export interface Obligation {
  ref: string;
  deliverable?: string;
  defectScope?: string;
  responsible?: string;
  dependsOn?: string[];
}
export interface Variable {
  ref: string;
  description?: string;
  unit?: string;
  domain?: Interval;
  region?: {
    /**
     * Region variable kind. Bound to VALID_REGION_KINDS.
     */
    kind?: "aabb";
    axes?: string[];
    domain?: {
      [k: string]: Interval;
    };
  };
}
export interface Requirement {
  ref: string;
  by?: string;
  /**
   * ADR-104 D2. Who may write this claim: an actor ref, or "none" declaring that it belongs to nobody. Distinct from `by`, which is provenance (who said it) — inferring one from the other would fill a declared-zero with a default. The field's ABSENCE is the counted case: R10 raises an OpenQuestion instead of guessing (PHILOSOPHY #31).
   */
  owner?: string;
  kpi?: {
    name?: string;
    /**
     * ADR-228: the ref of the can_carry check whose way this number is measured on: how long one whole cycle takes, s. It then stands in place of `expr`.
     */
    measuredBy?: string;
    expr?: string;
    unit?: string;
    /**
     * ADR-226. Which picture in the 3D view says what this KPI counts, and the check it is read from (`camera_sees`; `hand_fits` for `finger_bend`). Optional: without it the things the KPI's variables place are pointed out. `picture` is bound to KPI_PICTURES; the picture's unit has to be the KPI's.
     */
    shows?: {
      picture: "view_width" | "pixels_per_mm" | "finger_bend";
      check: string;
    };
  };
  criterion?: Criterion;
  /**
   * ADR-165 D2. How much exceeding the expectation (`criterion`) is worth to the owner. Non-negative; a declared 0 is an answer. Which criteria element it weighs is `kpi.name` against CriteriaCatalog.js.
   */
  weight?: number;
  constrains?: string[];
  admissible?: {
    /**
     * Admissible-region provenance. Bound to VALID_ADMISSIBLE_SOURCE.
     */
    source?: "stated" | "derived";
    interval?: Interval;
    region?: {
      [k: string]: Interval;
    };
    promotedFrom?: string;
  };
  /**
   * Which side bends on conflict. Bound to VALID_NEGOTIABILITY.
   */
  negotiability?: "must" | "should";
  evidence?: unknown[];
  note?: string;
}
export interface Criterion {
  op?: string;
  value?: number;
}
export interface Arrangement {
  ref: string;
  /**
   * ADR-168 D5: the actor ref of WHO claims this relation. A separate fact from the viewer a relative direction is seen from (toward.viewer) — one person may speak from another's standpoint, and with several people the two do not coincide.
   */
  by: string;
  /**
   * The Solid ref (specification.layout) the relation is about.
   */
  subject: string;
  /**
   * @minItems 1
   * @maxItems 2
   */
  sides: [ArrangementSide] | [ArrangementSide, ArrangementSide];
}
export interface ArrangementSide {
  /**
   * The Solid ref (specification.layout) on this side.
   */
  of: string;
  /**
   * ADR-168 D1: touching | apart. Absent = not declared.
   */
  contact?: "touching" | "apart";
  /**
   * ADR-168 D1/D2: where the subject is. Touching -> the partner's face (+x..-z, ADR-152, intrinsic). Apart -> above/below (gravity) or {dir, viewer} (front/back/left/right as seen by a declared viewer frame). Absent = not declared.
   */
  toward?:
    | ("+x" | "-x" | "+y" | "-y" | "+z" | "-z" | "above" | "below")
    | {
        dir: "front" | "back" | "left" | "right";
        /**
         * Layout ref of a CoordinateFrame with frameRole 'viewer' (+X its front, +Y its left — REP-103).
         */
        viewer: string;
      };
}
export interface EntityOwner {
  /**
   * Layout ref of the owned entity — a zone (placeType Zone) in S3.
   */
  of: string;
  /**
   * An actor ref, or "none". Distinct from any `by` (who said something) — ADR-104 D2.
   */
  owner: string;
}
/**
 * ADR-218. One set of values somebody wants to come back to.
 */
export interface ValueSet {
  /**
   * `set_<n>`; the bar shows it as a letter (1 = A). It stays with the set when another is removed.
   */
  ref: string;
  /**
   * By variable ref. A variable that is not here stays as decided.
   */
  values: {
    [k: string]: number;
  };
  /**
   * The actor who kept it. Absent = nobody was known to act.
   */
  by?: string;
  note?: string;
}
/**
 * ADR-254. One picture of one day: what was decided, who wanted what, and what it came to.
 */
export interface Outcome {
  /**
   * `out_<id>`, unique across files, so that the same outcome opened twice is one.
   */
  ref: string;
  /**
   * The day it was recorded.
   */
  on: string;
  /**
   * Bound to OUTCOME_STAGE: when decided, or after the cell ran.
   */
  stage: "decided" | "ran";
  project: string;
  people: OutcomePerson[];
  /**
   * The decided variables. A variable without a decision is not here.
   */
  values: {
    variable: string;
    value: number;
    unit?: string;
  }[];
  numbers: OutcomeNumber[];
  why?: string;
}
/**
 * ADR-254. Whose criteria they were: the job and the QCD + S ratio of that day.
 */
export interface OutcomePerson {
  actor: string;
  role?: string;
  mix?: OutcomeMix;
}
export interface OutcomeMix {
  D?: number;
  Q?: number;
  C?: number;
  S?: number;
}
/**
 * ADR-254. What was expected of one thing and what it came to. `element` (bound to CRITERIA_ELEMENTS) or, for any other KPI, `name`. No `actual` = nobody said: a blank, never a default.
 */
export interface OutcomeNumber {
  element?:
    | "takt"
    | "positionAccuracy"
    | "holdMargin"
    | "equipmentCost"
    | "maintainability"
    | "humanClearance"
    | "stoppingDistance";
  name?: string;
  unit?: string;
  expected?: {
    by?: string;
    op: string;
    value: number;
    weight?: number;
  }[];
  actual?: {
    value: number;
    /**
     * Bound to OUTCOME_BASIS: worked out by a check, said by a person, or read off the running cell.
     */
    basis: "derived" | "declared" | "measured";
  };
}
/**
 * ADR-256. Who approved what, when, and on what condition.
 */
export interface Approval {
  ref: string;
  /**
   * What was approved: a decision or a proposal by its ref, or the end users' criteria by their version. The receipt of an approved proposal has no rows of its own.
   */
  of: {
    kind: "decision" | "proposal" | "criteria";
    ref?: string;
    version?: number;
  };
  /**
   * The actor who approved. Absent = the document named nobody.
   */
  by?: string;
  /**
   * When, in UTC.
   */
  at: string;
  /**
   * For a decision: the values it had then, by what it decides. A number, or one per axis. Different from the decision's own = approved before it was changed.
   */
  values?: {
    [k: string]: unknown;
  };
  /**
   * On what condition, in the approver's words. Absent = none was said. No check reads it.
   */
  condition?: string;
}
export interface Decision {
  ref: string;
  decidedBy?: string | string[];
  /**
   * Decision lifecycle. Bound to VALID_DECISION_STATUS.
   */
  status?: "proposed" | "agreed" | "signed";
  rationale?: string;
  resolves?: string | string[];
  nominal?:
    | number
    | unknown[]
    | {
        [k: string]: unknown;
      };
  nominals?: {
    [k: string]: number;
  };
  relaxes?: {
    requirement?: string;
    oldCriterion?: Criterion;
    newCriterion?: Criterion;
    note?: string;
  };
  /**
   * ADR-104 U4. How many keys were held when this receipt was written. Never a gate — later arrivals do not invalidate past decisions; the count is kept so that 'decided while only one party was in the room' stays visible, because that context cannot be re-derived afterwards.
   */
  keyCardinalityAtDecision?: number;
}
/**
 * ADR-104 D3 / U1 / U2. States and transitions: docs/STATE_TRANSITIONS.md §提案. There is deliberately no `stale` state — whether a proposal has gone stale is `from === current value`, derived on every read (U2).
 */
export interface Proposal {
  ref: string;
  /**
   * The proposing actor.
   */
  by: string;
  target: ClaimTarget;
  /**
   * The claim's value when the gesture started — the left side of the diff and the operand of the optimistic-locking guard.
   */
  from: {
    [k: string]: unknown;
  };
  /**
   * The wanted value. A proposal whose from equals its to cannot be built: the receipt would state nothing.
   */
  to: {
    [k: string]: unknown;
  };
  /**
   * Why. Lands verbatim in Decision.rationale on approval.
   */
  rationale: string;
  /**
   * Proposal lifecycle. Bound to VALID_PROPOSAL_STATE.
   */
  state: "proposed" | "approved" | "withdrawn" | "rejected";
  /**
   * Held keys at approval — the intersection of the approver's keyring with the owner, never caller-supplied (U4).
   */
  decidedBy?: string[];
  keyCardinalityAtDecision?: number;
  /**
   * ADR-165 D5. For a change to the agreed criteria line: the other end users who have approved so far (a set). The approval that completes the set applies the change.
   */
  approvals?: string[];
  /**
   * ADR-165 D5. Stamped on approval of a line change: the end users whose approval was required then (every end user except the proposer). [] = no other end user — the change was recorded, not approved. Kept because end users may come and go afterwards.
   */
  approversRequired?: string[];
  /**
   * ADR-165 D5. Stamped on approval of a line change: the version of the criteria line it produced (agreed v1 → this change v2 …).
   */
  lineVersion?: number;
  /**
   * Who rejected the proposal (state rejected). A human act, kept.
   */
  rejectedBy?: string[];
  /**
   * ADR-165 D5 / D6 (PR4). The margin of a change to the agreed line, as core/ assessed it when the proposal was raised: `evaluated` with what it gives up (`offerings` — empty = inside the margin), `unsatisfiable` (no candidate meets the proposed line), `noBaseline` (none meets the current line), or `unassessed` with the reason the solver could not be asked. Every kind but "evaluated, gives up nothing" makes each approver read it before approving.
   */
  margin?:
    | {
        kind: "evaluated";
        baseline: string;
        proposed: string;
        offerings: {
          actor: string;
          key: string;
          from: number;
          to: number;
        }[];
        /**
         * The version of the agreed line this assessment is about (additive, closes DEF-068). When the line has moved past it the margin is stale: derived, shown, and read again. Absent on a margin recorded before versions were kept — its age is unknown.
         */
        lineVersion?: number;
      }
    | {
        kind: "unsatisfiable";
        /**
         * The version of the agreed line this assessment is about (additive, closes DEF-068). When the line has moved past it the margin is stale: derived, shown, and read again. Absent on a margin recorded before versions were kept — its age is unknown.
         */
        lineVersion?: number;
      }
    | {
        kind: "noBaseline";
        /**
         * The version of the agreed line this assessment is about (additive, closes DEF-068). When the line has moved past it the margin is stale: derived, shown, and read again. Absent on a margin recorded before versions were kept — its age is unknown.
         */
        lineVersion?: number;
      }
    | {
        kind: "unassessed";
        reason: string;
        /**
         * The version of the agreed line this assessment is about (additive, closes DEF-068). When the line has moved past it the margin is stale: derived, shown, and read again. Absent on a margin recorded before versions were kept — its age is unknown.
         */
        lineVersion?: number;
      };
  /**
   * ADR-165 D5. The approvers who have read the margin (what the change gives up).
   */
  offeringsReadBy?: string[];
  /**
   * ADR-165 D5 (additive, closes DEF-068). The version of the agreed line at which `offeringsReadBy` was recorded. Reads are of one version: once the line has moved past it they no longer count (derived on read, never rewritten in place). Absent on reads recorded before versions were kept.
   */
  offeringsReadAtVersion?: number;
}
/**
 * What a proposal is about. `kind` is bound to TARGET_KIND in Ownership.js, where an undeclared kind throws rather than falling through to a default (PHILOSOPHY #31). `actor.mix` names an actor ref (the end user's QCD + S ratio — ADR-165 D5).
 */
export interface ClaimTarget {
  kind: "requirement.admissible" | "requirement.criterion" | "requirement.weight" | "actor.mix" | "conflict";
  ref: string;
}
export interface CriteriaLineSlice {
  mix?: {
    [k: string]: number;
  };
  elements?: {
    [k: string]: {
      criterion?: Criterion;
      weight?: number;
    };
  };
}
export interface SeenCandidate {
  id: string;
  label: string;
  actuals: {
    key: string;
    value: number;
    basis: "nominal" | "derived" | "declared";
    /**
     * @minItems 2
     * @maxItems 2
     */
    range?: [number, number];
  }[];
}
/**
 * ADR-104 D4 / U3. A conflict somebody put on the floor. States and transitions: docs/STATE_TRANSITIONS.md §議題. A settled item that re-flares becomes a NEW item carrying `supersedes` — receipts stay an append-only line so 'what is the current conclusion' has exactly one answer.
 */
export interface AgendaItem {
  ref: string;
  /**
   * The R6 conflict ref this item tabled.
   */
  conflict: string;
  /**
   * Who tabled it — the human act that starts the record.
   */
  by: string;
  /**
   * Agenda lifecycle. Bound to VALID_AGENDA_STATE. `closed_undecided` is a receipt too: not concluding is a conclusion.
   */
  state: "open" | "settled" | "closed_undecided";
  /**
   * The settled item this one re-opens (U3).
   */
  supersedes?: string;
  /**
   * ADR-199 D1. The Decision this item approved when it was settled. Absent on a settled item = a record from before ADR-199.
   */
  decision?: string;
  /**
   * Every involved party's key at settlement (n-ary, same shape as ADR-049 invariant 8).
   */
  decidedBy?: string[];
  keyCardinalityAtDecision?: number;
  closedBy?: string;
  note?: string;
}
export interface Specification {
  layout?: HydratedLayout;
  trace?: Trace[];
}
/**
 * Layout DSL embedded in a Context doc, with scalar leaves optionally deferred as {$fact}/{$decision}/{$expr} refs (resolved by the compiler). The resolved form conforms to layout-1.2.schema.json.
 */
export interface HydratedLayout {
  version?: string;
  meta?: {
    name?: string;
    description?: string;
  };
  strategy?: string;
  strategyOptions?: {
    [k: string]: unknown;
  };
  entities?: HydratedEntity[];
  constraints?: HydratedConstraint[];
  /**
   * ADR-168 S2-2: relations nobody has claimed yet — what a retired relation word (above / adjacent) said in an older layout. Same shape as layout-1.2 unclaimedRelation (refs). Claimed by DocBuilder.claimUnclaimed.
   */
  unclaimedRelations?: {
    subject: string;
    of: string;
    cell: string;
    was: "above" | "adjacent";
    properties?: {
      [k: string]: unknown;
    };
  }[];
}
export interface HydratedEntity {
  ref: string;
  type: string;
  name?: string;
  description?: string;
  placeType?: string;
  ifcClass?: string;
  dimensions?: HydratedVec;
  /**
   * ADR-264: the name of a finer shape drawn over this box (`src/domain/bodyLooks.js`). A picture only: the checks and the STEP export read the box. It is drawn where the box has the size the look was made for; otherwise, and for a name the program does not know, the box is drawn. Absent = the box.
   */
  look?: string;
  /**
   * ADR-271: a tray as its drawing has it, as it was measured (mm), and the sides it is pushed against. `dimensions`, `innerDimensions` and `position` are written from it: outside the widest measured place, inside the narrowest, the stops and the bottom staying. Each is measured at the end towards minus, in the middle and at the end towards plus (W along y, D and H along x); a place nobody measured is left out. Only on a Solid with `innerDimensions`.
   */
  tray?: {
    drawing: {
      outer: {
        x: number;
        y: number;
        z: number;
      };
      inner: {
        x: number;
        y: number;
        z: number;
      };
    };
    measured?: {
      outer?: {
        x?: {
          low?: number;
          middle?: number;
          high?: number;
        };
        y?: {
          low?: number;
          middle?: number;
          high?: number;
        };
        z?: {
          low?: number;
          middle?: number;
          high?: number;
        };
      };
      inner?: {
        x?: {
          low?: number;
          middle?: number;
          high?: number;
        };
        y?: {
          low?: number;
          middle?: number;
          high?: number;
        };
        z?: {
          low?: number;
          middle?: number;
          high?: number;
        };
      };
    };
    stops?: {
      x?: "low" | "high";
      y?: "low" | "high";
    };
  };
  innerDimensions?: HydratedVec1;
  position?: HydratedVec;
  frames?: {
    ref?: string;
    name?: string;
    translation?: HydratedVec;
  }[];
  vertices?:
    | {
        x?: NumOrRef;
        y?: NumOrRef;
        z?: NumOrRef;
      }[]
    | Ref;
  rotation?: HydratedQuat | HydratedTurns;
  /**
   * For a standalone CoordinateFrame, the ref of the entity it is a TF child of (e.g. tcp -> flange). Mirrors layout-1.2 `entity.parentRef`; when present, position/rotation are the LOCAL offset from that parent. On a Solid (ADR-231): the CoordinateFrame it is placed from; never a Solid, never a robot's.
   */
  parentRef?: string;
  /**
   * Declared role of a CoordinateFrame inside a robot's TF tree (ADR-090). Mirrors layout-1.2 `entity.robotRole`. Without it a context document cannot express a robot at all, which is why no bundled example declared one (ADR-117). 'flange' (ADR-275) = the face of the arm the hand is bolted to: one per robot, child of its base. It says no position: the arm says where it is. The tcp and a hand camera hang under it.
   */
  robotRole?: "base" | "flange" | "tcp";
  /**
   * ADR-168 D2: a CoordinateFrame's declared role outside any robot. 'viewer' = a person's standpoint that front/back/left/right are seen from (+X its front, +Y its left). Mirrors layout-1.2 `entity.frameRole`. Absent = an ordinary frame.
   */
  frameRole?: "viewer";
  /**
   * ADR-151: what a robot tcp's `position`/`rotation` are measured from. 'flange' = they ARE the tool mount (tool0 -> tcp) — the end effector's own fact and the interface the robot and its end effector share; the world pose is derived (base ∘ flange-at-rest ∘ mount), never stored. Absent on a pre-ADR-151 tcp, whose base-relative value the importer replaces with the default mount and announces (the entity and every relation to it survive). Mirrors layout-1.2 `entity.mountedOn`. Written by files from before ADR-275, for a tcp under the BASE; now the tcp hangs under the flange itself, and a file that says it is moved there on load.
   */
  mountedOn?: "flange";
  /**
   * ADR-164 D3: this frame IS a vision camera — the entity the 'can it be seen' gate asks from. Its `position`/`rotation` are the camera's pose in the ROS OPTICAL convention: +Z is the line of sight, +X image-right, +Y image-down. The wire `camera.viewAxis` is DERIVED from that rotation, never stored. The field of view is `fovHalfAngles` (rad, each in (0, π/2)): the half angles across the image's width and height — the rectangle the viewport draws and the solver judges (ADR-171). The wire `camera.imageUp` is DERIVED from the rotation like `viewAxis`. Absent = no field-of-view gate (line of sight only), never filled in on read. A pre-ADR-171 camera declares the single `fovHalfAngle`, read as the square with that half angle both ways; both on one camera is malformed (reported by the front's resolver). Absent `camera` = an ordinary frame. Not on a robot base/tcp (a wrist camera is its own frame). 0..N cameras per scene; with N the search asks about the one picked (the robot picker's shape). Mirrors layout-1.2 `entity.camera`.
   */
  camera?: {
    /**
     * Pre-ADR-171 form: ONE half angle, radians — read as the square frustum with this half angle both ways. Writers write `fovHalfAngles`.
     */
    fovHalfAngle?: number;
    /**
     * ADR-171 (additive): half angles of the rectangular field of view, radians. `horizontal` is across the image width, `vertical` across its height.
     */
    fovHalfAngles?: {
      horizontal: number;
      vertical: number;
    };
    /**
     * ADR-197 D1 (additive): how many pixels the camera images — width × height px, across the same width/height the field of view's half angles are. A fact of the device, read by the 'camera_sees' check to count the pixels on a part. Absent = undeclared (a check that needs it is blocked, never filled in). Never on the grasp wire.
     */
    resolution?: {
      width: number;
      height: number;
    };
    /**
     * ADR-233 (additive): the share of a part, as the picture has it, that must not be covered for the part to be found: a fact of the camera together with what reads its pictures. Absent = undeclared: only a part that is covered whole is then told as not found. Never on the grasp wire.
     */
    minVisible?: number | Ref;
    /**
     * ADR-197 D1 (additive): the depth the camera can measure, mm along the line of sight (near ≥ 0, far > near). A fact of the device, read by the 'camera_sees' check. Absent = a 2D camera or undeclared (depth is not asked). Never on the grasp wire.
     */
    depthRange?: {
      near: number;
      far: number;
    };
  };
  /**
   * ADR-152 D3: WHAT a robot grasps with — only on a robot tcp (`robotRole: tcp`), the interface the robot and its end effector share. The hand's kind, its grasp-gate parameters and, optionally, its SHAPE (a housing + two fingers, or a housing + a cup), in the Layout length unit (mm) in the FLANGE frame (+Z out of the flange face, jaws closing along ±X). The wire `gripper`, the arm's drawn tool and the hand preview are all derived from this one declaration. Absent = the hand is UNDECLARED (never filled in with a default on read). The shape is optional; when declared it must agree with the tool mount (jaw: body length ≤ mount ≤ body + finger length; cup: mount = body length + cupHeight) or the search stops with the reason. Structural validity per kind (body+fingers / body+cupHeight together) is checked by the front's resolver, which reports a malformed hand rather than dropping it.
   */
  hand?: {
    kind: "parallelJaw" | "suction";
    /**
     * Jaw: maximum opening (mm). The fingers are drawn and judged OPEN at this width.
     */
    maxOpening?: number | Ref;
    /**
     * ADR-197 D2 (additive): Jaw: minimum opening (mm) — the stroke is minOpening..maxOpening. Absent = undeclared: the 'hand_fits' check does not ask the lower bound and says so (never read as 0). Never on the grasp wire.
     */
    minOpening?: number;
    /**
     * Jaw: extra clearance the fingers need beside the part (mm).
     */
    fingerClearance?: number;
    /**
     * Cup: outside diameter (mm).
     */
    cupDiameter?: number;
    /**
     * Cup: seal tilt tolerance (radians).
     */
    sealTiltTolerance?: number;
    /**
     * The housing from the flange face to the palm: a cylinder (radius, length) or a box (size [x, y, z], z = length).
     */
    body?: {
      kind: "cylinder" | "box";
      /**
       * Cylinder radius (mm).
       */
      radius?: number;
      /**
       * Cylinder length along the flange +Z (mm).
       */
      length?: number | Ref;
      /**
       * Box full extents [x, y, z] (mm).
       *
       * @minItems 3
       * @maxItems 3
       */
      size?: [number, number, number];
    };
    /**
     * Jaw: one finger — thickness along X, width along Y, length along Z from the palm (mm).
     */
    fingers?: {
      /**
       * mm
       */
      length: number | Ref;
      /**
       * mm
       */
      thickness: number;
      /**
       * mm
       */
      width: number;
    };
    /**
     * ADR-265: how the housing of a jaw is drawn inside its box: `links` = the fingers swing on links. A picture only, which no check reads. Absent, or a name this program does not know = fingers on a rail.
     */
    look?: string;
    /**
     * ADR-266: fingers that swing on links: their tips come further out as they close. The checks hold the part with the tips where they then are, and keep the whole way of the fingers clear. Absent = the tips stay where they are, as on a rail.
     */
    swing?: {
      /**
       * Length of the swinging link, middle to middle of its pins (mm).
       */
      link: number;
      /**
       * How much further out the tips are closed (at `minOpening`, or 0) than wide open (mm).
       */
      travel: number;
    };
    /**
     * ADR-266: cups in rows about the flange axis, all of `cupDiameter` and `cupHeight`. All of them have to sit on the part. Absent = one cup, on the axis.
     */
    cups?: {
      /**
       * How many along the flange X.
       */
      x: number;
      /**
       * How many along the flange Y.
       */
      y: number;
      /**
       * Middle to middle along X (mm); needed where there is more than one.
       */
      pitchX?: number;
      /**
       * Middle to middle along Y (mm); needed where there is more than one.
       */
      pitchY?: number;
    };
    /**
     * Cup: height below the housing along the flange +Z (mm). The cup face is the TCP.
     */
    cupHeight?: number;
    /**
     * ADR-228: of a jaw, `force` is what EACH finger presses with, no safety factor in it. ADR-234: `stays_held` takes the force of a cup as what it sucks with, no safety factor in it either. ADR-156 D1: the suction cup's holding capability as ONE bundle -- `force` (N, the value the declarer TOOK, safety factor included by them) and `friction` (static coefficient pad↔object face). Both or the bundle is absent. Absent = the suction hold is not scored (never a default).
     */
    hold?: {
      /**
       * N
       */
      force: number | Ref;
      /**
       * dimensionless
       */
      friction: number | Ref;
    };
    /**
     * ADR-228: what closes the jaw and how quickly, a lag of the first order. pneumatic: `delay` is the valve's, `timeConstant` that of the pressure in the line and the cylinder. electric: `delay` is the controller's, `timeConstant` the motor's. ADR-234: vacuum, of a cup alone: `delay` is the valve's, `timeConstant` that of the vacuum in the hose and the cup, and there is no `speed`; a jaw needs one. All together or the drive is not declared; never a default. Never on the grasp wire.
     */
    drive?: {
      kind: "pneumatic" | "electric" | "vacuum";
      /**
       * s
       */
      timeConstant: number | Ref;
      /**
       * s
       */
      delay: number | Ref;
      /**
       * mm/s of one finger; a jaw only
       */
      speed?: number | Ref;
    };
    /**
     * ADR-230: what differs from pick to pick, each a standard deviation, and how far a finger's face gives way. All four together or not at all; absent = UNDECLARED, and how often a pick works is then not told.
     */
    spread?: {
      /**
       * mm the hand comes beside the part, along each axis
       */
      place: number | Ref;
      /**
       * degrees the hand comes turned against the part, about each axis
       */
      turn: number | Ref;
      /**
       * how much the friction differs from pick to pick
       */
      friction: number | Ref;
      /**
       * mm a finger's face gives way to a part that lies crooked on it; 0 = bare metal
       */
      give: number | Ref;
    };
  };
  /**
   * ADR-208: this frame is a place to look at -- the mark, hole or corner a camera recognises a part by. The frame's origin is its centre and its +Z points out of the surface; it hangs from the part (`parentRef`). A `camera_sees` check may name it as `target` instead of the whole part. Only on a CoordinateFrame. Not a body: no collision, no grasp, never on the grasp wire.
   */
  lookArea?: {
    /**
     * [along the frame's X, along its Y], mm: the rectangle that has to be seen. Absent = not said: a check about it is blocked.
     *
     * @minItems 2
     * @maxItems 2
     */
    size?: [number, number];
  };
  /**
   * ADR-214: this frame is a place to put a part down. The part stands on the frame's origin along its +Z, the part's X along the frame's X. A `can_place` check names it as `place`. Only on a CoordinateFrame. Not a body: no collision, never on the grasp wire.
   */
  putPlace?: {
    /**
     * Other directions the next step accepts, degrees about the frame's +Z. Absent = nobody said that another direction is fine: only the frame's own is asked.
     */
    turns?: (90 | 180 | 270)[];
  };
  /**
   * ADR-258 (additive): which arm, hand or camera of the equipment list this is, by model and version. Mirrors layout-1.2 `entity.equipment`. The numbers stay written on the entity (and in the facts it reads), so the file says the same whatever becomes of the list; a newer version changes nothing until somebody takes it. Whether the numbers are still those of that version is read, never stored. Only on a robot base, a robot tcp or a camera. Absent = nobody said which one it is.
   */
  equipment?: {
    /**
     * The model name, as the list has it.
     */
    model: string;
    /**
     * The version of its row in the list.
     */
    rev: number;
  };
  /**
   * ADR-179 D1: WHICH ARM a robot base is. Mirrors layout-1.2 `entity.robotModel`. Absent = UNDECLARED (ADR-179 D2).
   */
  robotModel?: "ur5e" | "ur20";
  /**
   * ADR-228: how fast the program moves this arm; only on a robot base. Each number may be missing on its own, and what needs it then asks for it (never filled in from the model).
   */
  motion?: {
    /**
     * °/s of the joint that turns most in a move
     */
    jointSpeed?: number | Ref;
    /**
     * °/s² of the same joint
     */
    jointAcceleration?: number | Ref;
    /**
     * mm/s on a straight line
     */
    lineSpeed?: number | Ref;
    /**
     * mm/s² on a straight line
     */
    lineAcceleration?: number | Ref;
    /**
     * s the arm stands still for the picture
     */
    pictureTime?: number | Ref;
    /**
     * °/s² any joint of this arm may speed up at most (ADR-255); what `joints_keep_up` asks. The arm's, not the program's
     */
    jointAccelerationLimit?: number | Ref;
  };
  /**
   * ADR-178 S2: WHAT this robot, or this person (ADR-248 D3), moves, FROM where TO where. Mirrors layout-1.2 `entity.transfers` — changed in the SAME change (ADR-117). Absent = no transfer declared.
   */
  transfers?: {
    /**
     * Layout ref of the entity the robot picks at.
     */
    from: string;
    /**
     * Layout ref of the entity the robot puts to. Differs from `from`.
     */
    to: string;
    /**
     * ADR-181 S2 (D4): the steps between pick and put, IN ORDER — an inspection or a process the item passes through on its way from `from` to `to` (`src/domain/transfer.js` TRANSFER_STEPS). Order is the meaning: an inspect before the first process is an entry check, one after the last is an exit check. Absent = UNDECLARED (says nothing); [] = declared NOTHING between (a plain move). Every measured row was taken with nothing between, so a transfer with one or more steps finds no matching row and says so; since ADR-181 S4 an UNDECLARED `steps` finds no row either (the line says it is undeclared). A `task` field (ADR-178 S2) is retired by ADR-181 S4: the task name is derived from the two nodes' `flowNode`.
     */
    steps?: {
      /**
       * inspect = the item is checked (yields information; the item is unchanged). process = the item is changed (machined, assembled, labelled…).
       */
      kind: "inspect" | "process";
    }[];
  }[];
  /**
   * Declares HOW a Solid should be grasped (ADR-119 D2 / ADR-128 / ADR-152 D1). Mirrors layout-1.2 `entity.graspFeature` — changed in the SAME change, because ADR-117 already paid for letting this schema lag behind its layout twin. A closed kind-discriminated union; absence means the front derives the faces from the declared hand (ADR-118) and says so, which is a different state from an explicit `anywhere`. `faces` is the legacy face list, read and migrated to specs, never written. ADR-164 D4: the declaration IS the grasp RELATION (object × hand), and `kind` is only its WHERE — so `kind` is OPTIONAL. A relation that says only which hand (`tcp`) or how it lifts (`lift`) has said nothing about where: it is grasped exactly as with no graspFeature (faces derived from the hand) and the panel says so. At least one field — an empty object says nothing.
   */
  graspFeature?: {
    /**
     * ADR-164 D2: WHICH HAND this grasp is for — the layout `ref` of a robot tcp (`robotRole: tcp`). The grasp RELATION (object × tcp) is derived from this declaration and the scene; it is never stored as a row of its own. OPTIONAL and never defaulted on read: absent = the hand is UNDECLARED and the relation row says so (even with a single tcp in the scene — a default would be a choice nobody made, ADR-164 §俯瞰). A ref with no tcp in the scene is a BROKEN relation, shown, never dropped. Not named `hand`: `graspSpec.hand` already names the hand's KIND (原則 #33 — one word, one fact).
     */
    tcp?: string;
    /**
     * ADR-164 D4 (ADR-157 D5): how the object is LIFTED OUT once this relation's hand holds it — the lift phase of the pick. ONE per relation, not per spec: a relation with no spec (samples from the derived faces) may still declare its lift, and the wire carries one `target.lift`. Approach and lift are the same grasp before and after (the held set goes 0 → 1). `along`: `reverseApproach` (retrace the approach, so each candidate lifts along its own axis) or `worldUp` (+Z, ROS REP-103); `distance` in mm. Absent = the lift phase is NOT judged and the panel says so -- never a default distance. Declaration only: whether the lifted object or hand hits anything is solved in core/.
     */
    lift?: {
      along: "reverseApproach" | "worldUp";
      /**
       * mm
       */
      distance: number;
    };
    kind?: "anywhere" | "specs" | "faces";
    /**
     * @minItems 1
     */
    specs?: [
      {
        /**
         * Unique within the list. Results are reported per spec by this name.
         */
        name: string;
        /**
         * Which hand this spec is written for. A spec the declared hand cannot use is not an error — it is excluded from the run with a reason; when every spec is excluded the run stops (it never falls back silently).
         */
        hand: "parallelJaw" | "suction";
        approach: {
          /**
           * The APPROACH face, by its outward LOCAL axis (turns with the object).
           */
          from: "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
          /**
           * Sub-region of that face, normalised 0..1 across its two in-plane axes (u,v). Omitted = the whole face.
           */
          region?: {
            uMin?: number;
            uMax?: number;
            vMin?: number;
            vMax?: number;
          };
          /**
           * Largest tilt (radians) from the face-on approach. Omitted = every declared sampling tilt.
           */
          tiltTolerance?: number;
        };
        /**
         * Jaws only: the LOCAL axis the jaws close along. Must not be the approach axis. Omitted = every roll is tried and the width is measured from the samples (the pre-ADR-152 behaviour).
         */
        closing?: "x" | "y" | "z";
        /**
         * Jaws only: how far below the approach face the TCP goes, in the Layout length unit (mm). Omitted = 0, on the face.
         */
        depth?: number;
      },
      ...{
        /**
         * Unique within the list. Results are reported per spec by this name.
         */
        name: string;
        /**
         * Which hand this spec is written for. A spec the declared hand cannot use is not an error — it is excluded from the run with a reason; when every spec is excluded the run stops (it never falls back silently).
         */
        hand: "parallelJaw" | "suction";
        approach: {
          /**
           * The APPROACH face, by its outward LOCAL axis (turns with the object).
           */
          from: "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
          /**
           * Sub-region of that face, normalised 0..1 across its two in-plane axes (u,v). Omitted = the whole face.
           */
          region?: {
            uMin?: number;
            uMax?: number;
            vMin?: number;
            vMax?: number;
          };
          /**
           * Largest tilt (radians) from the face-on approach. Omitted = every declared sampling tilt.
           */
          tiltTolerance?: number;
        };
        /**
         * Jaws only: the LOCAL axis the jaws close along. Must not be the approach axis. Omitted = every roll is tried and the width is measured from the samples (the pre-ADR-152 behaviour).
         */
        closing?: "x" | "y" | "z";
        /**
         * Jaws only: how far below the approach face the TCP goes, in the Layout length unit (mm). Omitted = 0, on the face.
         */
        depth?: number;
      }[]
    ];
    /**
     * How this workpiece's specs are used (ADR-152 D1) — a GRASP STRATEGY. 0 or 1 per Solid. Omitted = `priority` / `none`, and the panel SAYS it was omitted (a default is not a choice the user made — 原則 #31).
     */
    strategy?: {
      /**
       * priority: return only the candidates of the first spec (in list order) that has any. score: mix every spec's candidates by score.
       */
      order: "priority" | "score";
      /**
       * none: no spec feasible → no candidate. derived: only then, search the faces the hand derives (ADR-118).
       */
      fallback: "none" | "derived";
    };
    /**
     * Required when kind is `faces`: at least one box face, named by its outward LOCAL axis, each with an optional normalised region. A parallel jaw needs a pair of OPPOSED faces (the opening is measured from these samples — ADR-118).
     *
     * @minItems 1
     */
    faces?: [
      {
        face: "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
        /**
         * Sub-region of that face, normalised 0..1 across its two in-plane axes (u,v). Omitted = the whole face.
         */
        region?: {
          uMin?: number;
          uMax?: number;
          vMin?: number;
          vMax?: number;
        };
      },
      ...{
        face: "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
        /**
         * Sub-region of that face, normalised 0..1 across its two in-plane axes (u,v). Omitted = the whole face.
         */
        region?: {
          uMin?: number;
          uMax?: number;
          vMin?: number;
          vMax?: number;
        };
      }[]
    ];
  };
  /**
   * ADR-156 D1: the object's mass in kg -- a value somebody TOOK (measured, drawing, catalogue), never an estimate. Absent = objectives that need it are not scored (never defaulted).
   */
  mass?: number | Ref;
  /**
   * ADR-121 D1: the object's centre of mass WITH its provenance. `measured`: `point` in the object's OWN frame (origin = its centre, its own axes), mm. `assumedHomogeneous`: an explicitly chosen assumption; the point is the centroid, derived by the front and never stored. Absent is NOT the centroid (ADR-121 D2): objectives that need it are not scored. Estimates from material / size / similarity are proposals and never stored here (ADR-121 D3).
   */
  centerOfMass?:
    | {
        kind: "measured";
        /**
         * [x, y, z] in the object frame, mm
         *
         * @minItems 3
         * @maxItems 3
         */
        point: [number, number, number];
      }
    | {
        kind: "assumedHomogeneous";
      };
  /**
   * ADR-197 D11: what passes along this Route, and how wide it is (mm, centred on the line). `kind` people = the arm's `collision_free` check keeps out of the strip at any height. Absent = nobody said, never read as no people. Only on an AnnotatedLine.
   */
  traffic?: {
    kind?: "people" | "things";
    width?: number;
  };
  /**
   * ADR-181 S1: mirrors layout-1.2 `entity.flowNode` — this Solid as a node of the material flow. Absent = not declared a node.
   */
  flowNode?: {
    /**
     * ADR-181 D2: what the node is (`src/domain/flowNode.js` FLOW_NODE_KINDS). Absent = UNDECLARED.
     */
    kind?: "pallet" | "conveyor" | "container" | "cageCart" | "fixture" | "machine";
    /**
     * ADR-181 D3: how things lie on it — stacked (layers), scattered (loose in one layer, ADR-229), bulk (loose in a heap), arranged (one by one at known places). Absent = UNDECLARED, never filled in from the kind.
     */
    arrangement?: "stacked" | "scattered" | "bulk" | "arranged";
    /**
     * ADR-229: how far apart things that lie in rows are, mm, between their sides. Absent = UNDECLARED; the rows are then not asked about.
     */
    gap?: number | Ref;
    /**
     * ADR-229: how many things lie loose on it, in one layer or in a heap. Absent = UNDECLARED; loose things are then not asked about.
     */
    count?: number | Ref;
    /**
     * ADR-230: which of the possible heaps is drawn, and which misses a pick is tried with. The same number gives the same ones. It says nothing of the tray; absent = nobody chose one.
     */
    seed?: number;
    /**
     * ADR-235: static friction between the things and what they lie on. Absent = UNDECLARED: then it is not told whether they stay in a tray that leans, nor whether one is pushed aside.
     */
    friction?: number | Ref;
    /**
     * ADR-181 D3: whether it moves (a tracked conveyor). Absent = UNDECLARED — never read as stopped.
     */
    moving?: boolean;
  };
  /**
   * LEGACY (pre-ADR-164 D4): the lift declared on the object itself. Still READ — migrated onto the grasp relation (`graspFeature.lift`) on load, and the panel says it was read from the old place — never written; the first edit of the lift moves it. Declaring both with different values is unreadable (the run stops and says so, never picks one). Same shape as `graspFeature.lift`.
   */
  lift?: {
    along: "reverseApproach" | "worldUp";
    /**
     * mm
     */
    distance: number;
  };
}
export interface HydratedVec {
  x?: NumOrRef;
  y?: NumOrRef;
  z?: NumOrRef;
}
/**
 * A deferred value: a reference to a Fact/Decision/expression resolved at compile time. Bound leaf of the hydrated specification.layout.
 */
export interface Ref {
  $fact?: string;
  /**
   * A decision's ref = its whole nominal; `<ref>.<axis>` = one axis of a decided position; `<ref>.<variable>` = one variable of a joint decision (nominals). ADR-201 D4.
   */
  $decision?: string;
  /**
   * A variable's ref = the value decided for it; `<ref>.<axis>` = one axis of it. Until it is decided the thing it places is not drawn. ADR-206 D1.
   */
  $variable?: string;
  /**
   * Arithmetic (+ - * / parens) over `<fact>.attrs.<attr>.value` paths, `$decision` paths and variables. ADR-201 D4, ADR-206 D1.
   */
  $expr?: string;
}
/**
 * The inside of a Solid that is a tray, open at the top. Mirrors layout-1.2 `entity.innerDimensions`.
 */
export interface HydratedVec1 {
  x?: NumOrRef;
  y?: NumOrRef;
  z?: NumOrRef;
}
/**
 * Rotation as x/y/z/w, mirroring layout-1.2 `quaternion` but allowing variable refs like the other hydrated geometry fields.
 */
export interface HydratedQuat {
  x?: NumOrRef;
  y?: NumOrRef;
  z?: NumOrRef;
  w?: NumOrRef;
}
/**
 * ADR-241: a rotation written as turns, so that an angle can be a value. It starts at `from` and is turned about its own axes, one after the other, `by` degrees each. Compiled to a layout-1.2 `quaternion`.
 */
export interface HydratedTurns {
  from: HydratedQuat;
  /**
   * @minItems 1
   */
  turns: [
    {
      about: "x" | "y" | "z";
      by: NumOrRef;
    },
    ...{
      about: "x" | "y" | "z";
      by: NumOrRef;
    }[]
  ];
}
export interface HydratedConstraint {
  source: string;
  target: string;
  jointType?: null | string | Ref;
  semanticType?: string;
  properties?: {
    [k: string]: unknown;
  };
  /**
   * ADR-239: where a fixed joint has its source frame, measured from its target frame. Mirrors layout-1.2 `constraint.at`.
   */
  at?: {
    position: HydratedVec;
    rotation: HydratedQuat;
  };
}
export interface Trace {
  from: string;
  to: string;
  /**
   * TraceLink kind. Bound to VALID_TRACE_KINDS.
   */
  kind?: "derives" | "satisfies" | "constrains";
}
export interface Acceptance {
  ref: string;
  /**
   * Acceptance check mode. Bound to VALID_CHECK_MODES.
   */
  mode?: "static" | "witnessed";
  evaluateAt?: string;
  requires?: string[];
  predicate?: string | PredicateObject;
}
/**
 * Structured acceptance predicate. `kind` is bound to VALID_PREDICATE_KINDS; which operand fields each kind consumes is the MEANING contract (PredicateEngine.js).
 */
export interface PredicateObject {
  kind:
    | "no_overlap"
    | "reach_covers"
    | "swept_volume"
    | "robot_reach"
    | "collision_free"
    | "camera_sees"
    | "hand_fits"
    | "can_grip"
    | "can_place"
    | "can_carry"
    | "stays_held"
    | "joints_keep_up"
    | "gap_between";
  scope?: string;
  clearance?: NumOrRef;
  marginMin?: number;
  radius?: number;
  within?: {
    [k: string]: Interval;
  };
  boxes?: {
    ref?: string;
    x?: Interval;
    y?: Interval;
    z?: Interval;
  }[];
  obstacles?: {
    ref?: string;
    x?: Interval;
    y?: Interval;
    z?: Interval;
  }[];
  contacts?: {
    a?: string;
    b?: string;
    clearance?: number;
  }[];
  targets?: {
    ref?: string;
    x?: number;
    y?: number;
    z?: number;
    reachable?: boolean;
    margin?: number;
  }[];
  /**
   * ADR-197: camera_sees — the ref of the camera frame (specification.layout).
   */
  camera?: string;
  /**
   * ADR-197: hand_fits — the ref of the tcp that carries the hand (specification.layout).
   */
  hand?: string;
  /**
   * ADR-197: camera_sees / hand_fits, and the named form of robot_reach / collision_free — the ref of the part, a Solid with box dimensions (specification.layout). ADR-262: gap_between -- the first of the two things.
   */
  target?: string;
  /**
   * ADR-197 S2: robot_reach / collision_free, named form, can_grip / can_place (ADR-214) and can_carry (ADR-222) — the ref of the robot's base frame (specification.layout). With `target` the check is measured from the layout; it may not also carry recorded numbers (targets / marginMin / contacts / scope).
   */
  robot?: string;
  /**
   * ADR-197 S2: robot_reach / collision_free, named form — how far before the part the straight approach starts, mm. With it the MOVJ from the rest pose to there and the MOVL to the part are asked too; without it only the pose at the part. ADR-214: can_grip / can_place -- how far the hand goes straight in and out. ADR-222: can_carry needs it.
   */
  preGraspDistance?: number | Ref;
  /**
   * `collision_free` that names a robot: how far the arm stays from where people walk (a Route whose traffic is people), mm. Absent = the same as `clearance`.
   */
  peopleClearance?: number | Ref;
  /**
   * ADR-208: camera_sees -- how far off its spot the part may stand and still be in view, mm. Absent = not looked at.
   */
  margin?: number | Ref;
  /**
   * ADR-197: camera_sees — the pixels the part needs across its short side on the image (needs the camera's resolution).
   */
  minPixels?: number | Ref;
  /**
   * ADR-197: hand_fits (jaw) — how deep the fingers must hold, mm (needs the hand's fingers). ADR-214: can_grip / can_place need it with a jaw, can_carry (ADR-222) too.
   */
  gripDepth?: number | Ref;
  /**
   * ADR-214: can_place, and ADR-222: can_carry — the ref of the frame that carries `putPlace` (specification.layout).
   */
  place?: string;
  /**
   * ADR-222: can_carry -- how far a joint may turn in one move: carrying the part across and, where a check has a camera on the wrist take a picture (ADR-223), going to the part and back, degrees. Absent = any turn is taken; no move changes the arm's form in any case (ADR-224).
   */
  maxTurn?: number | Ref;
  /**
   * ADR-228: stays_held -- how many times the force that is needed each finger has to press with. Absent = the check waits for it.
   */
  safety?: number | Ref;
  /**
   * ADR-214: camera_sees with a camera on a robot's tcp — how far from the surface the picture is taken, mm. Absent = the check waits for it.
   */
  lookDistance?: number | Ref;
  /**
   * ADR-262: gap_between -- the ref of the second thing, a Solid (specification.layout); `target` is the first.
   */
  other?: string;
  /**
   * ADR-262: gap_between -- how much room there has to be between them at least, mm. Absent = the check waits for it.
   */
  gap?: number | Ref;
  /**
   * ADR-262: gap_between -- the proof function that answers it. Its name only, never its code: a program without it cannot tell.
   */
  by?: {
    /**
     * The name of its package.
     */
    id: string;
    /**
     * The one it was first asked of. A newer one answers too.
     */
    version: string;
  };
  path?: {
    x?: number;
    y?: number;
    z?: number;
  }[];
  envelope?: {
    shape?: string;
    radius?: number;
    center?: {
      x?: number;
      y?: number;
      z?: number;
    };
  };
}
