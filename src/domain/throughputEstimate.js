/**
 * throughputEstimate — how many cases an hour THIS layout should do, read off
 * the measured rows and nothing else (ADR-178 S1).
 *
 * ## What it answers
 *
 * One robot, the place it picks from, the place it puts to: the swing between
 * the two (seen from the robot's base) is looked up in a table of MEASURED
 * rows, each row carrying the conditions it was measured under (the node
 * pairs it stands for — ADR-181 D7, robot model, camera configuration, what
 * stood between, whether a node moved). Between two neighbouring rows the time per
 * case is interpolated linearly; outside the rows nothing is said (D4). The
 * answer is one of four closed values (D7):
 *
 *   estimated            — a time band per case and a cases/hour band, with its basis
 *   outsideMeasuredRange — matching rows exist, the swing is not between them
 *   noMatchingRow        — no row was measured under these conditions
 *   notDeclared          — the transfer's `from` or `to` end is missing (ADR-178 S2:
 *                          the ends are named `from` / `to`, never pick / place —
 *                          those name what happens AT an end, and the grasp side
 *                          already says pick)
 *
 * ## What it is not (D6)
 *
 * It is the FRONT's answer, a nominal value derived from measurements. It never
 * writes the `cycleTime` Fact (ADR-053 — the receiver of a MEASURED cycle time:
 * one word, one fact, 原則 #33), never rides the contract (ADR-060), poses no
 * arm and judges no reach (so it is not a second solver — ADR-144). The import
 * list of this file is pinned by its test so that stays true.
 *
 * Pure module (no THREE / no DOM): the `node --test` lane and the browser read
 * one definition. Placed in `src/` by weight (ADR-176): one angle and one
 * interpolation.
 *
 * @module domain/throughputEstimate
 */

import { ROBOT_MODEL_ID, isRobotModelId } from './robotModel.js'
import { isRobotTcpFrame } from './robotFrames.js'
import { isCameraFrame } from './visionCamera.js'
import { TRANSFER_TASK_NAME, pairPatternOfName, pairMatches, patternsOverlap, pairPatternKey, pairPatternIssues } from './transferTask.js'

// ── Vocabulary ──────────────────────────────────────────────────────────────

/**
 * The words a transfer's migration-time `task` may declare (ADR-178 S1/S2).
 * Rows are no longer keyed by them (ADR-181 D7 — rows hold node-pair
 * patterns); a `task` is read through its name's pattern only when the nodes
 * cannot name the transfer (ADR-181 D6, S3 Q3 (a)). S4 retires the field.
 */
export const THROUGHPUT_TASK = Object.freeze({
  PALLETIZE:   TRANSFER_TASK_NAME.PALLETIZE,
  DEPALLETIZE: TRANSFER_TASK_NAME.DEPALLETIZE,
})

/** How the robot sees what it picks (D5) — derived from the TF tree, never a flag. */
export const CAMERA_CONFIGURATION = Object.freeze({
  /** a camera rides this robot's hand (its frame chains up to this robot's tcp) */
  HAND:  'hand',
  /** no camera on this robot's hand, but a camera that rides no robot's hand exists */
  FIXED: 'fixed',
  /** no camera serves this robot */
  NONE:  'none',
})

/**
 * A row condition nobody knows. Declared, never defaulted (原則 #31): a row with
 * an unknown condition cannot be said to match, so it is never drawn (D1).
 */
export const CONDITION_UNKNOWN = 'unknown'

/** The four answers (D7). Closed: there is no fifth. */
export const ESTIMATE_KIND = Object.freeze({
  ESTIMATED:              'estimated',
  OUTSIDE_MEASURED_RANGE: 'outsideMeasuredRange',
  NO_MATCHING_ROW:        'noMatchingRow',
  NOT_DECLARED:           'notDeclared',
})

// ── The measured table (D1 — the one source) ────────────────────────────────

