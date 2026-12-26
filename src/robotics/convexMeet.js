/**
 * convexMeet — do two convex solids share a point? The separating axis theorem: they lie
 * apart exactly when some face normal of either, or the cross of an edge of each, separates
 * them. Pure.
 *
 * @module robotics/convexMeet
 */

/** @typedef {[number, number, number]} V3 */
/** `normals` and `edges` are directions; opposite ones count once. @typedef {{points: V3[], normals: V3[], edges: V3[]}} Convex */

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => /** @type {V3} */ ([a[0] - b[0], a[1] - b[1], a[2] - b[2]])
const cross = (a, b) => /** @type {V3} */ ([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]])

/** Sides of the prism a cylinder is judged as; it lies around the cylinder, at most 2 % wider. */
const ROUND_SIDES = 16

/**
 * A part of the arm or tool (`armBody.posedParts`), as a solid.
 * @param {{center: V3, axes: [V3, V3, V3], half: V3, round: boolean}} part
 * @returns {Convex}
 */
export function solidOf({ center, axes, half, round }) {
  const [u, v, w] = axes
  const at = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c) => /** @type {V3} */ ([0, 1, 2].map(i => center[i] + u[i] * a + v[i] * b + w[i] * c))
  if (!round) {
    return { normals: axes, edges: axes,
      points: [-1, 1].flatMap(a => [-1, 1].flatMap(b => [-1, 1].map(c => at(a * half[0], b * half[1], c * half[2])))) }
  }
  const r = half[0] / Math.cos(Math.PI / ROUND_SIDES)
  const rim = Array.from({ length: ROUND_SIDES }, (_, k) => [Math.cos(2 * Math.PI * k / ROUND_SIDES) * r, Math.sin(2 * Math.PI * k / ROUND_SIDES) * r])
  const across = rim.slice(0, ROUND_SIDES / 2).map(([a, b], k) => sub(at(...rim[k + 1], 0), at(a, b, 0)))
  return { points: rim.flatMap(([a, b]) => [at(a, b, -half[2]), at(a, b, half[2])]), edges: [w, ...across], normals: [w, ...across.map(e => cross(e, w))] }
}

/**
 * What an eye sees of a rectangle: the pyramid between them.
 * @param {V3} eye
 * @param {V3[]} rect  four corners in order around it
 * @returns {Convex}
 */
export function sightOf(eye, rect) {
  const sides = rect.map(c => sub(c, eye))
  const [a, b] = [sub(rect[1], rect[0]), sub(rect[2], rect[1])]
  return { points: [eye, ...rect], edges: [...sides, a, b], normals: [cross(a, b), ...sides.map((s, i) => cross(s, sides[(i + 1) % 4]))] }
}

/** @param {Convex} a @param {Convex} b @returns {boolean} touching counts */
export function convexMeet(a, b) {
  const apart = (/** @type {V3} */ axis) => {
    const len = Math.sqrt(dot(axis, axis))
    if (len < 1e-9) return false
    const along = (/** @type {Convex} */ s) => s.points.map(p => dot(p, axis))
    const pa = along(a), pb = along(b)
    return Math.min(...pa) > Math.max(...pb) + 1e-9 * len || Math.min(...pb) > Math.max(...pa) + 1e-9 * len
  }
  return ![...a.normals, ...b.normals].some(apart) && !a.edges.some(x => b.edges.some(y => apart(cross(x, y))))
}
