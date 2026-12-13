/**
 * transferTask — the NAME of what a transfer does, derived from its two nodes
 * (ADR-181 S3 / D5).
 *
 * ## The direction
 *
 * A task name is not declared: it is read off the combination each time.
 *
 *   node pair  ──(the name table)──▶  name          deterministic — at most one
 *   name       ──(the same table)──▶  node pattern  the reverse — a SET of pairs
 *                                                   (palletize picks from a
 *                                                   conveyor OR a fixture)
 *
 * The forward direction decides the name (one pair falls in at most one row:
 * `assertNameTable` refuses overlapping rows). The reverse direction never
 * decides anything about a scene: it says which pairs a name stands for — the
 * measured table's rows are written with it, and the panel offers it as what
 * to declare when a transfer's nodes do not name it yet (`namesStillPossible`;
 * owner 2026-12-13: "both directions, at suggestion-level confidence"). It is
 * never written into a node on its own (原則 #31 — no default fills an
 * undeclared field). (Until ADR-181 S4 the reverse direction also read a
 * transfer's declared `task`; S4 retired that field.)
 *
 * ## What the name is made of — and what it is not
 *
 * Only the two nodes' (kind, arrangement) (D5). The steps between and whether
 * a node moves are modifiers said beside the name, never part of it
 * (palletizing with an inspection is still palletizing; conveyor tracking is a
 * fact of the node — ADR-181 力学 2).
 *
 * A pair the table has no row for is an UNNAMED combination: said as the
 * combination, never given a guessed name. A pair with an undeclared field
 * cannot be named, and the answer says which field.
 *
 * The words are the dictionary's (`QUOTIENT_TABLE`, category `materialFlow`):
 * this table says which pair each word is, the dictionary says how people say
 * it (owner 2026-12-13, S3 Q1 (a)); `src/SpatialRelationModelDoc.test.js`
 * binds the two both ways.
 *
 * Pure: no THREE, no DOM — loads under bare `node --test`.
 *
 * @module domain/transferTask
 */

import { FLOW_NODE_KIND, FLOW_NODE_ARRANGEMENT, FLOW_NODE_KINDS, FLOW_NODE_ARRANGEMENTS, flowNodeOf } from './flowNode.js'

/** The task names (ADR-181 D5) — the owner's five, closed. */
export const TRANSFER_TASK_NAME = Object.freeze({
  PALLETIZE:         'palletize',
  DEPALLETIZE:       'depalletize',
  REPALLETIZE:       'repalletize',
  BULK_PICKING:      'bulkPicking',
  CAGE_CART_LOADING: 'cageCartLoading',
})
/** @type {readonly string[]} */
export const TRANSFER_TASK_NAMES = Object.freeze(Object.values(TRANSFER_TASK_NAME))

/**
 * @typedef {Readonly<{kinds: ReadonlyArray<string>, arrangement: string}>} NodePattern
 *   one side of a pair: any of `kinds`, with things lying `arrangement`
 * @typedef {Readonly<{from: NodePattern, to: NodePattern}>} PairPattern
 * @typedef {Readonly<{kind: string, arrangement: string}>} NodeFacts  one declared side
 * @typedef {Readonly<{from: NodeFacts, to: NodeFacts}>} NodePair
 */

/** @returns {NodePattern} */
const side = (kinds, arrangement) => Object.freeze({ kinds: Object.freeze([...kinds]), arrangement })

const { PALLET, CONVEYOR, CONTAINER, CAGE_CART, FIXTURE } = FLOW_NODE_KIND
const { STACKED, BULK, ARRANGED } = FLOW_NODE_ARRANGEMENT
/** A conveyor's single file or a tray's grid — things one by one at known places. */
const ARRANGED_FEED  = side([CONVEYOR, FIXTURE], ARRANGED)
const PALLET_STACKED = side([PALLET], STACKED)

/**
 * The name table (ADR-181 D5): which node pair each name is. The ONE source
 * of both directions.
 * @type {ReadonlyArray<Readonly<{name: string} & PairPattern>>}
 */
