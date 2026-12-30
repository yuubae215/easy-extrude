/**
 * Ownership — who may write a claim, and what happens when nobody has said
 * (ADR-104 D1 / D2 / D3).
 *
 * Pure computation: no I/O, no Three.js, no DOM. (PHILOSOPHY #3)
 * Returns new data; never mutates its inputs. (PHILOSOPHY #6)
 *
 * ## The one rule (ADR-104 D3)
 *
 *   key held      → DIRECT        the claim is rewritten in place; no meeting
 *   no key        → PROPOSE_ONLY  the gesture becomes a proposal; the floor gains an item
 *   derived value → READ_ONLY     nobody writes it — it is recomputed from the doc
 *
 * Permission is **three-valued and typed** (`EDIT_PERMISSION`), not a pair of
 * booleans: "can't edit" and "can't even ask" are different answers, and a
 * scatter of flags would make the difference unrepresentable in the type and
 * therefore invisible at the call site (§1.4).
 *
 * ## Why the answer and its reason come back together
 *
 * `editPermission()` returns `{ permission, reason }` from **one** predicate.
 * A caller that disables an affordance must show why (PHILOSOPHY #11 /
 * disabled-as-quest, ADR-065); deriving the reason separately is how the flag
 * and its explanation drift apart.
 *
 * ## Why `by` is not promoted to `owner`
 *
 * `requirement.by` is provenance — *who said it*. `owner` is authority — *who
 * may change it*. Inferring one from the other would fill a declared-zero with
 * a default, and that is exactly the collapse ADR-104 D2 forbids: an undeclared
 * owner means one of "really nobody" / "forgot to claim it" / "waiting for
 * someone else to claim it", and only the first is legitimate. So an undeclared
 * owner stays undeclared, resolves to PROPOSE_ONLY (neither "everyone writes"
 * nor "nobody writes"), and gets counted (PHILOSOPHY #31).
 *
 * @module context/Ownership
 */

import { hasKey } from './Keyring.js'
import { ZONE_OWNER_KIND } from '../domain/zone.js'
import { isFrozenLineTarget, lineVersion } from './CriteriaLine.js'

/**
 * The **declared** absence of an owner — "we looked, and this belongs to nobody".
 * Distinct from `undefined` (nobody has said), which is the counted case.
 * A declared-none claim is directly editable: the declaration *is* the decision.
 */
export const OWNER_NONE_DECLARED = 'none'

/** The three edit permissions (ADR-104 D3 / Consequences). */
export const EDIT_PERMISSION = Object.freeze({
  /** A key for the owner is held — the claim is rewritten in place. */
  DIRECT: 'direct',
  /** No key — the gesture becomes a proposal carrying `from → to` + rationale. */
  PROPOSE_ONLY: 'propose-only',
  /** A derived value. Nobody writes it, with or without keys. */
  READ_ONLY: 'read-only',
})

/**
 * Claim kinds a proposal may target.
 *
 * D3 says the rule is the same "for an entity or for a number", so both shapes
 * are declared here: a region/interval admissible (the 3D drag) and a scalar
 * criterion (a typed number). `CONFLICT` is the derived inhabitant of
 * READ_ONLY — it exists so the third permission has a real case rather than a
 * theoretical one.
 */
export const TARGET_KIND = Object.freeze({
  REQUIREMENT_ADMISSIBLE: 'requirement.admissible',
  REQUIREMENT_CRITERION:  'requirement.criterion',
  /** An end user's weight on one criteria element (ADR-165 D2 / D5 — a line field). */
  REQUIREMENT_WEIGHT:     'requirement.weight',
  /** An end user's QCD + S ratio; `ref` is the actor (ADR-165 D2 / D5 — a line field). */
  ACTOR_MIX:              'actor.mix',
  CONFLICT:               'conflict',
})

/**
 * Per-kind claim access. **An undeclared kind throws** (PHILOSOPHY #31): a
 * fall-through default would make "declared read-only" and "a kind nobody
 * thought about" indistinguishable, which is the absence of a decision wearing
 * the costume of one.
 *
 * @type {Readonly<Record<string, {writable: boolean, read: (ctx: object, target: object) => any, owner: (ctx: object, target: object) => string|undefined, exists: (ctx: object, target: object) => boolean}>>}
 */
