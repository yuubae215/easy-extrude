/**
 * pushAside — the open hand comes straight in and meets what lies beside the part: is that pushed out of the way, or not
 * (ADR-236)? Pure.
 *
 * Slow enough that only friction counts, a thing on a floor moves as the ellipsoid of its limit surface says
 * (Lynch, Maekawa and Tanie, "Manipulation and Active Sensing by Pushing", 1992; Zhou, Bagnell and Mason, "A Fast Stochastic Contact Model for
 * Planar Pushing and Grasping", 2017, find it about 21 % off recorded pushes on average). Pushed by δ along n, at r from its middle, it goes
 *
 *     k = δ / (1 + m² / c²) along n     and turns by k·m / c²        m = r × n,   c = the mean distance of its foot from its middle
 *
 * The hand goes past it as it comes down, so the friction between them pulls down and not along the floor: the push is
 * along the normal. With a part `down` of that normal pointing into the floor, and the rubbing μ′ with it, the
 * floor holds the thing back by μ (down + μ′). More than the push along the floor, and it does not move: the hand stands on it.
 *
 * Beside each step stands a stop: a thing that is pushed into the part, into a wall, or into one that is.
 * A wall is a stop because what is pressed there has to turn or give way, which is not followed.
 *
 * Not in it: its weight, a small matter beside the push; things on each other; what the closing fingers push.
 *
 * Units: mm, radians; the frame is the floor's own, Z up, its middle at 0.
 *
 * @module robotics/pushAside
 */

import { touches } from './armBody.js'
import { meanRadius } from './gripLoad.js'

/** What comes of one way in, the best first. `clears`: it touches nothing; `pushes`: the others go aside; `shifts`: one is pushed into the part itself, or meets it on its way out; `jams`: one has nowhere to go; `lands`: the hand comes down on one. */
export const ASIDE = Object.freeze({ CLEARS: 'clears', PUSHES: 'pushes', SHIFTS: 'shifts', JAMS: 'jams', LANDS: 'lands' })
/** The hand is followed in steps of this, mm. */
const STEP = 1
/** Moved a hair more than they went into each other, so that they are apart. */
const HAIR = 0.01
/** So many pushes in one step, from one to the next: more is a crowd that goes nowhere. */
const MOST_PUSHES = 40

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const plus = (a, b, t = 1) => a.map((x, i) => x + b[i] * t)

/**
 * @typedef {import('./armBody.js').WorldBox} Box
 * @typedef {{is: string, by: number|null, moved: {other: number, far: number, turn: number}[]}} Aside
 *   `by`: which of the `others` stops it; `moved`: those pushed, how far, mm, and how far round, degrees
 */

/**
 * @param {object} o
 * @param {(Box & {part: string, round: boolean})[]} o.hand  open, where it holds the part
 * @param {number[]} o.approach  the way it comes, of length 1
 * @param {number} o.straight    how far, mm
 * @param {Box} o.part           the one to be taken
 * @param {{other: number, box: Box}[]} o.others  flat on the floor
 * @param {{x: number, y: number}} o.room  inside the walls
 * @param {number} o.friction    between them and the floor
 * @param {number} o.rubbing     between them and the hand
 * @returns {Aside}
 */
