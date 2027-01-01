/**
 * gripLoad: how hard each finger of a jaw has to press, or a cup has to suck, so that the part does not move in the
 * hand while it is carried (ADR-228, ADR-234). Pure.
 *
 * Each finger touches the part with a rectangle and can take a force along its face and a
 * twist about its normal, both from the same friction. How much of both at once is the limit
 * surface; it is taken as an ellipsoid (Howe and Cutkosky, "Practical Force-Motion Models for
 * Sliding Manipulation", 1996):
 *
 *     (f / μN)² + (τ / μNr)² = 1        r = the mean distance of the patch from its middle,
 *                                           which is where even pressure puts it
 *
 * Two fingers share the load as statics asks: half of the force and of the twist each, and what
 * tips the part between them as a pair of forces along the faces. A push along the closing
 * direction takes half of itself off one finger. Solved for N this is one line, so the answer is
 * the force that is needed, not only a yes.
 *
 * A cup is one contact, a ring of radius r, and what presses the part on it is the suction less what pulls
 * the part away, N = V − p. The same limit surface holds for it, and it can come off in one more way: the ring
 * is pressed on more on one side the more the load tips the part, and where nothing presses, air comes in. A line load of
 * N/2πr + M/πr²·cos θ is nothing at one point when
 *
 *     M = N·r / 2
 *
 * The suction that is needed is then p + the larger of √(f² + (τ/r)²)/μ and 2M/r. (The suction, the friction of a ring and
 * its limit in tipping are the three parts of the contact model in Mahler et al., "Dex-Net 3.0", 2018, where that
 * last limit is a constant of the cup's rubber; here it is where the ring lifts, which needs no such number.)
 *
 * The load is weight and inertia. The part stands for eight equal points that have its mass, its
 * middle and its moments of inertia, so a turning hand needs no formula of its own.
 *
 * Not in it: pressure that is not even (a soft pad presses more in its middle and twists sooner),
 * jerks and shaking, fingers that bend, a wet or an oily face; of a cup, a leak, a face that is not flat, and the give of its bellows.
 *
 * Units: metres, kilograms, seconds, newtons, radians; the cycle comes in mm.
 *
 * @module robotics/gripLoad
 */

import { forwardKinematics } from './urKinematics.js'
import { between, LEG, turnOf } from './cyclePath.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { mmToM } from '../domain/worldUnits.js'

const GRAVITY = 9.80665
/** Places along a move at which the load is asked, and how far to each side of one the way is followed to see it bend. */
const PLACES = 24
const NEAR = 1e-3

/** The mean distance of a rectangle's points from its middle, for sides `a` and `b`. */
export function meanRadius(a, b) {
  const p = a / 2, q = b / 2, d = Math.hypot(p, q)
  return (2 * p * q * d + p ** 3 * Math.log((q + d) / p) + q ** 3 * Math.log((p + d) / q)) / (6 * p * q)
}

/**
 * @typedef {{across: number, slide: number, twist: number, tip: number}} FingerLoad
 *   What one finger, or the cup, carries, N: `across` is taken off its pressing, `slide` and `twist` have to be held by friction; `tip`: what has to press for the cup's edge to stay on, 0 = a finger
 * @typedef {{phase: string, at: number, moving: FingerLoad[], still: FingerLoad[]}} LoadMoment
 *   `at`: how far along the leg, 0–1; one load for each finger, or one for the cup, `moving` as the arm goes there and `still` by the weight alone
 * @typedef {{force: number, slide: number, twist: number, tip: number, across: number, phase: string}} GripNeed
 *   `force`: what each finger has to press with, N, no margin in it; `slide` / `twist`: of the friction,
 *   what goes into holding against sliding and against turning, N; `phase`: which leg asks for it
 * @typedef {{phase: string, at: number, by: 'weight'|'motion', how: 'slides'|'peels'}} Slip
 *   The first moment the part does not stay: `weight` alone is too much there, or only the `motion` on top of it; it `slides`, or its edge `peels` off a cup, pulled straight off counted with that
 */

