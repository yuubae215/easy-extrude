/**
 * cyclePath — one whole cycle of a pick and place, with the ways between its poses (ADR-221).
 * Pure, deterministic.
 *
 * The poses are the ones the checks answer with: where the picture is taken, a way to hold the
 * part, and the SAME way to hold it where it is put down. Between them the arm goes the plain
 * way: straight in and out as far as the check says (MOVL), else every joint in proportion
 * (MOVJ). Nothing is planned around.
 *
 * No move changes the arm's form (ADR-224): which side the shoulder, the elbow and the wrist are on
 * stays as it is, however far a joint turns to reach a place that lies far round. Only the ways from
 * and to a rest pose may, for no check asks them.
 *
 * Of the ways to hold, the ones that lean least are asked first; among those, the cycle that
 * turns the joints least and touches nothing is the answer. When every one touches something,
 * the one that gets furthest is told, with what it touches and where.
 *
 * A miss is not a proof: between two steps (`JOINT_STEP`) something thin can be jumped over, and
 * another way round is not looked for.
 *
 * Asked without a `start` it plans the carrying alone, from the hold to the hold (`can_carry`, ADR-222).
 *
 * Not judged: a jaw on a rail closing (it is asked open; one on links over all of its closing, ADR-266), whether the part slips.
 *
 * Units: mm, radians.
 *
 * @module robotics/cyclePath
 */

import { armFormOf, sameForm, withinJointLimits } from './urKinematics.js'
import { firstHit, JOINT_STEP } from './approachSurvey.js'
import { posedParts, selfHit, touches, axesOf } from './armBody.js'
import { heldBy as handFor, holdsAt, HELD_PART } from './gripSurvey.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { quaternionFromBasis } from '../domain/visionCamera.js'
import { mmToM } from '../domain/worldUnits.js'

/** The parts of a cycle, in order. */
export const LEG = Object.freeze({
  PICTURE: 'picture', TO_PART: 'toPart', DOWN: 'down', TAKE: 'take', LIFT: 'lift',
  CARRY: 'carry', LOWER: 'lower', LET_GO: 'letGo', LEAVE: 'leave', BACK: 'back',
})

/** The moves from one pose to the next, every joint in proportion; the others go straight, or stand. */
export const TURNS = Object.freeze([LEG.TO_PART, LEG.CARRY, LEG.BACK])

const FULL_TURN = 2 * Math.PI

/**
 * @typedef {{x:number,y:number,z:number}} Vec3
 * @typedef {{center: Vec3, rotation: {x:number,y:number,z:number,w:number}}} Stand
 * @typedef {{phase: string, points: number[][]}} Leg  joint vectors, evenly spaced; a single one = the arm stands still
 * @typedef {{leg: number, at: number, by: string, part: string}} Touch  which leg, how far along it (0–1), what is met and with what
 * @typedef {{legs: Leg[], touch: Touch|null, pick: Stand, put: Stand, held: {position: Vec3, rotation: object}, size: Vec3, width: number, straight: number, lean: number}} Cycle
 *   `held` — where the part is in the hand, told in the frame of the fingertips; `size` — of the part, and
 *   `width` of it between the fingers, mm; `straight`: how long each straight way in or out is, mm
 */

/**
 * @param {Omit<import('./gripSurvey.js').HoldInput, 'part'|'straight'> & {
 *   straight: number, grips: import('./gripSurvey.js').Grip[], part: {ref: string, size: Vec3} & Stand, puts: Stand[],
 *   start: {poses: number[][], picture: boolean}|null, maxTurn: number|null}} o
 *   `puts` — the ways the part may stand where it is put down; `start` — where the cycle may begin and end, the first before the others, null = only
 *   the carrying is asked; `maxTurn` — how far a joint may turn on one move between the poses, radians, null = any; it does not
 *   hold for the way from a rest pose, which no check asks
 * @returns {Generator<void, {cycle: Cycle|null, held: boolean, leastTurn: number|null}>}  one step per piece of work, so that it can be stopped between;
 *   `cycle` null = no way to hold works at both places, or none keeps the arm's form, or turns that little; `held` — one works at both;
 *   `leastTurn` — of the ways that keep the form, null = there is none
 */
