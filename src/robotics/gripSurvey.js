/**
 * gripSurvey — every way a hand can hold a box, and which of them the arm can carry out
 * (ADR-214). Pure, deterministic.
 *
 * A way to hold is fixed in the PART's frame, so the same one can be asked where the part
 * is picked and where it is put down: that is what "without letting go" means.
 *
 * A jaw closes across one pair of parallel faces. Its fingers stay flat on them however far
 * the hand leans about the closing direction, so the leans are the whole turn about it, every
 * `LEAN_STEP_DEG`; leaning the other way would leave the fingers on an edge and is not a way
 * to hold. A cup sits square on a face, turned to `CUP_TURNS` angles (the turn matters once
 * something is mounted beside the cup).
 *
 * `surveyGrips` asks one place. At each way: is there a joint solution with the fingertips
 * where they hold, does the arm, the open hand or the held part touch anything there, and the
 * same on the straight line the hand leaves (or comes) along. Only the fingers, or the cup,
 * may touch the part.
 *
 * As in `approachSurvey`, a miss is not a proof: a window narrower than a step can fall
 * between two leans.
 *
 * Units: mm; the flange goes to the closed form in metres.
 *
 * @module robotics/gripSurvey
 */

import { inverseKinematics, withinJointLimits } from './urKinematics.js'
import { continueFrom, firstHit, LINE_STEP_MM, PHASE } from './approachSurvey.js'
import { posedParts, touches, axesOf } from './armBody.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { mmToM } from '../domain/worldUnits.js'
import { strokeTakes } from '../domain/robotHand.js'
import { GRIPPER_KIND } from '../context/GraspDeclarationCatalog.js'

export const LEAN_STEP_DEG = 15
export const CUP_TURNS = 8
/** What a part stands on or against it touches; that counts as in the way only from this deep, mm. */
export const RESTS_WITHIN = 1
/** What the held part is called where an arm's link would be named. */
export const HELD_PART = 'held part'

const AXES = Object.freeze(['x', 'y', 'z'])
/** @type {readonly string[]} */
const ORDER = Object.freeze([PHASE.AT_PART, PHASE.LINE])
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const unit = (axis, sign = 1) => ({ x: 0, y: 0, z: 0, [axis]: sign })
const mix = (a, s, b, t) => ({ x: a.x * s + b.x * t, y: a.y * s + b.y * t, z: a.z * s + b.z * t })
const times = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s })
const crossOf = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })

/**
 * @typedef {{x:number,y:number,z:number}} Vec3
 * @typedef {{approach: Vec3, closing: Vec3, tip: Vec3, lean: number}} Grip
 *   In the part's frame: the way the hand points, the way the jaw closes (the flange's X),
 *   where the fingertips or the cup face stand (mm from the part's centre), and how far the
 *   hand leans from the nearest face, degrees.
 */

/**
 * Every way this hand can hold a box, the least leaning first.
 * @param {object} hand       a resolved hand
 * @param {Vec3} size         mm
 * @param {number} gripDepth  how deep the fingers hold, mm; a cup has none
 * @returns {Grip[]}
 */
export function waysToHold(hand, size, gripDepth) {
  return (hand.kind === GRIPPER_KIND.SUCTION ? cupWays(hand, size) : jawWays(hand, size, gripDepth)).sort((a, b) => a.lean - b.lean)
}

function jawWays(hand, size, gripDepth) {
  if (hand.fingers.length < gripDepth) return []
  return AXES.filter(across => strokeTakes(hand, size[across])).flatMap(across => {
    const [u, v] = AXES.filter(a => a !== across)
    const ways = []
    for (let deg = 0; deg < 360; deg += LEAN_STEP_DEG) {
      const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180)
      const approach = mix(unit(u), c, unit(v), s)
      const out = Math.min(Math.abs(c) < 1e-9 ? Infinity : size[u] / 2 / Math.abs(c), Math.abs(s) < 1e-9 ? Infinity : size[v] / 2 / Math.abs(s))
      if (2 * out < gripDepth) continue   // the part ends before the fingers are that deep
      const off = deg % 90
      for (const sign of [1, -1]) ways.push({ approach, closing: unit(across, sign), tip: times(approach, gripDepth - out), lean: Math.min(off, 90 - off) })
    }
    return ways
  })
}

