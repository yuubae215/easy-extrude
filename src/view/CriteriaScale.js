/**
 * CriteriaScale — the one table of where each criteria element's expectation
 * runs on screen: the slider's range and the picture's scale (ADR-196 D2).
 *
 * The figure (`CriteriaFigureMath`) used to keep each scale inside its drawing
 * code, and a slider would have needed a second copy. Both read this table now,
 * so the slider's end and the picture's full scale are the same number (§1.1).
 *
 * **These ranges are a screen's reach, not judgements** (as the figure already
 * said): a value outside one is still typed in the number box beside the slider,
 * and the slider then rests at its end. Every catalog element is declared, and an
 * undeclared one throws (principle #31).
 *
 * @module view/CriteriaScale
 */
import { CRITERIA_ELEMENTS } from '../context/CriteriaCatalog.js'

/** @type {Readonly<Record<string, Readonly<{min:number, max:number, step:number}>>>} */
export const EXPECTATION_SCALE = Object.freeze({
  takt:             Object.freeze({ min: 1, max: 60,         step: 1 }),
  positionAccuracy: Object.freeze({ min: 0, max: 2,          step: 0.05 }),
  holdMargin:       Object.freeze({ min: 0, max: 5,          step: 0.1 }),
  equipmentCost:    Object.freeze({ min: 0, max: 20_000_000, step: 100_000 }),
  maintainability:  Object.freeze({ min: 0, max: 120,        step: 1 }),
  humanClearance:   Object.freeze({ min: 0, max: 1500,       step: 10 }),
  stoppingDistance: Object.freeze({ min: 0, max: 400,        step: 5 }),
})

/** The weight slider (ADR-196 D2 — the person chose 0〜10). Larger weights are typed. */
export const WEIGHT_SLIDER = Object.freeze({ min: 0, max: 10, step: 1 })

/**
 * @param {string} elementKey
 * @returns {{min:number, max:number, step:number}}
 */
export function expectationScaleOf(elementKey) {
  const s = EXPECTATION_SCALE[elementKey]
  if (!s) throw new Error(`[CriteriaScale] no scale declared for element "${elementKey}"`)
  return s
}

/** Every catalog element has a scale, and the table names nothing else. */
export const SCALED_ELEMENTS = Object.freeze(CRITERIA_ELEMENTS.map(e => e.key).filter(k => k in EXPECTATION_SCALE))

/**
 * Where the slider rests for a stored value: on it, or at the end it lies past
 * (`beyond` says which, so the card can say the typed value is off the slider).
 * @param {number} value
 * @param {{min:number, max:number}} range
 * @returns {{at: number, beyond: 'below'|'above'|null}}
 */
export function sliderRest(value, { min, max }) {
  if (value < min) return { at: min, beyond: 'below' }
  if (value > max) return { at: max, beyond: 'above' }
  return { at: value, beyond: null }
}
