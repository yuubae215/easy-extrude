/**
 * partPile — many like boxes lying loose in a tray: in one layer, or heaped (ADR-229).
 *
 * A stand-in for a real heap, not the mechanics of one: each part comes from above at a drawn lot,
 * and lies down on what is under it as low as its middle gets, tilted as that carries it. Of a few
 * lots the lowest is kept, for parts roll down. Nothing already there is pushed. No two go into each other.
 *
 * The same seed draws the same lots, so the same count gives the same heap, and one part more
 * leaves the others where they are: what a value changes in the answer is then the value's doing.
 *
 * Pure, deterministic. Millimetres; the frame of the tray's floor, its middle at 0, Z up.
 *
 * @module robotics/partPile
 */

import { axesOf, touches } from './armBody.js'
import { lotsFrom } from './lots.js'
import { quaternionFromBasis } from '../domain/visionCamera.js'
import { quatMul } from '../domain/rotateVec3.js'

/** Lots drawn before the layer counts as full. */
const TRIES = 3000
/** Of so many places in a heap the lowest is taken. */
const CHOICES = 2
/** The steepest a part lies, as a slope: beyond it slides on. */
const STEEPEST = Math.tan(40 * Math.PI / 180)
/** How finely the ground under a part is felt, points along each side. */
const FEELS = 7
/** By this much two parts may lie nearer than touching: the ground is felt at points only. */
const INTO = 0.2
/** Raised in such steps where it still goes into another, and no more than a few of them: it would hang. */
const LIFT = 2

/** How far down a part is moved to feel what it lies on, mm: a little more than it may have been raised. */
const FEEL_DOWN = Object.freeze([5, 12, 20])

/** Which way up: the box as drawn, or lying on another pair of its faces. Its longest side along X. */
const S = Math.SQRT1_2
const FACES = Object.freeze([
  { turn: { x: 0, y: 0, z: 0, w: 1 }, sides: ['x', 'y', 'z'] },
  { turn: { x: S, y: 0, z: 0, w: S }, sides: ['x', 'z', 'y'] },
  { turn: { x: 0, y: S, z: 0, w: S }, sides: ['z', 'y', 'x'] },
])

/**
 * @typedef {{x: number, y: number, z: number}} Vec3
 * @typedef {{position: Vec3, rotation: {x: number, y: number, z: number, w: number}}} Lies  the part's middle
 */

/**
 * @param {object} o
 * @param {Vec3} o.size    of one part
 * @param {Vec3} o.room    of the tray inside
 * @param {number} o.count how many are wanted
 * @param {boolean} o.heap false = one layer, each the way up it is drawn
 * @param {number} o.seed  another one, another heap
 * @param {Lies} o.first   the one that is drawn; it lies there before the others come
 * @returns {Lies[]}  no more than `count`; fewer = no more go in
 */
