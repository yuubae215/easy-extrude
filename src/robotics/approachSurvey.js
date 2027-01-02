/**
 * approachSurvey — from which directions can the arm get to this part, and from
 * which of them without touching anything (ADR-197 S2). Pure, deterministic.
 *
 * The directions around the part are the points of a sphere. `DIRECTIONS` points
 * are spread evenly over it (a Fibonacci lattice — no random numbers) and the hand
 * is turned to `ROLLS` angles about each — once is enough where turning it changes
 * nothing (a round tool, or the reach alone). A direction is REACHED when the closed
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

import { inverseKinematics, isWristSingular, withinJointLimits, wrapAngle } from './urKinematics.js'
import { continueFrom, NO_MOVE, stopBetween, whyNoPose } from './cannotMove.js'
import { flangeTarget } from './graspPoseGauge.js'
import { posedParts, selfHit, ballOf, touches, looksTheSameTurned } from './armBody.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { mmToM, mToMM } from '../domain/worldUnits.js'

export const DIRECTIONS = 100
export const ROLLS = 8
/** MOVL is asked every this many mm. */
export const LINE_STEP_MM = 20
/** MOVJ is asked every time some joint has turned this much (rad, 3°). */
export const JOINT_STEP = Math.PI / 60

/** How far an attempt got, in order. */
export const PHASE = Object.freeze({ AT_PART: 'atPart', LINE: 'approachLine', JOINT_MOVE: 'jointMove' })
/** @type {readonly string[]} */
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
 * @property {Array<{ref: string, box: object, clearance?: number}>|null} obstacles  null = ask the
 *   reach only; `clearance` = this thing's own, instead of the one below
 * @property {number[]|null} [only]  ask these directions alone (as in `okAt`): adding a
 *   thing can only take directions away, so the ones that failed need no second try
 * @property {number} clearance                             mm
 * @property {number|null} preGraspDistance                 mm; null = the pose at the part only
 */

/**
 * @param {SurveyInput} o
 * @returns {{directions: number, rolls: number, reached: number, ok: number, okAt: number[],
 *   example: {from: object, joints: number[]}|null,
 *   stopped: Array<{phase: string, by: string|null, part: string|null, directions: number, joints: number[], stuck?: Stuck}>,
 *   unreached: Array<{directions: number, stuck: Stuck}>}}
 *   `okAt` = which directions those of `ok` are (their place in `sphereDirections`);
 *   `reached` = directions with a pose at the part; `ok` = those where everything asked
 *   holds; `stopped` = why the others failed, each direction counted once at the
 *   attempt that got furthest (`by: null` = no joint solution along the line);
 *   its `joints` = the pose where the first of those directions stopped, and where the arm could not go on
 *   (`stuck`) the one that got farthest; `unreached` = the directions with no pose at the part, by why
 * @typedef {import('./cannotMove.js').Stuck} Stuck
 */
export function surveyApproaches(o) {
  let reached = 0
  let ok = 0
  let example = null
  const stopped = new Map(), unreached = new Map()
  const okAt = []
  for (const [i, from] of sphereDirections(DIRECTIONS).entries()) {
    if (o.only && !o.only.includes(i)) continue
    const r = tryDirection(o, from)
    if (r.unreached) {
      countUnreached(unreached, r.unreached)
      continue
    }
    reached++
    if (r.joints) {
      ok++
      okAt.push(i)
      example ??= { from, joints: r.joints }
    } else {
      const key = JSON.stringify([r.phase, r.by, r.part, r.stuck?.why])
      const row = stopped.get(key) ?? { phase: r.phase, by: r.by, part: r.part, directions: 0, joints: r.stoppedAt, ...(r.stuck ? { stuck: r.stuck } : {}) }
      row.directions++
      if (r.stuck?.along > row.stuck?.along) Object.assign(row, { joints: r.stoppedAt, stuck: r.stuck })
      stopped.set(key, row)
    }
  }
  const most = (/** @type {{directions: number}} */ a, /** @type {{directions: number}} */ b) => b.directions - a.directions
  return { directions: DIRECTIONS, rolls: ROLLS, reached, ok, okAt, example,
    stopped: [...stopped.values()].sort(most), unreached: [...unreached.values()].sort(most) }
}

