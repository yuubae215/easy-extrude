/**
 * armBody — the arm as volumes: the cylinders the app draws, posed by the joints,
 * and whether they touch a box (ADR-197 S2). Pure, THREE-free.
 *
 * The thickness is the DRAWN skeleton's (`public/robot/skeleton_*.urdf`), read out
 * of the URDF rather than copied, so the judged arm and the arm on screen are one
 * arm. `core/` judges the same links as lines of zero thickness (ADR-145): the two
 * can disagree, and this one is the stricter.
 *
 * A cylinder is judged by two questions, and touches only if BOTH say so: is its
 * capsule within reach of the box, and is there no direction in which the cylinder
 * and the box lie apart. Either "no" is a proof, so a real contact is never missed.
 * The last direction asked is between the nearest points found by going back and
 * forth, which leaves false contacts within a few mm (3.4 at worst in 20 000 random pairs). The width of a
 * cylinder is its own, not a box's around it, so turning it changes nothing.
 *
 * Units: meters inside the URDF, millimetres for everything posed in the world.
 *
 * @module robotics/armBody
 */

import { parseUrdfChain, restPoseToQ, MalformedUrdf } from './UrdfChain.js'
import { quatFromAxisAngle, quatFromRpy, quatMul, quatRotateVec } from './Kinematics.js'
import { mToMM } from '../domain/worldUnits.js'

/** x, y, z. @typedef {number[]} V3 */
/** @typedef {{x:number,y:number,z:number,w:number}} Quat */
/** A box in the world, mm: centre, unit axes, half extents along them.
 *  @typedef {{center: V3, axes: [V3, V3, V3], half: V3}} WorldBox */
/** A part of the arm or tool, in its link's frame, METERS. `round` = a cylinder along its own +Z.
 *  @typedef {{part: string, center: V3, rotation: Quat, half: V3, round: boolean}} LocalPart */
/** @typedef {WorldBox & {part: string, round: boolean}} WorldPart */

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })

