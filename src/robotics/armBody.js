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
import { convexMeet, solidOf } from './convexMeet.js'
import { mToMM } from '../domain/worldUnits.js'

/** x, y, z. @typedef {number[]} V3 */
/** @typedef {{x:number,y:number,z:number,w:number}} Quat */
/** A box in the world, mm: centre, unit axes, half extents along them.
 *  @typedef {{center: V3, axes: [V3, V3, V3], half: V3}} WorldBox */
/** A part of the arm or tool, in its link's frame, METERS. `round` = a cylinder along its own +Z.
 *  @typedef {{part: string, center: V3, rotation: Quat, half: V3, round: boolean}} LocalPart */
/** `body`: which rigid body it belongs to, counted from the base: -1 = what stands, i = what movable joint i carries (the tool and what it holds go with the last); none = a thing that is not of the arm.
 *  @typedef {WorldBox & {part: string, round: boolean, body?: number}} WorldPart */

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
 * @returns {{chain: {joints: object[]}, links: LocalPart[][], stand: LocalPart[], rest: number[], builtIn: Set<string>}}
 *   `links[i]` = the parts carried by joint i; `builtIn` = the pairs of parts that lie in each other however the arm stands (`selfHit`)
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
  const arm = { chain, links, stand, rest: restPoseToQ(chain, restPose), builtIn: new Set() }
  return { ...arm, builtIn: alwaysMeeting(arm) }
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
  // `quatRotateVec` of each axis with the zeros left out: it is asked for every part of every pose.
  const { x, y, z, w } = q, x2 = 2 * x, y2 = 2 * y, z2 = 2 * z
  return [
    [1 - y * y2 - z * z2, w * z2 + x * y2, x * z2 - w * y2],
    [y * x2 - w * z2, 1 - z * z2 - x * x2, w * x2 + y * z2],
    [w * y2 + z * x2, z * y2 - w * x2, 1 - x * x2 - y * y2],
  ]
}

/** What of a joint does not change with the pose: where it sits on the link before, mm, and how it is turned there. */
const jointsInMM = /** @type {WeakMap<object, {at: {x: number, y: number, z: number}, turn: Quat|null}>} */ (new WeakMap())
/** @param {{origin?: {xyz?: number[], rpy?: [number, number, number]}}} j  a joint of the chain */
function jointInMM(j) {
  let known = jointsInMM.get(j)
  if (!known) jointsInMM.set(j, known = { at: v((j.origin?.xyz ?? [0, 0, 0]).map(mToMM)), turn: j.origin?.rpy ? quatFromRpy(...j.origin.rpy) : null })
  return known
}

/** What of a part does not change with the pose: its numbers in mm, and its own axes. A search poses the same parts a million times.
 *  Every pose hands out the same `half`: it is read, never written (frozen, it makes the search twice as slow). */
const unposed = new WeakMap()
function inMM(/** @type {LocalPart} */ p) {
  let known = unposed.get(p)
  if (!known) unposed.set(p, known = { center: p.center.map(mToMM), half: p.half.map(mToMM), axes: axesOf(p.rotation) })
  return known
}

/** A direction or a place turned by a frame: `frame` = where its three axes point. @returns {V3} */
const turned = (/** @type {[V3, V3, V3]} */ [x, y, z], /** @type {V3} */ a) => [
  x[0] * a[0] + y[0] * a[1] + z[0] * a[2], x[1] * a[0] + y[1] * a[1] + z[1] * a[2], x[2] * a[0] + y[2] * a[1] + z[2] * a[2]]

/** A part of a link, in the world, mm. `frame` = the link's axes. @returns {WorldPart} */
function placed(/** @type {LocalPart} */ p, /** @type {V3} */ pos, /** @type {[V3, V3, V3]} */ frame, body = -1) {
  const { center, half, axes } = inMM(p), c = turned(frame, center)
  return { part: p.part, round: p.round, body, half, center: [pos[0] + c[0], pos[1] + c[1], pos[2] + c[2]],
    axes: [turned(frame, axes[0]), turned(frame, axes[1]), turned(frame, axes[2])] }
}

/** The same for every pose of an arm on this base. @type {WeakMap<object, {arm: object, parts: WorldPart[]}>} */
const standing = new WeakMap()
/** What the arm stands on and no joint moves: drawn, never judged.
 *  @param {ReturnType<typeof armBodyFromUrdf>} arm @param {{position: {x:number,y:number,z:number}, rotation: Quat}} base */
