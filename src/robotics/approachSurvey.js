/**
 * approachSurvey — from which directions can the arm get to this part, and from
 * which of them without touching anything (ADR-197 S2). Pure, deterministic.
 *
 * The directions around the part are the points of a sphere. `DIRECTIONS` points
 * are spread evenly over it (a Fibonacci lattice — no random numbers) and the hand
 * is turned to `ROLLS` angles about each. A direction is REACHED when the closed
 * form gives at least one joint solution inside the limits. The share of the
 * sphere that is reached is the reachability index of a capability map (Zacharias,
 * Borst, Hirzinger) asked of this one part, counting directions and not rolls;
 * "reaches" means the share is not 0. ADR-197 compares the two.
 *
 * The tool point goes to where the ray from the part's centre along the direction
 * leaves the part's box — a point ON the part, never inside it.
 *
 * With a `preGraspDistance` the motion is asked too, in the usual pair: MOVJ (all
 * joints in proportion) from the rest pose to that far before the part, then MOVL
 * (the tool point on a straight line) to it. Nothing is planned around: a MOVJ that
 * touches something is a direction that does not work.
 *
 * A miss is not a proof: a window narrower than the spacing (about 11° around each
 * point) can fall between the points, and steps can jump over a thing thinner than
 * they are long. The numbers asked ride on the answer.
 *
 * @module robotics/approachSurvey
 */

import { inverseKinematics, withinJointLimits, wrapAngle } from './urKinematics.js'
import { flangeTarget } from './graspPoseGauge.js'
import { posedParts, touches } from './armBody.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { mmToM } from '../domain/worldUnits.js'

export const DIRECTIONS = 100
export const ROLLS = 8
/** MOVL is asked every this many mm. */
const LINE_STEP_MM = 20
/** Between two MOVL steps no joint may turn more than this, or the arm changed its shape. */
const LINE_MAX_TURN = 0.6
/** MOVJ is asked every time some joint has turned this much (rad, 3°). */
const JOINT_STEP = Math.PI / 60

/** How far an attempt got, in order. */
export const PHASE = Object.freeze({ AT_PART: 'atPart', LINE: 'approachLine', JOINT_MOVE: 'jointMove' })
const ORDER = Object.freeze([PHASE.AT_PART, PHASE.LINE, PHASE.JOINT_MOVE])

const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })

/** @param {number} n @returns {Array<{x:number,y:number,z:number}>} from straight up to straight down */
export function sphereDirections(n) {
  const golden = Math.PI * (3 - Math.sqrt(5))
  return Array.from({ length: n }, (_, i) => {
    const z = 1 - 2 * (i + 0.5) / n
    const r = Math.sqrt(1 - z * z)
    return { x: r * Math.cos(i * golden), y: r * Math.sin(i * golden), z }
  })
}

/**
 * @typedef {object} SurveyInput
 * @property {{dh: object, jointLimits: object[]|null, body: object}} arm
 * @property {{position: object, rotation: object}} base   world, mm
 * @property {number} toolLength                            m, straight along the flange +Z
 * @property {object[]} tool                                `armBody.toolBody(...)`
 * @property {{center: object, rotation: object, size: object, box: object}} target  mm
 * @property {Array<{ref: string, box: object}>|null} obstacles  null = ask the reach only
 * @property {number} clearance                             mm
 * @property {number|null} preGraspDistance                 mm; null = the pose at the part only
 */

/**
 * @param {SurveyInput} o
 * @returns {{directions: number, rolls: number, reached: number, ok: number,
 *   example: {from: object, joints: number[]}|null,
 *   stopped: Array<{phase: string, by: string|null, part: string|null, directions: number}>}}
 *   `reached` = directions with a pose at the part; `ok` = those where everything asked
 *   holds; `stopped` = why the others failed, each direction counted once at the
 *   attempt that got furthest (`by: null` = no joint solution along the line)
 */
export function surveyApproaches(o) {
  let reached = 0
  let ok = 0
  let example = null
  const stopped = new Map()
  for (const from of sphereDirections(DIRECTIONS)) {
    const r = tryDirection(o, from)
    if (r === null) continue
    reached++
    if (r.joints) {
      ok++
      example ??= { from, joints: r.joints }
    } else {
      const key = JSON.stringify([r.phase, r.by, r.part])
      const row = stopped.get(key) ?? { phase: r.phase, by: r.by, part: r.part, directions: 0 }
      row.directions++
      stopped.set(key, row)
    }
  }
  return { directions: DIRECTIONS, rolls: ROLLS, reached, ok, example,
    stopped: [...stopped.values()].sort((a, b) => b.directions - a.directions) }
}