export const TRANSFER_NAME_TABLE = Object.freeze([
  Object.freeze({ name: TRANSFER_TASK_NAME.PALLETIZE,         from: ARRANGED_FEED,               to: PALLET_STACKED }),
  Object.freeze({ name: TRANSFER_TASK_NAME.DEPALLETIZE,       from: PALLET_STACKED,              to: ARRANGED_FEED }),
  Object.freeze({ name: TRANSFER_TASK_NAME.REPALLETIZE,       from: PALLET_STACKED,              to: PALLET_STACKED }),
  Object.freeze({ name: TRANSFER_TASK_NAME.BULK_PICKING,      from: side([CONTAINER], BULK),     to: ARRANGED_FEED }),
  Object.freeze({ name: TRANSFER_TASK_NAME.CAGE_CART_LOADING, from: ARRANGED_FEED,               to: side([CAGE_CART], STACKED) }),
])

// ── Patterns ────────────────────────────────────────────────────────────────

/** Does one declared side fall in `pattern`? */
export function sideMatches(pattern, facts) {
  return pattern.kinds.includes(facts.kind) && pattern.arrangement === facts.arrangement
}

/** Does a declared pair fall in `pattern`? */
export function pairMatches(pattern, pair) {
  return sideMatches(pattern.from, pair.from) && sideMatches(pattern.to, pair.to)
}

/** Could one declared pair fall in both patterns? */
export function patternsOverlap(a, b) {
  const sides = (x, y) => x.arrangement === y.arrangement && x.kinds.some(k => y.kinds.includes(k))
  return sides(a.from, b.from) && sides(a.to, b.to)
}

/** One pattern as one comparable value (kinds unordered — a set). */
export function pairPatternKey(p) {
  const s = (x) => `${[...x.kinds].sort().join('|')}:${x.arrangement}`
  return `${s(p.from)}→${s(p.to)}`
}

/** A pair pattern that holds exactly one declared pair. */
export function patternOfPair(pair) {
  return Object.freeze({ from: side([pair.from.kind], pair.from.arrangement), to: side([pair.to.kind], pair.to.arrangement) })
}

/**
 * What is wrong with a pattern, as reasons — empty when it is well formed.
 * @param {unknown} p
 * @returns {string[]}
 */
export function pairPatternIssues(p) {
  const v = /** @type {any} */ (p)
  const issues = []
  for (const end of ['from', 'to']) {
    const s = v?.[end]
    if (!s || !Array.isArray(s.kinds) || s.kinds.length === 0) { issues.push(`${end} must list at least one node kind`); continue }
    for (const k of s.kinds) if (!FLOW_NODE_KINDS.includes(k)) issues.push(`${end} kind "${k}" is not a node kind`)
    if (!FLOW_NODE_ARRANGEMENTS.includes(s.arrangement)) issues.push(`${end} arrangement "${s.arrangement}" is not an arrangement`)
  }
  return issues
}

/**
 * The table is a function from pairs to names: every row well formed, every
 * name once, no pair in two rows. Run at load — a bad edit fails every test.
 * @param {ReadonlyArray<{name: string} & PairPattern>} table
 */
export function assertNameTable(table) {
  const seen = new Set()
  table.forEach((row, i) => {
    const issues = pairPatternIssues(row)
    if (issues.length > 0) throw new Error(`task name row ${i} (${row.name}): ${issues.join('; ')}`)
    if (seen.has(row.name)) throw new Error(`task name "${row.name}" has two rows`)
    seen.add(row.name)
    table.forEach((other, j) => {
      if (j > i && patternsOverlap(row, other)) throw new Error(`task names "${row.name}" and "${other.name}" both claim a node pair — one pair, one name`)
    })
  })
}
assertNameTable(TRANSFER_NAME_TABLE)

// ── Forward: the pair → the name ────────────────────────────────────────────

/** How a transfer's name came out — derived, never stored. */
export const TASK_NAME_STATE = Object.freeze({
  /** both nodes declared, and the pair is in the table */
  NAMED:       'named',
  /** both nodes declared, and no row names the pair — said as the combination */
  UNNAMED:     'unnamed',
  /** a node, or its kind or arrangement, is not declared — `missing` says which */
  UNDERIVABLE: 'underivable',
})

/**
 * The name a declared pair has, or null (an unnamed combination).
 * @param {NodePair} pair
 * @returns {string|null}
 */
export function nameOfPair(pair) {
  return TRANSFER_NAME_TABLE.find(row => pairMatches(row, pair))?.name ?? null
}

