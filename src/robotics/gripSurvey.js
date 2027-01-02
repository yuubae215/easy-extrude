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

import { armFormOf, forwardKinematicsChain, inverseKinematics, withinJointLimits } from './urKinematics.js'
import { countUnreached, firstHit, LINE_STEP_MM, PHASE } from './approachSurvey.js'
import { continueFrom, stopBetween, whyNoPose } from './cannotMove.js'
import { isOwnPart, posedParts, selfHit, selfPair, touches, axesOf, placeBetween } from './armBody.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { mmToM } from '../domain/worldUnits.js'
import { cupMiddles, strokeTakes } from '../domain/robotHand.js'
import { GRIPPER_KIND } from '../context/GraspDeclarationCatalog.js'

export const LEAN_STEP_DEG = 15
export const CUP_TURNS = 8
/** What a part stands on or against it touches; that counts as in the way only from this deep, mm. */
export const RESTS_WITHIN = 1
/** A way that needs more room than this, mm, is not told by how much: past the radius of a link `armBody.touches` cannot say how deep it is in. */
export const NEARLY_WITHIN = 30
/** Two ways that lack as much to within this, mm, came as near as each other. */
const AS_NEAR = 1
/** What the held part is called where an arm's link would be named. */
export const HELD_PART = 'held part'

const AXES = Object.freeze(['x', 'y', 'z'])
/** No pose of the arm holds it there at all: before every `PHASE`. */
const NO_POSE = 'noPose'
/** @type {readonly string[]} */
const ORDER = Object.freeze([NO_POSE, PHASE.AT_PART, PHASE.LINE])
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const unit = (axis, sign = 1) => ({ x: 0, y: 0, z: 0, [axis]: sign })
const mix = (a, s, b, t) => ({ x: a.x * s + b.x * t, y: a.y * s + b.y * t, z: a.z * s + b.z * t })
const times = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s })
const crossOf = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })

/**
 * @typedef {{x:number,y:number,z:number}} Vec3
 * @typedef {{approach: Vec3, closing: Vec3, tip: Vec3, lean: number, width?: number}} Grip
 *   In the part's frame: the way the hand points, the way the jaw closes (the flange's X),
 *   where the fingertips or the cup face stand (mm from the part's centre), and how far the
 *   hand leans from the nearest face, degrees; `width`: of the part between the fingers, mm, none for a cup.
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
      for (const sign of [1, -1]) ways.push({ approach, closing: unit(across, sign), tip: times(approach, gripDepth - out), lean: Math.min(off, 90 - off), width: size[across] })
    }
    return ways
  })
}

function cupWays(hand, size) {
  // Every cup sits on the face, all round (ADR-266).
  const middles = cupMiddles(hand), r = hand.cupDiameter / 2, hair = 1e-6
  const sits = (/** @type {number} */ turn, /** @type {number} */ u, /** @type {number} */ v) => middles.every(({ x, y }) => Math.abs(x * Math.cos(turn) - y * Math.sin(turn)) + r <= u / 2 + hair && Math.abs(x * Math.sin(turn) + y * Math.cos(turn)) + r <= v / 2 + hair)
  return AXES.flatMap(axis => {
    const [u, v] = AXES.filter(a => a !== axis)
    return [1, -1].flatMap(sign => Array.from({ length: CUP_TURNS }, (_, k) => k * 2 * Math.PI / CUP_TURNS).flatMap(turn => {
      // The flange's Y is across its X the other way round on the face below.
      return !sits(turn, size[u], size[v]) ? [] : { approach: unit(axis, -sign), closing: mix(unit(u), Math.cos(turn), unit(v), Math.sin(turn)), tip: unit(axis, sign * size[axis] / 2), lean: 0 }
    }))
  })
}

/** The part where it stands. @param {{center: Vec3, rotation: object, size: Vec3}} part @returns {import('./armBody.js').WorldPart} */
const boxOfPart = ({ center, rotation, size }) => ({ part: HELD_PART, round: false, center: [center.x, center.y, center.z], axes: axesOf(/** @type {any} */ (rotation)), half: [size.x / 2, size.y / 2, size.z / 2] })

/** A flange of the world as the closed form takes it. @param {{position: Vec3, rotation: object}} base @param {{origin: Vec3, x: Vec3, z: Vec3}} flange @returns {number[]} */
function flangeInBase(base, { origin, x, z }) {
  const inBase = conj(base.rotation)
  const p = rotateVec3(mix(origin, 1, base.position, -1), inBase)
  const bx = rotateVec3(x, inBase), bz = rotateVec3(z, inBase), by = crossOf(bz, bx)
  return [
    bx.x, by.x, bz.x, mmToM(p.x),
    bx.y, by.y, bz.y, mmToM(p.y),
    bx.z, by.z, bz.z, mmToM(p.z),
    0, 0, 0, 1,
  ]
}