const attr = (el, name) => el?.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`))?.[1] ?? null
const nums = (s) => (s ?? '0 0 0').trim().split(/\s+/).map(Number)

/**
 * Read the arm's joints and drawn cylinders from its skeleton URDF.
 *
 * The ROOT link's cylinder is left out: it stands on whatever the robot is mounted
 * on, so it would always touch it, and no joint moves it (ADR-145 leaves the same
 * link out). It is handed back apart, as `stand`, for whoever draws the arm elsewhere.
 *
 * @param {string} urdfText
 * @param {Record<string, number>} restPose  joint name → angle (rad)
 * @returns {{chain: {joints: object[]}, links: LocalPart[][], stand: LocalPart[], rest: number[]}}
 *   `links[i]` = the parts carried by joint i
 */
export function armBodyFromUrdf(urdfText, restPose) {
  const chain = parseUrdfChain(urdfText)
  const childOf = new Map([...urdfText.matchAll(/<joint\b([^>]*)>([\s\S]*?)<\/joint>/g)]
    .map(([, head, body]) => [attr(head, 'name'), attr(body.match(/<child\b[^>]*>/)?.[0], 'link')]))
  const partsOf = new Map([...urdfText.matchAll(/<link\b([^>]*)>([\s\S]*?)<\/link>/g)]
    .map(([, head, body]) => [attr(head, 'name'), cylindersOf(attr(head, 'name'), body)]))
  const links = chain.joints.map(j => partsOf.get(childOf.get(j.name)) ?? [])
  if (!links.some(l => l.length)) throw new MalformedUrdf('armBodyFromUrdf: the URDF draws no cylinder on any moving link — there is no arm to judge')
  const moved = new Set(childOf.values())
  const stand = [...partsOf].filter(([link]) => !moved.has(link)).flatMap(([, parts]) => parts)
  return { chain, links, stand, rest: restPoseToQ(chain, restPose) }
}

/** @returns {LocalPart[]} */
function cylindersOf(link, body) {
  return [...body.matchAll(/<visual\b[^>]*>([\s\S]*?)<\/visual>/g)].flatMap(([, visual]) => {
    const cyl = visual.match(/<cylinder\b[^>]*>/)?.[0]
    if (!cyl) throw new MalformedUrdf(`armBodyFromUrdf: link "${link}" draws something other than a cylinder — the skeleton is cylinders only`)
    const origin = visual.match(/<origin\b[^>]*>/)?.[0]
    const [r, p, y] = nums(attr(origin, 'rpy'))
    const radius = Number(attr(cyl, 'radius'))
    return [{
      part: link,
      center: /** @type {V3} */ (nums(attr(origin, 'xyz'))),
      rotation: quatFromRpy(r, p, y),
      half: /** @type {V3} */ ([radius, radius, Number(attr(cyl, 'length')) / 2]),
      round: true,
    }]
  })
}

/**
 * The drawn tool (`robotTool.toolParts`) as parts of the last link.
 * @param {ReturnType<typeof import('../domain/robotTool.js').toolParts>} parts
 * @returns {LocalPart[]}
 */
export function toolBody(parts) {
  return parts.map(p => ({
    part: `tool ${p.part}`,
    center: /** @type {V3} */ ([...p.center]),
    rotation: IDENTITY,
    half: /** @type {V3} */ (p.shape === 'cylinder' ? [p.size[0], p.size[0], p.size[1] / 2] : p.size.map(s => s / 2)),
    round: p.shape === 'cylinder',
  }))
}

const v = (a) => ({ x: a[0], y: a[1], z: a[2] })
const arr = (a) => /** @type {V3} */ ([a.x, a.y, a.z])

/** @param {Quat} q @returns {[V3, V3, V3]} */
export function axesOf(q) {
  return [arr(quatRotateVec(q, v([1, 0, 0]))), arr(quatRotateVec(q, v([0, 1, 0]))), arr(quatRotateVec(q, v([0, 0, 1])))]
}

/** A part of a link, in the world, mm. @returns {WorldPart} */
function placed(/** @type {LocalPart} */ p, /** @type {V3} */ pos, /** @type {Quat} */ quat) {
  const c = quatRotateVec(quat, v(p.center.map(mToMM)))
  return { part: p.part, round: p.round, half: /** @type {V3} */ (p.half.map(mToMM)),
    center: /** @type {V3} */ ([pos[0] + c.x, pos[1] + c.y, pos[2] + c.z]), axes: axesOf(quatMul(quat, p.rotation)) }
}

/** What the arm stands on and no joint moves: drawn, never judged.
 *  @param {ReturnType<typeof armBodyFromUrdf>} arm @param {{position: {x:number,y:number,z:number}, rotation: Quat}} base */
export function standingParts(arm, base) {
  return arm.stand.map(p => placed(p, arr(base.position), base.rotation))
}

/**
 * Every part of the arm and its tool in the world, mm, for one joint vector.
 * @param {ReturnType<typeof armBodyFromUrdf>} arm
 * @param {LocalPart[]} tool
 * @param {{position: {x:number,y:number,z:number}, rotation: Quat}} base  world pose of the base, mm
 * @param {number[]} q
 * @returns {{fixed: WorldPart[], turning: (roll: number) => {arm: WorldPart[], tool: WorldPart[]}}}
 *   `fixed` = what the last joint does not carry; `turning(roll)` = what it does, the
 *   joint turned `roll` further — so one solution answers for every turn of the hand
 */
export function posedParts(arm, tool, base, q) {
  let pos = arr(base.position)
  let quat = base.rotation
  const placeAt = (/** @type {Quat} */ quat) => (/** @type {LocalPart} */ p) => placed(p, pos, quat)
  const fixed = []
  const last = arm.chain.joints.findLastIndex(j => j.type !== 'fixed')
  let k = 0
  const step = (/** @type {number} */ i, /** @type {number} */ more) => {
    const j = arm.chain.joints[i]
    const o = quatRotateVec(quat, v((j.origin?.xyz ?? [0, 0, 0]).map(mToMM)))
    pos = [pos[0] + o.x, pos[1] + o.y, pos[2] + o.z]
    if (j.origin?.rpy) quat = quatMul(quat, quatFromRpy(...j.origin.rpy))
    if (j.type !== 'fixed') quat = quatMul(quat, quatFromAxisAngle(j.axis, q[k++] + more))
    return arm.links[i].map(placeAt(quat))
  }
  for (let i = 0; i < last; i++) fixed.push(...step(i, 0))
  const at = { pos, quat, k }
  return { fixed, turning: (roll) => {
    ({ pos, quat, k } = at)
    const links = []
    for (let i = last; i < arm.chain.joints.length; i++) links.push(...step(i, i === last ? roll : 0))
    return { arm: links, tool: tool.map(placeAt(quat)) }
  } }
}

/** True when turning the last joint changes nothing: every part it carries is a cylinder on its axis (+Z of the flange). */
export function looksTheSameTurned(arm, tool) {
  const last = arm.chain.joints.findLastIndex(j => j.type !== 'fixed')
  const onAxis = (/** @type {LocalPart} */ p) => p.round && Math.hypot(p.center[0], p.center[1]) < 1e-9 && Math.abs(Math.abs(axesOf(p.rotation)[2][2]) - 1) < 1e-9
  return Math.abs(Math.abs(arm.chain.joints[last].axis[2]) - 1) < 1e-9 && [...arm.links.slice(last).flat(), ...tool].every(onAxis)
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/**
 * Does the part come within `clearance` of the box? Touching counts.
 * @param {WorldPart} part
 * @param {WorldBox} box
 * @param {number} [clearance]  mm
 */
export function touches(part, box, clearance = 0) {
  return spheresMeet(part, box, clearance) && boxesTouch(part, box, clearance) && (!part.round || capsuleTouches(part, box, clearance))
}

/** The cheapest proof first: the balls around the two lie apart. */
function spheresMeet(a, b, clearance) {
  const x = b.center[0] - a.center[0], y = b.center[1] - a.center[1], z = b.center[2] - a.center[2]
  const r = Math.sqrt(dot(a.half, a.half)) + Math.sqrt(dot(b.half, b.half)) + clearance
  return x * x + y * y + z * z <= r * r
}

/**
 * No part of the arm or its tool is ever farther than this from the base, mm: every
 * link stretched out in one line. A thing beyond it cannot be touched in any pose.
 * @param {ReturnType<typeof armBodyFromUrdf>} arm
 * @param {LocalPart[]} tool
 */
export function farthestOf(arm, tool) {
  let out = 0
  let far = 0
  const outer = (/** @type {LocalPart} */ p) => Math.hypot(...p.center) + Math.hypot(...p.half)
  arm.chain.joints.forEach((j, i) => {
    out += Math.hypot(...(j.origin?.xyz ?? [0, 0, 0]))
    far = Math.max(far, ...arm.links[i].map(p => out + outer(p)))
  })
  return mToMM(Math.max(far, ...tool.map(p => out + outer(p))))
}

/**
 * Is there NO direction, of those asked, in which the two lie apart? A box is asked by
 * its face normals and edge pairs; a cylinder by its axis, across it, toward the box, and
 * between the nearest points.
 */
function boxesTouch(a, b, clearance) {
  const d = [b.center[0] - a.center[0], b.center[1] - a.center[1], b.center[2] - a.center[2]]
  const apart = (axis) => {
    const len = Math.sqrt(dot(axis, axis))
    if (len < 1e-9) return false   // parallel edges: the face normals already asked this
    let r = clearance * len
    for (let i = 0; i < 3; i++) r += b.half[i] * Math.abs(dot(b.axes[i], axis))
    if (a.round) {
      const along = dot(a.axes[2], axis)
      r += a.half[2] * Math.abs(along) + a.half[0] * Math.sqrt(Math.max(0, len * len - along * along))
    } else for (let i = 0; i < 3; i++) r += a.half[i] * Math.abs(dot(a.axes[i], axis))
    return Math.abs(dot(d, axis)) > r + 1e-9
  }
  if (b.axes.some(apart)) return false
  if (a.round) {
    const w = a.axes[2]
    const along = dot(d, w)
    return !(apart(w) || apart(d.map((x, i) => x - along * w[i])) || b.axes.some(y => apart(cross(w, y))) || apartAtNearest(a, b, clearance, apart))
  }
  if (a.axes.some(apart)) return false
  return !a.axes.some(x => b.axes.some(y => apart(cross(x, y))))
}

/**
 * Go back and forth between the nearest point of the box and of the cylinder; the
 * line between them turns toward the direction that separates the two, if one does.
 * Only a direction that `apart` proves counts, so stopping early errs to "touches".
 */
function apartAtNearest(cyl, box, clearance, apart) {
  let p = cyl.center
  for (let k = 0; k < NEAREST_ROUNDS; k++) {
    const onBox = nearestIn(box, p, inBox(box))
    p = nearestIn(cyl, onBox, inCylinder(cyl))
    const gap = p.map((x, i) => x - onBox[i])
    if (Math.hypot(...gap) <= clearance + 1e-6) return false
    if (apart(gap)) return true
  }
  return false
}
const NEAREST_ROUNDS = 40
const inBox = ({ half }) => (/** @type {number[]} */ l) => l.map((x, i) => Math.min(half[i], Math.max(-half[i], x)))
const inCylinder = (/** @type {{half: number[]}} */ { half: [radius, , along] }) => (/** @type {number[]} */ l) => {
  const h = Math.hypot(l[0], l[1]), s = h > radius ? radius / h : 1
  return [l[0] * s, l[1] * s, Math.min(along, Math.max(-along, l[2]))]
}

/** Where a part comes nearest to a box, or a place in both: to point at, not to judge by. @param {WorldPart} part @param {WorldBox} box @returns {V3} */
export function placeBetween(part, box) {
  let p = part.center, onBox = p
  for (let k = 0; k < NEAREST_ROUNDS; k++) {
    onBox = nearestIn(box, p, inBox(box))
    p = nearestIn(part, onBox, (part.round ? inCylinder : inBox)(part))
  }
  return /** @type {V3} */ (p.map((x, i) => (x + onBox[i]) / 2))
}

/** `p` in the body's own axes, moved by `clamp`, back in the world. */
function nearestIn({ center, axes }, p, clamp) {
  const l = clamp(axes.map(a => dot(a, p.map((x, i) => x - center[i]))))
  return [0, 1, 2].map(i => center[i] + axes[0][i] * l[0] + axes[1][i] * l[1] + axes[2][i] * l[2])
}

/** The cylinder's axis segment against the box; the distance is convex along it. */
function capsuleTouches(part, box, clearance) {
  const [, , w] = part.axes
  const at = (t) => {
    const p = [0, 1, 2].map(i => part.center[i] + w[i] * t - box.center[i])
    return Math.hypot(...box.axes.map((ax, i) => Math.max(0, Math.abs(dot(p, ax)) - box.half[i])))
  }
  let lo = -part.half[2]
  let hi = part.half[2]
  for (let i = 0; i < 40; i++) {
    const m1 = lo + (hi - lo) / 3
    const m2 = hi - (hi - lo) / 3
    if (at(m1) <= at(m2)) hi = m2
    else lo = m1
  }
  return at((lo + hi) / 2) <= part.half[0] + clearance + 1e-6
}