/**
 * A swing within this many degrees of a row's angle IS that row's angle
 * (ADR-178 S1, owner 2026-12-10 — Q2). Declared next to the table so where the
 * ends were widened is a fact of the table: a pallet placed "at 90°" comes out
 * of floating-point arithmetic at 89.9999°, and calling that "outside the
 * measured range" would be the screen arguing with the user's own placement.
 */
export const SWING_ANGLE_TOLERANCE_DEG = 0.5

/**
 * Measured rows. `swingDeg` may be any angle in [0, 180] (owner 2026-12-06 —
 * not only multiples of 90°). `secondsPerCase` is a band `[min, max]`; a single
 * measurement is a band of width 0. Add a row to widen the range or refine the
 * polyline — never extrapolate in code (D4).
 *
 * `nodePairs` (ADR-181 D7): the node pairs the row was measured on, as
 * patterns — written through the name table for the named ones, literal for
 * a pair that has no name. `moving`: whether a node moved when it was
 * measured (the owner's rows: a stopped conveyor).
 *
 * @typedef {Readonly<{
 *   nodePairs: ReadonlyArray<import('./transferTask.js').PairPattern>,
 *   robotModel: string, cameraConfiguration: string,
 *   steps: readonly string[], moving: boolean,
 *   swingDeg: number, secondsPerCase: Readonly<{min: number, max: number}>, provenance: string,
 * }>} MeasuredThroughputRow
 */

/** The owner's rows were measured palletizing and depalletizing (ADR-178 S1 — Q1). */
const PALLETIZE_OR_DEPALLETIZE = Object.freeze([
  pairPatternOfName(TRANSFER_TASK_NAME.PALLETIZE),
  pairPatternOfName(TRANSFER_TASK_NAME.DEPALLETIZE),
])

/** @type {ReadonlyArray<MeasuredThroughputRow>} */
export const MEASURED_THROUGHPUT_ROWS = Object.freeze([
  Object.freeze({
    nodePairs: PALLETIZE_OR_DEPALLETIZE,
    robotModel: ROBOT_MODEL_ID.UR20,
    cameraConfiguration: CAMERA_CONFIGURATION.HAND,
    steps: Object.freeze([]),
    moving: false,
    swingDeg: 90,
    secondsPerCase: Object.freeze({ min: 18, max: 18 }),
    provenance: 'owner\'s production pick-and-place job, 20 kg-class cobot with hand camera — about 200 cases/h at 90° (measured)',
  }),
  Object.freeze({
    nodePairs: PALLETIZE_OR_DEPALLETIZE,
    robotModel: ROBOT_MODEL_ID.UR20,
    cameraConfiguration: CAMERA_CONFIGURATION.HAND,
    steps: Object.freeze([]),
    moving: false,
    swingDeg: 180,
    secondsPerCase: Object.freeze({ min: 21.2, max: 22.5 }),
    provenance: 'owner\'s production pick-and-place job, 20 kg-class cobot with hand camera — 160–170 cases/h at 180° (measured)',
  }),
])

/** @type {Set<string>} */
const CAMERA_CONFIGURATIONS = new Set(Object.values(CAMERA_CONFIGURATION))

/**
 * Refuse a malformed table where it is written, not where a layout happens to
 * hit the bad row. Two rows with the same conditions at (nearly) the same
 * angle would make the polyline two-valued; an unknown vocabulary word would be
 * a condition that silently never matches.
 * @param {ReadonlyArray<MeasuredThroughputRow>} rows
 * @throws {Error}
 */