function cupWays(hand, size) {
  return AXES.flatMap(axis => {
    const [u, v] = AXES.filter(a => a !== axis)
    if (Math.min(size[u], size[v]) < hand.cupDiameter) return []
    return [1, -1].flatMap(sign => Array.from({ length: CUP_TURNS }, (_, k) => {
      const turn = k * 2 * Math.PI / CUP_TURNS
      return { approach: unit(axis, -sign), closing: mix(unit(u), Math.cos(turn), unit(v), Math.sin(turn)), tip: unit(axis, sign * size[axis] / 2), lean: 0 }
    }))
  })
}

/**
 * The joint solutions that put a flange somewhere, inside the limits.
 * @param {{dh: object, jointLimits: object[]|null}} arm
 * @param {{position: Vec3, rotation: object}} base  world, mm
 * @param {{origin: Vec3, x: Vec3, z: Vec3}} flange  world: where it stands, its X and the way it points
 * @returns {number[][]}
 */
export function solutionsForFlange(arm, base, { origin, x, z }) {
  const inBase = conj(base.rotation)
  const p = rotateVec3(mix(origin, 1, base.position, -1), inBase)
  const bx = rotateVec3(x, inBase), bz = rotateVec3(z, inBase), by = crossOf(bz, bx)
  return inverseKinematics(arm.dh, [
    bx.x, by.x, bz.x, mmToM(p.x),
    bx.y, by.y, bz.y, mmToM(p.y),
    bx.z, by.z, bz.z, mmToM(p.z),
    0, 0, 0, 1,
  ]).filter(q => withinJointLimits(q, arm.jointLimits))
}

/**
 * @typedef {object} HoldInput
 * @property {{dh: object, jointLimits: object[]|null, body: object}} arm
 * @property {{position: Vec3, rotation: object}} base  world, mm
 * @property {object[]} tool        `armBody.toolBody(...)`, the jaw open
 * @property {number} handLength    flange to fingertips or cup face, mm
 * @property {{ref: string, center: Vec3, rotation: object, size: Vec3}} part  where it stands
 * @property {Array<{ref: string, box: object, clearance?: number}>} obstacles  without the part
 * @property {number} clearance     mm, for the arm, the hand and the held part
 * @property {number|null} straight how far the hand goes straight away from there, mm; null = not asked
 */

/**
 * One place, asked one way to hold at a time: every arm pose that holds the part there, followed
 * along the straight line as far as it goes.
 * @param {HoldInput} o
 * @returns {(grip: Grip) => Generator<import('../types/one-of').OneOf<{line: number[][]}|{phase: string, by: string|null, part: string|null, stoppedAt: number[]}>>}
 *   `line` — it all holds: the poses from the hold outwards, the hold first
 */