/**
 * The joint solutions that put a flange somewhere, inside the limits.
 * @param {{dh: object, jointLimits: object[]|null}} arm
 * @param {{position: Vec3, rotation: object}} base  world, mm
 * @param {{origin: Vec3, x: Vec3, z: Vec3}} flange  world: where it stands, its X and the way it points
 * @returns {number[][]}
 */
export const solutionsForFlange = (arm, base, flange) => inverseKinematics(arm.dh, flangeInBase(base, flange)).filter(q => withinJointLimits(q, arm.jointLimits))

/**
 * @typedef {object} HoldInput
 * @property {{dh: object, jointLimits: object[]|null, body: object}} arm
 * @property {{position: Vec3, rotation: object}} base  world, mm
 * @property {object[]} tool        `armBody.toolBody(...)`, the jaw open
 * @property {number} handLength    flange to fingertips or cup face, mm
 * @property {((width: number) => {tool: object[], handLength: number})|null} [closedOn]  both of a hand whose tips come out as it closes (ADR-266), by the width it takes
 * @property {{ref: string, center: Vec3, rotation: object, size: Vec3}} part  where it stands
 * @property {Array<{ref: string, box: object, clearance?: number}>} obstacles  without the part
 * @property {number} clearance     mm, for the arm, the hand and the held part
 * @property {number|null} straight how far the hand goes straight away from there, mm; null = not asked
 */

/** What is asked, with the hand as this way to hold has it. @template {{closedOn?: HoldInput['closedOn']}} T @param {T} o @param {{width?: number}} grip @returns {T} */
export const heldBy = (o, { width }) => (o.closedOn && width !== undefined ? { ...o, ...o.closedOn(width) } : o)

/**
 * One place, asked one way to hold at a time: every arm pose that holds the part there, followed
 * along the straight line as far as it goes.
 * @param {HoldInput} o
 * @returns {(grip: Grip, nth?: number) => Generator<import('../types/one-of').OneOf<{line: number[][]}|{phase: string, by: string|null, part: string|null, stoppedAt: number[]|null, stuck?: Stuck}>>}
 *   `nth`: that one of the arm poses alone; `line` — it all holds: the poses from the hold outwards, the hold first; `stuck` where nothing is touched and the arm cannot, `stoppedAt` null = it has no pose there at all
 * @typedef {import('./cannotMove.js').Stuck} Stuck
 */
export function holdsAt(o) {
  const { center, rotation } = o.part
  const { axes, half } = boxOfPart(o.part)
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
  return function* (grip, nth) {
    const { tool: inHand, handLength } = heldBy(o, grip)
    const z = rotateVec3(grip.approach, rotation)
    const x = rotateVec3(grip.closing, rotation)
    const tip = mix(center, 1, rotateVec3(grip.tip, rotation), 1)
    const flange = (/** @type {number} */ back) => ({ origin: mix(tip, 1, z, -handLength - back), x, z })
    // Each arm pose is followed past the same places: what the arm can do there is worked out once.
    const known = new Map()
    const solutions = (/** @type {number} */ back) => {
      if (!known.has(back)) known.set(back, solutionsForFlange(o.arm, o.base, flange(back)))
      return known.get(back)
    }
    const starts = solutions(0)
    const targetAt = (/** @type {number} */ back) => flangeInBase(o.base, flange(back)), away = times(z, -1)
    if (starts.length === 0) yield { phase: NO_POSE, by: null, part: null, stoppedAt: null, stuck: { ...whyNoPose(o.arm, targetAt(0)), along: null, of: o.straight, tip, away } }
    const stopsAfter = (/** @type {number[]} */ q, /** @type {number} */ gets, /** @type {number} */ fails) => {
      const { pose, stop } = stopBetween(o.arm, targetAt, q, gets, fails)
      return { stoppedAt: pose, stuck: { ...stop, of: o.straight, tip, away } }
    }
    for (const start of nth === undefined ? starts : [starts[nth]]) yield follow(start, solutions, z, stopsAfter, inHand)
  }

  function follow(/** @type {number[]} */ start, /** @type {(back: number) => number[][]} */ solutions, /** @type {Vec3} */ approach, /** @type {(q: number[], gets: number, fails: number) => {stoppedAt: number[], stuck: Stuck}} */ stopsAfter, /** @type {object[]} */ inHand) {
    let hit = hitAt(start, inHand)
    if (hit) return { phase: PHASE.AT_PART, ...hit, stoppedAt: start }
    const line = [start]
    for (let k = 1; k <= steps; k++) {
      const next = continueFrom(line.at(-1), solutions(o.straight * k / steps), o.arm.jointLimits)
      if (!next) return { phase: PHASE.LINE, by: null, part: null, ...stopsAfter(line.at(-1), o.straight * (k - 1) / steps, o.straight * k / steps) }
      line.push(next)
      if ((hit = hitAt(next, inHand))) return { phase: PHASE.LINE, ...hit, stoppedAt: next }
    }
    const by = runsInto(approach)
    return by === null ? { line } : { phase: PHASE.LINE, by, part: HELD_PART, stoppedAt: start }
  }
  function hitAt(/** @type {number[]} */ q, /** @type {object[]} */ inHand) {
    const posed = posedParts(o.arm.body, inHand, o.base, q)
    const { arm, tool } = posed.turning(0)
    const holds = (/** @type {{part: string}} */ p) => p.part === 'tool finger' || p.part === 'tool cup'
    return firstHit(asked, [...posed.fixed, ...arm, ...tool.filter(p => !holds(p))], tool.filter(holds)) ?? selfHit(o.arm.body, o.base, [...posed.fixed, ...arm, ...tool])
  }
}

