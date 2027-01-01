/**
 * pickSpread — the same pick over and over, each time a little beside where it was meant: how often
 * does it work (ADR-230)? Pure; the same seed gives the same picks.
 *
 * What differs from pick to pick is where the hand comes to beside the part (what the camera, the
 * calibration and the arm miss by, together) and the friction. Each is drawn from a normal
 * distribution, as pose error is put on a planned grasp to see whether it still holds (Weisz and
 * Allen, "Pose Error Robust Grasping from Contact Wrench Space Metrics", 2012): how well the planned
 * hold does says little about how well it does a little beside.
 *
 * Of each pick it is asked, in the order it would show:
 *
 *   1. the open hand comes straight in: does it touch the part, or a thing beside it?
 *   2. are the fingers on the part at all?
 *   3. does the friction carry it all the way with the part lying so in the hand (`gripLoad`)?
 *
 * And of those that work: does it lie flat in the fingers? Two forces hold a part only along the line
 * between them, and only while that line is inside the friction cone of both faces (Nguyen,
 * "The Synthesis of Force-Closure Grasps in the Plane", 1985). A crooked part touches with two edges, across from each
 * other: `along` beside `width` away. Is that line outside the cone, the part turns until it lies
 * flat; inside it, it is wedged on the edges (`staysCrooked`). That is no loss: what overcomes the wedge
 * lets the part slide on the edges, and sliding it turns flat. But it may be put down as crooked as it is.
 *
 * Not in it: a part that is pushed or turned by what lies round it, a thing that gives way when it
 * is touched, the arm (only the hand is moved aside), and the way after the lift, which is asked with the part as it was meant.
 *
 * Units: mm, radians; the frame is that of the fingertips: X closes, Z points out of the hand.
 *
 * @module robotics/pickSpread
 */

import { axesOf, touches } from './armBody.js'
import { slipOn } from './gripLoad.js'
import { LINE_STEP_MM } from './approachSurvey.js'
import { lotsFrom, normalFrom } from './lots.js'
import { quatMul, rotateVec3 } from '../domain/rotateVec3.js'
import { mToMM } from '../domain/worldUnits.js'

/** So many picks: a share is then known to about ±4 % (one standard deviation, at the worst). */
export const PICKS = 200
/** After so many of them it can be stopped. */
const AT_ONCE = 20
/** The friction is never drawn lower. */
const LEAST_FRICTION = 0.01
const DEG = Math.PI / 180

/** What became of one pick. */
export const PICK = Object.freeze({ OK: 'ok', LANDS: 'lands', TOUCHES: 'touches', MISSES: 'misses', WEAK: 'weak' })

const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const less = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const vec = ([x, y, z]) => ({ x, y, z })
const arr = ({ x, y, z }) => [x, y, z]
const clamp = (x, low, high) => Math.min(high, Math.max(low, x))

/**
 * How crooked the part stays between the fingers in one of the two directions along their faces, radians; 0 = it lies flat.
 * @param {number} tilt    how crooked it is when they come to it
 * @param {number} along   how long finger and part touch that way, mm
 * @param {number} width   of the part between the fingers, mm
 * @param {number} friction
 * @param {number} give    how far the finger's face gives way, mm
 */
export function staysCrooked(tilt, along, width, friction, give) {
  // It turns for as long as the line between the edges is outside the cone, and stays where that comes inside.
  const stays = Math.min(Math.abs(tilt), Math.atan(friction) - Math.atan(along / width))
  return stays <= 0 || along * Math.tan(stays) <= give ? 0 : stays
}

/**
 * @param {object} o
 * @param {import('./cyclePath.js').Cycle} o.cycle  as it was meant
 * @param {object[]} o.tool       `armBody.toolBody(...)`, the jaw open
 * @param {object[]} [o.closing]  the same over all of its closing, where that takes more room (ADR-266)
 * @param {number} o.handLength   mm
 * @param {number} o.gripDepth    mm
 * @param {number} o.fingerWidth  mm
 * @param {{force: number, friction: number}} o.hold
 * @param {{place: number, turn: number, friction: number, give: number}} o.spread  standard deviations: of the place along each axis, mm; of the turn about each axis, degrees; of the friction
 * @param {{box: object, clearance?: number}[]} o.obstacles  in the world, without the part
 * @param {(held: object, across: number, depth: number) => import('./gripLoad.js').LoadMoment[]} o.loadsOf  what the way asks of the fingers with the part lying so in the hand, on so much of their width and depth
 * @param {number} o.seed
 * @returns {Generator<void, {picks: number, ok: number, crooked: number, most: number, lost: Record<string, number>}>}  `crooked`: how many of those that work may be put down crooked, and by how much at the `most`, degrees
 */