export function holdsAt(o) {
  const { center, rotation, size } = o.part
  const axes = axesOf(rotation)
  const half = [size.x / 2, size.y / 2, size.z / 2]
  const partAt = (/** @type {Vec3} */ c) => ({ part: HELD_PART, round: false, center: [c.x, c.y, c.z], axes, half })
  const target = { ref: o.part.ref, box: partAt(center) }
  // What the part already stands in is how the layout is drawn, not something this way to hold ran into.
  // What it stands on, or nearer to than the clearance, it cannot keep the clearance to from the start: that it must not run into.
  const awayFrom = (/** @type {{box: object, clearance?: number}} */ b) => b.clearance ?? o.clearance
  const apart = o.obstacles.filter(b => !touches(partAt(center), b.box, -RESTS_WITHIN))
    .map(b => ({ ...b, away: touches(partAt(center), b.box, awayFrom(b)) ? -RESTS_WITHIN : awayFrom(b) }))
  const steps = o.straight === null ? 0 : Math.max(1, Math.ceil(o.straight / LINE_STEP_MM))
  const asked = { obstacles: o.obstacles, target, clearance: o.clearance }
  const carried = new Map()
  /** What the part runs into on its way out along `approach`, or null. It is the same for every arm pose. */
  const runsInto = (/** @type {Vec3} */ approach) => {
    const key = AXES.map(a => approach[a].toFixed(6)).join()
    if (!carried.has(key)) {
      let by = null
      for (let i = 1; i <= steps && by === null; i++) {
        const held = partAt(mix(center, 1, approach, -o.straight * i / steps))
        by = apart.find(b => touches(held, b.box, b.away))?.ref ?? null
      }
      carried.set(key, by)
    }
    return carried.get(key)
  }
  return function* (grip) {
    const z = rotateVec3(grip.approach, rotation)
    const x = rotateVec3(grip.closing, rotation)
    const tip = mix(center, 1, rotateVec3(grip.tip, rotation), 1)
    const solutions = (/** @type {number} */ back) => solutionsForFlange(o.arm, o.base, { origin: mix(tip, 1, z, -o.handLength - back), x, z })
    for (const start of solutions(0)) yield follow(start, solutions, z)
  }

  function follow(/** @type {number[]} */ start, /** @type {(back: number) => number[][]} */ solutions, /** @type {Vec3} */ approach) {
    let hit = hitAt(start)
    if (hit) return { phase: PHASE.AT_PART, ...hit, stoppedAt: start }
    const line = [start]
    for (let k = 1; k <= steps; k++) {
      const next = continueFrom(line.at(-1), solutions(o.straight * k / steps), o.arm.jointLimits)
      if (!next) return { phase: PHASE.LINE, by: null, part: null, stoppedAt: line.at(-1) }
      line.push(next)
      if ((hit = hitAt(next))) return { phase: PHASE.LINE, ...hit, stoppedAt: next }
    }
    const by = runsInto(approach)
    return by === null ? { line } : { phase: PHASE.LINE, by, part: HELD_PART, stoppedAt: start }
  }
  function hitAt(/** @type {number[]} */ q) {
    const posed = posedParts(o.arm.body, o.tool, o.base, q)
    const { arm, tool } = posed.turning(0)
    const holds = (/** @type {{part: string}} */ p) => p.part === 'tool finger' || p.part === 'tool cup'
    return firstHit(asked, [...posed.fixed, ...arm, ...tool.filter(p => !holds(p))], tool.filter(holds))
  }
}

/**
 * @param {HoldInput & {grips: Grip[]}} o
 * @returns {{reached: number, ok: number, okAt: number[], example: {joints: number[], lean: number}|null,
 *   stopped: Array<{phase: string, by: string|null, part: string|null, directions: number, joints: number[]}>}}
 *   `okAt` = which of `grips`; `stopped` as in `surveyApproaches`, counted in ways to hold
 */
export function surveyGrips(o) {
  const attempts = holdsAt(o)
  const result = { reached: 0, ok: 0, okAt: [], example: null, stopped: [] }
  const stopped = new Map()
  for (const [i, grip] of o.grips.entries()) {
    let furthest = null
    for (const r of attempts(grip)) {
      if (furthest === null || r.line || ORDER.indexOf(r.phase) > ORDER.indexOf(furthest.phase)) furthest = r
      if (r.line) break
    }
    if (furthest === null) continue
    result.reached++
    if (furthest.line) {
      result.ok++
      result.okAt.push(i)
      result.example ??= { joints: furthest.line[0], lean: grip.lean }
      continue
    }
    const key = JSON.stringify([furthest.phase, furthest.by, furthest.part])
    const row = stopped.get(key) ?? { phase: furthest.phase, by: furthest.by, part: furthest.part, directions: 0, joints: furthest.stoppedAt }
    row.directions++
    stopped.set(key, row)
  }
  result.stopped = [...stopped.values()].sort((a, b) => b.directions - a.directions)
  return result
}

/**
 * What stands where the part would be put down, by ref.
 * @param {{center: Vec3, rotation: object, size: Vec3}} part
 * @param {Array<{ref: string, box: object}>} obstacles
 * @returns {string[]}
 */
export function standsInTheWay({ center, rotation, size }, obstacles) {
  const box = { part: HELD_PART, round: false, center: [center.x, center.y, center.z], axes: axesOf(rotation), half: [size.x / 2, size.y / 2, size.z / 2] }
  return [...new Set(obstacles.filter(b => touches(box, b.box, -RESTS_WITHIN)).map(b => b.ref))]
}
