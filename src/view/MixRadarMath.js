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