export function assertMeasuredRows(rows) {
  rows.forEach((row, i) => {
    const at = `measured throughput row ${i}`
    // ADR-181 D7: the node pairs the row stands for, as patterns
    if (!Array.isArray(row.nodePairs) || row.nodePairs.length === 0) throw new Error(`${at}: nodePairs must list at least one node pair`)
    row.nodePairs.forEach((p, k) => {
      const issues = pairPatternIssues(p)
      if (issues.length > 0) throw new Error(`${at}: node pair ${k}: ${issues.join('; ')}`)
    })
    if (typeof row.moving !== 'boolean') throw new Error(`${at}: moving must say whether a node moved when it was measured`)
    if (row.robotModel !== CONDITION_UNKNOWN && !isRobotModelId(row.robotModel)) {
      throw new Error(`${at}: robot model "${row.robotModel}" is not in the catalog`)
    }
    if (row.cameraConfiguration !== CONDITION_UNKNOWN && !CAMERA_CONFIGURATIONS.has(row.cameraConfiguration)) {
      throw new Error(`${at}: undeclared camera configuration "${row.cameraConfiguration}"`)
    }
    // ADR-181 S2: what stood between pick and put when the row was measured
    // ([] = it only moved). Its words are pinned to TRANSFER_STEPS by
    // transfer.test.js (this module cannot import transfer.js — it imports us).
    if (!Array.isArray(row.steps) || row.steps.some(k => typeof k !== 'string' || k.length === 0)) {
      throw new Error(`${at}: steps must be a list of step words ([] = nothing between)`)
    }
    if (!Number.isFinite(row.swingDeg) || row.swingDeg < 0 || row.swingDeg > 180) {
      throw new Error(`${at}: swingDeg must be in [0, 180] — got ${row.swingDeg}`)
    }
    const { min, max } = row.secondsPerCase ?? {}
    if (!(Number.isFinite(min) && Number.isFinite(max) && min > 0 && min <= max)) {
      throw new Error(`${at}: secondsPerCase must be 0 < min ≤ max — got ${JSON.stringify(row.secondsPerCase)}`)
    }
    if (typeof row.provenance !== 'string' || row.provenance.length === 0) throw new Error(`${at}: provenance is required`)
  })
  rows.forEach((a, i) => rows.forEach((b, j) => {
    if (j <= i || a.robotModel !== b.robotModel || a.cameraConfiguration !== b.cameraConfiguration) return
    if (!a.nodePairs.some(p => b.nodePairs.some(q => patternsOverlap(p, q)))) return
    if (a.moving !== b.moving) return
    if (stepsKey(a.steps) !== stepsKey(b.steps)) return
    if (Math.abs(a.swingDeg - b.swingDeg) <= 2 * SWING_ANGLE_TOLERANCE_DEG) {
      throw new Error(`measured throughput rows ${i} and ${j}: same conditions within ${2 * SWING_ANGLE_TOLERANCE_DEG}° of each other — the polyline would be two-valued`)
    }
  }))
}
assertMeasuredRows(MEASURED_THROUGHPUT_ROWS)

// ── Swing (D3) ──────────────────────────────────────────────────────────────

/** Rotate `v` by the INVERSE of unit quaternion `q` (world → base axes). */
function rotateByInverse(q, v) {
  // q* v q, expanded (q unit). Equivalent to rotating by (−x, −y, −z, w).
  const x = -q.x, y = -q.y, z = -q.z, w = q.w
  const tx = 2 * (y * v.z - z * v.y)
  const ty = 2 * (z * v.x - x * v.z)
  const tz = 2 * (x * v.y - y * v.x)
  return {
    x: v.x + w * tx + (y * tz - z * ty),
    y: v.y + w * ty + (z * tx - x * tz),
    z: v.z + w * tz + (x * ty - y * tx),
  }
}

/** A point this close to the base's Z axis has no azimuth (same length unit as the inputs). */
const AXIS_EPS = 1e-9

/**
 * The swing between two points, seen from the robot's base (D3) — signed, with
 * where it starts, so a picture of it (ADR-178 S3b, the 3D arc) reads the SAME
 * angle the estimate reads (one source — §1.1):
 *
 *   from = atan2(p_y, p_x) ,  sweep = wrap( atan2(q_y, q_x) − from ) ,  wrap: (−180°, 180°]
 *
 * in the base frame's XY plane — the short way round. Positions are WORLD
 * positions; the base pose maps them into the base frame.
 *
 * @param {{position: {x:number,y:number,z:number}, quaternion?: {x:number,y:number,z:number,w:number}|null}} basePose
 * @param {{x:number,y:number,z:number}} from  world position of the transfer's `from` end (where it picks)
 * @param {{x:number,y:number,z:number}} to    world position of the transfer's `to` end (where it puts)
 * @returns {null|Readonly<{
 *   fromAzimuthDeg: number, sweepDeg: number,
 *   fromRadius: number, toRadius: number,
 *   fromLocal: {x:number,y:number,z:number}, toLocal: {x:number,y:number,z:number},
 * }>} `sweepDeg` ∈ (−180, 180] (positive = counter-clockwise seen from the
 *   base's +Z); radii in the base's XY plane, in the inputs' length unit. null
 *   when either point stands on the base's own axis, where no azimuth exists
 */