/**
 * What the fingers carry over the legs that have the part in the hand, moment by moment in the order they come.
 * On a straight way the even speeding up begins at once; from where it slows down is taken as its middle.
 * @param {object} o
 * @param {import('./cyclePath.js').Cycle} o.cycle
 * @param {object} o.dh  of the arm
 * @param {{x:number,y:number,z:number,w:number}} o.baseRotation
 * @param {{x:number,y:number,z:number}} o.middle  the centre of mass from the part's centre, in its own frame, mm
 * @param {number} o.mass  kg
 * @param {number} o.handLength  flange to fingertips, mm
 * @param {number|null} o.gripDepth  mm; null = a cup
 * @param {number|null} o.fingerWidth  mm; null = a cup
 * @param {number|null} [o.cupDiameter]  mm; null = a jaw
 * @param {{twist: number, tip: number}|null} [o.cups]  of cups in rows: how far out they hold, mm (`cupsReach`)
 * @param {Pick<import('../domain/robotMotion.js').RobotMotion, 'jointSpeed'|'jointAcceleration'|'lineAcceleration'>} o.motion
 * @returns {LoadMoment[]}
 */
export function loadsOnTheWay({ cycle, dh, baseRotation, middle, mass, handLength, gripDepth, fingerWidth, cupDiameter = null, cups = null, motion }) {
  const { held, size, width } = cycle
  // Everything in the frame of the flange: X closes, Z points out of the hand.
  const contact = [0, 0, mmToM(handLength - (gripDepth ?? 0) / 2)]
  const points = [1, -1].flatMap(x => [1, -1].flatMap(y => [1, -1].map(z => {
    const k = 1 / (2 * Math.sqrt(3))
    const p = rotateVec3({ x: middle.x + x * k * size.x, y: middle.y + y * k * size.y, z: middle.z + z * k * size.z }, held.rotation)
    return [mmToM(p.x + held.position.x), mmToM(p.y + held.position.y), mmToM(p.z + held.position.z + handLength)]
  })))
  const inHand = { x: 0, y: 1, z: 0 }, back = conj(held.rotation), across = rotateVec3(inHand, back)
  const face = Math.abs(across.x) * size.x + Math.abs(across.y) * size.y + Math.abs(across.z) * size.z
  const r = cupDiameter !== null ? mmToM(cupDiameter / 2) : meanRadius(mmToM(Math.min(fingerWidth, face)), mmToM(gripDepth))
  const down = rotateVec3({ x: 0, y: 0, z: -GRAVITY }, conj(baseRotation)), weight = [down.x, down.y, down.z]

  /** One moment: the hand's turn, and what each point of the part is sped up by, in the base's frame. */
  const loadsAt = (pose, speeding) => {
    let force = [0, 0, 0], twist = [0, 0, 0]
    points.forEach((p, i) => {
      const f = turnedBack(pose, sub(weight, speeding(i))).map(a => a * mass / points.length)
      force = add(force, f)
      twist = add(twist, cross(sub(p, contact), f))
    })
    // Of a cup, what presses the part on it helps as much as what pulls it away costs.
    if (cupDiameter !== null) return [{ across: force[2], slide: Math.hypot(force[0], force[1]), twist: Math.abs(twist[2]) / (cups ? mmToM(cups.twist) : r), tip: 2 * Math.hypot(twist[0], twist[1]) / (cups ? mmToM(cups.tip) : r) }]
    // A twist that tips the closing line is held by two opposite forces along the faces, `width` apart.
    const tip = [0, twist[2] / mmToM(width), -twist[1] / mmToM(width)]
    return [1, -1].map(side => ({ across: Math.abs(force[0]) / 2, slide: Math.hypot(force[1] / 2 + side * tip[1], force[2] / 2 + side * tip[2]), twist: Math.abs(twist[0]) / 2 / r, tip: 0 }))
  }
  /** @type {LoadMoment[]} */
  const moments = []
  const ask = (pose, speeding, phase, at) => moments.push({ phase, at, moving: loadsAt(pose, speeding), still: loadsAt(pose, () => [0, 0, 0]) })

  for (const { phase, points: way } of cycle.legs) {
    if (phase === LEG.LIFT || phase === LEG.LOWER) {
      const pose = forwardKinematics(dh, way[0]), along = [pose[2], pose[6], pose[10]]
      // The hand is drawn back to lift and goes forward to set down; it slows down against the way it goes.
      const goes = phase === LEG.LIFT ? -1 : 1
      for (const [sign, at] of [[goes, 0], [-goes, 0.5]]) ask(pose, () => along.map(a => a * sign * mmToM(motion.lineAcceleration)), phase, at)
    } else if (phase === LEG.CARRY) {
      const [from, to] = way, turn = turnOf(from, to)
      if (turn === 0) continue
      // Of the way, 0–1: how fast it may go, how fast it speeds up, and where it has come up to speed.
      const top = motion.jointSpeed * DEG / turn, up = motion.jointAcceleration * DEG / turn, ramp = Math.min(0.5, top * top / (2 * up))
      const placeOf = s => { const pose = forwardKinematics(dh, between(from, to, s)); return { pose, at: points.map(p => placed(pose, p)) } }
      const askAt = (s, speed, sped) => {
        const before = placeOf(s - NEAR), here = placeOf(s), after = placeOf(s + NEAR)
        ask(here.pose, i => here.at[i].map((x, k) => (after.at[i][k] - before.at[i][k]) / (2 * NEAR) * sped
          + (after.at[i][k] - 2 * x + before.at[i][k]) / NEAR ** 2 * speed * speed), phase, s)
      }
      for (let i = 0; i <= PLACES; i++) {
        const s = i / PLACES, toEnd = Math.min(s, 1 - s)
        if (toEnd < ramp) askAt(s, Math.sqrt(2 * up * toEnd), s < 0.5 ? up : -up)
        else askAt(s, Math.min(top, Math.sqrt(2 * up * ramp)), 0)
      }
      // Where it is fastest and still speeding up, or already slowing down.
      askAt(ramp, Math.sqrt(2 * up * ramp), up)
      askAt(1 - ramp, Math.sqrt(2 * up * ramp), -up)
      const first = moments.findIndex(m => m.phase === phase)
      moments.push(...moments.splice(first).sort((a, b) => a.at - b.at))
    }
  }
  return moments
}

