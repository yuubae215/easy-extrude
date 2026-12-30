/**
 * restsOn — does a box stay where it lies on a flat floor that leans (ADR-235)? Pure.
 *
 * Two old answers. It slides once the slope is steeper than the friction, tan θ > μ. It falls over once the line
 * its weight pulls along, from its middle of mass, leaves the face it lies on. Where both would happen the
 * friction decides which comes first: a part that slides is pulled at its foot by no more than μ, so
 * the line is taken no steeper than that.
 *
 * What it leans against holds it: a wall, or another that stays. Along a wall it may still slide, and then the wall's
 * friction, taken as the floor's, holds it as well.
 *
 * Not in it: the push of those that lie against it from above, a wall it is leaned over, a shake, a floor that is not flat.
 *
 * Units: mm, radians; the frame is the floor's own, Z up out of it, its middle at 0.
 *
 * @module robotics/restsOn
 */

import { axesOf, touches } from './armBody.js'

/** What becomes of it. */
export const RESTS = Object.freeze({ STAYS: 'stays', SLIDES: 'slides', TOPPLES: 'topples' })
/** Nearer than this it lies against a thing, mm; and corners no higher than this above the lowest stand on the floor. */
const AGAINST = 1
const AXES = Object.freeze(['x', 'y'])

/**
 * @typedef {{x: number, y: number, z: number}} Vec3
 * @typedef {{is: string, slope: number, has: number|null, needs: number|null}} Rests
 *   `slope`: how far the floor leans, degrees; it slides: the friction there is and the one that would hold it; it topples: the slope from which it does, as `needs`
 */

/**
 * @param {object} o
 * @param {{position: Vec3, rotation: object}[]} o.lies  every one of them
 * @param {Vec3} o.size    of one
 * @param {Vec3} o.middle  of mass, from the box's centre, in its own frame
 * @param {{x: number, y: number}} o.room  inside the walls
 * @param {Vec3} o.down    where weight pulls, of length 1
 * @param {number} o.friction
 * @returns {(Rests|null)[]}  null = it lies on no face of its own, so it is not told
 */
export function restsOn({ lies, size, middle, room, down, friction }) {
  const half = [size.x / 2, size.y / 2, size.z / 2]
  const boxes = lies.map(({ position: p, rotation }) => ({ part: 'part', round: false, center: [p.x, p.y, p.z], axes: axesOf(rotation), half }))
  const press = -down.z, slope = Math.acos(Math.min(1, press)) * 180 / Math.PI
  if (!(press > 0)) return lies.map(() => null)
  const told = boxes.map(b => (footOf(b).length < 3 ? null : undefined)), stay = new Set()
  // Those that stay hold others, so it is asked again until no more of them does.
  for (let more = true; more;) {
    more = false
    boxes.forEach((box, i) => {
      if (told[i] === null || stay.has(i)) return
      told[i] = asked(box, boxes.filter((_, j) => stay.has(j)))
      if (told[i].is === RESTS.STAYS) { stay.add(i); more = true }
    })
  }
  return told

  function asked(box, holding) {
    const pull = AXES.map((a, k) => ({ a, k, by: down[a] / press })).map(p => ({ ...p, held: p.by !== 0 && isHeld(box, holding, p.k, Math.sign(p.by)) }))
    const free = Math.hypot(...pull.map(p => (p.held ? 0 : p.by))), against = pull.reduce((sum, p) => sum + (p.held ? Math.abs(p.by) : 0), 0)
    const needs = free / (1 + against), slides = needs > friction
    const foot = footOf(box), at = box.center.map((c, k) => c + box.axes.reduce((sum, a, i) => sum + a[k] * [middle.x, middle.y, middle.z][i], 0)), high = at[2] - Math.min(...foot.map(c => c[2]))
    const over = (/** @type {number} */ share) => !insideHull(foot, pull.map(p => at[p.k] + (p.held ? 0 : p.by * share * high)))
    if (over(slides ? friction / needs : 1)) {
      let [low, top] = [0, 1]
      for (let i = 0; i < 30; i++) { const m = (low + top) / 2; if (over(m)) top = m; else low = m }
      return { is: RESTS.TOPPLES, slope, has: slope, needs: Math.atan(Math.tan(slope * Math.PI / 180) * top) * 180 / Math.PI }
    }
    return slides ? { is: RESTS.SLIDES, slope, has: friction, needs } : { is: RESTS.STAYS, slope, has: null, needs: null }
  }

  function isHeld(box, holding, k, sign) {
    const reach = box.axes.reduce((sum, a, i) => sum + Math.abs(a[k]) * box.half[i], 0)
    if (box.center[k] * sign + reach + AGAINST > room[AXES[k]] / 2) return true
    const nearer = { ...box, center: box.center.map((c, i) => (i === k ? c + sign * AGAINST : c)) }
    return holding.some(h => (h.center[k] - box.center[k]) * sign > 0 && touches(nearer, h))
  }
}

/** The corners it stands on, in order round it. */
function footOf({ center, axes, half }) {
  const all = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [0, 1, 2].map(k => center[k] + x * half[0] * axes[0][k] + y * half[1] * axes[1][k] + z * half[2] * axes[2][k]))))
  const low = Math.min(...all.map(c => c[2])), foot = all.filter(c => c[2] - low <= AGAINST)
  const [mx, my] = [0, 1].map(k => foot.reduce((sum, c) => sum + c[k], 0) / foot.length)
  return foot.sort((a, b) => Math.atan2(a[1] - my, a[0] - mx) - Math.atan2(b[1] - my, b[0] - mx))
}

const insideHull = (/** @type {number[][]} */ corners, /** @type {number[]} */ [x, y]) => corners.every((a, i) => { const b = corners[(i + 1) % corners.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= -1e-9 })
