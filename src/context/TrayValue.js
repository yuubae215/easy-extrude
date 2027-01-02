/**
 * TrayValue — what is written of a tray's drawing, its measured sizes and its stops (ADR-271). The
 * body's own size, inside and position are written along with them, so whoever reads a body (the 3D
 * view, every check, an AI) reads the tray as it is, and only this file knows both.
 *
 * Pure: a writer returns a new document.
 */
import { layoutForChecks, markerOf, valuesForChecks } from './LayoutReferences.js'
import { moved, numberOf, readsValue, tidy } from './NumberValue.js'
import { AXES, entityOf } from './PositionValue.js'
import { onBody } from './SizeValue.js'
import { whyNotMoved } from './FastenedWith.js'
import { DIMENSION_WORDS } from '../domain/hollowBody.js'
import { isRobotBaseFrame } from '../domain/robotFrames.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { judgedSizes, offDrawing, saysMore, trayRecordGap } from '../domain/trayRecord.js'

/** @typedef {import('../domain/trayRecord.js').TrayRecord} TrayRecord */
/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
const SAME = 1e-6

/** What the document says of a tray; where nobody said more, its sizes are the drawing's. @param {ContextDoc|null} doc @param {string|null} ref @returns {TrayRecord|null}  null = no tray */
export function trayOf(doc, ref) {
  const body = entityOf(doc, ref)
  if (!body?.innerDimensions) return null
  const pick = (/** @type {any} */ v) => { const n = valuesForChecks(v, doc); return { x: n.x, y: n.y, z: n.z } }
  return body.tray ?? { drawing: { outer: pick(body.dimensions), inner: pick(body.innerDimensions) } }
}

/** Why this cannot be written, in the words of the screen, or null. @param {ContextDoc|null} doc @param {string|null} ref @param {TrayRecord} record @returns {string|null} */
export function whyNotTray(doc, ref, record) {
  const body = entityOf(doc, ref)
  if (!body?.innerDimensions) return 'Only a tray in the document has measured sizes.'
  for (const { word, axis } of DIMENSION_WORDS) for (const [of, name] of [[body.dimensions, 'outer'], [body.innerDimensions, 'inner']]) {
    const read = readsValue(doc, of[axis])
    if (read) return `${read.says} decides the ${name} ${word}. Let go of it first: what is measured is not decided.`
  }
  return whyNotMoved(doc, ref) ?? trayRecordGap(record)
}

/**
 * Write the drawing, what was measured and the stops of a tray. The sides at its stops and its bottom
 * stay where they are; what lies on its floor stays on it, and goes with its middle.
 * @param {ContextDoc} doc @param {string} ref @param {TrayRecord} record
 * @returns {ContextDoc}
 * @throws {Error} what `whyNotTray` says
 */
export function writeTray(doc, ref, record) {
  const refusal = whyNotTray(doc, ref, record)
  if (refusal) throw new Error(refusal)
  const was = trayOf(doc, ref), old = judgedSizes(was), now = judgedSizes(record)
  const clone = structuredClone(doc), body = /** @type {any} */ (entityOf(clone, ref)), [from, to] = [offDrawing(was), offDrawing(record)]
  // The side at a stop stays when the drawing is corrected too.
  const flat = (/** @type {'x'|'y'} */ a) => { const side = record.stops?.[a]; return to[a] - from[a] + (side ? (side === 'low' ? 1 : -1) * (record.drawing.outer[a] - was.drawing.outer[a]) / 2 : 0) }
  const went = { x: flat('x'), y: flat('y'), z: (now.outer.z - old.outer.z) / 2 }
  const shift = (/** @type {any} */ at, /** @type {any} */ by) => { for (const a of AXES) if (Math.abs(by[a]) > SAME) at[a] = typeof (at[a] ?? 0) === 'number' ? tidy((at[a] ?? 0) + by[a]) : moved(at[a], by[a]) }
  body.dimensions = { ...now.outer }
  body.innerDimensions = { ...now.inner }
  if (saysMore(record)) body.tray = structuredClone(record); else delete body.tray
  if (body.position) shift(body.position, rotateVec3(went, valuesForChecks({ rotation: body.rotation ?? IDENTITY }, doc).rotation))
  const floorOf = (/** @type {import('../domain/trayRecord.js').TraySizes} */ s) => s.outer.z / 2 - s.inner.z
  for (const { place } of onBody(clone.specification.layout, body)) {
    const z = markerOf(place.z) ? numberOf(place.z, doc) : place.z ?? 0
    const onFloor = Math.abs(z - floorOf(old)) < 1e-3, onRim = Math.abs(z - old.outer.z / 2) < 1e-3
    shift(place, { x: 0, y: 0, z: onFloor ? floorOf(now) - floorOf(old) : onRim ? (now.outer.z - old.outer.z) / 2 : -went.z })
  }
  return clone
}

/** Which way the one robot stands from the tray, along the tray's own axes: what a picture of the tray is read by. Null with none, with several, or where it stands over the tray. @param {ContextDoc|null} doc @param {string} ref @returns {{x: number, y: number}|null} */
export function robotFrom(doc, ref) {
  const all = /** @type {any[]} */ (/** @type {any} */ (layoutForChecks(doc))?.entities ?? []), tray = all.find(e => e.ref === ref)
  const feet = all.filter(e => isRobotBaseFrame(e) && typeof e.position?.x === 'number')
  if (feet.length !== 1 || typeof tray?.position?.x !== 'number') return null
  const q = tray.rotation ?? IDENTITY, [{ position: foot }] = feet
  const { x, y } = rotateVec3({ x: foot.x - tray.position.x, y: foot.y - tray.position.y, z: 0 }, { x: -q.x, y: -q.y, z: -q.z, w: q.w }), far = Math.hypot(x, y)
  return far < 1 ? null : { x: x / far, y: y / far }
}
