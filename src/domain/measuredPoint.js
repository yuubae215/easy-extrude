/**
 * measuredPoint — what a measured point is on (ADR-220 D9): a corner, the centre
 * of a circle, the middle of an edge. Read from the thing it names each time, so
 * it says what the point is on now.
 *
 * Pure: no scene access (`objectOf` is passed in). Words: `MeasureWords.pointText`.
 */
import { AnnotatedLine } from './AnnotatedLine.js'
import { AnnotatedPoint } from './AnnotatedPoint.js'
import { FRAME_POINT, FrameOrigin } from './FrameOrigin.js'
import { MeasureLine } from './MeasureLine.js'
import { ELEMENT_TYPE, MEASURE_KIND, edgeReading, elementOf } from './measurement.js'

export const POINT_ON = Object.freeze({
  CORNER:      'corner',
  LINE_POINT:  'linePoint',    // an end or a bend of a drawn line
  MARKER:      'marker',       // a point somebody placed
  ORIGIN:      FRAME_POINT.ORIGIN,   // of the coordinate frame `name`
  ROBOT_BASE:  FRAME_POINT.BASE,     // of the robot `name`, like the next two
  FLANGE:      FRAME_POINT.FLANGE,
  TCP:         FRAME_POINT.TCP,
  CENTER:      'center',       // of a circle or an arc; `size` is its reading
  EDGE_MIDDLE: 'edgeMiddle',
  FACE_CENTER: 'faceCenter',
  GROUND:      'ground',
  FREE:        'free',         // a place in space that follows nothing
})

/** Nearer to the ground than this (mm) is on it. */
const ON_GROUND_MM = 1e-3

/**
 * @typedef {{ on: string, size?: import('./measurement.js').Reading, name?: string }} PointOn  `on` is one of `POINT_ON`
 * @param {import('./measurement.js').ElementRef|null} ref
 * @param {{z: number}} position  where the point is
 * @param {(id: string) => object|null|undefined} objectOf
 * @returns {PointOn}
 */
export function pointOn(ref, position, objectOf) {
  const el = elementOf(ref, objectOf)
  // It followed nothing from the start, or what it followed was deleted.
  if (!el) return { on: Math.abs(position.z) < ON_GROUND_MM ? POINT_ON.GROUND : POINT_ON.FREE }
  if (ref.type === ELEMENT_TYPE.FACE) return { on: POINT_ON.FACE_CENTER }
  if (ref.type === ELEMENT_TYPE.EDGE) return el.round ? { on: POINT_ON.CENTER, size: edgeReading(el) } : { on: POINT_ON.EDGE_MIDDLE }
  const obj = objectOf(ref.objectId)
  if (obj instanceof FrameOrigin) return { on: obj.pointAt(ref.index), name: obj.name }
  if (obj instanceof MeasureLine || obj instanceof AnnotatedLine) return { on: POINT_ON.LINE_POINT }
  return { on: obj instanceof AnnotatedPoint ? POINT_ON.MARKER : POINT_ON.CORNER }
}

/** What the two ends of a kept distance are on, where they are now; none for a size or a gap. */
export function measuredPoints({ measures, p1, p2 }, objectOf) {
  if (measures.kind !== MEASURE_KIND.DISTANCE) return []
  return [[measures.from, p1], [measures.to, p2]].map(([ref, at]) => ({ at, ...pointOn(ref, at, objectOf) }))
}