export function* pickAgain({ cycle, tool, closing = tool, handLength, gripDepth, fingerWidth, hold, spread, obstacles, loadsOf, seed }) {
  const { held, size, width, pick, straight } = cycle
  const back = conj(held.rotation), half = [size.x / 2, size.y / 2, size.z / 2]
  // Everything as the hand would see it from where it is meant to be.
  const turned = quatMul(pick.rotation, back), at = less(pick.center, rotateVec3(held.position, turned)), toHand = conj(turned)
  const seen = (box) => ({ ...box, center: arr(rotateVec3(less(vec(box.center), at), toHand)), axes: box.axes.map(a => arr(rotateVec3(vec(a), toHand))) })
  const part = { part: 'part', round: false, center: arr(held.position), axes: axesOf(held.rotation), half }
  const fromTips = (/** @type {object[]} */ of) => of.map(p => ({ part: p.part, round: p.round, center: { x: mToMM(p.center[0]), y: mToMM(p.center[1]), z: mToMM(p.center[2]) - handLength }, rotation: p.rotation, half: p.half.map(mToMM) }))
  const hand = fromTips(tool), swept = fromTips(closing)
  const wide = Math.max(...swept.map(p => Math.hypot(...arr(p.center)) + Math.hypot(...p.half))) + 5 * spread.place + 50
  const steps = Math.max(1, Math.ceil(straight / LINE_STEP_MM)), near = { part: 'near', round: false, axes: axesOf({ x: 0, y: 0, z: 0, w: 1 }), center: [0, 0, -straight / 2], half: [wide, wide, wide + straight / 2] }
  const beside = obstacles.filter(o => o.clearance === undefined).map(o => seen(o.box)).filter(b => touches(near, b, 0))
  const extent = (axis) => { const a = rotateVec3(axis, back); return Math.abs(a.x) * size.x + Math.abs(a.y) * size.y + Math.abs(a.z) * size.z }
  const face = { y: extent({ x: 0, y: 1, z: 0 }), z: extent({ x: 0, y: 0, z: 1 }) }

  const lot = normalFrom(lotsFrom(seed)), result = { picks: PICKS, ok: 0, crooked: 0, most: 0, lost: {} }
  for (let i = 1; i <= PICKS; i++) {
    const off = { x: lot() * spread.place, y: lot() * spread.place, z: lot() * spread.place }
    const turn = turnBy({ x: lot() * spread.turn * DEG, y: lot() * spread.turn * DEG, z: lot() * spread.turn * DEG })
    const { is, crooked } = pickOnce(off, turn, Math.max(LEAST_FRICTION, hold.friction + lot() * spread.friction))
    if (is !== PICK.OK) result.lost[is] = (result.lost[is] ?? 0) + 1
    else { result.ok++; if (crooked) result.crooked++; result.most = Math.max(result.most, crooked / DEG) }
    if (i % AT_ONCE === 0) yield
  }
  return result

  function pickOnce(off, turn, friction) {
    for (let k = steps; k >= 0; k--) {
      const posed = (/** @type {typeof hand} */ of) => of.map(p => ({ ...p, center: arr(add(off, rotateVec3({ ...p.center, z: p.center.z - straight * k / steps }, turn))), axes: axesOf(quatMul(turn, p.rotation)) }))
      if (posed(hand).some(p => touches(p, part))) return { is: PICK.LANDS, crooked: 0 }
      if (posed(swept).some(p => beside.some(b => touches(p, b)))) return { is: PICK.TOUCHES, crooked: 0 }
    }
    // From here on as the hand sees it that stands aside.
    const seenTurned = conj(turn), middle = rotateVec3(less(held.position, off), seenTurned), normal = rotateVec3({ x: 1, y: 0, z: 0 }, seenTurned)
    const from = Math.max(-fingerWidth, middle.y * 2 - face.y) / 2, to = Math.min(fingerWidth, middle.y * 2 + face.y) / 2
    const across = to - from, depth = Math.min(gripDepth - (middle.z - held.position.z), face.z)
    if (across <= 0 || depth <= 0) return { is: PICK.MISSES, crooked: 0 }
    // The jaw brings the part to its middle and turns it flat, or nearly: too little is left to change the load.
    const lies = { position: { x: held.position.x, y: middle.y - (from + to) / 2, z: middle.z }, rotation: quatMul(quatMul(shortestTurn(normal), seenTurned), held.rotation) }
    if (slipOn(loadsOf(lies, across, depth), { force: hold.force, friction })) return { is: PICK.WEAK, crooked: 0 }
    const about = (side, along) => staysCrooked(Math.atan2(side, normal.x), along, width, friction, spread.give)
    return { is: PICK.OK, crooked: Math.max(about(normal.y, across), about(normal.z, depth)) }
  }
}

/** A turn told as an axis times its angle. */
function turnBy(v) {
  const angle = Math.hypot(v.x, v.y, v.z)
  if (angle === 0) return { x: 0, y: 0, z: 0, w: 1 }
  const s = Math.sin(angle / 2) / angle
  return { x: v.x * s, y: v.y * s, z: v.z * s, w: Math.cos(angle / 2) }
}

/** The shortest turn that brings a direction to X. */
function shortestTurn({ x, y, z }) {
  const angle = Math.acos(clamp(x, -1, 1)), side = Math.hypot(y, z)
  return side === 0 ? turnBy({ x: 0, y: 0, z: 0 }) : turnBy({ x: 0, y: z * angle / side, z: -y * angle / side })
}
