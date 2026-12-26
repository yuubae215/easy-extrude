/**
 * MeasureWords — how a measurement reads on screen (ADR-213). One place, so
 * the line's label and the status bar say the same thing.
 *
 * Pure.
 */
import { READING } from '../domain/measurement.js'
import { ANGLE_UNIT, lengthText, panelNumber } from './PanelNumbers.js'

/**
 * How far apart two points are along each world axis.
 * @param {{x:number,y:number,z:number}} p1
 * @param {{x:number,y:number,z:number}} p2
 */
export const axisDifferenceText = (p1, p2) =>
  ['x', 'y', 'z'].map(a => `${a.toUpperCase()} ${panelNumber(Math.abs(p2[a] - p1[a]))}`).join(' · ')

/**
 * The answer of a measurement: the length, or why there is none. An answer
 * that has no number never shows an old one.
 *
 * @param {import('../domain/measurement.js').Reading} reading
 */
export function readingText(reading) {
  switch (reading.state) {
    case READING.VALUE:        return lengthText(reading.value)
    case READING.NOT_PARALLEL: return `Not parallel (${panelNumber(Number(reading.angleDeg.toFixed(2)))}${ANGLE_UNIT})`
    case READING.GONE:         return `Measured ${reading.what} was deleted`
    default: throw new Error(`unknown reading: ${JSON.stringify(reading)}`)
  }
}
