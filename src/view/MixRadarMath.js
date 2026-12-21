/**
 * MixRadarMath — the QCD + S ratio as a four-axis polygon you pull (ADR-196 D1,
 * Issue #518: "decide criteria by feel, like a game's status polygon").
 *
 * Pure: no DOM. `MixRadar.jsx` draws `radarShape` and turns a pointer position
 * into a value with `valueAt`.
 *
 * The ratio is relative — nothing makes it total 100 — so pulling one axis moves
 * only that axis (the person chose this: the others never move by themselves),
 * and each axis's share of the whole is said beside it (`mixShares`).
 *
 * @module view/MixRadarMath
 */
import { CRITERIA_CATEGORIES } from '../context/CriteriaCatalog.js'

/** The axis's reach on screen. A larger ratio is typed in the box; the vertex then sits on the rim. */
export const RADAR_MAX = 100

/** Axis directions, clockwise from the top: D up, Q right, C down, S left (screen y grows down). */
const DIR = Object.freeze({ D: [0, -1], Q: [1, 0], C: [0, 1], S: [-1, 0] })

/** @param {string} c */
function dirOf(c) {
  const d = DIR[c]
  if (!d) throw new Error(`[MixRadarMath] no axis declared for category "${c}"`)
  return d
}

/**
 * The polygon's vertices for a ratio, in a box of radius `r` centred on (cx, cy).
 * A blank axis sits at the centre and is reported in `blank` (never drawn as an answer).
 * @param {Record<string, number|null|undefined>} mix
 * @param {{cx:number, cy:number, r:number}} box
 */
export function radarShape(mix, { cx, cy, r }) {
  const vertices = CRITERIA_CATEGORIES.map(c => {
    const v = mix?.[c]
    const answered = typeof v === 'number' && Number.isFinite(v) && v >= 0
    const t = answered ? Math.min(v, RADAR_MAX) / RADAR_MAX : 0
    const [dx, dy] = dirOf(c)
    return { category: c, x: cx + dx * r * t, y: cy + dy * r * t, tipX: cx + dx * r, tipY: cy + dy * r, answered }
  })
  return { vertices, blank: vertices.filter(v => !v.answered).map(v => v.category) }
}

/**
 * The value an axis takes when the pointer is at (px, py): the pointer projected
 * on that axis, clamped to [0, RADAR_MAX], rounded to a whole number.
 * @param {string} c
 * @param {{x:number, y:number}} p
 * @param {{cx:number, cy:number, r:number}} box
 */
export function valueAt(c, { x, y }, { cx, cy, r }) {
  const [dx, dy] = dirOf(c)
  const along = ((x - cx) * dx + (y - cy) * dy) / r
  return Math.round(Math.min(1, Math.max(0, along)) * RADAR_MAX)
}

/**
 * Each answered axis's share of the whole, in whole percent (null while any is
 * blank or all are 0 — a share of nothing is not a number).
 * @param {Record<string, number|null|undefined>} mix
 * @returns {Record<string, number>|null}
 */
export function mixShares(mix) {
  const vals = CRITERIA_CATEGORIES.map(c => mix?.[c])
  if (vals.some(v => typeof v !== 'number' || !Number.isFinite(v) || v < 0)) return null
  const total = vals.reduce((a, b) => a + b, 0)
  if (total === 0) return null
  return Object.fromEntries(CRITERIA_CATEGORIES.map((c, i) => [c, Math.round((vals[i] / total) * 100)]))
}

/**
 * How far (in the radar's own units) a press must travel before it pulls an
 * axis (PR #521 review): a tap or the start of a scroll must not overwrite a
 * ratio. A pull is a drag; a tap sets a value only on an axis (`axisUnderPress`).
 */
export const PULL_SLOP = 3

/** Around the centre no direction is meant — a press there names no axis. */
const DEAD_ZONE = 0.15
/** How near the axis line a tap must land (the radar's units ≈ px at 180 wide). */
const TAP_REACH = 10

/**
 * The axis whose direction is nearest the point — for a drag, where a finger
 * lands anywhere, not on a 6 px dot. Null in the dead zone at the centre.
 * @param {{x: number, y: number}} point
 * @param {{cx: number, cy: number, r: number}} box
 * @returns {string|null}
 */
export function axisToward({ x, y }, { cx, cy, r }) {
  if (Math.hypot(x - cx, y - cy) < r * DEAD_ZONE) return null
  let best = null, top = -Infinity
  for (const [c, [dx, dy]] of Object.entries(DIR)) {
    const cos = ((x - cx) * dx + (y - cy) * dy) / Math.hypot(x - cx, y - cy)
    if (cos > top) { top = cos; best = c }
  }
  return best
}

/**
 * The axis a tap (a press that did not move) lands on: within `TAP_REACH` of the
 * axis line, between the dead zone and just past the tip. Elsewhere — the empty
 * corners, the labels, the centre — a tap sets nothing.
 * @param {{x: number, y: number}} point
 * @param {{cx: number, cy: number, r: number}} box
 * @returns {string|null}
 */
export function axisUnderPress({ x, y }, { cx, cy, r }) {
  for (const [c, [dx, dy]] of Object.entries(DIR)) {
    const along = (x - cx) * dx + (y - cy) * dy
    const across = Math.abs((x - cx) * dy - (y - cy) * dx)
    if (across <= TAP_REACH && along >= r * DEAD_ZONE && along <= r + TAP_REACH) return c
  }
  return null
}