export function* planCycle(o) {
  const { grips, part, puts, start, maxTurn } = o
  const limits = o.arm.jointLimits
  const hold = (/** @type {Stand} */ at) => holdsAt({ ...o, part: { ref: part.ref, size: part.size, center: at.center, rotation: at.rotation } })
  const atPick = hold(part), atPuts = puts.map(hold)
  const lines = (attempts, grip) => [...attempts(grip)].flatMap(r => (r.line ? [r.line] : []))
  const boxAt = ({ center: c, rotation }) => ({ center: [c.x, c.y, c.z], axes: axesOf(rotation), half: [part.size.x / 2, part.size.y / 2, part.size.z / 2] })
  const [pickBox, ...putBoxes] = [part, ...puts].map(boxAt)

  /** What one move meets first, or null. `held` = with this part in the hand; `beside` = the part stands here meanwhile. */
  function moveMeets(from, to, { tool: inHand, held, beside }) {
    const n = Math.max(1, Math.ceil(turnOf(from, to) / JOINT_STEP))
    for (let i = 0; i <= n; i++) {
      const posed = posedParts(o.arm.body, held ? [...inHand, held] : inHand, o.base, between(from, to, i / n))
      const { arm, tool } = posed.turning(0)
      const all = [...posed.fixed, ...arm, ...tool.filter(p => p.part !== HELD_PART)]
      const asked = { obstacles: o.obstacles, clearance: o.clearance, target: beside && { ref: part.ref, box: beside } }
      const hit = beside ? firstHit(asked, all, []) : firstHit(asked, [], all)
      if (hit) return { ...hit, at: i / n }
      if (held) {
        const carried = tool.find(p => p.part === HELD_PART)
        const by = o.obstacles.find(b => touches(carried, b.box, b.clearance ?? o.clearance))
        if (by) return { by: by.ref, part: HELD_PART, at: i / n }
      }
      const own = selfHit(o.arm.body, o.base, [...posed.fixed, ...arm, ...tool])
      if (own) return { ...own, at: i / n }
    }
    return null
  }
  const known = new Map()
  const meets = (key, from, to, more) => {
    const k = `${key} ${from.join()} ${to.join()}`
    if (!known.has(k)) known.set(k, moveMeets(from, to, more))
    return known.get(k)
  }

  /** Does the arm keep its form on this move, at every step of it? */
  function keepsForm(from, to) {
    const n = Math.max(1, Math.ceil(turnOf(from, to) / JOINT_STEP)), form = armFormOf(o.arm.dh, from)
    for (let i = 1; i <= n; i++) if (!sameForm(form, armFormOf(o.arm.dh, between(from, to, i / n)))) return false
    return true
  }

  let furthest = null, leastTurn = null, held = false
  const poses = start?.poses ?? [null]
  const formOf = (/** @type {number[]} */ q) => armFormOf(o.arm.dh, q)
  const askedForms = start?.picture ? poses.map(formOf) : poses.map(() => null)
  /** Is this turn, or one the joints could take instead, small enough? Remembers the least of the largest turns either way. */
  const allowed = (/** @type {number} */ turn) => {
    leastTurn = Math.min(leastTurn ?? Infinity, turn)
    return maxTurn === null || turn <= maxTurn
  }
  /** Is a touch this far along worth telling instead of the one kept? From the first pose always before another: a little farther is no reason to stand differently. */
  const tells = (/** @type {number[]|null} */ pose, /** @type {number} */ order) => {
    if (furthest === null) return true
    const first = pose === poses[0], before = furthest.way.pose === poses[0]
    return first === before ? order > furthest.touch.order : first
  }
  for (const lean of [...new Set(grips.map(g => g.lean))].sort((a, b) => a - b)) {
    const ways = []
    for (const grip of grips.filter(g => g.lean === lean)) {
      const ups = lines(atPick, grip)
      yield
      if (ups.length === 0) continue
      for (const [k, attempts] of atPuts.entries()) {
        const downs = lines(attempts, grip)
        yield
        for (const line of ups) for (const other of downs) {
          held = true
          const form = formOf(line.at(-1))
          if (!sameForm(form, formOf(other.at(-1)))) continue
          const across = leastTurnOf(line.at(-1), other.at(-1))
          for (const [i, pose] of poses.entries()) {
            if (askedForms[i] && !sameForm(form, askedForms[i])) continue
            const [to, back] = pose ? [leastTurnOf(pose, line.at(-1)), leastTurnOf(other.at(-1), pose)] : [0, 0]
            // The way from the rest pose is nobody's requirement: the limit is about the poses a check asks.
            if (!allowed(Math.max(across, ...(start?.picture ? [to, back] : [])))) continue
            ways.push({ grip, k, line, other, pose, travel: to + across + back })
          }
        }
      }
      yield
    }
    // From the first pose where that works, for it is the one shown for the picture; from another only where it does not.
    for (const { grip, k, line, other, pose } of ways.sort((a, b) => Number(a.pose !== poses[0]) - Number(b.pose !== poses[0]) || a.travel - b.travel)) {
      const up = pose ? turnedNear(line, pose, limits) : line, above = up.at(-1)
      const down = turnedNear(other, above, limits), over = down.at(-1)
      const moves = [[above, over], ...(start?.picture ? [[pose, above], [over, pose]] : [])]
      // The joints' limits may leave only the longer turn, and that one may lead through another form.
      if (moves.some(([a, b]) => (maxTurn !== null && turnOf(a, b) > maxTurn) || !keepsForm(a, b))) continue
      const way = { grip, k, up, down, pose }
      const { tool, handLength } = handFor(o, grip)
      // Carrying is asked first: where it is shut, the way there matters only if this gets farther than any before.
      const inHand = meets(`with ${grips.indexOf(grip)}`, above, over, { tool, held: heldInFlange(heldBy(grip), part.size, handLength), beside: null })
      yield
      if (inHand && !tells(pose, 1 + inHand.at)) continue
      const before = pose && meets(`to ${o.closedOn ? grip.width : ''}`, pose, above, { tool, held: null, beside: pickBox })
      yield
      const after = pose && !before && !inHand && meets(`from ${k} ${o.closedOn ? grip.width : ''}`, over, pose, { tool, held: null, beside: putBoxes[k] })
      yield
      const [phase, hit, i] = before ? [LEG.TO_PART, before, 0] : inHand ? [LEG.CARRY, inHand, 1] : [LEG.BACK, after, 2]
      if (!hit) return { cycle: cycleOf(way, null), held, leastTurn }
      const touch = { ...hit, phase, order: i + hit.at }
      if (tells(pose, touch.order)) furthest = { way, touch }
    }
  }
  return { cycle: furthest && cycleOf(furthest.way, furthest.touch), held, leastTurn }

  /** @returns {Cycle} */
  function cycleOf({ grip, k, up, down, pose }, touch) {
    const above = up.at(-1), over = down.at(-1)
    const legs = [
      ...(start?.picture ? [{ phase: LEG.PICTURE, points: [pose] }] : []),
      ...(start ? [{ phase: LEG.TO_PART, points: [pose, above] }] : []),
      { phase: LEG.DOWN, points: up.toReversed() },
      { phase: LEG.TAKE, points: [up[0]] },
      { phase: LEG.LIFT, points: up },
      { phase: LEG.CARRY, points: [above, over] },
      { phase: LEG.LOWER, points: down.toReversed() },
      { phase: LEG.LET_GO, points: [down[0]] },
      { phase: LEG.LEAVE, points: down },
      ...(start ? [{ phase: LEG.BACK, points: [over, pose] }] : []),
    ]
    return { legs, pick: { center: part.center, rotation: part.rotation }, put: puts[k], lean: grip.lean, straight: o.straight,
      held: heldBy(grip), size: part.size,
      width: Math.abs(grip.closing.x) * part.size.x + Math.abs(grip.closing.y) * part.size.y + Math.abs(grip.closing.z) * part.size.z,
      touch: touch && { leg: legs.findIndex(l => l.phase === touch.phase), at: touch.at, by: touch.by, part: touch.part } }
  }
}