export function swingOf(basePose, from, to) {
  const q = basePose.quaternion ?? { x: 0, y: 0, z: 0, w: 1 }
  const local = (p) => rotateByInverse(q, {
    x: p.x - basePose.position.x, y: p.y - basePose.position.y, z: p.z - basePose.position.z,
  })
  const a = local(from), b = local(to)
  const ra = Math.hypot(a.x, a.y), rb = Math.hypot(b.x, b.y)
  if (ra < AXIS_EPS || rb < AXIS_EPS) return null
  const start = Math.atan2(a.y, a.x)
  let d = Math.atan2(b.y, b.x) - start
  // wrap into (−π, π]
  while (d <= -Math.PI) d += 2 * Math.PI
  while (d > Math.PI) d -= 2 * Math.PI
  return Object.freeze({
    fromAzimuthDeg: start * 180 / Math.PI,
    sweepDeg: d * 180 / Math.PI,
    fromRadius: ra, toRadius: rb,
    fromLocal: Object.freeze(a), toLocal: Object.freeze(b),
  })
}

/**
 * The swing's size — what the estimate reads (D3):
 *
 *   θ = | wrap( atan2(q_y, q_x) − atan2(p_y, p_x) ) |
 *
 * @param {Parameters<typeof swingOf>[0]} basePose
 * @param {{x:number,y:number,z:number}} from
 * @param {{x:number,y:number,z:number}} to
 * @returns {number|null} degrees in [0, 180]; null when either point stands on
 *   the base's own axis, where no azimuth exists (every swing reaches it)
 */
export function swingAngleDeg(basePose, from, to) {
  const s = swingOf(basePose, from, to)
  return s === null ? null : Math.abs(s.sweepDeg)
}

/**
 * The line past which the azimuth stops standing in for J1's swing (ADR-178 D3,
 * the GSN's falsification line — owner 2026-12-11: past it the estimate says so).
 */
export const AZIMUTH_J1_TOLERANCE_DEG = 5

/**
 * How far the azimuth swing misses the arm's J1 swing (ADR-178 D3, S3b's test):
 * with the flange pointing straight down the wrist centre stands over the point,
 * and J1 sits off its azimuth by asin(d4 / r), so
 *
 *   e = | asin(d4 / r_from) − asin(d4 / r_to) |
 *
 * Pinned against the UR20 IK on a grid (≤ 0.05° — throughputEstimate.test.js).
 * The estimate keeps reading the azimuth; this only measures what that costs.
 *
 * @param {number} d4  the arm's shoulder offset (DH d4), in the radii's unit
 * @param {number} fromRadius  the `from` end's distance from the base's axis
 * @param {number} toRadius    the `to` end's distance from the base's axis
 * @returns {{deg: number, beyondTolerance: boolean}|{deg: null, insideOffset: true}|null}
 *   null when the inputs are not lengths; `insideOffset` when an end is within
 *   d4 of the axis (no straight-down wrist reaches it, so there is no J1 to
 *   compare with — said, not silently skipped)
 */
export function azimuthJ1Error(d4, fromRadius, toRadius) {
  if (![d4, fromRadius, toRadius].every(v => Number.isFinite(v) && v > 0)) return null
  if (fromRadius <= d4 || toRadius <= d4) return Object.freeze({ deg: null, insideOffset: true })
  const e = Math.abs(Math.asin(d4 / fromRadius) - Math.asin(d4 / toRadius)) * 180 / Math.PI
  return Object.freeze({ deg: e, beyondTolerance: e > AZIMUTH_J1_TOLERANCE_DEG })
}