/** Where to move the part so that the arm gets there (原則 #31). */
export const MOVE_TO_REACH = Object.freeze({ NEARER: 'nearer', FURTHER: 'further', TO_SHOULDER: 'toShoulder', NOWHERE: 'nowhere' })
/** The part is tried every this many mm along the way, and then to 1 mm. */
const MOVE_STEP_MM = 50

/**
 * A part no direction reaches: how far it would have to move for one to. The same
 * question is asked again with the part moved, so this is never another opinion of
 * the reach: first level, towards the base and away from it; then straight at the shoulder,
 * for a part that is too high or too low.
 * @param {SurveyInput} o
 * @returns {{move: string, mm: number|null, away: number}} `away` = how far the part's
 *   centre is from the base now, level
 */
export function moveToReach(o) {
  const { dh } = o.arm
  const longest = mToMM(Object.values(dh).reduce((s, l) => s + Math.abs(l), 0) + o.toolLength)
    + Math.hypot(o.target.size.x, o.target.size.y, o.target.size.z) / 2
  const c = o.target.center
  const up = rotateVec3({ x: 0, y: 0, z: mToMM(dh.d1) }, o.base.rotation)
  const level = { x: o.base.position.x - c.x, y: o.base.position.y - c.y, z: 0 }
  const toShoulder = { x: level.x + up.x, y: level.y + up.y, z: o.base.position.z + up.z - c.z }
  const reachOnly = { ...o, obstacles: null, preGraspDistance: null }
  const reaches = (/** @type {{x:number,y:number,z:number}} */ dir, /** @type {number} */ mm) => {
    const at = { ...reachOnly, target: { ...o.target, center: { x: c.x + dir.x * mm, y: c.y + dir.y * mm, z: c.z + dir.z * mm } } }
    return sphereDirections(DIRECTIONS).some(from => !tryDirection(at, from).unreached)
  }
  const along = (/** @type {{x:number,y:number,z:number}} */ v, /** @type {number} */ from, /** @type {number} */ to, sign = 1) => {
    const n = Math.hypot(v.x, v.y, v.z)
    const dir = n < 1e-9 ? { x: 1, y: 0, z: 0 } : { x: sign * v.x / n, y: sign * v.y / n, z: sign * v.z / n }
    let missed = from
    while (missed < to) {
      let got = Math.min(missed + MOVE_STEP_MM, to)
      if (reaches(dir, got)) {
        while (got - missed > 1) { const mid = (got + missed) / 2; if (reaches(dir, mid)) got = mid; else missed = mid }
        return Math.ceil(got)
      }
      missed = got
    }
    return null
  }
  const away = Math.hypot(level.x, level.y)
  const rounded = Math.round(away)
  const nearer = along(level, Math.max(0, away - longest), away)
  const further = away < longest ? along(level, 0, Math.min(longest - away, nearer ?? Infinity), -1) : null
  if (further !== null && further < (nearer ?? Infinity)) return { move: MOVE_TO_REACH.FURTHER, mm: further, away: rounded }
  if (nearer !== null) return { move: MOVE_TO_REACH.NEARER, mm: nearer, away: rounded }
  const straight = Math.hypot(toShoulder.x, toShoulder.y, toShoulder.z)
  const mm = along(toShoulder, Math.max(0, straight - longest), straight)
  return { move: mm === null ? MOVE_TO_REACH.NOWHERE : MOVE_TO_REACH.TO_SHOULDER, mm, away: rounded }
}

/** One more that no pose of the arm reaches; told is the one that misses least. @param {Map<string, {directions: number, stuck: Stuck}>} rows @param {Stuck} stuck */
export function countUnreached(rows, stuck) {
  const row = rows.get(stuck.why) ?? { directions: 0, stuck }
  row.directions++
  if (stuck.short !== null && stuck.short < row.stuck.short) row.stuck = stuck
  rows.set(stuck.why, row)
}

/**
 * `unreached` = no pose reaches it, and why; `{joints}` = everything asked holds; else the furthest failure.
 * @returns {import('../types/one-of').OneOf<{unreached: Stuck}|{joints: number[]}|{phase: string, by: string|null, part: string|null, stoppedAt: number[], stuck?: Stuck}>}
 */