const needOf = (/** @type {FingerLoad} */ { across, slide, twist, tip }, /** @type {number} */ friction) => across + Math.max(Math.hypot(slide, twist) / friction, tip)
const mostOf = (/** @type {FingerLoad[]} */ loads, /** @type {number} */ friction) => Math.max(...loads.map(l => needOf(l, friction)))

/** The most a grip has to do on the way. @param {LoadMoment[]} moments @param {number} friction @returns {GripNeed} */
export function gripNeeded(moments, friction) {
  const [{ load, phase }] = moments.flatMap(m => m.moving.map(load => ({ load, phase: m.phase }))).sort((a, b) => needOf(b.load, friction) - needOf(a.load, friction))
  return { force: needOf(load, friction), slide: load.slide, twist: load.twist, tip: load.tip, across: load.across, phase }
}

/** Where the part first does not stay in fingers that press this hard, or null. @param {LoadMoment[]} moments @param {{force: number, friction: number}} hold @returns {Slip|null} */
export function slipOn(moments, { force, friction }) {
  const m = moments.find(m => mostOf(m.moving, friction) > force || mostOf(m.still, friction) > force)
  if (!m) return null
  const by = mostOf(m.still, friction) > force ? 'weight' : 'motion', loads = by === 'weight' ? m.still : m.moving
  return { phase: m.phase, at: m.at, by, how: loads.some(l => l.across + l.tip > force) ? 'peels' : 'slides' }
}

/**
 * The least friction with which fingers that press this hard keep the part, and which leg asks for it.
 * `Infinity`: with no friction, for the part pushes one finger away.
 * @param {LoadMoment[]} moments @param {number} force
 * @returns {{friction: number, phase: string}}
 */
export function leastFriction(moments, force) {
  return moments.map(({ phase, moving }) => ({ phase, friction: Math.max(...moving.map(l => frictionOf(l, force))) })).reduce((a, b) => (b.friction > a.friction ? b : a))
}
/** The least friction with which the weight alone can be picked up. @param {LoadMoment[]} moments @param {number} force */
export const leastToLift = (moments, force) => Math.max(...moments[0].still.map(l => frictionOf(l, force)))
const frictionOf = ({ across, slide, twist, tip }, force) => (force > across && force >= across + tip ? Math.hypot(slide, twist) / (force - across) : Infinity)

const DEG = Math.PI / 180
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const add = (a, b) => a.map((x, i) => x + b[i])
const sub = (a, b) => a.map((x, i) => x - b[i])
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
/** A point of the flange in the base's frame; `m` as `forwardKinematics` gives it. */
const placed = (m, p) => [0, 4, 8].map(r => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2] + m[r + 3])
/** A direction of the base's frame as the flange has it. */
const turnedBack = (m, a) => [0, 1, 2].map(c => m[c] * a[0] + m[4 + c] * a[1] + m[8 + c] * a[2])
