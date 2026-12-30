/**
 * freePlace — where a thing that comes in from outside can stand and be seen (#620).
 *
 * A file says where its shape is, and that is kept: a jig drawn in the coordinates of the cell
 * has to land where it was drawn. Only a shape that would start inside a body made here is put
 * beside it, along +X, at its own height.
 *
 * Pure. Boxes are `{min: [x, y, z], max: [x, y, z]}`, mm.
 *
 * @typedef {import('./stepImport.js').Bounds} Bounds
 * @module domain/freePlace
 */

/** Room left between the two, so that they read as two. */
const GAP = 20

/** How much of `box` lies in `other`, 0 to 1. A flat box counts by the two ways it has. */
function shareInside(box, other) {
  return [0, 1, 2].reduce((share, i) => {
    const size = box.max[i] - box.min[i]
    const common = Math.min(box.max[i], other.max[i]) - Math.max(box.min[i], other.min[i])
    return share * (size > 0 ? Math.max(0, common) / size : common >= 0 ? 1 : 0)
  }, 1)
}

const movedX = ({ min, max }, dx) => ({ min: [min[0] + dx, min[1], min[2]], max: [max[0] + dx, max[1], max[2]] })

/**
 * How far along X `box` has to go to be seen, and the thing it would have been inside.
 * @param {Bounds} box
 * @param {{name: string, box: Bounds}[]} things
 * @returns {{dx: number, name: string}|null}  null = it can stand where it is
 */
export function besideWhatHidesIt(box, things) {
  const hides = things.find(t => shareInside(box, t.box) > 0.5)
  if (!hides) return null
  let dx = 0
  // Past the one that hides it, then past whatever stands there. Each step passes one for good.
  for (let left = things.length; left > 0; left--) {
    const met = things.find(t => shareInside(movedX(box, dx), t.box) > 0)
    if (!met) break
    dx = met.box.max[0] + GAP - box.min[0]
  }
  return { dx, name: hides.name }
}

/** Does the straight line from `eye` to `point` go through `box`? (slab test) */
function hides(box, eye, point) {
  let near = 0, far = 1
  for (let i = 0; i < 3; i++) {
    const way = point[i] - eye[i]
    if (Math.abs(way) < 1e-9) { if (eye[i] < box.min[i] || eye[i] > box.max[i]) return false; continue }
    const a = (box.min[i] - eye[i]) / way, b = (box.max[i] - eye[i]) / way
    near = Math.max(near, Math.min(a, b))
    far  = Math.min(far, Math.max(a, b))
  }
  return near < far
}

/** Steps between the places tried, and how many rings of them. */
const STEP = 50, RINGS = 40

/**
 * A place on the ground for a new cube: clear of what stands there, on the screen, and with
 * nothing in front of it. The one nearest to `from`; null when there is none, and the caller
 * puts it where it always did.
 * @param {{size: number, boxes: Bounds[], eye: number[], inView: (at: [number, number]) => boolean, from: [number, number]}} facts
 * @returns {[number, number]|null}  its middle, x and y
 */
export function clearSpot({ size, boxes, eye, inView, from }) {
  if (boxes.length === 0) return null
  const half = size / 2, origin = from.map(v => Math.round(v / STEP) * STEP)
  const fits = (/** @type {[number, number]} */ [x, y]) => {
    const room = { min: [x - half - GAP, y - half - GAP, 0], max: [x + half + GAP, y + half + GAP, size] }
    if (boxes.some(b => shareInside(room, b) > 0) || !inView([x, y])) return false
    const seen = [0, size].flatMap(z => [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([i, j]) => [x + i * half, y + j * half, z]))
    return !seen.some(p => boxes.some(b => hides(b, eye, p)))
  }
  /** @type {[number, number][]} */
  const places = []
  for (let i = -RINGS; i <= RINGS; i++) for (let j = -RINGS; j <= RINGS; j++) places.push([origin[0] + i * STEP, origin[1] + j * STEP])
  const far = ([x, y]) => Math.hypot(x - from[0], y - from[1])
  return places.sort((a, b) => far(a) - far(b)).find(fits) ?? null
}
