/**
 * BoxSurvey — the places in a drawn box (ADR-270), each asked about while the other values stay:
 * a few far apart first, then those between, so that the whole box has an answer early.
 *
 * Between two places nothing was asked, and nobody says so of it.
 *
 * Pure.
 */
import { valueAt } from './TrialRange.js'

/** @typedef {import('./TrialRange.js').TrialScale} Scale */
/** @typedef {{at: number[], no: string|null}} Place  `at` — the values, in the order of the scales; `no` — the first question that does not say yes */

/** How finely each side is divided, one pass after another; two sides (no height) go one pass further, for about as many places. */
const PASSES = Object.freeze({ 2: [[2, 2], [4, 4], [8, 8], [16, 16]], 3: [[2, 2, 1], [4, 4, 2], [8, 8, 4]] })

/** The values of one side, on the steps of its slider, both ends among them. @param {Scale} scale @param {number} n @returns {number[]} */
const along = (scale, n) => {
  const steps = (scale.to - scale.from) / scale.step
  return [...new Set(Array.from({ length: n + 1 }, (_, i) => valueAt(scale, i === n ? Math.ceil(steps) : Math.round(i / n * steps))))]
}

/** Every place of a box in the order it is asked in. @param {Scale[]} scales  two or three @returns {number[][]} */
export function placesOfBox(scales) {
  const seen = new Set(), all = []
  for (const pass of PASSES[scales.length]) {
    const places = scales.map((s, i) => along(s, pass[i])).reduce((done, side) => done.flatMap(p => side.map(v => [...p, v])), /** @type {number[][]} */ ([[]]))
    for (const at of places) { const key = at.join(); if (!seen.has(key)) { seen.add(key); all.push(at) } }
  }
  return all
}

/**
 * @param {import('./ManyTrial.js').Questions} asking @param {import('./ManyTrial.js').Values} values  the others stay as here
 * @param {import('./ManyTrial.js').Knob[]} knobs  the sides of the box @param {Set<string>} leaveOut  questions no value answers
 * @returns {Generator<Place, void>}
 */
export function* surveyBox(asking, values, knobs, leaveOut) {
  for (const at of placesOfBox(knobs.map(k => k.scale))) {
    yield { at, no: asking.refusals({ ...values, ...Object.fromEntries(knobs.map((k, i) => [k.ref, at[i]])) }, leaveOut)[0] ?? null }
  }
}

/** How a box came out so far. @param {Place[]} places @returns {{asked: number, yes: number, most: string|null}}  `most` — the question that says no most often */
export function boxCount(places) {
  const no = new Map()
  for (const p of places) if (p.no !== null) no.set(p.no, (no.get(p.no) ?? 0) + 1)
  return { asked: places.length, yes: places.filter(p => p.no === null).length, most: [...no].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null }
}

/**
 * The largest box inside the drawn one in which every asked place says yes, as the ends of each
 * side; null when there is none with some width on every side. Only once all are asked.
 * @param {Place[]} places @returns {[number, number][]|null}
 */
export function largestYes(places) {
  if (places.length === 0) return null
  const sides = places[0].at.map((_, i) => [...new Set(places.map(p => p.at[i]))].sort((a, b) => a - b)), yes = new Map(places.map(p => [p.at.join(), p.no === null]))
  /** Every stretch of a side, its ends apart. */
  const stretches = sides.map(side => side.flatMap((_, i) => side.slice(i + 1).map((_, j) => [i, i + 1 + j])))
  const [xs, ys, zs = [[0, 0]]] = stretches, [X, Y, Z = [null]] = sides
  const allYes = (x, y, z) => (yes.get((z === null ? [x, y] : [x, y, z]).join()) ? 0 : 1)
  // How many say no up to each corner, so that a box is four differences and not a walk through it.
  const at = (i, j, k) => (i < 0 || j < 0 || k < 0 ? 0 : sums[(k * Y.length + j) * X.length + i]), sums = new Int32Array(X.length * Y.length * Z.length)
  for (let k = 0; k < Z.length; k++) for (let j = 0; j < Y.length; j++) for (let i = 0; i < X.length; i++) {
    sums[(k * Y.length + j) * X.length + i] = allYes(X[i], Y[j], Z[k]) + at(i - 1, j, k) + at(i, j - 1, k) + at(i, j, k - 1) - at(i - 1, j - 1, k) - at(i - 1, j, k - 1) - at(i, j - 1, k - 1) + at(i - 1, j - 1, k - 1)
  }
  let best = 0, found = /** @type {[number, number][]|null} */ (null)
  for (const [k, K] of zs) for (const [j, J] of ys) for (const [i, I] of xs) {
    const size = (X[I] - X[i]) * (Y[J] - Y[j]) * (sides.length === 3 ? Z[K] - Z[k] : 1)
    if (size <= best) continue
    const no = at(I, J, K) - at(i - 1, J, K) - at(I, j - 1, K) - at(I, J, k - 1) + at(i - 1, j - 1, K) + at(i - 1, J, k - 1) + at(I, j - 1, k - 1) - at(i - 1, j - 1, k - 1)
    if (no === 0) { best = size; const side = (/** @type {any[]} */ all, a, b) => /** @type {[number, number]} */ ([all[a], all[b]]); found = [side(X, i, I), side(Y, j, J), ...(sides.length === 3 ? [side(Z, k, K)] : [])] }
  }
  return found
}

/**
 * What the box can be made smaller to: where every asked place says yes, or, when those are too few
 * to have a width on every side, closely around them — asked again there, its places lie closer.
 * @param {Place[]} places @returns {{kind: 'all'|'around', sides: [number, number][]}|null}  null = no smaller one
 */
export function smallerBox(places) {
  const yes = places.filter(p => p.no === null)
  if (yes.length === 0 || yes.length === places.length) return null
  const all = largestYes(places)
  if (all) return { kind: 'all', sides: all }
  const sides = places[0].at.map((_, i) => {
    const side = [...new Set(places.map(p => p.at[i]))].sort((a, b) => a - b), held = yes.map(p => side.indexOf(p.at[i]))
    return { whole: [side[0], side[side.length - 1]], near: /** @type {[number, number]} */ ([side[Math.max(0, Math.min(...held) - 1)], side[Math.min(side.length - 1, Math.max(...held) + 1)]]) }
  })
  return sides.every(({ whole, near }) => whole[0] === near[0] && whole[1] === near[1]) ? null : { kind: 'around', sides: sides.map(s => s.near) }
}