// ── Camera configuration (D5) ───────────────────────────────────────────────

/**
 * The robot tcp a frame rides on, walking `parentId` up — or null when the
 * chain reaches the world without meeting one. Guarded against a cyclic tree
 * (a malformed scene must not hang the estimate).
 */
function tcpUpChain(frame, byId) {
  const seen = new Set()
  let node = frame
  while (node && !seen.has(node.id)) {
    if (node !== frame && isRobotTcpFrame(node)) return node
    seen.add(node.id)
    node = node.parentId == null ? null : byId.get(node.parentId) ?? null
  }
  return null
}

/**
 * How `robot` sees what it picks, derived from the parenting alone (D5;
 * owner 2026-12-10 — Q3: per robot, independent of which camera the grasp
 * search has picked):
 *
 *   hand  — some camera's parent chain reaches THIS robot's tcp
 *   fixed — none does, and some camera rides no robot's tcp at all
 *   none  — otherwise (no camera, or only cameras on other robots' hands —
 *           another arm's wrist camera is not fixed for this one)
 *
 * @param {{tcpFrame: {id: string}|null}} robot  a `resolveRobots` aggregate
 * @param {Iterable<{id: string, parentId?: string|null, camera?: unknown}>} objects  the scene
 * @returns {'hand'|'fixed'|'none'}
 */
export function cameraConfigurationFor(robot, objects) {
  const all = [...(objects ?? [])]
  const byId = new Map(all.map(o => [o.id, o]))
  let fixed = false
  for (const camera of all.filter(isCameraFrame)) {
    const tcp = tcpUpChain(camera, byId)
    if (tcp && robot.tcpFrame && tcp.id === robot.tcpFrame.id) return CAMERA_CONFIGURATION.HAND
    if (!tcp) fixed = true
  }
  return fixed ? CAMERA_CONFIGURATION.FIXED : CAMERA_CONFIGURATION.NONE
}

// ── The estimate (D4 / D7) ──────────────────────────────────────────────────

/**
 * Does `row` hold under these conditions? An unknown or absent condition never
 * matches — on either side (D1).
 *
 * The nodes (ADR-181 D7): a declared pair is looked up in the row's patterns.
 * Only when the nodes cannot name the transfer is the migration-time `task`
 * read, through its name's pattern (ADR-181 D6, S3 Q3 (a)). A declared pair
 * wins over a `task` that says otherwise (S3 Q2 (a) — the disagreement is said
 * beside the estimate, by the transfer).
 */
export function rowMatchesNodes(row, { nodePair = null, task = null }) {
  if (nodePair) return row.nodePairs.some(p => pairMatches(p, nodePair))
  const p = task == null ? null : pairPatternOfName(task)
  return p != null && row.nodePairs.some(q => pairPatternKey(q) === pairPatternKey(p))
}

function rowMatches(row, { nodePair = null, task = null, robotModel, cameraConfiguration, steps = null, moving = null }) {
  const known = v => v != null && v !== CONDITION_UNKNOWN
  return rowMatchesNodes(row, { nodePair, task })
    // ADR-181 S3 Q4 (a): a DECLARED moving must be the row's; undeclared does
    // not constrain until S4 (the bundled documents declare their nodes then).
    && (moving == null || row.moving === moving)
    && known(robotModel) && row.robotModel === robotModel
    && known(cameraConfiguration) && row.cameraConfiguration === cameraConfiguration
    // ADR-181 S2 (owner 2026-12-12, Q2 (a)): declared steps must be the row's,
    // in order. UNDECLARED steps do not constrain yet (S3 Q4 (a), with
    // `moving`): S4 turns that on, once the bundled documents declare them.
    && (steps == null || stepsKey(row.steps) === stepsKey(steps))
}

/**
 * One sequence of steps as one comparable value (order is the meaning).
 * @param {ReadonlyArray<string>} steps
 */
export function stepsKey(steps) {
  return steps.join(' → ')
}

const lerp = (a, b, t) => a + (b - a) * t

