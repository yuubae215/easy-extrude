/**
 * trayRecord — a tray as its drawing has it, as somebody measured it, and what it is pushed
 * against (ADR-271).
 *
 * A real tray is bowed: its walls and its bottom bend towards the middle. So a size is measured at
 * both ends and in the middle; the heights along the long side. The tray stays five boxes: outside as wide as its widest place,
 * inside as narrow as its narrowest, so that nothing is judged laxer than it was measured.
 *
 * It is located 3-2-1: three points under its bottom, two at a long side, one at a short side. The
 * sides that touch stay where they are, whatever the tray measures; its middle follows from them.
 *
 * Pure, in the body's own axes: W = x, D = y, H = z, W ≥ D (`hollowBody.js`).
 * @module domain/trayRecord
 */
import { DIMENSION_WORDS, hollowBodyGap, isSize, sizeInWords, trayNormalFormGap } from './hollowBody.js'

/** @typedef {import('./hollowBody.js').Vec3} Vec3 */
/** @typedef {{low?: number, middle?: number, high?: number}} Across  one size, measured at the end towards minus, in the middle and at the end towards plus: W along y, D and H along x */
/** @typedef {{x?: Across, y?: Across, z?: Across}} Measured */
/** @typedef {'low'|'high'} StopSide */
/** @typedef {{drawing: {outer: Vec3, inner: Vec3}, measured?: {outer?: Measured, inner?: Measured}, stops?: {x?: StopSide, y?: StopSide}}} TrayRecord */
/** @typedef {{outer: Vec3, inner: Vec3}} TraySizes */

export const PLACES = /** @type {const} */ (['low', 'middle', 'high'])
export const SHELLS = /** @type {const} */ (['outer', 'inner'])
const FLAT = /** @type {const} */ (['x', 'y'])
const SAME = 1e-6
const tidy = (/** @type {number} */ n) => Math.round(n * 1e6) / 1e6 + 0
const sizeOk = (/** @type {any} */ n) => typeof n === 'number' && Number.isFinite(n) && n > 0
const mean = (/** @type {number[]} */ all) => all.reduce((a, b) => a + b, 0) / all.length

/** What was measured of one size. @param {TrayRecord} record @param {'outer'|'inner'} shell @param {'x'|'y'|'z'} axis @returns {number[]} */
function measuredOf(record, shell, axis) {
  const at = /** @type {any} */ (record.measured?.[shell]?.[axis])
  return PLACES.map(p => at?.[p]).filter(sizeOk)
}

/** The sizes that are judged and drawn: measured where somebody measured, else the drawing's. @param {TrayRecord} record @returns {TraySizes} */
export function judgedSizes(record) {
  const of = (/** @type {'outer'|'inner'} */ shell, /** @type {(...n: number[]) => number} */ worst) => /** @type {Vec3} */ (Object.fromEntries(
    DIMENSION_WORDS.map(({ axis }) => { const all = measuredOf(record, shell, axis); return [axis, all.length ? worst(...all) : record.drawing[shell][axis]] })))
  return { outer: of('outer', Math.max), inner: of('inner', Math.min) }
}

/**
 * How wide the tray is where the stops touch it: two near the ends of the long side, one in the
 * middle of the short side.
 * @param {TrayRecord} record @param {'x'|'y'} axis  across which the stops push
 */
export function widthAtStops(record, axis) {
  const at = record.measured?.outer?.[axis] ?? {}, [first, other] = axis === 'y' ? [[at.low, at.high], [at.middle]] : [[at.middle], [at.low, at.high]]
  const near = [first, other].map(all => /** @type {number[]} */ (all.filter(sizeOk))).find(all => all.length)
  return near ? mean(near) : record.drawing.outer[axis]
}

/** How far the middle of the tray is from where the drawing's would be, along its own axes: the stops and the bottom stay. @param {TrayRecord} record @returns {Vec3} */
export function offDrawing(record) {
  const flat = (/** @type {'x'|'y'} */ a) => {
    const side = record.stops?.[a]
    return side ? tidy((side === 'low' ? 1 : -1) * (widthAtStops(record, a) - record.drawing.outer[a]) / 2) : 0
  }
  return { x: flat('x'), y: flat('y'), z: tidy((judgedSizes(record).outer.z - record.drawing.outer.z) / 2) }
}

/** Where the tray is held, along its own axes from its middle. @param {TrayRecord} record @returns {{bottom: Vec3[], long: Vec3[], short: Vec3[]}|null}  null = it is pushed against nothing */
export function stopPoints(record) {
  const { outer } = judgedSizes(record), { x, y } = record.stops ?? {}
  if (!x && !y) return null
  const sy = y === 'high' ? 1 : -1, sx = x === 'high' ? 1 : -1, low = -outer.z / 2, at = low + outer.z / 4, far = 0.4 * outer.x
  return {
    bottom: [{ x: -far, y: sy * 0.4 * outer.y, z: low }, { x: far, y: sy * 0.4 * outer.y, z: low }, { x: 0, y: -sy * 0.4 * outer.y, z: low }],
    long: y ? [-far, far].map(px => ({ x: px, y: sy * widthAtStops(record, 'y') / 2, z: at })) : [],
    short: x ? [{ x: sx * widthAtStops(record, 'x') / 2, y: 0, z: at }] : [],
  }
}