function tryDirection(o, from) {
  const point = exitPoint(o.target, from)
  let furthest = null
  const follow = (/** @type {number[]} */ q, /** @type {number} */ roll) => {
    const r = attempt(o, point, from, q, roll)
    if (furthest === null || ORDER.indexOf(r.phase) > ORDER.indexOf(furthest.phase)) furthest = r
    return r.joints ? r : null
  }
  let way = null
  const found = solutionsAt(o, point, from, 0, 0)
  if (found.length === 0) {
    return { unreached: { ...whyNoPose(o.arm, flangeAt(o, point, from, 0, 0)), along: null, of: o.preGraspDistance, tip: point, away: from } }
  }
  for (const q of found) if ((way = follow(q, 0))) return way
  // With the wrist in line the last joint does not turn the hand alone: the arm
  // moves with it, so there each turn is a pose of its own.
  if (o.obstacles !== null && found.some(isWristSingular)) {
    for (let k = 1; k < ROLLS; k++) {
      const roll = k * 2 * Math.PI / ROLLS
      for (const q of solutionsAt(o, point, from, 0, roll).filter(isWristSingular)) if ((way = follow(q, roll))) return way
    }
  }
  return furthest
}

/**
 * One joint solution at the part, followed as far as asked, for every turn of the
 * hand at once: the tool sits straight on the flange, so turning it is the last
 * joint alone and the rest of the arm stands where it stood. A turn that hits is
 * dropped; when the last one drops, that is how far this attempt got.
 * @returns {import('../types/one-of').OneOf<{joints: number[]}|{phase: string, by: string|null, part: string|null, stoppedAt: number[], stuck?: Stuck}>}
 */
function attempt(o, point, from, q, solvedRoll) {
  const last = q.length - 1
  const limit = o.arm.jointLimits?.[last] ?? null
  const inRange = (x) => limit === null || (x >= limit.min && x <= limit.max)
  // Each turn keeps the last joint's own angle, a full turn away where the limits need it.
  let turns = (o.obstacles === null || looksTheSameTurned(o.arm.body, o.tool) ? [0]
    : Array.from({ length: ROLLS }, (_, k) => k * 2 * Math.PI / ROLLS))
    .map(roll => (inRange(q[last] + roll) ? roll : roll - 2 * Math.PI)).filter(roll => inRange(q[last] + roll))
  let hit = null
  /** Nothing was touched, but no joint solution carries on past `joints`. */
  const noWay = (/** @type {number[]} */ joints, /** @type {import('./cannotMove.js').NoMove & {along: number}} */ stop = { why: NO_MOVE.LIMIT, short: null, joint: last, along: 0 }) => ({ by: null, part: null, stoppedAt: joints.map((x, i) => (i === last ? x + (turns[0] ?? 0) : x)), stuck: { ...stop, of: o.preGraspDistance, tip: point, away: from } })
  /** Drops the turns that touch something at `joints`; true while one is left. */
  const clear = (joints, toolAvoidsPart, turnOf = (/** @type {number} */ roll) => roll) => {
    if (o.obstacles === null) return turns.length > 0
    const parts = posedParts(o.arm.body, o.tool, o.base, joints)
    const at = (/** @type {number} */ roll) => joints.map((x, i) => (i === last ? x + turnOf(roll) : x))
    hit = firstHit(o, parts.fixed, [])
    if (hit) { hit = { ...hit, stoppedAt: at(turns[0]) }; return false }
    const keep = (/** @type {(t: ReturnType<typeof parts.turning>) => {by: string, part: string}|null} */ hitOf) => {
      turns = turns.filter(roll => {
        const h = hitOf(parts.turning(turnOf(roll)))
        if (h) hit = { ...h, stoppedAt: at(roll) }
        return h === null
      })
    }
    keep(t => (toolAvoidsPart ? firstHit(o, [...t.arm, ...t.tool], []) : firstHit(o, t.arm, t.tool)))
    if (!turns.length) return false
    // What stands around is named first: the arm meets itself only where nothing else is in the way.
    const own = selfHit(o.arm.body, o.base, parts.fixed)
    if (own) { hit = { ...own, stoppedAt: at(turns[0]) }; return false }
    keep(t => selfHit(o.arm.body, o.base, [...t.arm, ...t.tool], parts.fixed))
    return turns.length > 0
  }

  if (!clear(q, false)) return { phase: PHASE.AT_PART, ...(hit ?? noWay(q)) }
  const holds = () => ({ joints: q.map((x, i) => (i === last ? x + turns[0] : x)) })
  if (o.preGraspDistance === null) return holds()

  let at = q
  const steps = Math.max(1, Math.ceil(o.preGraspDistance / LINE_STEP_MM)), backAt = (/** @type {number} */ i) => o.preGraspDistance * i / steps
  for (let i = 1; i <= steps; i++) {
    const next = continueFrom(at, solutionsAt(o, point, from, backAt(i), solvedRoll), o.arm.jointLimits)
    if (!next) {
      const { pose, stop } = stopBetween(o.arm, back => flangeAt(o, point, from, back, solvedRoll), at, backAt(i - 1), backAt(i))
      return { phase: PHASE.LINE, ...noWay(pose, stop) }
    }
    at = next
    turns = turns.filter(roll => inRange(at[last] + roll))
    if (!clear(at, false)) return { phase: PHASE.LINE, ...(hit ?? noWay(at, { why: NO_MOVE.LIMIT, short: null, joint: last, along: backAt(i) })) }
  }
  if (o.obstacles === null) return holds()

  // The same pose is reached a full turn away; MOVJ takes the shorter one the limits allow.
  const rest = o.arm.body.rest
  const near = at.map((x, i) => rest[i] + wrapAngle(x - rest[i]))
  const end = withinJointLimits(near, o.arm.jointLimits) ? near : at
  const endTurn = (/** @type {number} */ roll) => {
    const x = rest[last] + wrapAngle(at[last] + roll - rest[last])
    return (inRange(x) ? x : at[last] + roll) - end[last]
  }
  const longest = Math.max(...end.slice(0, last).map((x, i) => Math.abs(x - rest[i])), ...turns.map(r => Math.abs(end[last] + endTurn(r) - rest[last])))
  const n = Math.max(1, Math.ceil(longest / JOINT_STEP))
  for (let i = 0; i <= n; i++) {
    // On the way the tool must not touch the part either.
    if (!clear(end.map((x, j) => rest[j] + (x - rest[j]) * i / n), true, roll => endTurn(roll) * i / n)) return { phase: PHASE.JOINT_MOVE, ...(hit ?? noWay(end)) }
  }
  return holds()
}

