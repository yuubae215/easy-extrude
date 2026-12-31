/**
 * measurePick — the words for picking what to measure (ADR-213 D5): what a pick
 * is taken as, what goes with what, and why nothing can be picked. Pure; the
 * picking itself is `controller/snap/MeasurePicking.js`.
 */
import { ELEMENT_TYPE } from './measurement.js'

/** What a pick is taken as. A face's middle taken as a point is a `POINT`, not a `FACE`. */
export const PICK_AS = Object.freeze({ POINT: 'point', EDGE: 'edge', FACE: 'face' })

/** Why nothing can be picked here. Words: `MeasureWords.missText`. */
export const PICK_MISS = Object.freeze({
  NONE:     'none',      // nothing of the wanted kind under the pointer
  READING:  'reading',   // an imported shape whose edges and faces are still being read
  IMPORTED: 'imported',  // an imported shape whose triangles tell no edges or faces
  CURVED_FACE: 'curvedFace',  // a face that is not flat has no gap to another
  CURVED_EDGE: 'curvedEdge',  // neither straight nor round
  INSIDE:   'inside',    // the inside wall of a container, which is not one of the body's six faces
  SAME:     'same',      // what was picked first
})

/** What can still be picked after `first`: a point goes with a point, a face with a face. */
export const goesWith = (first) => !first
  ? [PICK_AS.POINT, PICK_AS.EDGE, PICK_AS.FACE]
  : [first.as]

/** What each filter lets through, and what no filter tries, in order. */
const KIND_AS = Object.freeze({ [ELEMENT_TYPE.VERTEX]: PICK_AS.POINT, [ELEMENT_TYPE.EDGE]: PICK_AS.EDGE, [ELEMENT_TYPE.FACE]: PICK_AS.FACE })

/** Whether narrowing to `kind` leaves anything to pick after `first`. */
export const filterFits = (kind, first) => goesWith(first).includes(KIND_AS[kind])