/**
 * @param {HoldInput & {grips: Grip[]}} o
 * @returns {{reached: number, ok: number, okAt: number[], example: {joints: number[], lean: number}|null,
 *   stopped: Array<{phase: string, by: string|null, part: string|null, directions: number, joints: number[], stuck?: Stuck}>,
 *   unreached: Array<{directions: number, stuck: Stuck}>}}
 *   `okAt` = which of `grips`; `stopped` as in `surveyApproaches`, counted in ways to hold; `unreached`: the ways no pose of the arm holds it, by why
 */
export function surveyGrips(o) {
  const attempts = holdsAt(o)
  const result = { reached: 0, ok: 0, okAt: [], example: null, stopped: [], unreached: [] }
  const stopped = new Map(), unreached = new Map()
  for (const [i, grip] of o.grips.entries()) {
    let furthest = null
    for (const r of attempts(grip)) {
      if (furthest === null || r.line || ORDER.indexOf(r.phase) > ORDER.indexOf(furthest.phase)) furthest = r
      if (r.line) break
    }
    if (furthest.phase === NO_POSE) {
      countUnreached(unreached, furthest.stuck)
      continue
    }
    result.reached++
    if (furthest.line) {
      result.ok++
      result.okAt.push(i)
      result.example ??= { joints: furthest.line[0], lean: grip.lean, ...widthOf(o, grip) }
      continue
    }
    const key = JSON.stringify([furthest.phase, furthest.by, furthest.part, furthest.stuck?.why])
    const row = stopped.get(key) ?? { phase: furthest.phase, by: furthest.by, part: furthest.part, directions: 0, joints: furthest.stoppedAt, ...widthOf(o, grip), ...(furthest.stuck ? { stuck: furthest.stuck } : {}) }
    row.directions++
    if (furthest.stuck?.along > row.stuck?.along) Object.assign(row, { joints: furthest.stoppedAt, stuck: furthest.stuck, ...widthOf(o, grip) })
    stopped.set(key, row)
  }
  const most = (a, b) => b.directions - a.directions
  result.stopped = [...stopped.values()].sort(most)
  result.unreached = [...unreached.values()].sort(most)
  return result
}

/**
 * Of the ways to hold that touch something, the one that came nearest to working: with the least less
 * room around everything it would have held. An arm that meets itself is not helped by room around the
 * others: it is shown only where every way ends so. Of those as near as each other the arm that a person
 * would choose over a level table: the elbow up, then the hand leaning least, then the wrist on the
 * side of the base (ADR-255 D8). It chooses what is SHOWN, after every way has failed; no answer reads it.
 * @param {HoldInput & {grips: Grip[]}} o  asked already, and none of them works
 * @returns {Nearly|null}  null = nothing is touched: the arm has no pose there, or cannot go on
 * @typedef {{joints: number[], phase: string, by: string, part: string, short: number|null, lean: number, width?: number, place: Vec3}} Nearly
 *   `short`: how much room is missing, mm, null = more than `NEARLY_WITHIN`; `by` / `part`: the two that touch last as the room shrinks; `place`: where, world
 */
