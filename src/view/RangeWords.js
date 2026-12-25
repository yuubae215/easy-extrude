/**
 * RangeWords — how a requirement's range, its firmness and a conflict's gap read
 * on screen (#496).
 *
 * The DSL states an allowed range as a half-open interval `[lo, hi)` and a
 * conflict's gap as the pair `[hi, lo]` (RequirementGraph / RegionGeometry), and
 * five components printed those brackets as they were: `[600, 1200)`,
 * `gap [600, 800)`, `(must)`. Without the notation the reader could not tell
 * what was allowed or how far apart two people were. This module is the one
 * place that turns them into words; the census in `RangeWords.test.js` keeps the
 * bracket template out of `src/components/**`.
 *
 * Pure. The stored values do not change — only what the screen says.
 */

import { localizeOperator } from '../context/SynonymQuotient.js'
import { VALID_NEGOTIABILITY } from '../context/ContextDslSchema.js'
import { glossary, TERM } from './Glossary.js'
import { panelNumber, WORLD_LENGTH_UNIT } from './PanelNumbers.js'

const withUnit = (text, unit) => unit ? `${text} ${unit}` : text
const isOpenLow  = (v) => v === null || v === undefined || v === -Infinity
const isOpenHigh = (v) => v === null || v === undefined || v === Infinity

/** One `[lo, hi)` in words: "600–1200 mm (1200 excluded)". */
function intervalWords([lo, hi], unit) {
  if (isOpenLow(lo) && isOpenHigh(hi)) return 'any value'
  if (isOpenLow(lo))  return `under ${withUnit(panelNumber(hi), unit)}`
  if (isOpenHigh(hi)) return `${withUnit(panelNumber(lo), unit)} or more`
  return `${withUnit(`${panelNumber(lo)}–${panelNumber(hi)}`, unit)} (${panelNumber(hi)} excluded)`
}

/** A conflict gap `[hi, lo]` in words: "200 mm apart (600–800 mm)". */
function gapPairWords([hi, lo], unit) {
  const apart = lo - hi
  // Only an exact 0 is "touching"; a negative or non-finite gap would be an
  // overlap or broken upstream data, and saying "do not overlap" would state the
  // opposite (原則 #11 / PR #515 review) — so it throws instead of reading.
  if (!Number.isFinite(hi) || !Number.isFinite(lo) || apart < 0) {
    throw new Error(`RangeWords: a conflict gap must be [hi, lo] with hi ≤ lo — got [${hi}, ${lo}]`)
  }
  if (apart === 0) return `touch at ${withUnit(panelNumber(hi), unit)} but do not overlap`
  return `${withUnit(panelNumber(apart), unit)} apart (${withUnit(`${panelNumber(hi)}–${panelNumber(lo)}`, unit)})`
}

/**
 * An interval, or a per-axis map of them (a region), joined with " · ". A region's
 * axes are world axes, so its unit is the world's (mm) unless one is declared; a
 * scalar has only the unit its variable declares.
 */
const perAxis = (set, unit, one) => Array.isArray(set)
  ? one(set, unit)
  : Object.entries(set ?? {}).map(([ax, s]) => `${ax}: ${one(s, unit ?? WORLD_LENGTH_UNIT)}`).join(' · ')

/**
 * @param {[number, number] | Record<string, [number, number]>} set  an admissible interval or region
 * @param {string} [unit]  the variable's unit; omitted when it has none
 */
export const rangeWords = (set, unit) => perAxis(set, unit, intervalWords)

/**
 * @param {[number, number] | Record<string, [number, number]>} gap  a conflict's gap (`[hi, lo]`, per axis for a region)
 * @param {string} [unit]
 */
export const gapWords = (gap, unit) => perAxis(gap, unit, gapPairWords)

/** A decided value: `400 mm`, or per axis for a region (`x 1250 · y 0 mm`). */
export function valueWords(value, unit) {
  if (typeof value === 'number') return withUnit(panelNumber(value), unit)
  if (value && typeof value === 'object') {
    return withUnit(Object.entries(value).map(([ax, v]) => `${ax} ${panelNumber(v)}`).join(' · '), unit ?? WORLD_LENGTH_UNIT)
  }
  return String(value)
}

/**
 * What a Decision decides, in words: `v_camera_standoff = 400 mm`. The variable
 * keeps its whole name, as every panel writes it (ADR-193).
 * @param {{resolves: string|string[], nominal?: any, nominals?: object}} decision
 * @param {{ref: string, unit?: string}[]} variables
 * @returns {string} '' when the Decision carries no value
 */
export function decisionWords(decision, variables) {
  const pairs = decision?.nominals ? Object.entries(decision.nominals)
    : decision?.nominal != null ? [[String(decision.resolves).replace(/^conflict_/, ''), decision.nominal]] : []
  return pairs.map(([ref, v]) => `${ref} = ${valueWords(v, unitOfVariable(variables, ref))}`).join(', ')
}

/**
 * What a value gives a requirement's KPI, against what it asks for:
 * "resolution would be 8.75 px/mm — needs at least 10".
 * @param {{kpi: {name: string, unit?: string}, criterion?: {op: string, value: number}}} requirement
 * @param {number} result
 */
export function kpiWords({ kpi, criterion }, result) {
  const needs = criterion ? ` — needs ${localizeOperator(criterion.op, 'en')} ${panelNumber(criterion.value)}` : ''
  return `${kpi.name} would be ${withUnit(panelNumber(result), kpi.unit)}${needs}`
}

/** The DSL's negotiability → its glossary term. Every schema value has a row (原則 #31). */
export const NEGOTIABILITY_TERM = Object.freeze({
  must:   TERM.FIRM,
  should: TERM.FLEXIBLE,
})

/**
 * @param {string|null|undefined} negotiability  'must' | 'should' | absent
 * @returns {string|null} the screen word ("firm" / "flexible"); null when absent
 */
export function negotiabilityWord(negotiability) {
  if (negotiability === null || negotiability === undefined) return null
  if (!VALID_NEGOTIABILITY.includes(negotiability) || !NEGOTIABILITY_TERM[negotiability]) {
    throw new Error(`RangeWords: undeclared negotiability "${negotiability}" — add it to NEGOTIABILITY_TERM`)
  }
  return glossary(NEGOTIABILITY_TERM[negotiability]).label
}

/**
 * A declared variable's unit, or undefined (the words then carry none for a
 * scalar; a region still reads in world mm).
 * @param {{ref: string, unit?: string}[]|null|undefined} variables  doc.variables
 * @param {string} ref
 */
export const unitOfVariable = (variables, ref) => (variables ?? []).find(v => v.ref === ref)?.unit ?? undefined