const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const times = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s })
const crossOf = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
export const between = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t)
/** The turn of the joint that turns most: what a move with all joints in proportion takes. */
export const turnOf = (a, b) => Math.max(...a.map((x, i) => Math.abs(b[i] - x)))

/** The least `turnOf` can be when each joint may stand any number of full turns away. */
const leastTurnOf = (a, b) => Math.max(...a.map((x, i) => { const d = Math.abs(b[i] - x) % FULL_TURN; return Math.min(d, FULL_TURN - d) }))

/** The hand's turn as the part sees it: the jaw closes along X, the hand points along Z. */
const gripFrame = ({ closing, approach }) => quaternionFromBasis(closing, crossOf(approach, closing), approach)

/** Where the part is in the hand, told in the frame of the fingertips. */
function heldBy(grip) {
  const back = conj(gripFrame(grip))
  return { position: rotateVec3(times(grip.tip, -1), back), rotation: back }
}

/** Places at which a turn between two poses is followed, so that its bend is seen. */
const WAY_STEPS = 24
/**
 * Where the fingertips go, leg by leg, world mm: one point where the arm stands still.
 * @param {Cycle} cycle
 * @param {{body: object, base: object, handLength: number}} o
 * @returns {Vec3[][]}
 */
export function tipWay({ legs }, { body, base, handLength }) {
  const tip = [{ part: 'tip', round: false, rotation: { x: 0, y: 0, z: 0, w: 1 }, center: [0, 0, mmToM(handLength)], half: [0, 0, 0] }]
  const at = (/** @type {number[]} */ joints) => { const [x, y, z] = posedParts(body, tip, base, joints).turning(0).tool[0].center; return { x, y, z } }
  const joined = ({ phase, points }) => (TURNS.includes(phase) ? Array.from({ length: WAY_STEPS + 1 }, (_, i) => between(points[0], points[1], i / WAY_STEPS)) : points)
  return legs.map(leg => joined(leg).map(at))
}