export function nearestTouch(o) {
  const ways = o.grips.map(grip => ({ grip, tries: [...holdsAt(o)(grip)] }))
    .flatMap(({ grip, tries }) => tries.flatMap((r, nth) => (r.by ? [{ grip, nth, stop: r, short: /** @type {number|null} */ (null) }] : [])))
  const stopAt = (/** @type {typeof ways[number]} */ { grip, nth }, /** @type {number} */ less) => {
    const r = /** @type {any} */ (holdsAt(withLessRoom(o, less))(grip, nth).next().value)
    return r.line ? null : r
  }
  let least = NEARLY_WITHIN
  for (const way of ways) {
    let works = Math.min(NEARLY_WITHIN, least + AS_NEAR), fails = 0
    if (stopAt(way, works)) continue
    while (works - fails > 0.05) {
      const less = (works + fails) / 2, stop = stopAt(way, less)
      if (stop) { fails = less; way.stop = stop } else works = less
    }
    way.short = works
    least = Math.min(least, works)
  }
  const near = ways.some(w => w.short !== null) ? ways.filter(w => w.short !== null && w.short <= least + AS_NEAR) : ways.some(w => !isOwnPart(w.stop.by)) ? ways.filter(w => !isOwnPart(w.stop.by)) : ways
  const rank = near.map(w => ({ ...w, ...standsHow(o, w.stop.stoppedAt) }))
    .sort((a, b) => Number(b.elbowUp) - Number(a.elbowUp) || a.grip.lean - b.grip.lean || Number(b.wristIn) - Number(a.wristIn))
  if (!rank.length) return null
  const [{ stop: { phase, by, part, stoppedAt }, short, grip }] = rank
  return { joints: stoppedAt, phase, by, part, short, lean: grip.lean, ...widthOf(o, grip), place: placeOf(heldBy(o, grip), stoppedAt, part, by) }
}

/** How wide the fingers are apart there, for whoever shows the pose: only of a hand that is another one then. */
const widthOf = (/** @type {HoldInput} */ o, /** @type {Grip} */ { width }) => (o.closedOn ? { width } : {})

/** Where in the world the two touch, or come too near; the part in the hand is pointed at itself. */
function placeOf(o, joints, name, by) {
  if (name === HELD_PART) return o.part.center
  const posed = posedParts(o.arm.body, o.tool, o.base, joints), last = posed.turning(0)
  const target = { ref: o.part.ref, box: boxOfPart(o.part) }
  if (isOwnPart(by)) {
    const own = selfPair(o.arm.body, o.base, [...posed.fixed, ...last.arm, ...last.tool])
    const [x, y, z] = own ? placeBetween(own[1], own[0]) : [o.part.center.x, o.part.center.y, o.part.center.z]
    return { x, y, z }
  }
  // One name can be several shapes, and one thing several boxes: the pair that is nearest.
  const pairs = [...posed.fixed, ...last.arm, ...last.tool].filter(p => p.part === name)
    .flatMap(p => [...o.obstacles, target].filter(b => b.ref === by).map(({ box }) => ({ p, box })))
  let lo = -NEARLY_WITHIN, hi = Math.max(o.clearance, ...o.obstacles.map(b => b.clearance ?? 0)), pair = pairs.find(({ p, box }) => touches(p, box, hi))
  while (pair && hi - lo > 0.05) {
    const middle = (lo + hi) / 2, still = pairs.find(({ p, box }) => touches(p, box, middle))
    if (still) { hi = middle; pair = still } else lo = middle
  }
  const [x, y, z] = pair ? placeBetween(pair.p, pair.box) : [o.part.center.x, o.part.center.y, o.part.center.z]
  return { x, y, z }
}

/** The same place asked with less room around everything. */
const withLessRoom = (/** @type {HoldInput} */ o, /** @type {number} */ less) => ({
  ...o, clearance: o.clearance - less, obstacles: o.obstacles.map(b => (b.clearance === undefined ? b : { ...b, clearance: b.clearance - less })),
})

/** Is the elbow over the line from the shoulder to the wrist, as the world has it, and joint 4 nearer to the base's axis than joint 5? */
function standsHow({ arm, base }, joints) {
  const chain = forwardKinematicsChain(arm.dh, joints), at = (/** @type {number} */ i) => ({ x: chain[i][3], y: chain[i][7], z: chain[i][11] })
  const [shoulder, elbow, wrist, next] = [1, 2, 3, 4].map(at), out = Math.hypot(wrist.x - shoulder.x, wrist.y - shoulder.y, wrist.z - shoulder.z)
  const along = out < 1e-9 ? 0 : ((elbow.x - shoulder.x) * (wrist.x - shoulder.x) + (elbow.y - shoulder.y) * (wrist.y - shoulder.y) + (elbow.z - shoulder.z) * (wrist.z - shoulder.z)) / out ** 2
  const over = mix(elbow, 1, mix(shoulder, 1 - along, wrist, along), -1)
  return { elbowUp: rotateVec3(over, base.rotation).z > 1e-9, wristIn: Math.hypot(wrist.x, wrist.y) < Math.hypot(next.x, next.y) }
}

/**
 * What stands where the part would be put down, by ref.
 * @param {{center: Vec3, rotation: object, size: Vec3}} part
 * @param {Array<{ref: string, box: object}>} obstacles
 * @returns {string[]}
 */
export function standsInTheWay({ center, rotation, size }, obstacles) {
  const box = boxOfPart({ center, rotation, size })
  return [...new Set(obstacles.filter(b => touches(box, b.box, -RESTS_WITHIN)).map(b => b.ref))]
}