export function pileOf({ size, room, count, heap, first, seed }) {
  const drawn = boxOf(first, size), upright = 2 * drawn.axes.reduce((sum, a, i) => sum + Math.abs(a[2]) * drawn.half[i], 0)
  const lot = lotsFrom(seed), there = [{ lies: first, box: drawn }]
  while (there.length < count) {
    const next = heap ? onTheHeap() : inTheLayer()
    if (!next) break
    there.push(next)
  }
  return there.map(t => t.lies)

  function inTheLayer() {
    for (let i = 0; i < TRIES; i++) {
      const yaw = lot() * Math.PI, spot = { x: (lot() - 0.5) * room.x, y: (lot() - 0.5) * room.y }
      const next = laid({ ...spot, z: 0 }, yaw, [0, 0], first.rotation, upright)
      if (inside(next) && !there.some(t => touches(next.box, t.box, 1))) return next
    }
    return null
  }

  function onTheHeap() {
    const face = faceBy(lot())
    let best = null
    for (let i = 0, found = 0; i < TRIES / 10 && found < CHOICES; i++) {
      const yaw = lot() * 2 * Math.PI, spot = { x: (lot() - 0.5) * room.x, y: (lot() - 0.5) * room.y }
      const [a, b, h] = face.sides.map(s => size[s])
      if (!inside(laid({ ...spot, z: 0 }, yaw, [0, 0], face.turn, h))) continue
      const { at, slope } = rest(spot, yaw, a, b)
      if (Math.max(...slope.map(Math.abs)) > STEEPEST * 0.95) continue
      let next = laid({ ...spot, z: at }, yaw, slope, face.turn, h)
      if (!inside(next)) continue
      for (let k = 0; k < 8 && collides(next); k++) next = laid({ ...spot, z: at + LIFT * (k + 1) }, yaw, slope, face.turn, h)
      if (collides(next) || leansOnNothing(next) || next.lies.position.z - h / 2 > room.z) continue   // it would roll over the edge
      found++
      if (!best || next.lies.position.z < best.lies.position.z) best = next
    }
    return best
  }

  /** The larger the face, the oftener a part comes to lie on it; on the smallest it hardly ever stays. */
  function faceBy(share) {
    const areas = FACES.map(({ sides: [a, b] }) => (size[a] * size[b]) ** 3), all = areas.reduce((x, y) => x + y)
    let left = share * all
    return FACES.find((_, i) => (left -= areas[i]) <= 0) ?? FACES[0]
  }

  /** Lying on a point of its underside's middle, turned by `yaw` and then tilted with the ground. */
  function laid(under, yaw, /** @type {number[]} */ [sx, sy], turn, height) {
    const long = Math.hypot(sx, sy, 1), n = { x: -sx / long, y: -sy / long, z: 1 / long }
    const along = { x: Math.cos(yaw), y: Math.sin(yaw), z: sx * Math.cos(yaw) + sy * Math.sin(yaw) }, l = Math.hypot(along.x, along.y, along.z)
    const x = { x: along.x / l, y: along.y / l, z: along.z / l }, y = { x: n.y * x.z - n.z * x.y, y: n.z * x.x - n.x * x.z, z: n.x * x.y - n.y * x.x }
    const lies = { position: { x: under.x + n.x * height / 2, y: under.y + n.y * height / 2, z: under.z + n.z * height / 2 }, rotation: quatMul(quaternionFromBasis(x, y, n), turn) }
    return { lies, box: boxOf(lies, size) }
  }

  /** The plane through no point of the ground that has the middle lowest: what a part comes to rest on. */
  function rest(spot, yaw, a, b) {
    const c = Math.cos(yaw), s = Math.sin(yaw), ground = []
    for (let i = 0; i < FEELS; i++) for (let j = 0; j < FEELS; j++) {
      const u = (i / (FEELS - 1) - 0.5) * a, v = (j / (FEELS - 1) - 0.5) * b, x = c * u - s * v, y = s * u + c * v
      ground.push([x, y, Math.max(0, ...there.map(t => topAt(t.box, spot.x + x, spot.y + y)))])
    }
    const over = (/** @type {number} */ sx, /** @type {number} */ sy) => ground.reduce((most, [x, y, z]) => Math.max(most, z - sx * x - sy * y), 0)
    const bySx = (/** @type {number} */ sx) => lowest(sy => over(sx, sy))
    const [sx] = lowest(x => bySx(x)[1]), [sy, at] = bySx(sx)
    return { at, slope: [sx, sy] }
  }

  function inside({ box }) {
    return [0, 1].every(k => Math.abs(box.center[k]) + box.axes.reduce((sum, a, i) => sum + Math.abs(a[k]) * box.half[i], 0) <= room[k ? 'y' : 'x'] / 2)
  }
  /** Leaning, a part covers less ground than was felt for it: what it was to rest on may lie beside it. */
  function leansOnNothing({ lies, box }) { return lowestOf(box) > INTO && !there.some(t => liesOn(lies, t.lies, size)) }
  function collides({ box }) { return there.some(t => touches(box, t.box, -INTO)) || lowestOf(box) < -INTO }
}

/** Does this part lie on that one, so that it would come down if that one were gone? @param {Lies} upper @param {Lies} lower @param {Vec3} size */
export function liesOn(upper, lower, size) {
  const { position: p } = upper, under = boxOf(lower, size)
  return FEEL_DOWN.some(down => touches(boxOf({ ...upper, position: { ...p, z: p.z - down } }, size), under, -INTO))
}

/** Where a function with one valley is lowest between the steepest slopes. @returns {number[]} */
function lowest(f) {
  let [a, b] = [-STEEPEST, STEEPEST]
  for (let i = 0; i < 10; i++) { const p = a + (b - a) / 3, q = b - (b - a) / 3; if (f(p) <= f(q)) b = q; else a = p }
  const at = Math.abs(a + b) / 2 < 0.03 ? 0 : (a + b) / 2   // flat ground, flat part
  return [at, f(at)]
}

const lowestOf = ({ center, axes, half }) => center[2] - axes.reduce((sum, a, i) => sum + Math.abs(a[2]) * half[i], 0)
const boxOf = ({ position: p, rotation }, size) => ({ part: 'part', round: false, center: [p.x, p.y, p.z], axes: axesOf(rotation), half: [size.x / 2, size.y / 2, size.z / 2] })

/** How high the box reaches straight above a point of the floor; -Infinity where it is not above it. */
function topAt({ center, axes, half }, x, y) {
  let low = -Infinity, high = Infinity
  for (let i = 0; i < 3; i++) {
    const from = axes[i][0] * (x - center[0]) + axes[i][1] * (y - center[1]), up = axes[i][2]
    if (Math.abs(up) < 1e-9) { if (Math.abs(from) > half[i]) return -Infinity; continue }
    const [p, q] = [(-half[i] - from) / up, (half[i] - from) / up]
    low = Math.max(low, Math.min(p, q)); high = Math.min(high, Math.max(p, q))
  }
  return low <= high ? center[2] + high : -Infinity
}
