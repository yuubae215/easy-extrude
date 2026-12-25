/**
 * RangePictureMath — where each party's range and the value being decided sit on
 * one shared scale (#483). Drawn by `components/Context/RangePicture.jsx`.
 *
 * The scale comes from the ranges alone, never from the value: a scale that
 * followed the typed digits would move every bar on every key. A value past the
 * ends stands at the edge and says which side it left by.
 *
 * Pure. Positions are fractions of the width, 0–1.
 */

import { admits } from '../context/RegionGeometry.js'

/** Room beyond the outermost ends, as a share of the span — a value just outside is still seen there. */
const MARGIN = 0.12

/** `null` for one number, else the axes of the region the sets are written in. */
const axesOf = (sets) => {
  const first = Object.values(sets)[0]
  return Array.isArray(first) ? [null] : Object.keys(first ?? {})
}

const clamp01 = (t) => Math.min(1, Math.max(0, t))

/**
 * One picture per axis; a scalar variable has one, with `axis: null`.
 *
 * @param {Record<string, any>} sets  requirement ref → `[lo, hi)` or a map of them per axis
 * @param {number|Record<string, number>|null} value  the value tried so far; an axis still empty is not a number
 * @returns {{axis: string|null, ends: {value: number, at: number}[],
 *   mark: {value: number, at: number, beyond: 'low'|'high'|null}|null,
 *   bars: {requirement: string, from: number, to: number, inside: boolean|null}[]}[]}
 *   `inside` is null while there is no value to judge.
 */
export function rangePictures(sets, value) {
  return axesOf(sets).map(axis => {
    const rows = Object.entries(sets).map(([requirement, set]) => ({ requirement, set: axis === null ? set : set[axis] }))
    const v = axis === null ? value : value?.[axis]
    const hasValue = Number.isFinite(v)

    const finite = rows.flatMap(r => r.set).filter(Number.isFinite)
    // No range on this axis has an end: every value is allowed, so the bars fill the width.
    const lo = finite.length ? Math.min(...finite) : 0
    const hi = finite.length ? Math.max(...finite) : 1
    const pad = ((hi - lo) || 1) * MARGIN
    const [start, end] = [lo - pad, hi + pad]
    const at = (x) => clamp01((x - start) / (end - start))

    return {
      axis,
      ends: [...new Set(finite.length ? [lo, hi] : [])].map(x => ({ value: x, at: at(x) })),
      mark: hasValue ? { value: v, at: at(v), beyond: v < start ? 'low' : v > end ? 'high' : null } : null,
      bars: rows.map(({ requirement, set: [a, b] }) => ({
        requirement,
        from: Number.isFinite(a) ? at(a) : 0,
        to:   Number.isFinite(b) ? at(b) : 1,
        inside: hasValue ? admits([a, b], v) : null,
      })),
    }
  })
}
