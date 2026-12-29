/**
 * flowNode — what an object is as a NODE of the material flow (ADR-181 S1).
 *
 * ## The word
 *
 * A transfer (`src/domain/transfer.js`) is an EDGE of the material-flow graph:
 * a robot moves things `from` one object `to` another. The objects on either
 * side are its NODES — the pallet, the conveyor, the container things are
 * picked from or put to (ADR-181 D1). Not "terminals": a buffer is the `to` of
 * one transfer and the `from` of the next.
 *
 * It is the same word as Lynch's node — a vertex — but of a DIFFERENT graph
 * (owner 2026-12-12): the place types (`PlaceTypeRegistry` — Route / Hub …)
 * draw the graph things MOVE ALONG, where a conveyor is a Route (an edge); this
 * graph is the one robots hand things across, where the same conveyor is a
 * node. So the two declarations stay apart: a Solid's `flowNode` here, a 2-D
 * annotation's `placeType` there.
 *
 * ## The declaration
 *
 * `flowNode: { kind?, arrangement?, gap?, count?, seed?, friction?, moving? }` on a Solid (ADR-181 S1 Q1/Q2; `gap`, how far apart things in rows lie, and `count`, how many lie loose, ADR-229; `seed`, which of the possible heaps is drawn, ADR-230; `friction`, between the things and what they lie on, ADR-235):
 *
 *   absent                    — not declared a node (it can still be a
 *                               transfer's end: the swing does not need a kind)
 *   {}                        — a node; kind, arrangement, moving UNDECLARED
 *   { kind: 'pallet', … }     — each field said on its own
 *
 * Each field is its own fact (ADR-181 D3): the kind never fills in the
 * arrangement (a conveyor can carry things in bulk), and an undeclared `moving`
 * is never read as "stopped" (原則 #31).
 *
 * Pure: no THREE, no DOM — loads under bare `node --test`.
 *
 * @module domain/flowNode
 */

import { isSeed } from '../robotics/lots.js'

/** What a node is (ADR-181 D2) — closed. */
export const FLOW_NODE_KIND = Object.freeze({
  PALLET:    'pallet',
  CONVEYOR:  'conveyor',
  /** a box things lie in loose — a container, a bin */
  CONTAINER: 'container',
  CAGE_CART: 'cageCart',
  /** a fixture or tray — things sit at set positions */
  FIXTURE:   'fixture',
  MACHINE:   'machine',
})

/** How things lie on a node (ADR-181 D3) — closed. */
export const FLOW_NODE_ARRANGEMENT = Object.freeze({
  /** in layers (a palletized load) */
  STACKED:  'stacked',
  /** loose, in one layer: anywhere, turned any way */
  SCATTERED: 'scattered',
  /** loose, in a heap */
  BULK:     'bulk',
  /** one by one at known places (a conveyor's single file, a tray's grid) */
  ARRANGED: 'arranged',
})

/** @type {readonly string[]} */
export const FLOW_NODE_KINDS = Object.freeze(Object.values(FLOW_NODE_KIND))
/** @type {readonly string[]} */
export const FLOW_NODE_ARRANGEMENTS = Object.freeze(Object.values(FLOW_NODE_ARRANGEMENT))

/** The fields a node declaration may carry — the population the panel shows. */
/** @type {readonly string[]} */
export const FLOW_NODE_FIELDS = Object.freeze(['kind', 'arrangement', 'gap', 'count', 'seed', 'friction', 'moving'])

/**
 * What is wrong with a `flowNode` value, as reasons — empty when it is well
 * formed. `null` / `undefined` (not a node) is well formed.
 * @param {unknown} value
 * @returns {string[]}
 */
