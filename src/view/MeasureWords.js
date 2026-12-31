/**
 * MeasureWords — how a measurement reads on screen (ADR-213). One place, so
 * the line's label and the status bar say the same thing.
 *
 * Pure.
 */
import { READING, SIZE } from '../domain/measurement.js'
import { PICK_MISS } from '../domain/measurePick.js'
import { POINT_ON } from '../domain/measuredPoint.js'
import { ANGLE_UNIT, lengthText, panelNumber } from './PanelNumbers.js'

/** The same, axis by axis: each is written on its leg. `differs`: its number is not 0. */
export const axisDifferences = (p1, p2) => ['x', 'y', 'z'].map((axis) => {
  const number = panelNumber(Math.abs(p2[axis] - p1[axis]))
  return { axis, text: `${axis.toUpperCase()} ${number}`, differs: number !== panelNumber(0) }
})

/**
 * How far apart two points are along each world axis.
 * @param {{x:number,y:number,z:number}} p1
 * @param {{x:number,y:number,z:number}} p2
 */
export const axisDifferenceText = (p1, p2) => axisDifferences(p1, p2).map(d => d.text).join(' · ')

/**
 * How far it is from one point to the other going along the axes only: the sum
 * of the three differences.
 * @param {{x:number,y:number,z:number}} p1
 * @param {{x:number,y:number,z:number}} p2
 */
export const manhattanText = (p1, p2) =>
  `Manhattan ${lengthText(Math.abs(p2.x - p1.x) + Math.abs(p2.y - p1.y) + Math.abs(p2.z - p1.z))}`

/** The signs of a drawing. */
const SIZE_SIGN = Object.freeze({ [SIZE.DIAMETER]: '⌀ ', [SIZE.RADIUS]: 'R ' })

/**
 * The answer of a measurement: the length, or why there is none. An answer
 * that has no number never shows an old one.
 *
 * @param {import('../domain/measurement.js').Reading} reading
 */
export function readingText(reading) {
  switch (reading.state) {
    case READING.VALUE:        return `${SIZE_SIGN[reading.size] ?? ''}${lengthText(reading.value)}`
    case READING.NOT_PARALLEL: return `Not parallel (${panelNumber(Number(reading.angleDeg.toFixed(2)))}${ANGLE_UNIT})`
    case READING.GONE:         return `Measured ${reading.what} was deleted`
    default: throw new Error(`unknown reading: ${JSON.stringify(reading)}`)
  }
}

const POINT_NAME = Object.freeze({
  [POINT_ON.CORNER]:      'Corner',
  [POINT_ON.LINE_POINT]:  'Line point',
  [POINT_ON.MARKER]:      'Marker',
  [POINT_ON.ORIGIN]:      'Frame origin',
  [POINT_ON.ROBOT_BASE]:  'Robot base',
  [POINT_ON.FLANGE]:      'Flange',
  [POINT_ON.TCP]:         'TCP',
  [POINT_ON.CENTER]:      'Center',
  [POINT_ON.EDGE_MIDDLE]: 'Edge middle',
  [POINT_ON.FACE_CENTER]: 'Face center',
  [POINT_ON.GROUND]:      'Ground',
  [POINT_ON.FREE]:        'Free point',
})

/**
 * What a measured point is on. A centre says of which circle: two holes on one axis look alike.
 * An origin says of which frame, a flange and a TCP of which robot.
 * @param {import('../domain/measuredPoint.js').PointOn} point
 */
export const pointText = ({ on, size, name }) => [POINT_NAME[on], size && readingText(size), name].filter(Boolean).join(' · ')

const NOTHING_HERE = Object.freeze({ vertex: 'No corner here', edge: 'No edge here', face: 'No face here' })

/**
 * Why nothing can be picked under the pointer.
 * @param {string} miss  one of `PICK_MISS`
 * @param {'vertex'|'edge'|'face'|null} wanted  the one kind asked for, or null
 */
export function missText(miss, wanted) {
  switch (miss) {
    case PICK_MISS.NONE:     return wanted ? NOTHING_HERE[wanted] : 'Nothing to measure here'
    case PICK_MISS.READING:  return 'Still reading the edges and faces of this shape. Try again in a moment'
    case PICK_MISS.IMPORTED: return 'An imported shape has only corners to measure'
    case PICK_MISS.CURVED_FACE: return 'This face is not flat: pick its round edge'
    case PICK_MISS.CURVED_EDGE: return 'Only straight and round edges can be measured'
    case PICK_MISS.INSIDE:   return 'The inside of a container cannot be measured yet'
    case PICK_MISS.SAME:     return 'That one is picked already'
    default: throw new Error(`unknown reason: ${miss}`)
  }
}