/**
 * A transfer's task name, from the objects at its two ends (each may be
 * `null` — not on the scene). The only place a name is derived (原則 #1).
 *
 * @param {{flowNode?: object|null}|null} fromObj
 * @param {{flowNode?: object|null}|null} toObj
 * @returns {Readonly<{state: 'named', name: string, pair: NodePair}
 *   | {state: 'unnamed', name: null, pair: NodePair}
 *   | {state: 'underivable', name: null, missing: ReadonlyArray<string>}>}
 *   `missing` names what is not declared: `from` / `to` (not on the scene, or
 *   not declared a node), or `from.kind`, `to.arrangement` …
 */
export function taskNameOf(fromObj, toObj) {
  /** @type {string[]} */
  const missing = []
  const read = (end, obj) => {
    const n = obj ? flowNodeOf(obj) : null
    if (!n) { missing.push(end); return null }
    if (n.kind == null) missing.push(`${end}.kind`)
    if (n.arrangement == null) missing.push(`${end}.arrangement`)
    return n
  }
  const from = read('from', fromObj)
  const to = read('to', toObj)
  if (missing.length > 0) return Object.freeze({ state: TASK_NAME_STATE.UNDERIVABLE, name: null, missing: Object.freeze(missing) })
  const pair = Object.freeze({
    from: Object.freeze({ kind: from.kind, arrangement: from.arrangement }),
    to:   Object.freeze({ kind: to.kind, arrangement: to.arrangement }),
  })
  const name = nameOfPair(pair)
  return name
    ? Object.freeze({ state: TASK_NAME_STATE.NAMED, name, pair })
    : Object.freeze({ state: TASK_NAME_STATE.UNNAMED, name: null, pair })
}

/**
 * Whether either node is declared moving (conveyor tracking — a modifier of
 * the name, ADR-181 D3/D5): true if one is, false if both are declared still,
 * null otherwise (undeclared is never read as still — 原則 #31).
 */
export function movingOf(fromObj, toObj) {
  const m = [fromObj, toObj].map(o => (o ? flowNodeOf(o)?.moving ?? null : null))
  if (m.includes(true)) return true
  return m.every(v => v === false) ? false : null
}

// ── Reverse: the name → the pairs ───────────────────────────────────────────

/**
 * The pattern of pairs a name stands for — a SET of pairs (suggestion-level:
 * it says what the name would need, it decides nothing about a scene). null
 * for a word the table does not have.
 * @param {string|null} name
 * @returns {PairPattern|null}
 */
export function pairPatternOfName(name) {
  const row = TRANSFER_NAME_TABLE.find(r => r.name === name)
  return row ? Object.freeze({ from: row.from, to: row.to }) : null
}

/**
 * The name of a pattern when it is exactly one row of the table, else null —
 * how a measured row's pattern is said on screen.
 * @param {PairPattern} p
 */
export function nameOfPattern(p) {
  const key = pairPatternKey(p)
  return TRANSFER_NAME_TABLE.find(r => pairPatternKey(r) === key)?.name ?? null
}

// ── What a name could still become (S4 Q2 (a)) ─────────────────────────────

/**
 * The names a transfer could still take, given what its nodes DO declare —
 * the suggestion beside a transfer whose name cannot be derived yet (ADR-181
 * S4 Q2 (a); owner 2026-12-13: "both directions, at suggestion-level
 * confidence"). A field that is not declared (or a node that is not declared
 * a node) rules nothing out; a declared field rules out every name whose
 * pattern does not allow it. Read off the name table only — no similarity,
 * no guess (the decide side of ADR-056/077) — and never written into a node
 * (原則 #31).
 *
 * @param {{flowNode?: object|null}|null} fromObj
 * @param {{flowNode?: object|null}|null} toObj
 * @returns {ReadonlyArray<Readonly<{name: string, pattern: PairPattern}>>} in table order;
 *   empty when no name fits what is declared
 */
export function namesStillPossible(fromObj, toObj) {
  const fits = (pattern, obj) => {
    const n = obj ? flowNodeOf(obj) : null
    if (!n) return true
    return (n.kind == null || pattern.kinds.includes(n.kind))
      && (n.arrangement == null || pattern.arrangement === n.arrangement)
  }
  return Object.freeze(TRANSFER_NAME_TABLE
    .filter(row => fits(row.from, fromObj) && fits(row.to, toObj))
    .map(row => Object.freeze({ name: row.name, pattern: Object.freeze({ from: row.from, to: row.to }) })))
}