const CLAIM_ACCESS_BY_KIND = Object.freeze({
  [TARGET_KIND.REQUIREMENT_ADMISSIBLE]: {
    writable: true,
    read: (ctx, target) => requirementOf(ctx, target)?.admissible ?? null,
    owner: (ctx, target) => requirementOf(ctx, target)?.owner,
    exists: (ctx, target) => requirementOf(ctx, target) !== null,
  },
  [TARGET_KIND.REQUIREMENT_CRITERION]: {
    writable: true,
    read: (ctx, target) => requirementOf(ctx, target)?.criterion ?? null,
    owner: (ctx, target) => requirementOf(ctx, target)?.owner,
    exists: (ctx, target) => requirementOf(ctx, target) !== null,
  },
  [TARGET_KIND.REQUIREMENT_WEIGHT]: {
    writable: true,
    read: (ctx, target) => requirementOf(ctx, target)?.weight ?? null,
    owner: (ctx, target) => requirementOf(ctx, target)?.owner,
    exists: (ctx, target) => requirementOf(ctx, target) !== null,
  },
  [TARGET_KIND.ACTOR_MIX]: {
    // The ratio is the end user's own answer, so the actor owns it — there is
    // no separate owner field to leave undeclared (ADR-165 D2).
    writable: true,
    read: (ctx, target) => actorOf(ctx, target)?.mix ?? null,
    owner: (ctx, target) => actorOf(ctx, target)?.ref,
    exists: (ctx, target) => actorOf(ctx, target) !== null,
  },
  [TARGET_KIND.CONFLICT]: {
    // R6 recomputes conflicts from the requirement graph on every validate, so a
    // stored conflict would be a second source (§1.1 / ADR-104 D4).
    writable: false,
    read: () => null,
    owner: () => undefined,
    exists: () => true,
  },
})

/** @param {ContextDoc} ctx @param {{ref: string}} target */
const requirementOf = (ctx, target) =>
  (ctx?.requirements ?? []).find(r => r.ref === target.ref) ?? null

/** @param {ContextDoc} ctx @param {{ref: string}} target */
const actorOf = (ctx, target) =>
  (ctx?.actors ?? []).find(a => a.ref === target.ref) ?? null

/**
 * Look up a target kind's access rules, throwing on an undeclared kind.
 * @param {{kind: string}} target
 */
function accessFor(target) {
  const access = CLAIM_ACCESS_BY_KIND[target?.kind]
  if (!access) {
    throw new Error(
      `[Ownership] undeclared target kind "${target?.kind}". ` +
      `Declared kinds: ${Object.values(TARGET_KIND).join(', ')}. ` +
      'A new kind must declare whether it is writable — silently defaulting would ' +
      'hide "nobody decided" behind "declared read-only" (PHILOSOPHY #31 / ADR-104).')
  }
  return access
}

/** True when the kind is a derived value that nobody writes directly. */
export function isDerivedTarget(target) {
  return !accessFor(target).writable
}

/**
 * The current value of a claim — the left side of a proposal's diff and the
 * operand of the optimistic-locking guard (ADR-104 U2).
 *
 * @param {ContextDoc} ctx     — Context DSL object
 * @param {{kind: string, ref: string}} target
 * @returns {any} the claim's value, or `null` when the target does not exist
 */
export function readClaim(ctx, target) {
  return accessFor(target).read(ctx, target)
}

/**
 * The owner of a claim.
 *
 * @param {ContextDoc} ctx
 * @param {{kind: string, ref: string}} target
 * @returns {string|undefined} an actor ref, `OWNER_NONE_DECLARED`, or
 *   `undefined` when nobody has declared one (the counted case — D2)
 */
export function ownerOf(ctx, target) {
  return accessFor(target).owner(ctx, target)   // undeclared kinds throw here too — one gate, not two
}

/** True when the claim a target names is present in the document. */
export function claimExists(/** @type {ContextDoc} */ ctx, target) {
  return accessFor(target).exists(ctx, target)
}

/**
 * **The two zeroes, told apart** (ADR-104 D2).
 *
 * As values these look identical — neither names an actor — and every caller
 * that re-derives the distinction inline gets it right until the day one of
 * them forgets which zero it was handling. `IdentityContainment.test.js` keeps
 * the comparison here.
 */
export const isOwnerUndeclared = owner => owner === undefined
export const isOwnerlessDeclared = owner => owner === OWNER_NONE_DECLARED

/**
 * Every writable claim whose owner nobody has declared (ADR-104 D2).
 *
 * The count is the deliverable, not the list: an undeclared owner is legitimate
 * exactly one third of the time, so it is surfaced and counted rather than
 * defaulted away (ratchet, same shape as ADR-100).
 *
 * @param {ContextDoc} ctx
 * @returns {{kind: string, ref: string}[]} targets in document order
 */
export function undeclaredOwners(ctx) {
  return (ctx?.requirements ?? [])
    .filter(r => isOwnerUndeclared(r.owner))
    .map(r => ({ kind: TARGET_KIND.REQUIREMENT_ADMISSIBLE, ref: r.ref }))
}

/**
 * **The single derivation of "may I write this?"** (ADR-104 D3).
 *
 * Callers never reassemble this from `keys.has(owner)` — that inline rebuild is
 * the second-source shape `IdentityContainment.test.js` guards against, and it
 * loses the reason along the way.
 *
 * @param {Set<string>|string[]} keyring — held keys (`0..N`; empty is legitimate)
 * @param {ContextDoc} ctx
 * @param {{kind: string, ref: string}} target
 * @returns {{permission: string, reason: string}} the answer and why, from one call
 */