export function standingParts(arm, base) {
  const known = standing.get(base)
  if (known?.arm === arm) return known.parts
  const frame = axesOf(base.rotation), parts = arm.stand.map(p => placed(p, arr(base.position), frame))
  standing.set(base, { arm, parts })
  return parts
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
  const placeAt = (/** @type {Quat} */ quat) => { const frame = axesOf(quat); return (/** @type {LocalPart} */ p) => placed(p, pos, frame, k - 1) }
  const fixed = []
  const last = arm.chain.joints.findLastIndex(j => j.type !== 'fixed')
  let k = 0
  const step = (/** @type {number} */ i, /** @type {number} */ more) => {
    const j = arm.chain.joints[i], { at, turn } = jointInMM(j), o = quatRotateVec(quat, at)
    pos = [pos[0] + o.x, pos[1] + o.y, pos[2] + o.z]
    if (turn) quat = quatMul(quat, turn)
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

/** What a part of the arm is called where the thing it touches would be named. */
const OWN = 'the arm\'s own '
export const isOwnPart = (/** @type {string|null|undefined} */ by) => !!by?.startsWith(OWN)

/**
 * The first two parts of the arm, its tool and what it holds that touch each other, or null (ADR-260).
 * Two bodies with one joint between them are not asked: they are built to meet there. Nor are the parts
 * that lie in each other in every pose (`builtIn`), for that is how the arm is drawn.
 * @param {ReturnType<typeof armBodyFromUrdf>} arm
 * @param {{position: {x:number,y:number,z:number}, rotation: Quat}} base
 * @param {WorldPart[]} parts  posed by `posedParts`
 * @param {WorldPart[]|null} [others]  only the pairs of one of `parts` and one of these; null = the pairs among `parts`, and with what stands
 * @returns {{by: string, part: string}|null}  `part` = the one farther out
 */
export function selfHit(arm, base, parts, others = null) {
  const pair = /** @type {[WorldPart, WorldPart]|null} */ (selfPair(arm, base, parts, others))
  return pair && { by: `${OWN}${pair[0].part.replaceAll('_', ' ')}`, part: pair[1].part }
}

/** The two parts `selfHit` names, the one nearer to the base first. @returns {[WorldPart, WorldPart]|null} */
export function selfPair(arm, base, parts, others = null) {
  const near = others ?? [...standingParts(arm, base), ...parts], balls = near.map(ballOf)
  for (const b of parts) {
    const [x, y, z] = b.center, ball = ballOf(b)
    for (let i = 0; i < near.length; i++) {
      const a = near[i]
      if (!(b.body - a.body >= 2)) continue
      const dx = x - a.center[0], dy = y - a.center[1], dz = z - a.center[2], r = balls[i] + ball
      if (dx * dx + dy * dy + dz * dz <= r * r && partsMeet(a, b) && !arm.builtIn.has(pairOf(a, b))) return [a, b]
    }
  }
  return null
}

/** The parts of a link are told apart by their size: they share its name. */
const pairOf = (/** @type {WorldPart} */ a, /** @type {WorldPart} */ b) => [a, b].map(p => `${p.part} ${p.half.map(h => h.toFixed(2))}`).join(' | ')

/** Every so far a joint is turned to see what is always so. */
const BUILT_IN_TURNS = 12
/** The pairs with two joints between them that meet at every turn of both. With more between, no pair of a real arm does. */
function alwaysMeeting(arm) {
  const count = arm.rest.length, base = { position: { x: 0, y: 0, z: 0 }, rotation: IDENTITY }, always = new Set()
  for (let i = -1; i + 2 < count; i++) {
    let pairs = /** @type {Set<string>|null} */ (null)
    for (let m = 0; m < BUILT_IN_TURNS ** 2 && pairs?.size !== 0; m++) {
      const q = arm.rest.map((x, j) => (j === i + 1 ? m % BUILT_IN_TURNS : j === i + 2 ? Math.floor(m / BUILT_IN_TURNS) : 0) * 2 * Math.PI / BUILT_IN_TURNS + x)
      const posed = posedParts(arm, [], base, q), all = [...standingParts(arm, base), ...posed.fixed, ...posed.turning(0).arm]
      const meeting = new Set(all.filter(p => p.body === i).flatMap(a => all.filter(p => p.body === i + 2 && partsMeet(a, p)).map(b => pairOf(a, b))))
      pairs = pairs === null ? meeting : new Set([...pairs].filter(p => meeting.has(p)))
    }
    for (const p of pairs ?? []) always.add(p)
  }
  return always
}

/**
 * Do two parts share a point? A box is asked as `touches` asks it. Two cylinders: their axes farther apart than
 * both are wide are a proof that they do not, and nearest to each other between their ends, that they do. What is
 * left is asked along the directions that mostly tell, then in full (`convexMeet`).
 */
export function partsMeet(/** @type {WorldPart} */ a, /** @type {WorldPart} */ b) {
  if (!spheresMeet(a, b, 0)) return false
  if (!a.round || !b.round) return a.round ? touches(a, b) : touches(b, a)
  const { gap, between } = axesApart(a, b), wide = a.half[0] + b.half[0]
  if (dot(gap, gap) > wide * wide) return false
  if (between) return true
  const d = [0, 1, 2].map(i => a.center[i] - b.center[i])
  return ![a.axes[2], b.axes[2], gap].some(axis => cylindersApart(a, b, d, axis)) && convexMeet(solidOf(a), solidOf(b))
}

/** Do two cylinders lie apart along `axis`? */
function cylindersApart(a, b, d, axis) {
  const square = dot(axis, axis)
  if (square < 1e-12) return false
  const reach = (/** @type {WorldPart} */ { axes, half }) => { const along = dot(axes[2], axis); return half[2] * Math.abs(along) + half[0] * Math.sqrt(Math.max(0, square - along * along)) }
  return Math.abs(dot(d, axis)) > reach(a) + reach(b) + 1e-9
}

/**
 * From the axis of one cylinder to that of the other, both as long as they are, where they come nearest (Ericson,
 * closest points of two segments); `between` = that is at the end of neither, so the way across is square to both.
 */
function axesApart(a, b) {
  const [u, v] = [a.axes[2], b.axes[2]], [h, k] = [a.half[2], b.half[2]], d = [0, 1, 2].map(i => a.center[i] - b.center[i])
  const within = (/** @type {number} */ x, /** @type {number} */ most) => Math.min(most, Math.max(-most, x))
  const uv = dot(u, v), du = dot(d, u), dv = dot(d, v), square = 1 - uv * uv
  const t = within(uv * (square > 1e-9 ? within((uv * dv - du) / square, h) : 0) + dv, k), s = within(uv * t - du, h)
  return { gap: d.map((x, i) => x + u[i] * s - v[i] * t), between: square > 1e-9 && Math.abs(s) < h && Math.abs(t) < k }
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

/** How far a part or a box reaches from its middle, mm. */
export const ballOf = (/** @type {{half: number[]}} */ { half }) => Math.sqrt(dot(half, half))
/** The cheapest proof first: the balls around the two lie apart. */
function spheresMeet(a, b, clearance) {
  const x = b.center[0] - a.center[0], y = b.center[1] - a.center[1], z = b.center[2] - a.center[2]
  const r = ballOf(a) + ballOf(b) + clearance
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

/** Where a part comes nearest to a box or another part, or a place in both: to point at, not to judge by. @param {WorldPart} part @param {WorldBox & {round?: boolean}} box @returns {V3} */
export function placeBetween(part, box) {
  let p = part.center, onBox = p
  for (let k = 0; k < NEAREST_ROUNDS; k++) {
    onBox = nearestIn(box, p, (box.round ? inCylinder : inBox)(box))
    p = nearestIn(part, onBox, (part.round ? inCylinder : inBox)(part))
  }
  return /** @type {V3} */ (p.map((x, i) => (x + onBox[i]) / 2))
}

/** `p` in the body's own axes, moved by `clamp`, back in the world. */
function nearestIn({ center, axes }, p, clamp) {
  const l = clamp(axes.map(a => dot(a, p.map((x, i) => x - center[i]))))
  return [0, 1, 2].map(i => center[i] + axes[0][i] * l[0] + axes[1][i] * l[1] + axes[2][i] * l[2])
}

/**
 * The cylinder's axis segment against the box; the distance is convex along it. One place near enough is a yes, and
 * the distance changes no faster than the place moves, so both answers mostly come after a few places.
 */
function capsuleTouches(part, box, clearance) {
  const w = part.axes[2], d = [part.center[0] - box.center[0], part.center[1] - box.center[1], part.center[2] - box.center[2]]
  const [x, y, z] = box.axes, [hx, hy, hz] = box.half
  const px = dot(d, x), py = dot(d, y), pz = dot(d, z), wx = dot(w, x), wy = dot(w, y), wz = dot(w, z)
  const at = (/** @type {number} */ t) => {
    const ax = Math.max(0, Math.abs(px + wx * t) - hx), ay = Math.max(0, Math.abs(py + wy * t) - hy), az = Math.max(0, Math.abs(pz + wz * t) - hz)
    return Math.sqrt(ax * ax + ay * ay + az * az)
  }
  const most = part.half[0] + clearance + 1e-6
  let lo = -part.half[2], hi = part.half[2]
  for (let i = 0; i < 40; i++) {
    const third = (hi - lo) / 3, a = at(lo + third), b = at(hi - third)
    if (a <= most || b <= most) return true
    // The nearest place left is at most two thirds of what is left away from both.
    if (Math.max(a, b) - 2 * third > most) return false
    if (a <= b) hi -= third
    else lo += third
  }
  return at((lo + hi) / 2) <= most
}
