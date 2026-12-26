/**
 * cyclePath — one whole cycle of a pick and place, with the ways between its poses (ADR-221).
 * Pure, deterministic.
 *
 * The poses are the ones the checks answer with: where the picture is taken, a way to hold the
 * part, and the SAME way to hold it where it is put down. Between them the arm goes the plain
 * way: straight in and out as far as the check says (MOVL), else every joint in proportion
 * (MOVJ). Nothing is planned around.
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
 * Not judged: the arm against itself, the fingers closing (the jaw is asked open), whether the
 * part slips.
 *
 * Units: mm, radians.
 *
 * @module robotics/cyclePath
 */

import { withinJointLimits } from './urKinematics.js'
import { firstHit, JOINT_STEP } from './approachSurvey.js'
import { posedParts, touches, axesOf } from './armBody.js'
import { holdsAt, HELD_PART, RESTS_WITHIN } from './gripSurvey.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { quaternionFromBasis } from '../domain/visionCamera.js'
import { mmToM } from '../domain/worldUnits.js'

/** The parts of a cycle, in order. */
export const LEG = Object.freeze({
  PICTURE: 'picture', TO_PART: 'toPart', DOWN: 'down', TAKE: 'take', LIFT: 'lift',
  CARRY: 'carry', LOWER: 'lower', LET_GO: 'letGo', LEAVE: 'leave', BACK: 'back',
})

const FULL_TURN = 2 * Math.PI

/**
 * @typedef {{x:number,y:number,z:number}} Vec3
 * @typedef {{center: Vec3, rotation: {x:number,y:number,z:number,w:number}}} Stand
 * @typedef {{phase: string, points: number[][]}} Leg  joint vectors, evenly spaced; a single one = the arm stands still
 * @typedef {{leg: number, at: number, by: string, part: string}} Touch  which leg, how far along it (0–1), what is met and with what
 * @typedef {{legs: Leg[], touch: Touch|null, pick: Stand, put: Stand, held: {position: Vec3, rotation: object}, size: Vec3, width: number, lean: number}} Cycle
 *   `held` — where the part is in the hand, told in the frame of the fingertips; `size` — of the part, and
 *   `width` of it between the fingers, mm
 */

/**
 * @param {Omit<import('./gripSurvey.js').HoldInput, 'part'|'straight'> & {
 *   straight: number, grips: import('./gripSurvey.js').Grip[], part: {ref: string, size: Vec3} & Stand, puts: Stand[],
 *   start: {joints: number[], picture: boolean}|null, maxTurn: number|null}} o
 *   `puts` — the ways the part may stand where it is put down; `start` — where the cycle begins and ends, null = only
 *   the carrying is asked; `maxTurn` — how far a joint may turn while the part is carried across, radians, null = any
 * @returns {Generator<void, {cycle: Cycle|null, leastTurn: number|null}>}  one step per piece of work, so that it can be stopped between;
 *   `cycle` null = no way to hold works at both places, or none turns that little; `leastTurn` — of the ways that hold at both, null = there is none
 */