export function flowNodeIssues(value) {
  if (value == null) return []
  if (typeof value !== 'object' || Array.isArray(value)) return ['flowNode must be an object { kind?, arrangement?, gap?, count?, seed?, friction?, moving? }']
  const v = /** @type {Record<string, unknown>} */ (value)
  const issues = []
  for (const key of Object.keys(v)) {
    if (!FLOW_NODE_FIELDS.includes(key)) issues.push(`flowNode has no field "${key}" (it says ${FLOW_NODE_FIELDS.join(', ')})`)
  }
  if (v.kind != null && !FLOW_NODE_KINDS.includes(/** @type {string} */ (v.kind))) {
    issues.push(`flowNode.kind "${v.kind}" is not a node kind (${FLOW_NODE_KINDS.join(', ')})`)
  }
  if (v.arrangement != null && !FLOW_NODE_ARRANGEMENTS.includes(/** @type {string} */ (v.arrangement))) {
    issues.push(`flowNode.arrangement "${v.arrangement}" is not an arrangement (${FLOW_NODE_ARRANGEMENTS.join(', ')})`)
  }
  if (v.gap != null && !(Number.isFinite(v.gap) && /** @type {number} */ (v.gap) > 0)) {
    issues.push('flowNode.gap must be a number > 0 (mm between things that lie in rows)')
  }
  if (v.count != null && !(Number.isInteger(v.count) && /** @type {number} */ (v.count) > 0)) {
    issues.push('flowNode.count must be a whole number > 0 (how many things lie loose)')
  }
  if (v.seed != null && !isSeed(v.seed)) {
    issues.push('flowNode.seed must be a whole number ≥ 0 (which of the possible heaps is drawn)')
  }
  if (v.friction != null && !(Number.isFinite(v.friction) && /** @type {number} */ (v.friction) > 0)) {
    issues.push('flowNode.friction must be a number > 0 (between the things and what they lie on)')
  }
  if (v.moving != null && typeof v.moving !== 'boolean') {
    issues.push('flowNode.moving must be true or false')
  }
  return issues
}

/**
 * The declaration as stored: a frozen copy holding only the fields declared
 * (a `null` field is the same as an absent one — undeclared), or `null` when it
 * is not a node. Throws with the reasons when it is malformed — refused, never
 * dropped to "not a node".
 * @param {unknown} value
 * @returns {Readonly<{kind?: string, arrangement?: string, gap?: number, count?: number, seed?: number, friction?: number, moving?: boolean}>|null}
 */
export function normalizeFlowNode(value) {
  const issues = flowNodeIssues(value)
  if (issues.length > 0) throw new Error(issues.join('; '))
  if (value == null) return null
  const v = /** @type {Record<string, any>} */ (value)
  const out = {}
  for (const key of FLOW_NODE_FIELDS) if (v[key] != null) out[key] = v[key]
  return Object.freeze(out)
}

/**
 * The one reader of an object's node declaration (原則 #1). `null` = not
 * declared a node; otherwise every field is present, `null` meaning UNDECLARED.
 * @param {{flowNode?: object|null}|null|undefined} obj
 * @returns {{kind: string|null, arrangement: string|null, gap: number|null, count: number|null, seed: number|null, friction: number|null, moving: boolean|null}|null}
 */
export function flowNodeOf(obj) {
  const v = obj?.flowNode
  if (v == null) return null
  return {
    kind:        v.kind ?? null,
    arrangement: v.arrangement ?? null,
    gap:         v.gap ?? null,
    count:       v.count ?? null,
    seed:        v.seed ?? null,
    friction:    v.friction ?? null,
    moving:      typeof v.moving === 'boolean' ? v.moving : null,
  }
}

/**
 * The declaration with one field set (or cleared with `null`) — what the
 * panel writes. Starts from "a node with nothing declared" when `current` is
 * not a node. Returns the normalized value (throws on an unknown word).
 * @param {object|null} current
 * @param {'kind'|'arrangement'|'gap'|'count'|'seed'|'friction'|'moving'} field
 * @param {string|number|boolean|null} value
 */
export function withFlowNodeField(current, field, value) {
  if (!FLOW_NODE_FIELDS.includes(field)) throw new Error(`flowNode has no field "${field}"`)
  const next = { ...(current ?? {}) }
  if (value == null) delete next[field]
  else next[field] = value
  return normalizeFlowNode(next)
}