/** Where along the tray a size is measured, as a share of its whole length. */
const AT = Object.freeze({ low: -0.4, middle: 0, high: 0.4 })

/**
 * The three lines one size is measured along, from the tray's middle, along its own axes: W and D across
 * its rim, the outer H up its long side, the inner H from the rim down to its bottom.
 * @param {TrayRecord} record @param {'outer'|'inner'} shell @param {'x'|'y'|'z'} axis
 * @returns {{place: 'low'|'middle'|'high', from: Vec3, to: Vec3}[]}
 */
export function measureLines(record, shell, axis) {
  const sizes = judgedSizes(record), { outer } = sizes, size = sizes[shell], rim = outer.z / 2
  return PLACES.map(place => {
    const long = record.measured?.[shell]?.[axis]?.[place] ?? size[axis]
    const [from, to] = axis === 'x' ? [-1, 1].map(s => ({ x: s * long / 2, y: AT[place] * size.y, z: rim }))
      : axis === 'y' ? [-1, 1].map(s => ({ x: AT[place] * size.x, y: s * long / 2, z: rim }))
        : [0, 1].map(s => ({ x: AT[place] * size.x, y: shell === 'outer' ? -outer.y / 2 : 0, z: shell === 'outer' ? s * long - rim : rim - s * long }))
    return { place, from, to }
  })
}

/** The places nobody has measured, in the words of the screen: "inner W in the middle". @param {TrayRecord} record @returns {string[]} */
export const notMeasured = (record) => SHELLS.flatMap(shell => DIMENSION_WORDS.flatMap(({ word, axis }) => {
  const at = /** @type {any} */ (record.measured?.[shell]?.[axis])
  const left = PLACES.filter(p => !sizeOk(at?.[p])), ends = left.filter(p => p !== 'middle').length
  return left.length === 0 ? [] : left.length === 3 ? [`${shell} ${word}`] : [`${shell} ${word} ${[left.includes('middle') ? 'in the middle' : '', ends === 2 ? 'at the ends' : ends ? 'at one end' : ''].filter(Boolean).join(' and ')}`]
}))

/** Does it say anything beyond the drawing? @param {TrayRecord} record */
export const saysMore = (record) => SHELLS.some(s => DIMENSION_WORDS.some(({ axis }) => measuredOf(record, s, axis).length > 0)) || FLAT.some(a => Boolean(record.stops?.[a]))

/** Why these sizes are no tray, in the words of the screen, or null. @param {TrayRecord} record @returns {string|null} */
export function trayRecordGap(record) {
  for (const [what, { outer, inner }] of /** @type {[string, TraySizes][]} */ ([['In the drawing', record.drawing], ['As measured', judgedSizes(record)]])) {
    const thin = DIMENSION_WORDS.find(({ axis }) => !(inner[axis] < outer[axis]))
    if (thin) return `${what}, the inner ${thin.word} (${inner[thin.axis]} mm) has to be less than the outer ${thin.word} (${outer[thin.axis]} mm).`
    if (hollowBodyGap(outer, inner)) return `${what}, every size has to be more than 0.`
    if (trayNormalFormGap(outer)) return `${what}, W (${outer.x} mm) is less than D (${outer.y} mm). W is the longer side.`
  }
  return null
}

/**
 * What is wrong with a record in a layout, with the sizes the body has there.
 * @param {any} record @param {any} outer @param {any} inner @returns {string[]}
 */
export function trayRecordIssues(record, outer, inner) {
  if (!isSize(record?.drawing?.outer) || !isSize(record.drawing.inner)) return ['tray.drawing needs the outer and the inner size {x, y, z}']
  for (const shell of SHELLS) for (const { axis } of DIMENSION_WORDS) {
    const at = record.measured?.[shell]?.[axis]
    if (at === undefined) continue
    if (!at || typeof at !== 'object' || Object.entries(at).some(([k, v]) => !PLACES.includes(/** @type {any} */ (k)) || !sizeOk(v))) return [`tray.measured.${shell}.${axis} must be sizes at low, middle, high in mm, more than 0`]
  }
  if (FLAT.some(a => record.stops?.[a] !== undefined && !['low', 'high'].includes(record.stops[a]))) return ['tray.stops.x and .y are "low" or "high"']
  const gap = trayRecordGap(record)
  if (gap) return [`tray: ${gap}`]
  const judged = judgedSizes(record), differs = (/** @type {any} */ a, /** @type {Vec3} */ b) => !isSize(a) || DIMENSION_WORDS.some(({ axis }) => Math.abs(a[axis] - b[axis]) > SAME)
  return differs(outer, judged.outer) || differs(inner, judged.inner)
    ? [`tray: dimensions and innerDimensions must be what was measured — outer ${sizeInWords(judged.outer)}, inner ${sizeInWords(judged.inner)}`] : []
}
