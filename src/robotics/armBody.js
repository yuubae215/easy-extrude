/**
 * armBody — the arm as volumes: the cylinders the app draws, posed by the joints,
 * and whether they touch a box (ADR-197 S2). Pure, THREE-free.
 *
 * The thickness is the DRAWN skeleton's (`public/robot/skeleton_*.urdf`), read out
 * of the URDF rather than copied, so the judged arm and the arm on screen are one
 * arm. `core/` judges the same links as lines of zero thickness (ADR-145): the two
 * can disagree, and this one is the stricter.
 *
 * A cylinder is judged by two shapes that both contain it — its capsule and its
 * bounding box — and touches only if BOTH touch. That is tighter than either and
 * never misses a real contact. (It can report one that is not there, by a few mm
 * at a rim.)
 *
 * Units: meters inside the URDF, millimetres for everything posed in the world.
 *
 * @module robotics/armBody
 */

import { parseUrdfChain, restPoseToQ, MalformedUrdf } from './UrdfChain.js'
import { quatFromAxisAngle, quatFromRpy, quatMul, quatRotateVec } from './Kinematics.js'
import { mToMM } from '../domain/worldUnits.js'

/** @typedef {[number, number, number]} V3 */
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
 * link out).
 *
 * @param {string} urdfText
 * @param {Record<string, number>} restPose  joint name → angle (rad)
 * @returns {{chain: {joints: object[]}, links: LocalPart[][], rest: number[]}}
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
  return { chain, links, rest: restPoseToQ(chain, restPose) }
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

/**
 * Every part of the arm and its tool in the world, mm, for one joint vector.
 * @param {ReturnType<typeof armBodyFromUrdf>} arm
 * @param {LocalPart[]} tool
 * @param {{position: {x:number,y:number,z:number}, rotation: Quat}} base  world pose of the base, mm
 * @param {number[]} q
 * @returns {{arm: WorldPart[], tool: WorldPart[]}}
 */
export function posedParts(arm, tool, base, q) {
  let pos = arr(base.position)
  let quat = base.rotation
  const place = (/** @type {LocalPart} */ p) => {
    const c = quatRotateVec(quat, v(p.center.map(mToMM)))
    return { part: p.part, round: p.round, half: /** @type {V3} */ (p.half.map(mToMM)),
      center: /** @type {V3} */ ([pos[0] + c.x, pos[1] + c.y, pos[2] + c.z]), axes: axesOf(quatMul(quat, p.rotation)) }
  }
  const out = []
  let k = 0
  arm.chain.joints.forEach((j, i) => {
    const o = quatRotateVec(quat, v((j.origin?.xyz ?? [0, 0, 0]).map(mToMM)))
    pos = [pos[0] + o.x, pos[1] + o.y, pos[2] + o.z]
    if (j.origin?.rpy) quat = quatMul(quat, quatFromRpy(...j.origin.rpy))
    if (j.type !== 'fixed') quat = quatMul(quat, quatFromAxisAngle(j.axis, q[k++]))
    out.push(...arm.links[i].map(place))
  })
  return { arm: out, tool: tool.map(place) }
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
  return boxesTouch(part, box, clearance) && (!part.round || capsuleTouches(part, box, clearance))
}

/** Separating axes of two boxes (3 + 3 face normals, 9 edge pairs). */
function boxesTouch(a, b, clearance) {
  const d = [b.center[0] - a.center[0], b.center[1] - a.center[1], b.center[2] - a.center[2]]
  const apart = (axis) => {
    const len = Math.sqrt(dot(axis, axis))
    if (len < 1e-9) return false   // parallel edges: the face normals already asked this
    let r = clearance * len
    for (let i = 0; i < 3; i++) r += a.half[i] * Math.abs(dot(a.axes[i], axis)) + b.half[i] * Math.abs(dot(b.axes[i], axis))
    return Math.abs(dot(d, axis)) > r + 1e-9
  }
  if (b.axes.some(apart) || a.axes.some(apart)) return false
  return !a.axes.some(x => b.axes.some(y => apart(cross(x, y))))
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