/** Steps in which a falling part is followed, mm. */
const FALL_STEP = 5
/**
 * How far the part falls straight down from the hand in this pose, mm: until it meets a thing, or the floor. How it turns or bounces is not worked out.
 * @param {Cycle} cycle @param {number[]} joints
 * @param {{body: object, base: object, handLength: number, obstacles: {box: object, clearance?: number}[]}} o  an obstacle with a clearance of its own is a place people walk, not a thing
 */
export function fallFrom(cycle, joints, { body, base, handLength, obstacles }) {
  const [part] = posedParts(body, [heldInFlange(cycle.held, cycle.size, handLength)], base, joints).turning(0).tool
  const low = part.center[2] - part.axes.reduce((sum, a, i) => sum + Math.abs(a[2]) * part.half[i], 0)
  const things = obstacles.filter(b => b.clearance === undefined)
  let fallen = 0
  while (fallen + FALL_STEP < low && !things.some(b => touches({ ...part, center: [part.center[0], part.center[1], part.center[2] - fallen - FALL_STEP] }, b.box))) fallen += FALL_STEP
  return fallen
}

/** The part in the hand as one more thing bolted to the flange, metres as every part of the arm. */
export function heldInFlange({ position: c, rotation }, size, handLength) {
  return { part: HELD_PART, round: false, rotation, center: [mmToM(c.x), mmToM(c.y), mmToM(c.z + handLength)], half: [size.x, size.y, size.z].map(s => mmToM(s / 2)) }
}

/** The same line with each joint a full turn away where that brings its end nearer to `q` and the limits allow all of it. */
function turnedNear(line, q, limits) {
  const end = line.at(-1)
  const shift = end.map((x, i) => {
    const fits = (/** @type {number} */ s) => withinJointLimits(line.map(p => p[i] + s), limits && line.map(() => limits[i]))
    const nearest = Math.round((q[i] - x) / FULL_TURN) * FULL_TURN
    return [nearest, nearest - FULL_TURN, nearest + FULL_TURN].filter(fits).sort((a, b) => Math.abs(x + a - q[i]) - Math.abs(x + b - q[i]))[0] ?? 0
  })
  return line.map(p => p.map((x, i) => x + shift[i]))
}