export function editPermission(keyring, ctx, target) {
  const keys = keyring instanceof Set ? keyring : new Set(keyring ?? [])

  if (isDerivedTarget(target)) {
    return {
      permission: EDIT_PERMISSION.READ_ONLY,
      reason: 'This is recomputed from the file every time it changes — nobody owns it.',
    }
  }

  // ADR-165 D5: once the end users have agreed, a line field moves only by a
  // proposal every *other* end user approves — and that includes its owner.
  // The key says who you may write as; the agreement says that nobody writes
  // this one alone. Checked before the key so the owner's key cannot win.
  if (isFrozenLineTarget(ctx, target)) {
    return {
      permission: EDIT_PERMISSION.PROPOSE_ONLY,
      reason: `"${target.ref}" is part of the agreed criteria (v${lineVersion(ctx)}) — it changes only by a proposal the other end users approve, even for its owner.`,
    }
  }

  const owner = ownerOf(ctx, target)

  if (isOwnerUndeclared(owner)) {
    return {
      permission: EDIT_PERMISSION.PROPOSE_ONLY,
      reason: `No owner has been declared for "${target.ref}". Declare one (or declare that it has none) to edit it directly — until then a change is a proposal.`,
    }
  }

  if (isOwnerlessDeclared(owner)) {
    return {
      permission: EDIT_PERMISSION.DIRECT,
      reason: `"${target.ref}" is declared to have no owner — anyone may edit it.`,
    }
  }

  if (hasKey(keys, owner)) {
    return {
      permission: EDIT_PERMISSION.DIRECT,
      reason: `You hold the key for "${owner}".`,
    }
  }

  return {
    permission: EDIT_PERMISSION.PROPOSE_ONLY,
    reason: keys.size === 0
      ? `"${target.ref}" is owned by "${owner}" and you hold no keys — a change becomes a proposal.`
      : `"${target.ref}" is owned by "${owner}"; you hold ${[...keys].join(', ')} — a change becomes a proposal.`,
  }
}

/**
 * Declare (or clear) a claim's owner — the pure document transform.
 *
 * @param {ContextDoc} ctx
 * @param {string} reqRef
 * @param {string|null} owner — an actor ref, `OWNER_NONE_DECLARED`, or `null` to
 *   return the claim to the undeclared (counted) state
 * @returns {object} a new context object
 */
export function declareOwner(ctx, reqRef, owner) {
  const requirements = (ctx.requirements ?? []).map(req => {
    if (req.ref !== reqRef) return req
    const next = { ...req }
    if (owner === null) delete next.owner
    else next.owner = owner
    return next
  })
  return { ...ctx, requirements }
}

// ── Zone owners (ADR-170 O2 / S3) ────────────────────────────────────────────
//
// A zone's owner is the same word as a requirement's (who may change it), kept
// in its own top-level list `owners[]` because a zone lives in the layout, which
// knows no actors. One row per owned zone; no row = UNDECLARED. Never filled in
// from who drew the plate or who claimed a belonging (O2 — "勝手に埋めない").
// Gating a plate edit on the owner's key is not decided yet (DEF-077).

/**
 * The declared owner of a zone: an actor ref, `OWNER_NONE_DECLARED`, or
 * `undefined` (nobody has said — the counted case).
 * @param {ContextDoc|null} ctx
 * @param {string} zoneRef
 * @returns {string|undefined}
 */
export function zoneOwnerOf(ctx, zoneRef) {
  return (ctx?.owners ?? []).find(o => o.of === zoneRef)?.owner
}

/**
 * The owner as the overlap reading takes it (`domain/zone.js` ZONE_OWNER_KIND).
 * The one mapping from the document's value to the domain's kinds.
 * @param {string|undefined} owner
 * @returns {{kind: string, ref?: string}}
 */
export function zoneOwnerKind(owner) {
  if (isOwnerUndeclared(owner)) return { kind: ZONE_OWNER_KIND.UNDECLARED }
  if (isOwnerlessDeclared(owner)) return { kind: ZONE_OWNER_KIND.NONE }
  return { kind: ZONE_OWNER_KIND.ACTOR, ref: owner }
}

/**
 * Declare a zone's owner (input-immutable). Only an undeclared zone may be
 * declared in S3 — changing a declared owner is decided with DEF-077, so it
 * throws with the reason rather than writing over someone (原則 #11). The
 * owner must be an actor of the document or `OWNER_NONE_DECLARED`.
 * @param {ContextDoc} ctx
 * @param {string} zoneRef
 * @param {string} owner
 * @returns {ContextDoc} new ctx
 */
export function declareZoneOwner(ctx, zoneRef, owner) {
  const current = zoneOwnerOf(ctx, zoneRef)
  if (!isOwnerUndeclared(current)) {
    throw new Error(`"${zoneRef}" already has an owner (${isOwnerlessDeclared(current) ? 'declared to belong to nobody' : current}) — changing it is not decided yet`)
  }
  const actors = new Set((ctx.actors ?? []).map(a => a.ref))
  if (!isOwnerlessDeclared(owner) && !actors.has(owner)) {
    throw new Error(`"${owner}" is not an actor of the document`)
  }
  return { ...ctx, owners: [...(ctx.owners ?? []).map(o => ({ ...o })), { of: zoneRef, owner }] }
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