/**
 * The estimate from declared facts (D7). Checks run in the order the answers
 * are listed below, so the reason given is the first missing thing:
 * a missing declaration before a missing row, a missing row before the range.
 *
 * @param {{
 *   basePose: {position: {x:number,y:number,z:number}, quaternion?: {x:number,y:number,z:number,w:number}|null},
 *   from: {x:number,y:number,z:number}|null,
 *   to: {x:number,y:number,z:number}|null,
 *   nodePair?: import('./transferTask.js').NodePair|null,
 *   task?: string|null,
 *   robotModel: string|null,
 *   cameraConfiguration: string|null,
 *   steps?: ReadonlyArray<string>|null,
 *   moving?: boolean|null,
 * }} facts  `nodePair`: the two nodes' declared (kind, arrangement), when both
 *   are declared (ADR-181 D7); `task`: read only without one (D6)
 * @param {ReadonlyArray<MeasuredThroughputRow>} [rows]  the table (tests pass their own; the app never does)
 */
export function estimateThroughput(facts, rows = MEASURED_THROUGHPUT_ROWS) {
  const missing = [facts.from ? null : 'from', facts.to ? null : 'to'].filter(Boolean)
  if (missing.length > 0) return Object.freeze({ kind: ESTIMATE_KIND.NOT_DECLARED, missing })

  const conditions = Object.freeze({
    nodePair: facts.nodePair ?? null,
    task: facts.task ?? null,
    robotModel: facts.robotModel ?? null,
    cameraConfiguration: facts.cameraConfiguration ?? null,
    steps: Array.isArray(facts.steps) ? Object.freeze([...facts.steps]) : null,
    moving: typeof facts.moving === 'boolean' ? facts.moving : null,
  })
  const matching = rows.filter(r => rowMatches(r, conditions)).sort((a, b) => a.swingDeg - b.swingDeg)
  if (matching.length === 0) return Object.freeze({ kind: ESTIMATE_KIND.NO_MATCHING_ROW, conditions })

  const swingDeg = swingAngleDeg(facts.basePose, facts.from, facts.to)
  const measuredRangeDeg = Object.freeze({ min: matching[0].swingDeg, max: matching[matching.length - 1].swingDeg })
  const outside = () => Object.freeze({ kind: ESTIMATE_KIND.OUTSIDE_MEASURED_RANGE, swingDeg, measuredRangeDeg })
  if (swingDeg === null) return outside()

  const estimated = (secondsPerCase, used) => Object.freeze({
    kind: ESTIMATE_KIND.ESTIMATED,
    swingDeg,
    secondsPerCase: Object.freeze({ ...secondsPerCase }),
    // time adds, cases/hour does not: derive the rate from the time band
    casesPerHour: Object.freeze({ min: 3600 / secondsPerCase.max, max: 3600 / secondsPerCase.min }),
    basis: Object.freeze({
      source: 'measuredRows',   // a nominal value derived from measurements — not a measurement
      rowCount: used.length,
      rowSwingDeg: Object.freeze(used.map(r => r.swingDeg)),
      provenance: Object.freeze([...new Set(used.map(r => r.provenance))]),
    }),
  })

  const exact = matching.find(r => Math.abs(r.swingDeg - swingDeg) <= SWING_ANGLE_TOLERANCE_DEG)
  if (exact) return estimated(exact.secondsPerCase, [exact])
  if (swingDeg < measuredRangeDeg.min || swingDeg > measuredRangeDeg.max) return outside()

  const i = matching.findIndex((r, k) => k + 1 < matching.length && r.swingDeg < swingDeg && swingDeg < matching[k + 1].swingDeg)
  const lo = matching[i], hi = matching[i + 1]
  const t = (swingDeg - lo.swingDeg) / (hi.swingDeg - lo.swingDeg)
  return estimated({
    min: lerp(lo.secondsPerCase.min, hi.secondsPerCase.min, t),
    max: lerp(lo.secondsPerCase.max, hi.secondsPerCase.max, t),
  }, [lo, hi])
}