export function* planCycle(o) {
  const { grips, part, puts, start, maxTurn } = o
  const joints0 = start?.joints ?? null
  const limits = o.arm.jointLimits
  const hold = (/** @type {Stand} */ at) => holdsAt({ ...o, part: { ref: part.ref, size: part.size, center: at.center, rotation: at.rotation } })
  const atPick = hold(part), atPuts = puts.map(hold)
  const lines = (attempts, grip) => [...attempts(grip)].flatMap(r => (r.line ? [r.line] : []))
  const boxAt = ({ center: c, rotation }) => ({ center: [c.x, c.y, c.z], axes: axesOf(rotation), half: [part.size.x / 2, part.size.y / 2, part.size.z / 2] })
  const [pickBox, ...putBoxes] = [part, ...puts].map(boxAt)

  /** What one move meets first, or null. `held` = with this part in the hand; `beside` = the part stands here meanwhile. */
  function moveMeets(from, to, { held, beside }) {
    const n = Math.max(1, Math.ceil(turnOf(from, to) / JOINT_STEP))
    for (let i = 0; i <= n; i++) {
      const posed = posedParts(o.arm.body, held ? [...o.tool, held] : o.tool, o.base, between(from, to, i / n))
      const { arm, tool } = posed.turning(0)
      const all = [...posed.fixed, ...arm, ...tool.filter(p => p.part !== HELD_PART)]
      const asked = { obstacles: o.obstacles, clearance: o.clearance, target: beside && { ref: part.ref, box: beside } }
      const hit = beside ? firstHit(asked, all, []) : firstHit(asked, [], all)
      if (hit) return { ...hit, at: i / n }
      if (!held) continue
      const inHand = tool.find(p => p.part === HELD_PART)
      const by = o.obstacles.find(b => touches(inHand, b.box, b.clearance ?? -RESTS_WITHIN))
      if (by) return { by: by.ref, part: HELD_PART, at: i / n }
    }
    return null
  }
  const known = new Map()
  const meets = (key, from, to, more) => {
    const k = `${key} ${from.join()} ${to.join()}`
    if (!known.has(k)) known.set(k, moveMeets(from, to, more))
    return known.get(k)
  }

  let furthest = null, leastTurn = null
  for (const lean of [...new Set(grips.map(g => g.lean))].sort((a, b) => a - b)) {
    const ways = []
    for (const grip of grips.filter(g => g.lean === lean)) {
      const ups = lines(atPick, grip)
      yield
      if (ups.length === 0) continue
      for (const [k, attempts] of atPuts.entries()) {
        const downs = lines(attempts, grip)
        yield
        for (const up of ups.map(l => (joints0 ? turnedNear(l, joints0, limits) : l))) for (const line of downs) {
          const near = [up.at(-1), joints0].filter(q => q !== null).map(q => turnedNear(line, q, limits))
          for (const down of near.length > 1 && turnOf(near[0].at(-1), near[1].at(-1)) < 1e-9 ? [near[0]] : near) {
            const across = turnOf(up.at(-1), down.at(-1))
            leastTurn = Math.min(leastTurn ?? Infinity, across)
            if (maxTurn !== null && across > maxTurn) continue
            ways.push({ grip, k, up, down, travel: across + (joints0 ? turnOf(joints0, up.at(-1)) + turnOf(down.at(-1), joints0) : 0) })
          }
        }
      }
    }
    for (const way of ways.sort((a, b) => a.travel - b.travel)) {
      const { grip, k, up, down } = way
      const above = up.at(-1), over = down.at(-1)
      const inFlange = heldInFlange(grip, part.size, o.handLength)
      const hits = [
        ...(joints0 ? [[LEG.TO_PART, () => meets('to', joints0, above, { held: null, beside: pickBox })]] : []),
        [LEG.CARRY, () => meets(`with ${grips.indexOf(grip)}`, above, over, { held: inFlange, beside: null })],
        ...(joints0 ? [[LEG.BACK, () => meets(`from ${k}`, over, joints0, { held: null, beside: putBoxes[k] })]] : []),
      ]
      let touch = null
      for (const [i, [phase, ask]] of hits.entries()) {
        const hit = ask()
        yield
        if (hit) { touch = { ...hit, phase, order: i + hit.at }; break }
      }
      if (touch === null) return { cycle: cycleOf(way, null), leastTurn }
      if (furthest === null || touch.order > furthest.touch.order) furthest = { way, touch }
    }
  }
  return { cycle: furthest && cycleOf(furthest.way, furthest.touch), leastTurn }

  /** @returns {Cycle} */
  function cycleOf({ grip, k, up, down }, touch) {
    const above = up.at(-1), over = down.at(-1), back = conj(gripFrame(grip))
    const legs = [
      ...(start?.picture ? [{ phase: LEG.PICTURE, points: [joints0] }] : []),
      ...(start ? [{ phase: LEG.TO_PART, points: [joints0, above] }] : []),
      { phase: LEG.DOWN, points: up.toReversed() },
      { phase: LEG.TAKE, points: [up[0]] },
      { phase: LEG.LIFT, points: up },
      { phase: LEG.CARRY, points: [above, over] },
      { phase: LEG.LOWER, points: down.toReversed() },
      { phase: LEG.LET_GO, points: [down[0]] },
      { phase: LEG.LEAVE, points: down },
      ...(start ? [{ phase: LEG.BACK, points: [over, joints0] }] : []),
    ]
    return { legs, pick: { center: part.center, rotation: part.rotation }, put: puts[k], lean: grip.lean,
      held: { position: rotateVec3(times(grip.tip, -1), back), rotation: back }, size: part.size,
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

/** The hand's turn as the part sees it: the jaw closes along X, the hand points along Z. */
const gripFrame = ({ closing, approach }) => quaternionFromBasis(closing, crossOf(approach, closing), approach)

/** The part in the hand as one more thing bolted to the flange, metres as every part of the arm. */
function heldInFlange(grip, size, handLength) {
  const back = conj(gripFrame(grip))
  const c = rotateVec3(times(grip.tip, -1), back)
  return { part: HELD_PART, round: false, rotation: back, center: [mmToM(c.x), mmToM(c.y), mmToM(c.z + handLength)], half: [size.x, size.y, size.z].map(s => mmToM(s / 2)) }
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