export function pushAside({ hand, approach, straight, part, others, room, friction, rubbing }) {
  const there = others.map(({ other, box }) => ({ other, box, from: box.center, turn: 0 }))
  const told = (/** @type {string} */ is, by = null) => ({ is, by, moved: there.flatMap(t => { const far = Math.hypot(t.box.center[0] - t.from[0], t.box.center[1] - t.from[1]); return far > 0 ? [{ other: t.other, far, turn: Math.abs(t.turn) * 180 / Math.PI }] : [] }) })
  const at = (box, out) => ({ ...box, center: plus(box.center, approach, -out) })
  for (let k = Math.ceil(straight / STEP); k >= 0; k--) {
    const posed = hand.map(p => at(p, k * STEP))
    for (let left = MOST_PUSHES, met = true; met;) {
      met = false
      for (const p of posed) for (const t of there) {
        if (!touches(p, t.box, -HAIR / 2)) continue
        const { normal, deep, point } = contactOf(p, t.box), along = Math.hypot(normal[0], normal[1]), into = -normal[2]
        if (along <= friction * (Math.max(0, into) + rubbing)) return told(ASIDE.LANDS, t.other)
        const stop = left-- > 0 ? push(t, [normal[0] / along, normal[1] / along], deep / along + HAIR, point, there.length) : ASIDE.JAMS
        if (stop) return told(stop, t.other)
        met = true
      }
    }
  }
  const pushed = told(ASIDE.PUSHES)
  if (!pushed.moved.length) return told(ASIDE.CLEARS)
  // Out again with the part between the fingers.
  const held = { ...part, part: 'part', round: false }
  for (let k = 1; k <= Math.ceil(straight / STEP); k++) {
    const met = there.find(t => touches(at(held, k * STEP), t.box, -HAIR))
    if (met) return told(ASIDE.SHIFTS, met.other)
  }
  return pushed

  /** Push one, and what it then runs into. @returns {string|null}  what stops it */
  function push(t, n, far, point, chain) {
    const { box } = t, r = [point[0] - box.center[0], point[1] - box.center[1]], m = r[0] * n[1] - r[1] * n[0], c = meanRadius(...sidesOf(box))
    const k = far / (1 + (m / c) ** 2), turn = k * m / c ** 2, [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    t.turn += turn
    t.box = { ...box, center: plus(box.center, [n[0], n[1], 0], k), axes: box.axes.map(([x, y, z]) => [cos * x - sin * y, sin * x + cos * y, z]) }
    if ([0, 1].some(i => Math.abs(t.box.center[i]) + t.box.axes.reduce((sum, a, j) => sum + Math.abs(a[i]) * t.box.half[j], 0) > room[i ? 'y' : 'x'] / 2 + HAIR)) return ASIDE.JAMS
    if (touches({ ...t.box, part: 'part', round: false }, part, -HAIR)) return ASIDE.SHIFTS
    for (const next of there) {
      if (next === t || !touches({ ...t.box, part: 'part', round: false }, next.box, -HAIR / 2)) continue
      if (chain <= 1) return ASIDE.JAMS
      const { normal, deep, point: p } = contactOf(t.box, next.box), along = Math.hypot(normal[0], normal[1])
      if (along < 0.5) return ASIDE.JAMS   // they lie flat side by side: this is no push along the floor
      const stop = push(next, [normal[0] / along, normal[1] / along], deep / along + HAIR, p, chain - 1)
      if (stop) return stop
    }
    return null
  }
}

/** The two sides of the face it lies on. */
function sidesOf({ axes, half }) {
  const up = axes.map(a => Math.abs(a[2])), flat = up.indexOf(Math.max(...up))
  return half.filter((_, i) => i !== flat).map(h => 2 * h)
}

/**
 * Where two boxes that go into each other touch: the direction out of `a` in which they are apart the soonest, how far that is, and the middle of what they share.
 * A cylinder is taken as the box round it.
 */
export function contactOf(a, b) {
  const d = plus(b.center, a.center, -1)
  let best = { deep: Infinity, normal: [0, 0, 1] }
  for (const axis of [...b.axes, ...a.axes, ...a.axes.flatMap(x => b.axes.map(y => cross(x, y)))]) {
    const long = Math.sqrt(dot(axis, axis))
    if (long < 1e-6) continue
    const n = axis.map(x => x / long), reach = [a, b].reduce((sum, o) => sum + o.axes.reduce((s, x, i) => s + o.half[i] * Math.abs(dot(x, n)), 0), 0), off = dot(d, n), deep = reach - Math.abs(off)
    if (deep < best.deep - 1e-9) best = { deep, normal: off < 0 ? n.map(x => -x) : n }
  }
  const shared = [...clipped(a, b), ...clipped(b, a)]
  const point = shared.length ? [0, 1, 2].map(k => shared.reduce((sum, p) => sum + p[k], 0) / shared.length) : plus(b.center, best.normal, -b.axes.reduce((s, x, i) => s + b.half[i] * Math.abs(dot(x, best.normal)), 0))
  return { ...best, point }
}

/** The corners of what is left of the faces of one box inside the other (Sutherland and Hodgman). */
function clipped(of, inside) {
  return [0, 1, 2].flatMap(i => [-1, 1].flatMap(side => {
    const [u, v] = [(i + 1) % 3, (i + 2) % 3]
    let face = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([p, q]) => plus(plus(plus(of.center, of.axes[i], side * of.half[i]), of.axes[u], p * of.half[u]), of.axes[v], q * of.half[v]))
    for (let j = 0; j < 3; j++) for (const s of [-1, 1]) {
      const over = (p) => s * dot(plus(p, inside.center, -1), inside.axes[j]) - inside.half[j]
      face = face.flatMap((p, k) => {
        const q = face[(k + 1) % face.length], [x, y] = [over(p), over(q)]
        return [...(x <= 0 ? [p] : []), ...(x * y < 0 ? [plus(p, plus(q, p, -1), x / (x - y))] : [])]
      })
    }
    return face
  }))
}