/** The flange with the tool point `back` mm before the part, as the closed form takes it. */
function flangeAt(o, point, from, back, roll) {
  const inBase = conj(o.base.rotation)
  const p = rotateVec3({
    x: point.x + from.x * back - o.base.position.x,
    y: point.y + from.y * back - o.base.position.y,
    z: point.z + from.z * back - o.base.position.z,
  }, inBase)
  const a = rotateVec3({ x: -from.x, y: -from.y, z: -from.z }, inBase)
  return flangeTarget({ position: [mmToM(p.x), mmToM(p.y), mmToM(p.z)], approach: [a.x, a.y, a.z], roll }, o.toolLength)
}

/** Joint solutions there. */
function solutionsAt(o, point, from, back, roll) {
  const flange = flangeAt(o, point, from, back, roll)
  return flange === null ? [] : inverseKinematics(o.arm.dh, flange).filter(q => withinJointLimits(q, o.arm.jointLimits))
}

/**
 * The first thing these parts touch, or null. `avoidsPart` may not touch the asked
 * part either; `mayTouchPart` (the tool, once it is there) may.
 */
export function firstHit(o, avoidsPart, mayTouchPart) {
  // `touches` once more with its first proof, the two balls, worked out once for each: nearly everything ends there.
  const parts = [...avoidsPart, ...mayTouchPart], balls = parts.map(ballOf)
  for (const obs of o.obstacles) {
    const { box } = obs, [x, y, z] = box.center, clearance = obs.clearance ?? o.clearance, ball = ballOf(box)
    for (let i = 0; i < parts.length; i++) {
      const c = parts[i].center, dx = x - c[0], dy = y - c[1], dz = z - c[2], r = balls[i] + ball + clearance
      if (dx * dx + dy * dy + dz * dz <= r * r && touches(parts[i], box, clearance)) return { by: obs.ref, part: parts[i].part }
    }
  }
  for (const p of avoidsPart) if (touches(p, o.target.box)) return { by: o.target.ref, part: p.part }
  return null
}

/** Where the ray from the part's centre leaves its box. */
function exitPoint({ center, rotation, size }, from) {
  const l = rotateVec3(from, conj(rotation))
  const t = Math.min(...['x', 'y', 'z'].map(a => (Math.abs(l[a]) < 1e-9 ? Infinity : size[a] / 2 / Math.abs(l[a]))))
  return { x: center.x + from.x * t, y: center.y + from.y * t, z: center.z + from.z * t }
}