/** null = no pose reaches it; `{joints}` = everything asked holds; else the furthest failure. */
function tryDirection(o, from) {
  const point = exitPoint(o.target, from)
  let furthest = null
  for (let k = 0; k < ROLLS; k++) {
    const roll = k * 2 * Math.PI / ROLLS
    for (const q of solutionsAt(o, point, from, roll, 0)) {
      const stop = attempt(o, point, from, roll, q)
      if (stop === null) return { joints: q }
      if (furthest === null || ORDER.indexOf(stop.phase) > ORDER.indexOf(furthest.phase)) furthest = stop
    }
  }
  return furthest
}

/** One joint solution at the part, followed as far as asked. null = it holds. */
function attempt(o, point, from, roll, q) {
  const atPart = firstHit(o, q, false)
  if (atPart) return { phase: PHASE.AT_PART, ...atPart }
  if (o.preGraspDistance === null) return null

  let at = q
  const steps = Math.max(1, Math.ceil(o.preGraspDistance / LINE_STEP_MM))
  for (let i = 1; i <= steps; i++) {
    const next = continueFrom(at, solutionsAt(o, point, from, roll, o.preGraspDistance * i / steps), o.arm.jointLimits)
    if (!next) return { phase: PHASE.LINE, by: null, part: null }
    at = next
    const hit = firstHit(o, at, false)
    if (hit) return { phase: PHASE.LINE, ...hit }
  }
  if (o.obstacles === null) return null

  // The same pose is reached a full turn away; MOVJ takes the shorter one the limits allow.
  const rest = o.arm.body.rest
  const near = at.map((x, i) => rest[i] + wrapAngle(x - rest[i]))
  const end = withinJointLimits(near, o.arm.jointLimits) ? near : at
  const n = Math.max(1, Math.ceil(Math.max(...end.map((x, i) => Math.abs(x - rest[i]))) / JOINT_STEP))
  for (let i = 0; i <= n; i++) {
    // On the way the tool must not touch the part either.
    const hit = firstHit(o, end.map((x, j) => rest[j] + (x - rest[j]) * i / n), true)
    if (hit) return { phase: PHASE.JOINT_MOVE, ...hit }
  }
  return null
}

/** Joint solutions with the tool point `back` mm before the part. */
function solutionsAt(o, point, from, roll, back) {
  const inBase = conj(o.base.rotation)
  const p = rotateVec3({
    x: point.x + from.x * back - o.base.position.x,
    y: point.y + from.y * back - o.base.position.y,
    z: point.z + from.z * back - o.base.position.z,
  }, inBase)
  const a = rotateVec3({ x: -from.x, y: -from.y, z: -from.z }, inBase)
  const flange = flangeTarget({ position: [mmToM(p.x), mmToM(p.y), mmToM(p.z)], approach: [a.x, a.y, a.z], roll }, o.toolLength)
  return flange === null ? [] : inverseKinematics(o.arm.dh, flange).filter(q => withinJointLimits(q, o.arm.jointLimits))
}

/** The solution that carries on from `q` without the arm changing its shape, or null. */
function continueFrom(q, solutions, limits) {
  let best = null
  let bestTurn = Infinity
  for (const s of solutions) {
    const next = s.map((x, i) => q[i] + wrapAngle(x - q[i]))
    const turn = Math.max(...next.map((x, i) => Math.abs(x - q[i])))
    if (turn < bestTurn && withinJointLimits(next, limits)) { best = next; bestTurn = turn }
  }
  return bestTurn <= LINE_MAX_TURN ? best : null
}

/** The first thing the arm touches at `q`, or null. The arm's links may never touch the part itself. */
function firstHit(o, q, toolAvoidsPart) {
  if (o.obstacles === null) return null
  const parts = posedParts(o.arm.body, o.tool, o.base, q)
  const all = [...parts.arm, ...parts.tool]
  for (const obs of o.obstacles) {
    for (const p of all) if (touches(p, obs.box, o.clearance)) return { by: obs.ref, part: p.part }
  }
  for (const p of toolAvoidsPart ? all : parts.arm) if (touches(p, o.target.box)) return { by: o.target.ref, part: p.part }
  return null
}

/** Where the ray from the part's centre leaves its box. */
function exitPoint({ center, rotation, size }, from) {
  const l = rotateVec3(from, conj(rotation))
  const t = Math.min(...['x', 'y', 'z'].map(a => (Math.abs(l[a]) < 1e-9 ? Infinity : size[a] / 2 / Math.abs(l[a]))))
  return { x: center.x + from.x * t, y: center.y + from.y * t, z: center.z + from.z * t }
}
